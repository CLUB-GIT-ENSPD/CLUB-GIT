import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool } from 'pg';
import { sendNotification, setVapidDetails } from 'web-push';
import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'url';
import { hashPassword, verifyPassword } from './server/passwords.ts';
import { decryptElectionKey, encryptElectionKey, type EncryptedElectionKey } from './server/electionKeyEncryption.ts';
import {
  getEffectivePermissions,
  isPermission,
  ROLE_DEFAULT_PERMISSIONS,
} from './src/lib/permissions.ts';
import { shouldAwardTaskCompletionPoints } from './src/lib/rewardRules.ts';
import { renderNotificationTemplate } from './src/lib/notificationTemplates.ts';
import { FILIERE_OPTIONS, getSuggestedFiliere, LEVELS, POLES } from './src/lib/memberOptions.ts';
import {
  createBlindVoteKeyPair,
  decodeBase64Url,
  encodeBase64Url,
  signBlindVoteRequest,
  verifyBlindVoteCredential,
} from './src/lib/votingCrypto.ts';
import type { Permission } from './src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Role = 'membre' | 'chef_projet' | 'censeur' | 'admin';
type UserStatus = 'actif' | 'en_attente' | 'suspendu' | 'renvoye';

loadEnv({ path: ['.env.local', '.env'], quiet: true });

interface DbUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  telephone?: string;
  role: Role;
  permissions?: Permission[];
  status: UserStatus;
  pole: string;
  filiere?: string;
  matricule: string;
  level: string;
  points: number;
  rankTitle: string;
  attendanceRate: number;
  completedTasksCount: number;
  joinedDate: string;
  sourceSubmissionId?: string;
}

interface DbSetupInvite {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
  createdBy: string;
}

type NotificationKind = 'new_project' | 'new_event';

interface DbNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  message: string;
  url: string;
  createdAt: string;
  readAt?: string;
}

interface NotificationPreferences {
  projectEnabled: boolean;
  eventEnabled: boolean;
  projectTitleTemplate: string;
  projectMessageTemplate: string;
  eventTitleTemplate: string;
  eventMessageTemplate: string;
}

interface DbPushSubscription {
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
}

interface ElectionRow {
  id: string;
  title: string;
  description: string;
  options: string[];
  opens_at: Date | string;
  closes_at: Date | string;
  status: 'open' | 'closed';
  public_key: JsonWebKey;
  created_at: Date | string;
}

interface DbState {
  users: DbUser[];
  tokens: Record<string, string>; // token -> userId
  projects: any[];
  tasks: any[];
  sessions: any[];
  attendances: any[];
  infractions: any[];
  forumPosts: any[];
  events: any[];
  eventRegistrations: Record<string, string[]>; // eventId -> userId[]
  candidatures: { id: string; projectId: string; userId: string; userName: string; motivation: string; status: string; createdAt: string }[];
  setupInvites: DbSetupInvite[];
  notifications: DbNotification[];
  notificationPreferences: Record<string, Partial<NotificationPreferences>>;
  pushSubscriptions: DbPushSubscription[];
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function getRankTitle(points: number): string {
  if (points >= 1000) return 'Élite GIT';
  if (points >= 600) return 'Or Innovateur';
  if (points >= 300) return 'Argent Poly';
  if (points >= 150) return 'Bronze Tech';
  return 'Initié GIT';
}

const DATA_DIR = path.join(__dirname, '.data');
const DB_FILE = path.join(DATA_DIR, 'club_git_db.json');
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SEED_DATA: DbState = {
  users: [
    {
      id: 'usr-1',
      name: 'Kevin Ndongo',
      email: 'admin@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 690 11 22 33',
      role: 'admin',
      status: 'actif',
      pole: 'Dev & Cloud',
      matricule: '21P249',
      level: 'GIT 5',
      points: 840,
      rankTitle: 'Or Innovateur',
      attendanceRate: 98,
      completedTasksCount: 38,
      joinedDate: '2022-10-15',
    },
    {
      id: 'usr-2',
      name: 'Marcelle Fotso',
      email: 'chef@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 677 44 55 66',
      role: 'chef_projet',
      status: 'actif',
      pole: 'IA & Data Science',
      matricule: '22P118',
      level: 'GIT 4',
      points: 620,
      rankTitle: 'Or Innovateur',
      attendanceRate: 94,
      completedTasksCount: 29,
      joinedDate: '2023-01-10',
    },
    {
      id: 'usr-3',
      name: 'Samuel Eboa',
      email: 'censeur@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 699 88 77 66',
      role: 'censeur',
      status: 'actif',
      pole: 'Réseaux & Télécoms',
      matricule: '21P082',
      level: 'GIT 5',
      points: 510,
      rankTitle: 'Argent Poly',
      attendanceRate: 100,
      completedTasksCount: 22,
      joinedDate: '2022-10-15',
    },
    {
      id: 'usr-4',
      name: 'Christian Kamdem',
      email: 'membre@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 655 12 34 56',
      role: 'membre',
      status: 'actif',
      pole: 'Systèmes Embarqués',
      matricule: '23P314',
      level: 'GIT 3',
      points: 285,
      rankTitle: 'Bronze Tech',
      attendanceRate: 88,
      completedTasksCount: 14,
      joinedDate: '2023-10-05',
    },
    {
      id: 'usr-5',
      name: 'Amina Bello',
      email: 'a.bello@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 680 99 11 22',
      role: 'membre',
      status: 'actif',
      pole: 'Dev & Cloud',
      matricule: '24P095',
      level: 'GIT 2',
      points: 175,
      rankTitle: 'Bronze Tech',
      attendanceRate: 92,
      completedTasksCount: 9,
      joinedDate: '2024-10-12',
    },
    {
      id: 'usr-6',
      name: 'Yannick Mbouma',
      email: 'y.mbouma@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 691 33 44 55',
      role: 'chef_projet',
      status: 'actif',
      pole: 'Cybersécurité',
      matricule: '22P441',
      level: 'GIT 4',
      points: 590,
      rankTitle: 'Argent Poly',
      attendanceRate: 91,
      completedTasksCount: 26,
      joinedDate: '2023-01-20',
    },
    {
      id: 'usr-7',
      name: 'Brice Tchoupo',
      email: 'b.tchoupo@enspd-udo.cm',
      passwordHash: '',
      telephone: '+237 670 22 19 88',
      role: 'membre',
      status: 'en_attente',
      pole: 'IA & Data Science',
      matricule: '25P104',
      level: 'GIT 1',
      points: 0,
      rankTitle: 'Initié GIT',
      attendanceRate: 100,
      completedTasksCount: 0,
      joinedDate: '2026-11-12',
    },
  ],
  tokens: {},
  projects: [
    {
      id: 'proj-1',
      title: 'Smart Campus IoT & Énergie ENSPD',
      shortDesc: 'Réseau de capteurs LoRaWAN pour la surveillance énergétique et environnementale des amphis.',
      fullDesc: 'Architecture IoT combinant microcontrôleurs ESP32, capteurs de consommation électrique et qualité de l’air, passerelle LoRaWAN et tableau de supervision pour les services techniques du campus.',
      pole: 'Systèmes Embarqués',
      status: 'En production',
      leadId: 'usr-4',
      leadName: 'Christian Kamdem',
      image: '/src/assets/images/project_iot_smart_campus_1794513911695.jpg',
      tags: ['ESP32', 'LoRaWAN', 'MQTT', 'React', 'TimescaleDB'],
      githubUrl: 'https://github.com/CLUB-GIT-ENSPD/smart-campus-iot',
      membersCount: 6,
      progress: 88,
      featured: true,
      tasksCount: 18,
      completedTasks: 16
    },
    {
      id: 'proj-2',
      title: 'PolyRoute Réseau Télécoms',
      shortDesc: 'Modélisation et planification des liaisons fibre optique et faisceaux hertziens.',
      fullDesc: 'Outil de simulation de couverture radio et de calcul de bilan de liaison développé par le pôle Réseaux & Télécoms pour estimer les pertes en espace libre et optimiser le placement des relais.',
      pole: 'Réseaux & Télécoms',
      status: 'En R&D',
      leadId: 'usr-3',
      leadName: 'Samuel Eboa',
      image: '/src/assets/images/project_ai_telecom_1794513912713.jpg',
      tags: ['Python', 'GIS', 'NetworkX', 'FastAPI'],
      githubUrl: 'https://github.com/CLUB-GIT-ENSPD/poly-route-telecom',
      membersCount: 5,
      progress: 65,
      featured: true,
      tasksCount: 14,
      completedTasks: 9
    },
    {
      id: 'proj-3',
      title: 'Portail Club GIT (PWA)',
      shortDesc: 'Application web et mobile de gestion des projets, tâches, présences QR et forum interne.',
      fullDesc: 'Application officielle du Club GIT ENSPD intégrant gestion agile des tâches, génération de QR codes de présence pour les séances de labo, suivi des primes et forum technique.',
      pole: 'Dev & Cloud',
      status: 'En production',
      leadId: 'usr-1',
      leadName: 'Kevin Ndongo',
      image: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      tags: ['React 19', 'TypeScript', 'Tailwind CSS', 'PWA', 'Express'],
      githubUrl: 'https://github.com/CLUB-GIT-ENSPD/CLUB-GIT',
      membersCount: 8,
      progress: 95,
      featured: true,
      tasksCount: 24,
      completedTasks: 23
    },
    {
      id: 'proj-4',
      title: 'CamHealth — Aide au Triage Médical',
      shortDesc: 'Modèle d’inférence locale pour l’assistance diagnostique sur matériel léger.',
      fullDesc: 'Pipeline de traitement d’images médicales conçu pour fonctionner hors ligne sur des serveurs légers en environnement contraint.',
      pole: 'IA & Data Science',
      status: 'Prototype',
      leadId: 'usr-2',
      leadName: 'Marcelle Fotso',
      image: '/src/assets/images/hackathon_git_challenge_1794513912534.jpg',
      tags: ['PyTorch', 'ONNX Runtime', 'OpenCV', 'Docker'],
      githubUrl: 'https://github.com/CLUB-GIT-ENSPD/camhealth-ai',
      membersCount: 7,
      progress: 72,
      featured: false,
      tasksCount: 16,
      completedTasks: 11
    },
    {
      id: 'proj-5',
      title: 'CyberShield — Sondes & Analyse Lab',
      shortDesc: 'Détection d’intrusions et analyse de trafic sur le réseau expérimental du labo.',
      fullDesc: 'Déploiement de sondes Suricata et de nœuds d’analyse isolés pour observer les flux suspects sur le sous-réseau du laboratoire informatique.',
      pole: 'Cybersécurité',
      status: 'En R&D',
      leadId: 'usr-6',
      leadName: 'Yannick Mbouma',
      image: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      tags: ['Suricata', 'ELK', 'Bash', 'Wireshark'],
      githubUrl: 'https://github.com/CLUB-GIT-ENSPD/cybershield-ids',
      membersCount: 4,
      progress: 54,
      featured: false,
      tasksCount: 12,
      completedTasks: 6
    }
  ],
  tasks: [
    {
      id: 'tsk-1',
      projectId: 'proj-1',
      projectTitle: 'Smart Campus IoT',
      title: 'Calibrer les sondes de courant CT non invasives',
      description: 'Tester l’échantillonnage ADC sur l’ESP32 en salle machine pour éviter la saturation du convertisseur.',
      assignedToId: 'usr-4',
      assignedToName: 'Christian Kamdem',
      status: 'done',
      priority: 'Haute',
      points: 40,
      dueDate: '2026-11-14',
      createdAt: '2026-11-05'
    },
    {
      id: 'tsk-2',
      projectId: 'proj-1',
      projectTitle: 'Smart Campus IoT',
      title: 'Configurer le broker MQTTS avec TLS mutuel',
      description: 'Sécuriser les échanges entre le broker Mosquitto et les capteurs ESP32 du campus.',
      assignedToId: 'usr-4',
      assignedToName: 'Christian Kamdem',
      status: 'in_progress',
      priority: 'Urgente',
      points: 50,
      dueDate: '2026-11-20',
      createdAt: '2026-11-08'
    },
    {
      id: 'tsk-3',
      projectId: 'proj-3',
      projectTitle: 'Portail Club GIT',
      title: 'Intégrer le mode hors-ligne et le manifest PWA',
      description: 'Permettre l’installation sur Android/iOS et le cache des données de séance.',
      assignedToId: 'usr-5',
      assignedToName: 'Amina Bello',
      status: 'review',
      priority: 'Haute',
      points: 35,
      dueDate: '2026-11-15',
      createdAt: '2026-11-07'
    },
    {
      id: 'tsk-4',
      projectId: 'proj-2',
      projectTitle: 'PolyRoute Réseau Télécoms',
      title: 'Calculer l’ellipsoïde de Fresnel sur Douala-Bassa',
      description: 'Implémenter le calcul d’obstacles topographiques à partir des données SRTM.',
      assignedToId: 'usr-3',
      assignedToName: 'Samuel Eboa',
      status: 'in_progress',
      priority: 'Moyenne',
      points: 45,
      dueDate: '2026-11-25',
      createdAt: '2026-11-10'
    },
    {
      id: 'tsk-5',
      projectId: 'proj-4',
      projectTitle: 'CamHealth',
      title: 'Quantifier le modèle PyTorch en INT8',
      description: 'Réduire la taille mémoire du modèle sous 85 Mo pour exécution CPU.',
      assignedToId: 'usr-2',
      assignedToName: 'Marcelle Fotso',
      status: 'todo',
      priority: 'Haute',
      points: 60,
      dueDate: '2026-11-30',
      createdAt: '2026-11-11'
    },
    {
      id: 'tsk-6',
      projectId: 'proj-5',
      projectTitle: 'CyberShield',
      title: 'Écrire les règles de détection ARP spoofing',
      description: 'Configurer les alertes sur le switch expérimental du laboratoire.',
      assignedToId: 'usr-6',
      assignedToName: 'Yannick Mbouma',
      status: 'todo',
      priority: 'Moyenne',
      points: 30,
      dueDate: '2026-12-02',
      createdAt: '2026-11-12'
    }
  ],
  sessions: [
    {
      id: 'ses-101',
      title: 'Séance hebdomadaire & revue de sprint',
      date: '2026-11-14',
      startTime: '10:00',
      endTime: '13:00',
      location: 'Labo Info 304 · ENSPD',
      qrCodeValue: 'CLUBGIT_ENSPD_SES101_ACTIVE_TOKEN',
      active: true,
      pointsAwarded: 20
    },
    {
      id: 'ses-100',
      title: 'Atelier Réseaux & Protocoles de routage',
      date: '2026-11-07',
      startTime: '14:00',
      endTime: '17:00',
      location: 'Amphi 250 · ENSPD',
      qrCodeValue: 'CLUBGIT_ENSPD_SES100_ARCHIVED',
      active: false,
      pointsAwarded: 25
    }
  ],
  attendances: [
    {
      id: 'att-1',
      sessionId: 'ses-101',
      sessionTitle: 'Séance hebdomadaire & revue de sprint',
      userId: 'usr-1',
      userName: 'Kevin Ndongo',
      userMatricule: '21P249',
      timestamp: '2026-11-14T09:55:00Z',
      status: 'Présent',
      pointsEarned: 20
    },
    {
      id: 'att-2',
      sessionId: 'ses-101',
      sessionTitle: 'Séance hebdomadaire & revue de sprint',
      userId: 'usr-2',
      userName: 'Marcelle Fotso',
      userMatricule: '22P118',
      timestamp: '2026-11-14T09:58:00Z',
      status: 'Présent',
      pointsEarned: 20
    },
    {
      id: 'att-3',
      sessionId: 'ses-101',
      sessionTitle: 'Séance hebdomadaire & revue de sprint',
      userId: 'usr-4',
      userName: 'Christian Kamdem',
      userMatricule: '23P314',
      timestamp: '2026-11-14T10:14:00Z',
      status: 'En retard',
      pointsEarned: 10
    }
  ],
  infractions: [
    {
      id: 'inf-1',
      userId: 'usr-4',
      userName: 'Christian Kamdem',
      userMatricule: '23P314',
      reason: 'Retard de 15 min à la séance plénière sans justification préalable.',
      penaltyPoints: -10,
      date: '2026-11-14',
      censeurName: 'Samuel Eboa',
      resolved: false
    },
    {
      id: 'inf-2',
      userId: 'usr-5',
      userName: 'Amina Bello',
      userMatricule: '24P095',
      reason: 'Remise tardive d’un livrable de sprint.',
      penaltyPoints: -15,
      date: '2026-10-28',
      censeurName: 'Samuel Eboa',
      resolved: true
    }
  ],
  forumPosts: [
    {
      id: 'post-1',
      authorId: 'usr-2',
      authorName: 'Marcelle Fotso',
      authorAvatar: '',
      authorRole: 'chef_projet',
      title: 'Optimisation de l’inférence ONNX sur Raspberry Pi 4',
      content: 'Dans le cadre de CamHealth, nous avons un goulot d’étranglement sur la convolution 2D sur Cortex-A72. Des retours sur la quantification INT8 ou la configuration des threads ?',
      codeSnippet: `import onnxruntime as ort\n\nso = ort.SessionOptions()\nso.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL\nso.intra_op_num_threads = 4\n\nsession = ort.InferenceSession("model_camhealth.onnx", so, providers=['CPUExecutionProvider'])`,
      tags: ['IA & Data', 'ONNX', 'Embedded'],
      upvotes: 18,
      repliesCount: 1,
      createdAt: '2026-11-10T14:20:00Z',
      replies: [
        {
          id: 'rep-1',
          authorId: 'usr-1',
          authorName: 'Kevin Ndongo',
          authorAvatar: '',
          authorRole: 'admin',
          content: 'Sur Pi 4, la quantification dynamique INT8 via onnxruntime.quantization a réduit la latence d’environ 2.8x lors des tests au labo.',
          upvotes: 9,
          createdAt: '2026-11-10T16:05:00Z',
          isAcceptedSolution: true
        }
      ]
    },
    {
      id: 'post-2',
      authorId: 'usr-4',
      authorName: 'Christian Kamdem',
      authorAvatar: '',
      authorRole: 'membre',
      title: 'Bandes LoRa autorisées au Cameroun : 868 MHz vs 433 MHz',
      content: 'Pour le projet Smart Campus, devons-nous rester sur la bande EU868 ou basculer sur 433 MHz selon les directives de l’ART ?',
      tags: ['Télécoms', 'IoT', 'LoRa'],
      upvotes: 12,
      repliesCount: 1,
      createdAt: '2026-11-11T09:15:00Z',
      replies: [
        {
          id: 'rep-2',
          authorId: 'usr-3',
          authorName: 'Samuel Eboa',
          authorAvatar: '',
          authorRole: 'censeur',
          content: 'La bande 868.1–868.5 MHz avec ERP <= 25 mW et duty cycle 1% est utilisée sans interférence sur le campus.',
          upvotes: 7,
          createdAt: '2026-11-11T11:40:00Z',
          isAcceptedSolution: true
        }
      ]
    }
  ],
  events: [
    {
      id: 'evt-1',
      title: 'Hackathon GIT 48H — Solutions pour la Cité',
      type: 'Hackathon',
      date: '27 – 29 Novembre 2026',
      time: '48h',
      location: 'Lab Info & Amphi 500 · ENSPD',
      description: 'Édition annuelle réunissant les équipes de l’ENSPD pour concevoir et prototyper des solutions logicielles ou matérielles en 48 heures.',
      speaker: 'Comité Technique Club GIT',
      registeredCount: 68,
      capacity: 100,
      bannerImage: '/src/assets/images/hackathon_git_challenge_1794513912534.jpg',
      isUpcoming: true
    },
    {
      id: 'evt-2',
      title: 'Atelier Pratique : Conteneurs & Déploiement k3s',
      type: 'Atelier',
      date: 'Samedi 21 Novembre 2026',
      time: '09h00 – 13h00',
      location: 'Salle Machine 2 · Campus Bassa',
      description: 'Mise en place d’un cluster léger k3s, configuration de reverse proxy et supervision des services.',
      speaker: 'Kevin Ndongo (GIT 5)',
      registeredCount: 38,
      capacity: 45,
      bannerImage: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      isUpcoming: true
    }
  ],
  eventRegistrations: {},
  candidatures: [],
  setupInvites: [],
  notifications: [],
  notificationPreferences: {},
  pushSubscriptions: [],
};

const EMPTY_DB: DbState = {
  users: [],
  tokens: {},
  projects: [],
  tasks: [],
  sessions: [],
  attendances: [],
  infractions: [],
  forumPosts: [],
  events: [],
  eventRegistrations: {},
  candidatures: [],
  setupInvites: [],
  notifications: [],
  notificationPreferences: {},
  pushSubscriptions: [],
};

const DB_SCHEMA_SQL = `
create table if not exists club_git_app_state (
  id smallint primary key check (id = 1),
  revision bigint not null default 0,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists audition_submissions (
  id uuid primary key,
  submitted_at timestamptz not null,
  full_name text not null default '',
  email text not null default '',
  whatsapp text not null default '',
  github_url text not null default '',
  level smallint check (level between 1 and 4),
  track text check (track in ('informatique', 'telecoms')),
  tally_submitted boolean not null default false,
  answers jsonb not null default '[]'::jsonb
);

create index if not exists audition_submissions_submitted_at_idx
  on audition_submissions (submitted_at desc);

create table if not exists club_git_elections (
  id uuid primary key,
  title text not null,
  description text not null default '',
  options jsonb not null,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null check (status in ('open', 'closed')),
  public_key jsonb not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  check (closes_at > opens_at)
);

create table if not exists club_git_election_signing_keys (
  election_id uuid primary key references club_git_elections(id) on delete cascade,
  private_key jsonb not null
);

create table if not exists club_git_election_issuances (
  election_id uuid not null references club_git_elections(id) on delete cascade,
  user_id text not null,
  blinded_message_hash text not null,
  issued_at timestamptz not null default now(),
  primary key (election_id, user_id)
);

create index if not exists club_git_election_issuances_user_idx
  on club_git_election_issuances (user_id, election_id);

create table if not exists club_git_anonymous_ballots (
  election_id uuid not null references club_git_elections(id) on delete cascade,
  credential_hash text not null,
  choice_index smallint not null check (choice_index >= 0),
  primary key (election_id, credential_hash)
);
`;

function getDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  ).trim();
}

interface DbRequestContext {
  state: DbState;
  revision: number;
}

let pool: Pool | null = null;
let sharedDb: DbState = structuredClone(EMPTY_DB);
let sharedDbRevision = 0;
const dbRequestContext = new AsyncLocalStorage<DbRequestContext>();
const db = new Proxy({} as DbState, {
  get(_target, property) {
    return Reflect.get(dbRequestContext.getStore()?.state ?? sharedDb, property);
  },
  set(_target, property, value) {
    return Reflect.set(dbRequestContext.getStore()?.state ?? sharedDb, property, value);
  },
});

function getCurrentDb(): DbState {
  return dbRequestContext.getStore()?.state ?? sharedDb;
}

function setCurrentDb(state: DbState): void {
  const context = dbRequestContext.getStore();
  if (context) {
    context.state = state;
  } else {
    sharedDb = state;
  }
}

function getCurrentRevision(): number {
  return dbRequestContext.getStore()?.revision ?? sharedDbRevision;
}

function setCurrentRevision(revision: number): void {
  const context = dbRequestContext.getStore();
  if (context) {
    context.revision = revision;
  } else {
    sharedDbRevision = revision;
  }
}

const DEMO_PROJECT_IDS = new Set(['proj-1', 'proj-2', 'proj-3', 'proj-4', 'proj-5']);
const DEMO_TASK_IDS = new Set(['tsk-1', 'tsk-2', 'tsk-3', 'tsk-4', 'tsk-5', 'tsk-6']);
const DEMO_EVENT_IDS = new Set(['evt-1', 'evt-2']);
const BUILT_IN_USER_IDS = new Set(SEED_DATA.users.map(user => user.id));

function normalizeDbState(state: Partial<DbState>): DbState {
  const normalized: DbState = {
    ...structuredClone(EMPTY_DB),
    ...state,
    setupInvites: Array.isArray(state.setupInvites) ? state.setupInvites : [],
    notifications: Array.isArray(state.notifications) ? state.notifications : [],
    notificationPreferences: state.notificationPreferences || {},
    pushSubscriptions: Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [],
  };
  normalized.users = normalized.users.filter(user => !BUILT_IN_USER_IDS.has(user.id));
  normalized.projects = normalized.projects.filter(project => !DEMO_PROJECT_IDS.has(project.id));
  normalized.tasks = normalized.tasks
    .filter(task => !DEMO_TASK_IDS.has(task.id) && !DEMO_PROJECT_IDS.has(task.projectId))
    .map(task => ({
      ...task,
      pointsGranted: task.status === 'done' || task.pointsGranted === true,
    }));
  normalized.events = normalized.events.filter(event => !DEMO_EVENT_IDS.has(event.id));
  normalized.candidatures = normalized.candidatures.filter(
    candidature => !DEMO_PROJECT_IDS.has(candidature.projectId)
  );
  normalized.eventRegistrations = Object.fromEntries(
    Object.entries(normalized.eventRegistrations).filter(([eventId]) =>
      normalized.events.some(event => event.id === eventId)
    )
  );
  return normalized;
}

function loadLocalDb(): DbState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let state: DbState;
  if (!fs.existsSync(DB_FILE)) {
    state = structuredClone(SEED_DATA);
    state.users = [];
    state.projects = [];
    state.tasks = [];
    state.events = [];
    state.eventRegistrations = {};
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2));
  } else {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    state = normalizeDbState(JSON.parse(raw) as Partial<DbState>);
  }

  state.users = state.users.filter(user => !BUILT_IN_USER_IDS.has(user.id));
  return state;
}

async function provisionInitialAdmin(state: DbState): Promise<boolean> {
  if (state.users.some(user => user.role === 'admin' && user.status === 'actif')) return false;

  const email = normalizeEmail(process.env.ADMIN_EMAIL || '');
  const password = process.env.ADMIN_PASSWORD || '';
  const problems: string[] = [];
  if (!email.includes('@') || /\s/.test(email) || email.length > 180) {
    problems.push('ADMIN_EMAIL is missing or invalid');
  }
  if (password.length < 16) {
    problems.push('ADMIN_PASSWORD is missing or shorter than 16 characters');
  } else if (password.length > 256) {
    problems.push('ADMIN_PASSWORD is longer than 256 characters');
  }
  if (problems.length > 0) {
    const environment = process.env.VERCEL_ENV || 'unknown';
    throw new Error(
      `Admin bootstrap configuration invalid: ${problems.join('; ')}. Vercel environment: ${environment}. Values are not logged.`
    );
  }
  const existingAdmin = state.users.find(
    user => user.role === 'admin' && normalizeEmail(user.email) === email
  );
  if (existingAdmin) {
    existingAdmin.passwordHash = await hashPassword(password);
    existingAdmin.status = 'actif';
    return true;
  }
  if (state.users.some(user => normalizeEmail(user.email) === email)) {
    throw new Error('ADMIN_EMAIL belongs to a non-admin account; choose a different bootstrap email.');
  }

  const name = (process.env.ADMIN_NAME || 'Club GIT Administrator').trim().slice(0, 120);
  state.users.push({
    id: crypto.randomUUID(),
    name,
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
    status: 'actif',
    pole: 'Dev & Cloud',
    matricule: (process.env.ADMIN_MATRICULE || 'ADMIN').trim().toUpperCase(),
    level: 'GIT 5',
    points: 0,
    rankTitle: getRankTitle(0),
    attendanceRate: 100,
    completedTasksCount: 0,
    joinedDate: new Date().toISOString().slice(0, 10),
  });
  return true;
}

async function initializeDb(): Promise<void> {
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
      throw new Error('DATABASE_URL is required on Vercel or in production; refusing to start with temporary local storage.');
    }
    setCurrentDb(loadLocalDb());
    if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) {
      await provisionInitialAdmin(db);
      await saveDb();
    }
    return;
  }

  const isLocal = /(^|@)(localhost|127\.0\.0\.1|::1)(:|\/|$)/.test(connectionString);
  pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
  await pool.query(DB_SCHEMA_SQL);

  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(711223, 54001)');
    const existing = await client.query<{ revision: string; state: Partial<DbState> }>(
      'select revision, state from club_git_app_state where id = 1'
    );

    if (existing.rows[0]) {
      setCurrentRevision(Number(existing.rows[0].revision));
      setCurrentDb(normalizeDbState(existing.rows[0].state));
      if (await provisionInitialAdmin(db)) {
        const updated = await client.query<{ revision: string }>(
          `update club_git_app_state
              set state = $1::jsonb, revision = revision + 1, updated_at = now()
            where id = 1 and revision = $2
            returning revision`,
          [JSON.stringify(getCurrentDb()), getCurrentRevision()]
        );
        if (!updated.rows[0]) {
          throw new Error('PostgreSQL app state changed during administrator recovery.');
        }
        setCurrentRevision(Number(updated.rows[0].revision));
      }
    } else {
      setCurrentDb(structuredClone(EMPTY_DB));
      await provisionInitialAdmin(db);
      const inserted = await client.query<{ revision: string }>(
        `insert into club_git_app_state (id, revision, state)
         values (1, 0, $1::jsonb)
         returning revision`,
        [JSON.stringify(getCurrentDb())]
      );
      setCurrentRevision(Number(inserted.rows[0].revision));
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

let saveQueue: Promise<void> = Promise.resolve();

function saveDb(): Promise<void> {
  const currentState = getCurrentDb();
  const snapshot = JSON.stringify(currentState);
  if (!pool) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(currentState, null, 2));
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  const context = dbRequestContext.getStore();
  const write = async () => {
    const result = await pool!.query<{ revision: string }>(
      `update club_git_app_state
          set state = $1::jsonb, revision = revision + 1, updated_at = now()
        where id = 1 and revision = $2
        returning revision`,
      [snapshot, context?.revision ?? sharedDbRevision]
    );
    if (!result.rows[0]) {
      throw Object.assign(
        new Error('Les données ont changé simultanément. Veuillez réessayer votre action.'),
        { status: 409 }
      );
    }
    setCurrentRevision(Number(result.rows[0].revision));
  };

  if (context) {
    return write();
  }

  const queuedWrite = saveQueue.then(write);
  saveQueue = queuedWrite.catch(() => undefined);
  return queuedWrite;
}

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  projectEnabled: true,
  eventEnabled: true,
  projectTitleTemplate: 'Nouveau projet proposé',
  projectMessageTemplate: 'Le projet « {title} » vient d’être proposé.',
  eventTitleTemplate: 'Nouvel événement',
  eventMessageTemplate: 'L’événement « {title} » est prévu le {date}.',
};

function getNotificationPreferences(userId: string): NotificationPreferences {
  const saved = db.notificationPreferences[userId] || {};
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    projectEnabled: typeof saved.projectEnabled === 'boolean'
      ? saved.projectEnabled
      : DEFAULT_NOTIFICATION_PREFERENCES.projectEnabled,
    eventEnabled: typeof saved.eventEnabled === 'boolean'
      ? saved.eventEnabled
      : DEFAULT_NOTIFICATION_PREFERENCES.eventEnabled,
    projectTitleTemplate: typeof saved.projectTitleTemplate === 'string'
      ? saved.projectTitleTemplate
      : DEFAULT_NOTIFICATION_PREFERENCES.projectTitleTemplate,
    projectMessageTemplate: typeof saved.projectMessageTemplate === 'string'
      ? saved.projectMessageTemplate
      : DEFAULT_NOTIFICATION_PREFERENCES.projectMessageTemplate,
    eventTitleTemplate: typeof saved.eventTitleTemplate === 'string'
      ? saved.eventTitleTemplate
      : DEFAULT_NOTIFICATION_PREFERENCES.eventTitleTemplate,
    eventMessageTemplate: typeof saved.eventMessageTemplate === 'string'
      ? saved.eventMessageTemplate
      : DEFAULT_NOTIFICATION_PREFERENCES.eventMessageTemplate,
  };
}

interface PushDelivery {
  subscription: DbPushSubscription;
  payload: { title: string; body: string; url: string };
}

function createNotificationsForActiveUsers(
  kind: NotificationKind,
  sourceTitle: string,
  sourceDate: string,
  actorId: string
): PushDelivery[] {
  const isProject = kind === 'new_project';
  const deliveries: PushDelivery[] = [];
  const createdAt = new Date().toISOString();

  for (const user of db.users) {
    if (user.status !== 'actif' || user.id === actorId) continue;

    const preferences = getNotificationPreferences(user.id);
    if (isProject ? !preferences.projectEnabled : !preferences.eventEnabled) continue;

    const title = renderNotificationTemplate(
      isProject ? preferences.projectTitleTemplate : preferences.eventTitleTemplate,
      sourceTitle,
      sourceDate
    );
    const message = renderNotificationTemplate(
      isProject ? preferences.projectMessageTemplate : preferences.eventMessageTemplate,
      sourceTitle,
      sourceDate
    );
    const notification: DbNotification = {
      id: crypto.randomUUID(),
      userId: user.id,
      kind,
      title,
      message,
      url: '/notifications',
      createdAt,
    };
    db.notifications.unshift(notification);
    const retainedIds = new Set(
      db.notifications
        .filter(item => item.userId === user.id)
        .slice(0, 200)
        .map(item => item.id)
    );
    db.notifications = db.notifications.filter(
      item => item.userId !== user.id || retainedIds.has(item.id)
    );

    for (const subscription of db.pushSubscriptions) {
      if (subscription.userId === user.id) {
        deliveries.push({
          subscription,
          payload: { title, body: message, url: notification.url },
        });
      }
    }
  }

  return deliveries;
}

function getVapidConfiguration(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
      return false;
    }

    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    return [
      'fcm.googleapis.com',
      'fcmregistrations.googleapis.com',
      'web.push.apple.com',
      'push.services.mozilla.com',
      'notify.windows.com',
    ].includes(hostname) ||
      hostname.endsWith('.push.services.mozilla.com') ||
      hostname.endsWith('.notify.windows.com');
  } catch {
    return false;
  }
}

async function deliverPushNotifications(deliveries: PushDelivery[]): Promise<void> {
  if (deliveries.length === 0) return;

  const config = getVapidConfiguration();
  if (!config) {
    console.error('Web Push non envoyé : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY et VAPID_SUBJECT doivent être configurés.');
    return;
  }

  try {
    setVapidDetails(config.subject, config.publicKey, config.privateKey);
  } catch (error) {
    console.error('Configuration VAPID invalide :', error);
    return;
  }
  const results = await Promise.allSettled(deliveries.map(async ({ subscription, payload }) =>
    sendNotification(subscription, JSON.stringify(payload))
  ));
  const expiredEndpoints = new Set<string>();

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const error = result.reason as { statusCode?: number; message?: string };
      if (error.statusCode === 404 || error.statusCode === 410) {
        expiredEndpoints.add(deliveries[index].subscription.endpoint);
      } else {
        console.error('Échec de livraison Web Push:', error.message || result.reason);
      }
    }
  });

  if (expiredEndpoints.size > 0) {
    db.pushSubscriptions = db.pushSubscriptions.filter(
      subscription => !expiredEndpoints.has(subscription.endpoint)
    );
    try {
      await saveDb();
    } catch (error) {
      console.error('Impossible de supprimer les abonnements Web Push expirés:', error);
    }
  }
}

function getPool(): Pool {
  if (!pool) {
    throw Object.assign(
      new Error('PostgreSQL is not configured. Set DATABASE_URL to enable this feature.'),
      { status: 503 }
    );
  }
  return pool;
}

async function loadRequestDbContext(): Promise<DbRequestContext> {
  const { rows } = await getPool().query<{ revision: string; state: Partial<DbState> }>(
    'select revision, state from club_git_app_state where id = 1'
  );
  const row = rows[0];
  if (!row) {
    throw Object.assign(new Error('PostgreSQL app state has not been initialized.'), { status: 503 });
  }
  return {
    state: normalizeDbState(row.state),
    revision: Number(row.revision),
  };
}

function attachRequestDbContext(_req: Request, _res: Response, next: NextFunction): void {
  void loadRequestDbContext()
    .then(context => dbRequestContext.run(context, next))
    .catch(next);
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

function createSetupInvite(user: DbUser, createdBy: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.setupInvites = db.setupInvites.filter(
    invite => invite.userId !== user.id && Date.parse(invite.expiresAt) > now
  );
  db.setupInvites.push({
    userId: user.id,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(now + 48 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
    createdBy,
  });
  return `/setup-account?token=${encodeURIComponent(token)}`;
}

interface AuditionSubmissionRow {
  id: string;
  submitted_at: Date | string;
  full_name: string;
  email: string;
  whatsapp: string;
  github_url: string;
  level: number | null;
  track: 'informatique' | 'telecoms' | null;
  answers: unknown;
}

interface AdminApplication {
  id: string;
  submittedAt: string;
  fullName: string;
  email: string;
  whatsapp: string;
  githubUrl: string;
  level: number | null;
  track: 'informatique' | 'telecoms' | null;
  answers: unknown;
  existingUser: { id: string; name: string } | null;
}

async function listUnlinkedApplications(): Promise<AdminApplication[]> {
  const { rows } = await getPool().query<AuditionSubmissionRow>(
    `select id, submitted_at, full_name, email, whatsapp, github_url, level, track, answers
       from audition_submissions
      order by submitted_at desc`
  );
  const linkedIds = new Set(
    db.users.flatMap(user => user.sourceSubmissionId ? [user.sourceSubmissionId] : [])
  );

  return rows
    .filter(row => !linkedIds.has(row.id))
    .map(row => {
      const existingUser = db.users.find(
        user => normalizeEmail(user.email) === normalizeEmail(row.email)
      );
      return {
        id: row.id,
        submittedAt: new Date(row.submitted_at).toISOString(),
        fullName: row.full_name,
        email: row.email,
        whatsapp: row.whatsapp,
        githubUrl: row.github_url,
        level: row.level,
        track: row.track,
        answers: row.answers,
        existingUser: existingUser ? { id: existingUser.id, name: existingUser.name } : null,
      };
    });
}

function createMemberAccount(input: {
  name: string;
  email: string;
  telephone?: string;
  matricule: string;
  level: string;
  pole: string;
  filiere: string;
  role?: Role;
  permissions?: Permission[];
  sourceSubmissionId?: string;
}, createdBy: string): { user: DbUser; setupUrl: string } {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  const matricule = input.matricule.trim().toUpperCase();
  const role = input.role || 'membre';
  const validRoles: Role[] = ['membre', 'chef_projet', 'censeur', 'admin'];
  if (
    !name ||
    name.length > 120 ||
    !email.includes('@') ||
    /\s/.test(email) ||
    email.length > 180 ||
    !matricule ||
    matricule.length > 40 ||
    !LEVELS.some(level => level === input.level.trim()) ||
    !input.filiere.trim() ||
    !FILIERE_OPTIONS.includes(input.filiere.trim()) ||
    !validRoles.includes(role) ||
    (input.permissions !== undefined &&
      (!Array.isArray(input.permissions) || input.permissions.some(permission => !isPermission(permission)))) ||
    !isValidPole(input.pole)
  ) {
    throw Object.assign(new Error('Informations de membre invalides.'), { status: 400 });
  }
  if (db.users.some(user => normalizeEmail(user.email) === email)) {
    throw Object.assign(new Error('Un compte existe déjà avec cette adresse email.'), { status: 409 });
  }
  if (db.users.some(user => user.matricule.trim().toUpperCase() === matricule)) {
    throw Object.assign(new Error('Ce matricule est déjà attribué à un compte.'), { status: 409 });
  }
  if (
    input.sourceSubmissionId &&
    db.users.some(user => user.sourceSubmissionId === input.sourceSubmissionId)
  ) {
    throw Object.assign(new Error('Cette candidature est déjà liée à un compte.'), { status: 409 });
  }

  const user: DbUser = {
    id: crypto.randomUUID(),
    name,
    email,
    passwordHash: '',
    telephone: input.telephone?.trim().slice(0, 40) || '',
    role,
    ...(role !== 'admin'
      ? { permissions: [...new Set(input.permissions ?? ROLE_DEFAULT_PERMISSIONS[role])] }
      : {}),
    status: 'en_attente',
    pole: input.pole,
    filiere: input.filiere.trim(),
    matricule,
    level: input.level.trim(),
    points: 0,
    rankTitle: getRankTitle(0),
    attendanceRate: 100,
    completedTasksCount: 0,
    joinedDate: new Date().toISOString().slice(0, 10),
    ...(input.sourceSubmissionId ? { sourceSubmissionId: input.sourceSubmissionId } : {}),
  };

  db.users.push(user);
  return { user, setupUrl: createSetupInvite(user, createdBy) };
}

function isValidPole(value: unknown): value is string {
  return POLES.some(pole => pole === value);
}

function activeAdminCount(): number {
  return db.users.filter(user => user.role === 'admin' && user.status === 'actif').length;
}

function getElectionStatus(
  election: Pick<ElectionRow, 'opens_at' | 'closes_at' | 'status'>,
  now = Date.now()
): 'upcoming' | 'open' | 'closed' {
  if (election.status === 'closed' || new Date(election.closes_at).getTime() <= now) return 'closed';
  if (new Date(election.opens_at).getTime() > now) return 'upcoming';
  return 'open';
}

function sanitizeUser(u: DbUser, includeFiliere = true, includePermissions = true) {
  const { passwordHash, sourceSubmissionId, permissions: _permissions, ...rest } = u;
  const filiere = includeFiliere
    ? u.filiere?.trim() ||
      (/^télécoms?\b/i.test(u.level) ? 'Télécoms' : /^git\b/i.test(u.level) ? 'Informatique' : undefined)
    : undefined;
  return {
    ...rest,
    filiere,
    ...(includePermissions ? { permissions: getEffectivePermissions(u) } : {}),
    avatar: '',
  };
}

interface AuthRequest extends Request {
  user?: DbUser;
  token?: string;
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token || !db.tokens[token]) {
    res.status(401).json({ message: 'Authentification requise.' });
    return;
  }
  const userId = db.tokens[token];
  const user = db.users.find(u => u.id === userId);
  if (!user) {
    res.status(401).json({ message: 'Session expirée.' });
    return;
  }
  if (user.status !== 'actif') {
    res.status(403).json({ message: 'Compte non actif ou en attente de validation.' });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

function requireRoles(...roles: Role[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ message: 'Accès refusé pour votre rôle.' });
      return;
    }

    next();
  };
}

function requirePermission(...permissions: Permission[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (
      !req.user ||
      !permissions.some(permission => getEffectivePermissions(req.user!).includes(permission))
    ) {
      res.status(403).json({ message: 'Vous ne disposez pas des autorisations nécessaires.' });
      return;
    }
    next();
  };
}

let apiAppPromise: Promise<express.Express> | null = null;

export function getApiApp(): Promise<express.Express> {
  if (!apiAppPromise) {
    apiAppPromise = createApiApp();
  }
  return apiAppPromise;
}

async function createApiApp(): Promise<express.Express> {
  await initializeDb();
  const app = express();
  app.use(express.json());
  if (process.env.VERCEL === '1') {
    app.use((req, res, next) => {
      if (req.method === 'POST' && /^\/api\/votes\/[0-9a-f-]+\/ballots$/i.test(req.path)) {
        next();
        return;
      }
      attachRequestDbContext(req, res, next);
    });
  }

  // =========================================================================
  // 1. ROUTES PUBLIQUES (Consultant / Visiteur - Sans Authentification)
  // =========================================================================
  app.get('/api/public/projects', (_req, res) => {
    res.json({ data: db.projects });
  });

  app.get('/api/public/top-members', (_req, res) => {
    const activeMembers = db.users
      .filter(u => u.status === 'actif' && u.points > 0)
      .sort((a, b) => b.points - a.points)
      .slice(0, 10)
      .map(u => ({
        id: u.id,
        name: u.name,
        pole: u.pole,
        level: u.level,
        points: u.points,
        rankTitle: u.rankTitle,
        attendanceRate: u.attendanceRate,
        completedTasksCount: u.completedTasksCount,
      }));
    res.json({ data: activeMembers });
  });

  app.get('/api/public/events', (_req, res) => {
    res.json({ data: db.events });
  });

  // =========================================================================
  // 2. ROUTES D'AUTHENTIFICATION (Login, Register, Logout, Me)
  // =========================================================================
  app.post('/api/login', asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ message: 'Email et mot de passe requis.' });
      return;
    }
    const user = db.users.find(u => normalizeEmail(u.email) === normalizeEmail(String(email)));
    if (!user || typeof password !== 'string' || !await verifyPassword(user.passwordHash, password)) {
      res.status(401).json({ message: 'Identifiants incorrects.' });
      return;
    }
    if (!user.passwordHash.startsWith('$scrypt$')) {
      user.passwordHash = await hashPassword(password);
      await saveDb();
    }
    if (user.status === 'en_attente') {
      res.status(403).json({ message: 'Votre compte est en attente de validation par un administrateur.' });
      return;
    }
    if (user.status === 'suspendu' || user.status === 'renvoye') {
      res.status(403).json({ message: 'Votre compte a été suspendu ou désactivé.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('hex');
    db.tokens[token] = user.id;
    await saveDb();
    res.json({ user: sanitizeUser(user), token });
  }));

  app.post('/api/register', (req, res) => {
    res.status(403).json({
      message: 'Les comptes membres sont créés par un administrateur après validation de la candidature.',
    });
  });

  app.post('/api/setup-account', asyncRoute(async (req, res) => {
    const { token, password } = req.body || {};
    if (
      typeof token !== 'string' ||
      typeof password !== 'string' ||
      password.length < 12 ||
      password.length > 256
    ) {
      res.status(400).json({ message: 'Lien invalide ou mot de passe trop court (12 caractères minimum).' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const inviteIndex = db.setupInvites.findIndex(invite =>
      /^[0-9a-f]{64}$/i.test(invite.tokenHash) &&
      crypto.timingSafeEqual(Buffer.from(invite.tokenHash, 'hex'), Buffer.from(tokenHash, 'hex'))
    );
    const invite = inviteIndex >= 0 ? db.setupInvites[inviteIndex] : null;
    const user = invite ? db.users.find(candidate => candidate.id === invite.userId) : null;
    if (!invite || Date.parse(invite.expiresAt) <= Date.now() || !user || user.passwordHash) {
      res.status(400).json({ message: 'Ce lien est invalide, expiré ou déjà utilisé. Contactez l’administration.' });
      return;
    }

    user.passwordHash = await hashPassword(password);
    user.status = 'actif';
    user.points = Math.max(user.points, 50);
    user.rankTitle = getRankTitle(user.points);
    db.setupInvites.splice(inviteIndex, 1);
    await saveDb();
    res.json({ message: 'Votre mot de passe est configuré. Vous pouvez vous connecter.' });
  }));

  app.post('/api/logout', asyncRoute(async (req: AuthRequest, res) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (token && db.tokens[token]) {
      delete db.tokens[token];
      await saveDb();
    }
    res.json({ message: 'Déconnecté.' });
  }));

  app.get('/api/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  app.get('/api/votes', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { rows } = await getPool().query<ElectionRow>(
      `select id, title, description, options, opens_at, closes_at, status, public_key, created_at
         from club_git_elections
        order by created_at desc`
    );
    const issuedResult = await getPool().query<{ election_id: string }>(
      'select election_id from club_git_election_issuances where user_id = $1',
      [req.user!.id]
    );
    const issuedElectionIds = new Set(issuedResult.rows.map(row => row.election_id));
    const closedIds = rows
      .filter(election => getElectionStatus(election) === 'closed')
      .map(election => election.id);
    const ballotCounts = closedIds.length
      ? await getPool().query<{ election_id: string; choice_index: number; votes: number }>(
          `select election_id, choice_index, count(*)::int as votes
             from club_git_anonymous_ballots
            where election_id = any($1::uuid[])
            group by election_id, choice_index`,
          [closedIds]
        )
      : { rows: [] };
    const countsByElection = new Map<string, number[]>();
    for (const count of ballotCounts.rows) {
      const counts = countsByElection.get(count.election_id) || [];
      counts[count.choice_index] = count.votes;
      countsByElection.set(count.election_id, counts);
    }

    res.json({
      data: rows.map(election => {
        const status = getElectionStatus(election);
        const counts = countsByElection.get(election.id) || [];
        const results = status === 'closed'
          ? election.options.map((label, index) => ({ label, votes: counts[index] || 0 }))
          : undefined;
        return {
          id: election.id,
          title: election.title,
          description: election.description,
          options: election.options,
          opensAt: election.opens_at,
          closesAt: election.closes_at,
          status,
          publicKey: election.public_key,
          credentialIssued: issuedElectionIds.has(election.id),
          ...(results ? {
            results,
            totalVotes: results.reduce((total, result) => total + result.votes, 0),
          } : {}),
        };
      }),
    });
  }));

  app.post(
    '/api/admin/votes',
    requireAuth,
    requirePermission('manage_elections'),
    asyncRoute(async (req: AuthRequest, res) => {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const options = Array.isArray(req.body?.options)
        ? req.body.options.map((option: unknown) => typeof option === 'string' ? option.trim() : '')
        : [];
      const opensAt = typeof req.body?.opensAt === 'string' ? new Date(req.body.opensAt) : null;
      const closesAt = typeof req.body?.closesAt === 'string' ? new Date(req.body.closesAt) : null;
      if (
        title.length < 4 ||
        title.length > 180 ||
        description.length > 1200 ||
        options.length < 2 ||
        options.length > 12 ||
        options.some((option: string) => option.length < 1 || option.length > 120) ||
        new Set(options.map((option: string) => option.toLocaleLowerCase('fr-FR'))).size !== options.length ||
        !opensAt ||
        !closesAt ||
        Number.isNaN(opensAt.getTime()) ||
        Number.isNaN(closesAt.getTime()) ||
        closesAt <= opensAt ||
        closesAt.getTime() <= Date.now()
      ) {
        res.status(400).json({ message: 'Vérifiez la question, les choix et les dates du scrutin.' });
        return;
      }

      const id = crypto.randomUUID();
      const keys = await createBlindVoteKeyPair();
      const encryptedPrivateKey = encryptElectionKey(keys.privateKey);
      const client = await getPool().connect();
      try {
        await client.query('begin');
        await client.query(
          `insert into club_git_elections
             (id, title, description, options, opens_at, closes_at, status, public_key, created_by)
           values ($1, $2, $3, $4::jsonb, $5, $6, 'open', $7::jsonb, $8)`,
          [
            id,
            title,
            description,
            JSON.stringify(options),
            opensAt.toISOString(),
            closesAt.toISOString(),
            JSON.stringify(keys.publicKey),
            req.user!.id,
          ]
        );
        await client.query(
          'insert into club_git_election_signing_keys (election_id, private_key) values ($1, $2::jsonb)',
          [id, JSON.stringify(encryptedPrivateKey)]
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }

      res.status(201).json({ message: 'Scrutin créé.' });
    })
  );

  app.post(
    '/api/admin/votes/:id/close',
    requireAuth,
    requirePermission('manage_elections'),
    asyncRoute(async (req, res) => {
      if (!UUID_PATTERN.test(req.params.id)) {
        res.status(400).json({ message: 'Identifiant de scrutin invalide.' });
        return;
      }
      const result = await getPool().query(
        `update club_git_elections
            set status = 'closed'
          where id = $1
          returning id`,
        [req.params.id]
      );
      if (!result.rows[0]) {
        res.status(404).json({ message: 'Scrutin introuvable.' });
        return;
      }
      res.json({ message: 'Scrutin clôturé.' });
    })
  );

  app.post(
    '/api/votes/:id/credentials/blind-sign',
    requireAuth,
    asyncRoute(async (req: AuthRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!UUID_PATTERN.test(req.params.id) || typeof req.body?.blindedMessage !== 'string') {
        res.status(400).json({ message: 'Demande de vote invalide.' });
        return;
      }
      let blindedMessage: Uint8Array;
      try {
        blindedMessage = decodeBase64Url(req.body.blindedMessage);
      } catch {
        res.status(400).json({ message: 'Demande de vote invalide.' });
        return;
      }
      if (blindedMessage.length !== 256) {
        res.status(400).json({ message: 'Demande de vote invalide.' });
        return;
      }

      const blindedMessageHash = crypto.createHash('sha256').update(blindedMessage).digest('hex');
      const client = await getPool().connect();
      try {
        await client.query('begin');
        const electionResult = await client.query<ElectionRow>(
          `select id, title, description, options, opens_at, closes_at, status, public_key, created_at
             from club_git_elections
            where id = $1
            for share`,
          [req.params.id]
        );
        const election = electionResult.rows[0];
        if (!election) {
          throw Object.assign(new Error('Scrutin introuvable.'), { status: 404 });
        }
        if (getElectionStatus(election) !== 'open') {
          throw Object.assign(new Error('Ce scrutin n’est pas ouvert au vote.'), { status: 409 });
        }

        const inserted = await client.query(
          `insert into club_git_election_issuances (election_id, user_id, blinded_message_hash)
           values ($1, $2, $3)
           on conflict (election_id, user_id) do nothing
           returning user_id`,
          [election.id, req.user!.id, blindedMessageHash]
        );
        if (!inserted.rows[0]) {
          const existing = await client.query<{ blinded_message_hash: string }>(
            `select blinded_message_hash
               from club_git_election_issuances
              where election_id = $1 and user_id = $2`,
            [election.id, req.user!.id]
          );
          if (existing.rows[0]?.blinded_message_hash !== blindedMessageHash) {
            throw Object.assign(
              new Error('Un droit de vote a déjà été émis pour ce scrutin.'),
              { status: 409 }
            );
          }
        }

        const keyResult = await client.query<{ private_key: EncryptedElectionKey }>(
          'select private_key from club_git_election_signing_keys where election_id = $1',
          [election.id]
        );
        if (!keyResult.rows[0]) throw new Error('Clé de signature du scrutin introuvable.');
        const blindSignature = await signBlindVoteRequest(
          decryptElectionKey(keyResult.rows[0].private_key),
          blindedMessage
        );
        await client.query('commit');
        res.json({ blindSignature: encodeBase64Url(blindSignature) });
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    })
  );

  app.post('/api/votes/:id/ballots', asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const { preparedMessage: preparedValue, signature: signatureValue, choiceIndex } = req.body || {};
    if (
      !UUID_PATTERN.test(req.params.id) ||
      typeof preparedValue !== 'string' ||
      typeof signatureValue !== 'string' ||
      !Number.isInteger(choiceIndex) ||
      choiceIndex < 0 ||
      !/^[A-Za-z0-9_-]+$/.test(preparedValue) ||
      !/^[A-Za-z0-9_-]+$/.test(signatureValue)
    ) {
      res.status(400).json({ message: 'Bulletin de vote invalide.' });
      return;
    }

    let preparedMessage: Uint8Array;
    let signature: Uint8Array;
    try {
      preparedMessage = decodeBase64Url(preparedValue);
      signature = decodeBase64Url(signatureValue);
    } catch {
      res.status(400).json({ message: 'Bulletin de vote invalide.' });
      return;
    }
    if (preparedMessage.length > 512 || signature.length !== 256) {
      res.status(400).json({ message: 'Bulletin de vote invalide.' });
      return;
    }

    const electionResult = await getPool().query<ElectionRow>(
      `select id, title, description, options, opens_at, closes_at, status, public_key, created_at
         from club_git_elections
        where id = $1`,
      [req.params.id]
    );
    const election = electionResult.rows[0];
    if (!election) {
      res.status(404).json({ message: 'Scrutin introuvable.' });
      return;
    }
    if (getElectionStatus(election) !== 'open') {
      res.status(409).json({ message: 'Ce scrutin n’accepte plus de bulletins.' });
      return;
    }
    if (choiceIndex >= election.options.length) {
      res.status(400).json({ message: 'Choix de vote invalide.' });
      return;
    }

    const verifiedMessage = await verifyBlindVoteCredential(
      election.public_key,
      election.id,
      preparedValue,
      signatureValue
    );
    if (!verifiedMessage) {
      res.status(400).json({ message: 'Le droit de vote est invalide.' });
      return;
    }

    const credentialHash = crypto.createHash('sha256').update(verifiedMessage).digest('hex');
    const client = await getPool().connect();
    try {
      await client.query('begin');
      const lockedElectionResult = await client.query<ElectionRow>(
        `select id, title, description, options, opens_at, closes_at, status, public_key, created_at
           from club_git_elections
          where id = $1
          for share`,
        [election.id]
      );
      const lockedElection = lockedElectionResult.rows[0];
      if (!lockedElection || getElectionStatus(lockedElection) !== 'open') {
        throw Object.assign(new Error('Ce scrutin n’accepte plus de bulletins.'), { status: 409 });
      }
      if (choiceIndex >= lockedElection.options.length) {
        throw Object.assign(new Error('Choix de vote invalide.'), { status: 400 });
      }
      await client.query(
        `insert into club_git_anonymous_ballots (election_id, credential_hash, choice_index)
         values ($1, $2, $3)
         on conflict (election_id, credential_hash) do nothing`,
        [election.id, credentialHash, choiceIndex]
      );
      await client.query('commit');
      res.json({ message: 'Bulletin reçu.' });
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }));

  app.get('/api/notifications', requireAuth, (req: AuthRequest, res) => {
    const notifications = db.notifications
      .filter(notification => notification.userId === req.user!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
    res.json({ data: notifications });
  });

  app.get('/api/notifications/non-lues', requireAuth, (req: AuthRequest, res) => {
    const count = db.notifications.filter(
      notification => notification.userId === req.user!.id && !notification.readAt
    ).length;
    res.json({ count });
  });

  app.put('/api/notifications/tout-lire', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const readAt = new Date().toISOString();
    db.notifications.forEach(notification => {
      if (notification.userId === req.user!.id && !notification.readAt) notification.readAt = readAt;
    });
    await saveDb();
    res.json({ message: 'Notifications marquées comme lues.' });
  }));

  app.put('/api/notifications/:id/lire', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const notification = db.notifications.find(
      item => item.id === req.params.id && item.userId === req.user!.id
    );
    if (!notification) {
      res.status(404).json({ message: 'Notification introuvable.' });
      return;
    }
    notification.readAt = notification.readAt || new Date().toISOString();
    await saveDb();
    res.json({ data: notification });
  }));

  app.get('/api/notifications/preferences', requireAuth, (req: AuthRequest, res) => {
    res.json({ data: getNotificationPreferences(req.user!.id) });
  });

  app.put('/api/notifications/preferences', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const input = req.body || {};
    const booleanFields = ['projectEnabled', 'eventEnabled'] as const;
    const templateFields = [
      'projectTitleTemplate',
      'projectMessageTemplate',
      'eventTitleTemplate',
      'eventMessageTemplate',
    ] as const;
    if (
      booleanFields.some(field => typeof input[field] !== 'boolean') ||
      templateFields.some(field =>
        typeof input[field] !== 'string' ||
        !input[field].trim() ||
        input[field].length > (field.endsWith('TitleTemplate') ? 120 : 400)
      )
    ) {
      res.status(400).json({ message: 'Préférences de notification invalides.' });
      return;
    }
    const preferences: NotificationPreferences = {
      projectEnabled: input.projectEnabled,
      eventEnabled: input.eventEnabled,
      projectTitleTemplate: input.projectTitleTemplate.trim(),
      projectMessageTemplate: input.projectMessageTemplate.trim(),
      eventTitleTemplate: input.eventTitleTemplate.trim(),
      eventMessageTemplate: input.eventMessageTemplate.trim(),
    };
    db.notificationPreferences[req.user!.id] = preferences;
    await saveDb();
    res.json({ data: preferences });
  }));

  app.get('/api/notifications/push-config', requireAuth, (_req, res) => {
    const config = getVapidConfiguration();
    res.json({
      configured: Boolean(config),
      ...(config ? { publicKey: config.publicKey } : {}),
    });
  });

  app.post('/api/notifications/push-subscriptions', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const { endpoint, keys } = req.body || {};
    if (!getVapidConfiguration()) {
      res.status(503).json({ message: 'Les notifications push ne sont pas encore configurées sur le serveur.' });
      return;
    }
    if (
      typeof endpoint !== 'string' ||
      endpoint.length > 2048 ||
      !isAllowedPushEndpoint(endpoint) ||
      !keys ||
      typeof keys.p256dh !== 'string' ||
      typeof keys.auth !== 'string' ||
      !keys.p256dh ||
      !keys.auth ||
      keys.p256dh.length > 200 ||
      keys.auth.length > 100
    ) {
      res.status(400).json({ message: 'Abonnement Web Push invalide ou serveur non configuré.' });
      return;
    }

    db.pushSubscriptions = db.pushSubscriptions.filter(item => item.endpoint !== endpoint);
    db.pushSubscriptions.push({
      userId: req.user!.id,
      endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      createdAt: new Date().toISOString(),
    });
    await saveDb();
    res.status(201).json({ message: 'Cet appareil recevra les notifications autorisées.' });
  }));

  app.delete('/api/notifications/push-subscriptions', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== 'string' || endpoint.length > 2048) {
      res.status(400).json({ message: 'Abonnement Web Push invalide.' });
      return;
    }
    db.pushSubscriptions = db.pushSubscriptions.filter(
      item => item.userId !== req.user!.id || item.endpoint !== endpoint
    );
    await saveDb();
    res.json({ message: 'Abonnement Web Push supprimé.' });
  }));

  // =========================================================================
  // 3. ROUTES UTILISATEURS CONNECTÉS (Membre, Chef, Censeur, Admin)
  // =========================================================================
  app.get('/api/projects', requireAuth, (_req, res) => {
    res.json({ data: db.projects });
  });

  app.post('/api/projects', requireAuth, requirePermission('manage_projects'), asyncRoute(async (req: AuthRequest, res) => {
    const { title, shortDesc, fullDesc, pole, status, tags, leadId } = req.body || {};
    const lead = db.users.find(user =>
      user.id === leadId &&
      user.status === 'actif' &&
      (user.role === 'chef_projet' || user.role === 'admin')
    );
    if (
      typeof title !== 'string' || !title.trim() || title.length > 140 ||
      typeof shortDesc !== 'string' || !shortDesc.trim() || shortDesc.length > 300 ||
      (fullDesc !== undefined && (typeof fullDesc !== 'string' || fullDesc.length > 5000)) ||
      !isValidPole(pole) ||
      !['En R&D', 'En production', 'Prototype', 'Terminé', 'Hackathon'].includes(status) ||
      !lead ||
      (tags !== undefined && (!Array.isArray(tags) || tags.some((tag: unknown) => typeof tag !== 'string')))
    ) {
      res.status(400).json({ message: 'Informations du projet invalides ou responsable non actif/autorisé.' });
      return;
    }
    const proj = {
      id: `proj-${crypto.randomUUID()}`,
      title: title.trim(),
      shortDesc: shortDesc.trim(),
      fullDesc: typeof fullDesc === 'string' && fullDesc.trim() ? fullDesc.trim() : shortDesc.trim(),
      pole,
      status,
      leadId: lead.id,
      leadName: lead.name,
      image: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      tags: Array.isArray(tags) ? tags : [],
      membersCount: 1,
      progress: 5,
      featured: false,
      tasksCount: 0,
      completedTasks: 0,
    };
    db.projects.unshift(proj);
    const pushDeliveries = createNotificationsForActiveUsers(
      'new_project',
      proj.title,
      '',
      req.user!.id
    );
    await saveDb();
    await deliverPushNotifications(pushDeliveries);
    res.status(201).json({ data: proj });
  }));

  app.post('/api/projects/:id/candidater', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const projectId = req.params.id;
    if (!db.projects.some(project => project.id === projectId)) {
      res.status(404).json({ message: 'Projet introuvable.' });
      return;
    }
    if (db.projects.some(project => project.id === projectId && project.leadId === req.user!.id)) {
      res.status(409).json({ message: 'Vous êtes déjà responsable de ce projet.' });
      return;
    }
    const { motivation } = req.body || {};
    const existing = db.candidatures.find(c => c.projectId === projectId && c.userId === req.user!.id);
    if (existing) {
      res.status(409).json({ message: 'Vous avez déjà postulé à ce projet.' });
      return;
    }
    const cand = {
      id: `cand-${Date.now()}`,
      projectId,
      userId: req.user!.id,
      userName: req.user!.name,
      motivation: motivation || 'Je souhaite contribuer à ce projet.',
      status: 'en_attente',
      createdAt: new Date().toISOString().split('T')[0],
    };
    db.candidatures.unshift(cand);
    await saveDb();
    res.status(201).json({ data: cand });
  }));

  app.get('/api/mes-candidatures', requireAuth, (req: AuthRequest, res) => {
    res.json({ data: db.candidatures.filter(c => c.userId === req.user!.id) });
  });

  app.get('/api/tasks', requireAuth, (req: AuthRequest, res) => {
    if (req.user!.role === 'admin') {
      res.json({ data: db.tasks });
      return;
    }
    const visibleProjectIds = new Set([
      ...db.projects.filter(project => project.leadId === req.user!.id).map(project => project.id),
      ...db.candidatures
        .filter(application => application.userId === req.user!.id && application.status === 'accepted')
        .map(application => application.projectId),
    ]);
    const visibleTasks = db.tasks.filter(task =>
      visibleProjectIds.has(task.projectId) || task.assignedToId === req.user!.id
    );
    res.json({ data: visibleTasks });
  });

  app.post('/api/tasks', requireAuth, requirePermission('manage_tasks'), asyncRoute(async (req: AuthRequest, res) => {
    const { projectId, title, description, assignedToId, priority, points, dueDate } = req.body || {};
    const proj = db.projects.find(project => project.id === projectId);
    if (proj && req.user!.role !== 'admin' && proj.leadId !== req.user!.id) {
      res.status(403).json({ message: 'Vous ne pouvez créer des tâches que pour vos projets.' });
      return;
    }
    const assignee = db.users.find(user =>
      user.id === assignedToId &&
      user.status === 'actif' &&
      (user.id === proj?.leadId ||
        db.candidatures.some(application =>
          application.projectId === projectId &&
          application.userId === user.id &&
          application.status === 'accepted'
        ))
    );
    if (
      !proj ||
      typeof title !== 'string' || !title.trim() || title.length > 140 ||
      (description !== undefined && typeof description !== 'string') ||
      !assignee ||
      !['Basse', 'Moyenne', 'Haute', 'Urgente'].includes(priority) ||
      !Number.isInteger(Number(points)) || Number(points) < 1 || Number(points) > 500 ||
      typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
    ) {
      res.status(400).json({ message: 'Projet, titre, membre assigné, priorité, points et échéance valides requis.' });
      return;
    }
    const newTask = {
      id: `tsk-${crypto.randomUUID()}`,
      projectId,
      projectTitle: proj.title,
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      assignedToId: assignee.id,
      assignedToName: assignee.name,
      status: 'todo',
      priority: priority || 'Moyenne',
      points: Number(points) || 30,
      pointsGranted: false,
      dueDate: dueDate || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      createdAt: new Date().toISOString().split('T')[0],
    };
    db.tasks.unshift(newTask);
    if (proj) proj.tasksCount += 1;
    await saveDb();
    res.status(201).json({ data: newTask });
  }));

  app.put('/api/tasks/:id', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const { status } = req.body || {};
    const task = db.tasks.find(t => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ message: 'Tâche introuvable.' });
      return;
    }
    const canManageAllTasks = req.user!.role === 'admin';
    const canUpdateTask =
      task.assignedToId === req.user!.id ||
      db.projects.some(project => project.id === task.projectId && project.leadId === req.user!.id);
    if (!canManageAllTasks && !canUpdateTask) {
      res.status(403).json({ message: 'Vous ne pouvez pas modifier cette tâche.' });
      return;
    }
    if (!['todo', 'in_progress', 'review', 'done'].includes(status)) {
      res.status(400).json({ message: 'Statut de tâche invalide.' });
      return;
    }
    const shouldGrantPoints = shouldAwardTaskCompletionPoints(
      task.status,
      status,
      task.pointsGranted === true
    );
    task.status = status;
    if (shouldGrantPoints) {
      const assignee = db.users.find(u => u.id === task.assignedToId);
      if (assignee) {
        assignee.points += task.points;
        assignee.completedTasksCount += 1;
        assignee.rankTitle = getRankTitle(assignee.points);
        task.pointsGranted = true;
      }
    }
    await saveDb();
    res.json({ data: task });
  }));

  // Sessions & Présences
  app.get('/api/sessions', requireAuth, (_req, res) => {
    res.json({ data: db.sessions });
  });

  app.post('/api/sessions', requireAuth, requirePermission('manage_attendance'), asyncRoute(async (req, res) => {
    const { title, location, pointsAwarded } = req.body || {};
    const newSession = {
      id: `ses-${Date.now()}`,
      title: title || 'Séance Technique',
      date: new Date().toISOString().split('T')[0],
      startTime: '10:00',
      endTime: '13:00',
      location: location || 'Labo Info 304 · ENSPD',
      qrCodeValue: `CLUBGIT_ENSPD_${Date.now()}`,
      active: true,
      pointsAwarded: Number(pointsAwarded) || 20,
    };
    db.sessions.forEach(s => { s.active = false; });
    db.sessions.unshift(newSession);
    await saveDb();
    res.status(201).json({ data: newSession });
  }));

  app.put('/api/sessions/:id/toggle', requireAuth, requirePermission('manage_attendance'), asyncRoute(async (req, res) => {
    const s = db.sessions.find(ses => ses.id === req.params.id);
    if (!s) {
      res.status(404).json({ message: 'Séance introuvable.' });
      return;
    }
    s.active = !s.active;
    await saveDb();
    res.json({ data: s });
  }));

  app.get('/api/presences', requireAuth, (req: AuthRequest, res) => {
    if (getEffectivePermissions(req.user!).includes('manage_attendance')) {
      res.json({ data: db.attendances });
    } else {
      res.json({ data: db.attendances.filter(a => a.userId === req.user!.id) });
    }
  });

  app.post('/api/presences/scan', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const { code } = req.body || {};
    const activeSession = db.sessions.find(s => s.active);
    if (!activeSession) {
      res.status(400).json({ message: 'Aucune séance active n’est ouverte actuellement.' });
      return;
    }
    const trimmed = String(code || '').trim();
    if (trimmed && trimmed !== activeSession.qrCodeValue && !trimmed.startsWith('CLUBGIT_')) {
      res.status(400).json({ message: 'Code de séance invalide.' });
      return;
    }
    const existing = db.attendances.find(
      a => a.sessionId === activeSession.id && a.userId === req.user!.id
    );
    if (existing) {
      res.status(409).json({ message: `Présence déjà validée pour cette séance.` });
      return;
    }
    const earned = activeSession.pointsAwarded;
    const record = {
      id: `att-${Date.now()}`,
      sessionId: activeSession.id,
      sessionTitle: activeSession.title,
      userId: req.user!.id,
      userName: req.user!.name,
      userMatricule: req.user!.matricule,
      timestamp: new Date().toISOString(),
      status: 'Présent',
      pointsEarned: earned,
    };
    db.attendances.unshift(record);
    req.user!.points += earned;
    req.user!.rankTitle = getRankTitle(req.user!.points);
    await saveDb();
    res.status(201).json({ data: record, pointsEarned: earned, user: sanitizeUser(req.user!) });
  }));

  // Infractions (Censeur & Admin voient tout, Membre voit son dossier)
  app.get('/api/infractions', requireAuth, (req: AuthRequest, res) => {
    if (getEffectivePermissions(req.user!).includes('manage_discipline')) {
      res.json({ data: db.infractions });
    } else {
      res.json({ data: db.infractions.filter(i => i.userId === req.user!.id) });
    }
  });

  app.post('/api/infractions', requireAuth, requirePermission('manage_discipline'), asyncRoute(async (req: AuthRequest, res) => {
    const { userId, reason, penaltyPoints } = req.body || {};
    const target = db.users.find(u => u.id === userId);
    if (!target || !reason) {
      res.status(400).json({ message: 'Membre et motif requis.' });
      return;
    }
    const penalty = -Math.abs(Number(penaltyPoints) || 10);
    const inf = {
      id: `inf-${Date.now()}`,
      userId: target.id,
      userName: target.name,
      userMatricule: target.matricule,
      reason,
      penaltyPoints: penalty,
      date: new Date().toISOString().split('T')[0],
      censeurName: req.user!.name,
      resolved: false,
    };
    db.infractions.unshift(inf);
    target.points = Math.max(0, target.points + penalty);
    target.rankTitle = getRankTitle(target.points);
    await saveDb();
    res.status(201).json({ data: inf });
  }));

  app.put('/api/infractions/:id/resolve', requireAuth, requirePermission('manage_discipline'), asyncRoute(async (req, res) => {
    const inf = db.infractions.find(i => i.id === req.params.id);
    if (!inf) {
      res.status(404).json({ message: 'Infraction introuvable.' });
      return;
    }
    inf.resolved = true;
    await saveDb();
    res.json({ data: inf });
  }));

  // Forum
  app.get('/api/forum', requireAuth, (_req, res) => {
    res.json({ data: db.forumPosts });
  });

  app.post('/api/forum', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const { title, content, tags, codeSnippet } = req.body || {};
    if (!title || !content) {
      res.status(400).json({ message: 'Titre et contenu requis.' });
      return;
    }
    const post = {
      id: `post-${Date.now()}`,
      authorId: req.user!.id,
      authorName: req.user!.name,
      authorAvatar: '',
      authorRole: req.user!.role,
      title,
      content,
      codeSnippet,
      tags: Array.isArray(tags) ? tags : [],
      upvotes: 1,
      repliesCount: 0,
      createdAt: new Date().toISOString(),
      replies: [],
    };
    db.forumPosts.unshift(post);
    req.user!.points += 15;
    req.user!.rankTitle = getRankTitle(req.user!.points);
    await saveDb();
    res.status(201).json({ data: post });
  }));

  app.post('/api/forum/:id/reply', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const { content } = req.body || {};
    const post = db.forumPosts.find(p => p.id === req.params.id);
    if (!post || !content) {
      res.status(400).json({ message: 'Sujet ou contenu invalide.' });
      return;
    }
    const reply = {
      id: `rep-${Date.now()}`,
      authorId: req.user!.id,
      authorName: req.user!.name,
      authorAvatar: '',
      authorRole: req.user!.role,
      content,
      upvotes: 0,
      createdAt: new Date().toISOString(),
    };
    post.replies.push(reply);
    post.repliesCount += 1;
    req.user!.points += 10;
    req.user!.rankTitle = getRankTitle(req.user!.points);
    await saveDb();
    res.status(201).json({ data: reply });
  }));

  app.post('/api/forum/:id/upvote', requireAuth, asyncRoute(async (req, res) => {
    const post = db.forumPosts.find(p => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ message: 'Sujet introuvable.' });
      return;
    }
    post.userUpvoted = !post.userUpvoted;
    post.upvotes += post.userUpvoted ? 1 : -1;
    await saveDb();
    res.json({ data: post });
  }));

  // Événements (inscription membre connecté)
  app.get('/api/events/registered', requireAuth, (req: AuthRequest, res) => {
    const registered = Object.entries(db.eventRegistrations)
      .filter(([, userIds]) => userIds.includes(req.user!.id))
      .map(([eventId]) => eventId);
    res.json({ data: registered });
  });

  app.post('/api/events/:id/register', requireAuth, asyncRoute(async (req: AuthRequest, res) => {
    const event = db.events.find(e => e.id === req.params.id);
    if (!event) {
      res.status(404).json({ message: 'Événement introuvable.' });
      return;
    }
    if (
      event.projectId &&
      !getEffectivePermissions(req.user!).includes('manage_projects') &&
      !db.projects.some(project => project.id === event.projectId && project.leadId === req.user!.id) &&
      !db.candidatures.some(application =>
        application.projectId === event.projectId &&
        application.userId === req.user!.id &&
        application.status === 'accepted'
      )
    ) {
      res.status(403).json({ message: 'Vous devez être membre du projet pour vous inscrire à cet événement.' });
      return;
    }
    const list = db.eventRegistrations[event.id] || [];
    if (list.includes(req.user!.id)) {
      res.status(409).json({ message: 'Déjà inscrit à cet événement.' });
      return;
    }
    if (event.registeredCount >= event.capacity) {
      res.status(400).json({ message: 'Événement complet.' });
      return;
    }
    list.push(req.user!.id);
    db.eventRegistrations[event.id] = list;
    event.registeredCount += 1;
    await saveDb();
    res.json({ data: event });
  }));

  // Annuaire lecture seule pour Censeur & Membres actifs
  app.get('/api/users/directory', requireAuth, (req: AuthRequest, res) => {
    const active = db.users
      .filter(u => u.status === 'actif')
      .map(user => sanitizeUser(user, false, false));
    const data = getEffectivePermissions(req.user!).includes('view_directory')
      ? active
      : active.map(({ email: _email, telephone: _telephone, ...user }) => user);
    res.json({ data });
  });

  // =========================================================================
  // 4. ROUTES ADMIN STRICTES (/api/admin/*)
  // =========================================================================
  app.get('/api/admin/inscriptions', requireAuth, requirePermission('manage_members'), asyncRoute(async (_req, res) => {
    res.json({ data: await listUnlinkedApplications() });
  }));

  app.get('/api/admin/project-applications', requireAuth, requirePermission('manage_projects'), (_req, res) => {
    const applications = db.candidatures
      .map(application => ({
        ...application,
        projectTitle: db.projects.find(project => project.id === application.projectId)?.title || 'Projet supprimé',
        email: db.users.find(user => user.id === application.userId)?.email || '',
      }));
    res.json({ data: applications });
  });

  app.put(
    '/api/admin/project-applications/:id/decision',
    requireAuth,
    requirePermission('manage_projects'),
    asyncRoute(async (req, res) => {
      const { status } = req.body || {};
      if (status !== 'accepted' && status !== 'rejected') {
        res.status(400).json({ message: 'Décision invalide.' });
        return;
      }
      const application = db.candidatures.find(
        candidate => candidate.id === req.params.id && candidate.status === 'en_attente'
      );
      if (!application) {
        res.status(404).json({ message: 'Candidature en attente introuvable.' });
        return;
      }
      const member = db.users.find(
        user => user.id === application.userId && user.status === 'actif'
      );
      const project = db.projects.find(project => project.id === application.projectId);
      if (!member || !project) {
        res.status(409).json({ message: 'Le membre ou le projet n’est plus disponible.' });
        return;
      }
      application.status = status;
      if (status === 'accepted') project.membersCount += 1;
      await saveDb();
      res.json({ data: application });
    })
  );

  app.post('/api/admin/events', requireAuth, requirePermission('manage_events'), asyncRoute(async (req: AuthRequest, res) => {
    const { projectId, title, type, date, time, location, description, speaker, capacity, bannerImage } = req.body || {};
    if (
      (projectId !== undefined && (typeof projectId !== 'string' || !db.projects.some(project => project.id === projectId))) ||
      typeof title !== 'string' || !title.trim() || title.length > 140 ||
      !['Hackathon', 'Atelier', 'Conférence', 'Assemblée'].includes(type) ||
      typeof date !== 'string' || !date.trim() || date.length > 80 ||
      typeof time !== 'string' || !time.trim() || time.length > 80 ||
      typeof location !== 'string' || !location.trim() || location.length > 180 ||
      typeof description !== 'string' || !description.trim() || description.length > 3000 ||
      (speaker !== undefined && (typeof speaker !== 'string' || speaker.length > 120)) ||
      !Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 10000
    ) {
      res.status(400).json({ message: 'Informations d’événement invalides.' });
      return;
    }
    const event = {
      id: `evt-${crypto.randomUUID()}`,
      ...(projectId ? { projectId } : {}),
      title: title.trim(),
      type,
      date: date.trim(),
      time: time.trim(),
      location: location.trim(),
      description: description.trim(),
      ...(typeof speaker === 'string' && speaker.trim() ? { speaker: speaker.trim() } : {}),
      registeredCount: 0,
      capacity: Number(capacity),
      bannerImage: typeof bannerImage === 'string' && bannerImage.startsWith('/') ? bannerImage : '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      isUpcoming: true,
    };
    db.events.unshift(event);
    const pushDeliveries = createNotificationsForActiveUsers(
      'new_event',
      event.title,
      event.date,
      req.user!.id
    );
    await saveDb();
    await deliverPushNotifications(pushDeliveries);
    res.status(201).json({ data: event });
  }));

  app.post(
    '/api/admin/inscriptions/:id/creer-compte',
    requireAuth,
    requirePermission('manage_members'),
    asyncRoute(async (req: AuthRequest, res) => {
      const submissionId = req.params.id;
      if (!UUID_PATTERN.test(submissionId)) {
        res.status(400).json({ message: 'Identifiant de candidature invalide.' });
        return;
      }

      const { rows } = await getPool().query<AuditionSubmissionRow>(
        `select id, submitted_at, full_name, email, whatsapp, github_url, level, track, answers
           from audition_submissions
          where id = $1`,
        [submissionId]
      );
      const submission = rows[0];
      if (!submission) {
        res.status(404).json({ message: 'Candidature introuvable.' });
        return;
      }

      const { matricule, pole } = req.body || {};
      const levelInput = typeof req.body?.level === 'string' ? req.body.level.trim() : '';
      const requestedFiliere = typeof req.body?.filiere === 'string' ? req.body.filiere : '';
      const filiere = FILIERE_OPTIONS.includes(requestedFiliere)
        ? requestedFiliere
        : getSuggestedFiliere(submission.track);
      const level = levelInput || (submission.level ? `Niveau ${submission.level}` : '');
      const requestedRole = req.body?.role;
      const role = ['membre', 'chef_projet', 'censeur', 'admin'].find(
        (candidate): candidate is Role => candidate === requestedRole
      ) || 'membre';
      const permissions = req.body?.permissions;
      if (requestedRole !== undefined && !['membre', 'chef_projet', 'censeur', 'admin'].includes(requestedRole)) {
        res.status(400).json({ message: 'Rôle invalide.' });
        return;
      }
      if (role === 'admin') {
        res.status(403).json({ message: 'Le rôle Administrateur est réservé au compte président déjà provisionné.' });
        return;
      }
      if (
        req.user!.role !== 'admin' &&
        (role !== 'membre' ||
          (Array.isArray(permissions) && permissions.some((permission: unknown) => isPermission(permission))))
      ) {
        res.status(403).json({ message: 'Seul le président peut attribuer un rôle privilégié ou des autorisations personnalisées.' });
        return;
      }
      if (
        !submission.full_name.trim() ||
        !normalizeEmail(submission.email) ||
        !String(submission.email).includes('@') ||
        typeof matricule !== 'string' ||
        !matricule.trim() ||
        typeof pole !== 'string' ||
        !isValidPole(pole) ||
        !filiere.trim() ||
        !level ||
        (permissions !== undefined &&
          (!Array.isArray(permissions) || permissions.some((permission: unknown) => !isPermission(permission))))
      ) {
        res.status(400).json({
          message: 'La candidature doit avoir un nom et un email valides. Matricule, niveau, filière et pôle sont requis.',
        });
        return;
      }

      const { user, setupUrl } = createMemberAccount({
        name: submission.full_name,
        email: submission.email,
        telephone: submission.whatsapp,
        matricule,
        pole,
        filiere,
        level,
        role,
        permissions,
        sourceSubmissionId: submission.id,
      }, req.user!.id);
      await saveDb();
      res.status(201).json({ data: { user: sanitizeUser(user), setupUrl } });
    })
  );

  app.put(
    '/api/admin/inscriptions/:id/lier-compte',
    requireAuth,
    requirePermission('manage_members'),
    asyncRoute(async (req, res) => {
      const submissionId = req.params.id;
      const { userId } = req.body || {};
      if (!UUID_PATTERN.test(submissionId) || typeof userId !== 'string') {
        res.status(400).json({ message: 'Candidature ou compte invalide.' });
        return;
      }

      const { rows } = await getPool().query<{
        id: string;
        email: string;
        track: 'informatique' | 'telecoms' | null;
      }>(
        'select id, email, track from audition_submissions where id = $1',
        [submissionId]
      );
      const submission = rows[0];
      const user = db.users.find(candidate => candidate.id === userId);
      if (!submission || !user) {
        res.status(404).json({ message: 'Candidature ou compte introuvable.' });
        return;
      }
      if (normalizeEmail(user.email) !== normalizeEmail(submission.email)) {
        res.status(409).json({ message: 'Les adresses email ne correspondent pas.' });
        return;
      }
      if (user.sourceSubmissionId && user.sourceSubmissionId !== submissionId) {
        res.status(409).json({ message: 'Ce compte est déjà lié à une autre candidature.' });
        return;
      }
      if (db.users.some(candidate => candidate.sourceSubmissionId === submissionId)) {
        res.status(409).json({ message: 'Cette candidature est déjà liée à un compte.' });
        return;
      }

      user.sourceSubmissionId = submissionId;
      if (!user.filiere && submission.track) {
        user.filiere = getSuggestedFiliere(submission.track);
      }
      await saveDb();
      res.json({ message: 'Candidature liée au compte existant.' });
    })
  );

  app.get('/api/admin/users', requireAuth, requirePermission('manage_members', 'manage_points'), (req: AuthRequest, res) => {
    const roleFilter = req.query.role ? String(req.query.role) : '';
    const statusFilter = req.query.statut ? String(req.query.statut) : '';
    let result = db.users;
    if (roleFilter) result = result.filter(u => u.role === roleFilter);
    if (statusFilter) result = result.filter(u => u.status === statusFilter);
    const canManageMembers = getEffectivePermissions(req.user!).includes('manage_members');
    res.json(result.map(user => ({
      ...sanitizeUser(user),
      ...(!canManageMembers ? { email: '', telephone: undefined } : {}),
      hasPassword: canManageMembers ? Boolean(user.passwordHash) : undefined,
    })));
  });

  app.post('/api/admin/users', requireAuth, requirePermission('manage_members'), asyncRoute(async (req: AuthRequest, res) => {
    const {
      name,
      email,
      telephone,
      matricule,
      level,
      pole,
      filiere,
      role: requestedRole,
      permissions,
    } = req.body || {};
    const role = ['membre', 'chef_projet', 'censeur', 'admin'].find(
      (candidate): candidate is Role => candidate === requestedRole
    ) || 'membre';
    if (requestedRole !== undefined && !['membre', 'chef_projet', 'censeur', 'admin'].includes(requestedRole)) {
      res.status(400).json({ message: 'Rôle invalide.' });
      return;
    }
    if (role === 'admin') {
      res.status(403).json({ message: 'Le rôle Administrateur est réservé au compte président déjà provisionné.' });
      return;
    }
    if (
      req.user!.role !== 'admin' &&
      (role !== 'membre' ||
        (Array.isArray(permissions) && permissions.some((permission: unknown) => isPermission(permission))))
    ) {
      res.status(403).json({ message: 'Seul le président peut attribuer un rôle privilégié ou des autorisations personnalisées.' });
      return;
    }
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 120 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      email.length > 180 ||
      typeof matricule !== 'string' ||
      !matricule.trim() ||
      matricule.length > 40 ||
      typeof level !== 'string' ||
      !level.trim() ||
      level.length > 40 ||
      typeof filiere !== 'string' ||
      !filiere.trim() ||
      filiere.trim().length > 80 ||
      (permissions !== undefined &&
        (!Array.isArray(permissions) || permissions.some((permission: unknown) => !isPermission(permission)))) ||
      !isValidPole(pole)
    ) {
      res.status(400).json({ message: 'Nom, email, matricule, niveau, filière et pôle valides sont requis.' });
      return;
    }

    const { user, setupUrl } = createMemberAccount({
      name,
      email,
      telephone: typeof telephone === 'string' ? telephone : '',
      matricule,
      level,
      pole,
      filiere,
      role,
      permissions,
    }, req.user!.id);
    await saveDb();
    res.status(201).json({ data: { user: sanitizeUser(user), setupUrl } });
  }));

  app.post(
    '/api/admin/users/:id/setup-link',
    requireAuth,
    requirePermission('manage_members'),
    asyncRoute(async (req: AuthRequest, res) => {
      const user = db.users.find(candidate => candidate.id === req.params.id);
      if (!user) {
        res.status(404).json({ message: 'Utilisateur introuvable.' });
        return;
      }
      if (user.passwordHash) {
        res.status(409).json({ message: 'Ce membre a déjà configuré son mot de passe.' });
        return;
      }
      const setupUrl = createSetupInvite(user, req.user!.id);
      await saveDb();
      res.json({ data: { setupUrl } });
    })
  );

  app.put('/api/admin/users/:id/role', requireAuth, requireRoles('admin'), asyncRoute(async (req: AuthRequest, res) => {
    const requestedRole = req.body?.role;
    const role = ['membre', 'chef_projet', 'censeur', 'admin'].find(
      (candidate): candidate is Role => candidate === requestedRole
    );
    const user = db.users.find(u => u.id === req.params.id);
    if (!user || !role) {
      res.status(400).json({ message: 'Utilisateur ou rôle invalide.' });
      return;
    }
    if (role === 'admin' && user.role !== 'admin') {
      res.status(403).json({ message: 'Le rôle Administrateur est réservé au compte président déjà provisionné.' });
      return;
    }
    if (
      user.role === 'admin' &&
      role !== 'admin' &&
      user.status === 'actif' &&
      activeAdminCount() <= 1
    ) {
      res.status(409).json({ message: 'Impossible de retirer le dernier administrateur actif.' });
      return;
    }
    if (user.id === req.user!.id && user.role !== role) {
      res.status(409).json({ message: 'Vous ne pouvez pas modifier votre propre rôle.' });
      return;
    }
    user.role = role;
    if (role === 'admin') {
      delete user.permissions;
    } else {
      user.permissions = [...ROLE_DEFAULT_PERMISSIONS[role]];
    }
    await saveDb();
    res.json({ user: sanitizeUser(user) });
  }));

  app.put('/api/admin/users/:id/permissions', requireAuth, requireRoles('admin'), asyncRoute(async (req: AuthRequest, res) => {
    const { permissions } = req.body || {};
    const user = db.users.find(candidate => candidate.id === req.params.id);
    if (
      !user ||
      user.role === 'admin' ||
      !Array.isArray(permissions) ||
      permissions.some((permission: unknown) => !isPermission(permission))
    ) {
      res.status(400).json({ message: 'Utilisateur ou autorisations invalides. Les accès administrateur sont réservés au président.' });
      return;
    }
    if (user.id === req.user!.id) {
      res.status(409).json({ message: 'Vous ne pouvez pas modifier vos propres autorisations.' });
      return;
    }
    user.permissions = [...new Set(permissions as Permission[])];
    await saveDb();
    res.json({ user: sanitizeUser(user) });
  }));

  app.put('/api/admin/users/:id/status', requireAuth, requirePermission('manage_members'), asyncRoute(async (req: AuthRequest, res) => {
    const { status } = req.body || {};
    const user = db.users.find(u => u.id === req.params.id);
    if (!user || !['actif', 'en_attente', 'suspendu', 'renvoye'].includes(status)) {
      res.status(400).json({ message: 'Utilisateur ou statut invalide.' });
      return;
    }
    if (
      user.role === 'admin' &&
      status !== 'actif' &&
      user.status === 'actif' &&
      activeAdminCount() <= 1
    ) {
      res.status(409).json({ message: 'Impossible de désactiver le dernier administrateur actif.' });
      return;
    }
    if (user.id === req.user!.id && user.role === 'admin' && status !== 'actif') {
      res.status(409).json({ message: 'Vous ne pouvez pas désactiver votre propre compte président.' });
      return;
    }
    if (user.role === 'admin' && req.user!.role !== 'admin') {
      res.status(403).json({ message: 'Seul le président peut gérer un compte administrateur.' });
      return;
    }
    user.status = status;
    await saveDb();
    res.json({ user: sanitizeUser(user) });
  }));

  app.put('/api/admin/users/:id/points', requireAuth, requirePermission('manage_points'), asyncRoute(async (req, res) => {
    const { delta } = req.body || {};
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ message: 'Utilisateur introuvable.' });
      return;
    }
    user.points = Math.max(0, user.points + Number(delta || 0));
    user.rankTitle = getRankTitle(user.points);
    await saveDb();
    res.json({ user: sanitizeUser(user) });
  }));

  app.delete('/api/admin/users/:id', requireAuth, requirePermission('manage_members'), asyncRoute(async (req: AuthRequest, res) => {
    if (req.params.id === req.user!.id) {
      res.status(400).json({ message: 'Impossible de supprimer votre propre compte.' });
      return;
    }
    const idx = db.users.findIndex(u => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ message: 'Utilisateur introuvable.' });
      return;
    }
    if (db.users[idx].role === 'admin' && db.users[idx].status === 'actif' && activeAdminCount() <= 1) {
      res.status(409).json({ message: 'Impossible de supprimer le dernier administrateur actif.' });
      return;
    }
    if (db.users[idx].role === 'admin' && req.user!.role !== 'admin') {
      res.status(403).json({ message: 'Seul le président peut supprimer un compte administrateur.' });
      return;
    }
    db.users.splice(idx, 1);
    db.setupInvites = db.setupInvites.filter(invite => invite.userId !== req.params.id);
    db.notifications = db.notifications.filter(notification => notification.userId !== req.params.id);
    db.pushSubscriptions = db.pushSubscriptions.filter(subscription => subscription.userId !== req.params.id);
    delete db.notificationPreferences[req.params.id];
    await saveDb();
    res.json({ message: 'Utilisateur supprimé.' });
  }));

  app.get('/api/admin/stats', requireAuth, requirePermission('view_statistics'), asyncRoute(async (_req, res) => {
    const activeUsers = db.users.filter(u => u.status === 'actif');
    const pendingCount =
      db.users.filter(u => u.status === 'en_attente').length +
      (await listUnlinkedApplications()).length;
    const avgAttendance = activeUsers.length
      ? Math.round(activeUsers.reduce((acc, u) => acc + u.attendanceRate, 0) / activeUsers.length)
      : 0;
    const totalPoints = activeUsers.reduce((acc, u) => acc + u.points, 0);
    const completedTasks = db.tasks.filter(t => t.status === 'done').length;

    const poleDistribution = activeUsers.reduce((acc: Record<string, number>, u) => {
      acc[u.pole] = (acc[u.pole] || 0) + 1;
      return acc;
    }, {});

    res.json({
      totalActiveUsers: activeUsers.length,
      pendingInscriptions: pendingCount,
      totalProjects: db.projects.length,
      totalTasks: db.tasks.length,
      completedTasks,
      avgAttendance,
      totalPoints,
      poleDistribution,
    });
  }));

  app.use((error: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API request failed:', error);
    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({
      message: status < 500 ? error.message : 'Une erreur serveur est survenue.',
    });
  });

  return app;
}

async function startServer() {
  const app = await getApiApp();

  // =========================================================================
  // 5. VITE DEV MIDDLEWARE / STATIC DIST
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VERCEL !== '1') {
  startServer().catch(async error => {
    console.error('Server failed to start:', error);
    if (pool) await pool.end();
    process.exitCode = 1;
  });
}
