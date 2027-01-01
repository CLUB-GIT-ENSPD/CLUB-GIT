import type { Permission, Role, User } from '../types';

export const PERMISSION_OPTIONS: {
  id: Permission;
  label: string;
  description: string;
}[] = [
  {
    id: 'manage_members',
    label: 'Comptes membres',
    description: 'Créer les comptes, traiter les candidatures et gérer les statuts.',
  },
  {
    id: 'manage_projects',
    label: 'Projets',
    description: 'Créer des projets et traiter les demandes pour les rejoindre.',
  },
  {
    id: 'manage_tasks',
    label: 'Tâches',
    description: 'Créer et attribuer les tâches des projets.',
  },
  {
    id: 'manage_events',
    label: 'Événements',
    description: 'Créer et publier les événements du club.',
  },
  {
    id: 'manage_elections',
    label: 'Scrutins',
    description: 'Créer et clôturer les scrutins anonymes du club.',
  },
  {
    id: 'manage_attendance',
    label: 'Présences',
    description: 'Gérer les séances QR et consulter toutes les présences.',
  },
  {
    id: 'manage_discipline',
    label: 'Discipline',
    description: 'Consulter, ajouter et régulariser les infractions.',
  },
  {
    id: 'manage_points',
    label: 'Points',
    description: 'Ajuster manuellement les points des membres.',
  },
  {
    id: 'view_statistics',
    label: 'Statistiques',
    description: 'Consulter les statistiques du club.',
  },
  {
    id: 'view_directory',
    label: 'Annuaire',
    description: 'Accéder à l’annuaire complet des membres.',
  },
];

export const ROLE_DEFAULT_PERMISSIONS: Record<Role, Permission[]> = {
  membre: [],
  chef_projet: ['manage_tasks'],
  censeur: ['manage_attendance', 'manage_discipline', 'view_directory'],
  admin: PERMISSION_OPTIONS.map(permission => permission.id),
};

const KNOWN_PERMISSIONS = new Set<Permission>(
  PERMISSION_OPTIONS.map(permission => permission.id)
);

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && KNOWN_PERMISSIONS.has(value as Permission);
}

export function getEffectivePermissions(
  user: Pick<User, 'role' | 'permissions'>
): Permission[] {
  if (user.role === 'admin') return [...ROLE_DEFAULT_PERMISSIONS.admin];
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : ROLE_DEFAULT_PERMISSIONS[user.role];
  return [...new Set(permissions.filter(isPermission))];
}

export function hasPermission(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  permission: Permission
): boolean {
  return Boolean(user && getEffectivePermissions(user).includes(permission));
}

export function hasAnyPermission(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  permissions: readonly Permission[]
): boolean {
  return permissions.some(permission => hasPermission(user, permission));
}
