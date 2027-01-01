import type { Pole } from '../types';

export const POLES: readonly Pole[] = [
  'Dev & Cloud',
  'IA & Data Science',
  'Réseaux & Télécoms',
  'Cybersécurité',
  'Systèmes Embarqués',
  'Design',
  'Jeux vidéo',
];

export const LEVELS = [
  'Niveau 1',
  'Niveau 2',
  'Niveau 3',
  'Niveau 4',
  'Niveau 5',
] as const;

export const FILIERE_GROUPS = [
  {
    label: 'GIT',
    options: [
      'Génie Logiciel (GLO)',
      'Génie Réseau & Télécommunications (GRT)',
      "Sécurité des Systèmes d'Information (SSI)",
      "Management des Systèmes d'Information (MSI)",
      'Cybersécurité & Cyberdéfense',
    ],
  },
  {
    label: 'GESI',
    options: [
      "Ingénierie de l'Énergie Électrique (IEE)",
      'Ingénierie des Systèmes Automatisés (ISA)',
    ],
  },
  {
    label: 'QHSEI',
    options: [
      'Qualité et Normalisation (QN)',
      'Hygiène Industrielle (HI)',
      'Sécurité Industrielle (SI)',
      'Environnement Industriel',
    ],
  },
  {
    label: 'GAM',
    options: [
      'Ingénierie des Systèmes Mécatroniques (ISM)',
      'Ingénierie Automobile (IA)',
    ],
  },
  {
    label: 'GMP',
    options: [
      'Ingénierie des Opérations - Capitaine de Pêche (IO-CP)',
      'Électromécanique Navale (EN)',
    ],
  },
  {
    label: 'GPR',
    options: [
      'Chimie Industrielle (CI)',
      'Bioprocédés Industriels (BI)',
      'Génie Pharmaceutique (GP)',
    ],
  },
  {
    label: 'GE',
    options: [
      "Ingénierie de la Production et de la Maîtrise de l'Énergie (IPME)",
      'Génie Frigorifique et Climatique (GFC)',
    ],
  },
  {
    label: 'GM',
    options: [
      'Construction Mécanique et Productique (CMP)',
      'Construction Métallique et Tuyauterie (CMT)',
    ],
  },
  {
    label: 'GP',
    options: [
      'Capteurs, Instrumentations et Mesures (CIM)',
      'Technologies Biomédicales (TB)',
    ],
  },
  {
    label: 'GCI',
    options: [
      'Bâtiments et Constructions Industrielles (BCI)',
      'Travaux Publics et Ouvrages (TPO)',
    ],
  },
] as const;

export const FILIERE_OPTIONS: readonly string[] = FILIERE_GROUPS.flatMap(group => group.options);

export const getSuggestedFiliere = (
  track: 'informatique' | 'telecoms' | null | undefined
): string => track === 'telecoms'
  ? 'Génie Réseau & Télécommunications (GRT)'
  : 'Génie Logiciel (GLO)';
