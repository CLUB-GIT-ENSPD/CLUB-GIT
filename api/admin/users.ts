import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getEffectivePermissions, isPermission, ROLE_DEFAULT_PERMISSIONS } from '../../src/lib/permissions.ts';
import { FILIERE_OPTIONS, LEVELS, POLES } from '../../src/lib/memberOptions.ts';
import type { Permission, Role } from '../../src/types/index.ts';
import {
  readDirectAppState,
  updateDirectAppState,
  type DirectAppState,
  type DirectUser,
} from '../../server/directDatabase.ts';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

const VALID_ROLES: Role[] = ['membre', 'chef_projet', 'censeur', 'admin'];

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function getBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }

  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.length;
    if (length > 32_768) {
      throw Object.assign(new Error('La requête est trop volumineuse.'), { status: 413 });
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Le corps doit être un objet JSON.');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw Object.assign(new Error('Corps JSON invalide.'), { status: 400 });
  }
}

function getAuthenticatedUser(state: DirectAppState, req: IncomingMessage): DirectUser {
  const authorization = req.headers.authorization;
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
  const userId = token ? state.tokens[token] : undefined;
  const user = userId ? state.users.find(candidate => candidate.id === userId) : undefined;
  if (!user || user.status !== 'actif') {
    throw Object.assign(new Error('Authentification requise.'), { status: 401 });
  }
  return user;
}

function sanitizeUser(user: DirectUser, includeContact: boolean) {
  const {
    passwordHash: _passwordHash,
    sourceSubmissionId: _sourceSubmissionId,
    permissions: _permissions,
    ...safeUser
  } = user;
  return {
    ...safeUser,
    ...(!includeContact ? { email: '', telephone: undefined } : {}),
    permissions: getEffectivePermissions(user),
    avatar: '',
    hasPassword: includeContact ? Boolean(user.passwordHash) : undefined,
  };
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

function createSetupInvite(
  state: DirectAppState,
  userId: string,
  createdBy: string
): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  state.setupInvites = state.setupInvites.filter(invite =>
    invite.userId !== userId &&
    typeof invite.expiresAt === 'string' &&
    Date.parse(invite.expiresAt) > now
  );
  state.setupInvites.push({
    userId,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(now + 48 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
    createdBy,
  });
  return `/setup-account?token=${encodeURIComponent(token)}`;
}

function createMember(
  state: DirectAppState,
  actor: DirectUser,
  input: Record<string, unknown>
) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
  const telephone = typeof input.telephone === 'string' ? input.telephone.trim().slice(0, 40) : '';
  const matricule = typeof input.matricule === 'string' ? input.matricule.trim().toUpperCase() : '';
  const level = typeof input.level === 'string' ? input.level.trim() : '';
  const filiere = typeof input.filiere === 'string' ? input.filiere.trim() : '';
  const pole = input.pole;
  const role = input.role === undefined ? 'membre' : input.role;
  const permissions = input.permissions;

  if (
    !name || name.length > 120 ||
    !email.includes('@') || /\s/.test(email) || email.length > 180 ||
    !matricule || matricule.length > 40 ||
    !LEVELS.includes(level as (typeof LEVELS)[number]) ||
    !FILIERE_OPTIONS.includes(filiere) ||
    !POLES.some(option => option === pole) ||
    !VALID_ROLES.includes(role as Role) ||
    (permissions !== undefined &&
      (!Array.isArray(permissions) || permissions.some(permission => !isPermission(permission))))
  ) {
    throw Object.assign(new Error('Nom, email, matricule, niveau, filière et pôle valides sont requis.'), { status: 400 });
  }
  if (role === 'admin') {
    throw Object.assign(new Error('Le rôle Administrateur est réservé au compte président déjà provisionné.'), { status: 403 });
  }
  if (
    actor.role !== 'admin' &&
    (role !== 'membre' || (Array.isArray(permissions) && permissions.some(isPermission)))
  ) {
    throw Object.assign(
      new Error('Seul le président peut attribuer un rôle privilégié ou des autorisations personnalisées.'),
      { status: 403 }
    );
  }
  if (state.users.some(user => normalizeEmail(user.email) === email)) {
    throw Object.assign(new Error('Un compte existe déjà avec cette adresse email.'), { status: 409 });
  }
  if (state.users.some(user => user.matricule.trim().toUpperCase() === matricule)) {
    throw Object.assign(new Error('Ce matricule est déjà attribué à un compte.'), { status: 409 });
  }

  const user = {
    id: crypto.randomUUID(),
    name,
    email,
    passwordHash: '',
    telephone,
    role: role as Role,
    permissions: [...new Set((permissions as Permission[] | undefined) ?? ROLE_DEFAULT_PERMISSIONS[role as Role])],
    status: 'en_attente',
    pole: pole as string,
    filiere,
    matricule,
    level,
    points: 0,
    rankTitle: getRankTitle(0),
    attendanceRate: 100,
    completedTasksCount: 0,
    joinedDate: new Date().toISOString().slice(0, 10),
  };
  state.users.push(user);
  const setupUrl = createSetupInvite(state, user.id, actor.id);
  return { user, setupUrl };
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      sendJson(res, 405, { message: 'Méthode non autorisée.' });
      return;
    }

    if (req.method === 'GET') {
      const state = await readDirectAppState();
      const actor = getAuthenticatedUser(state, req);
      const permissions = getEffectivePermissions(actor);
      const canManageMembers = permissions.includes('manage_members');
      if (!canManageMembers && !permissions.includes('manage_points')) {
        sendJson(res, 403, { message: 'Vous ne disposez pas des autorisations nécessaires.' });
        return;
      }

      const url = new URL(req.url || '/api/admin/users', `https://${req.headers.host || 'localhost'}`);
      const roleFilter = url.searchParams.get('role');
      const statusFilter = url.searchParams.get('statut');
      const users = state.users
        .filter(user => !roleFilter || user.role === roleFilter)
        .filter(user => !statusFilter || user.status === statusFilter)
        .map(user => sanitizeUser(user, canManageMembers));
      sendJson(res, 200, users);
      return;
    }

    const input = await getBody(req);
    const result = await updateDirectAppState(state => {
      const actor = getAuthenticatedUser(state, req);
      if (!getEffectivePermissions(actor).includes('manage_members')) {
        throw Object.assign(new Error('Vous ne disposez pas des autorisations nécessaires.'), { status: 403 });
      }
      return createMember(state, actor, input);
    });
    sendJson(res, 201, {
      data: {
        user: sanitizeUser(result.user, true),
        setupUrl: result.setupUrl,
      },
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (!status || status >= 500) console.error('Direct Vercel users API failed:', error);
    sendJson(res, status && status >= 400 && status < 500 ? status : 500, {
      message: status && status < 500
        ? (error as Error).message
        : 'Une erreur serveur est survenue.',
    });
  }
}
