import { Pool } from 'pg';
import type { Permission, Role } from '../src/types/index.ts';

export interface DirectUser extends Record<string, unknown> {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  status: string;
  permissions?: Permission[];
  matricule: string;
}

export interface DirectAppState {
  users: DirectUser[];
  tokens: Record<string, string>;
  setupInvites: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

const EMPTY_STATE: DirectAppState = {
  users: [],
  tokens: {},
  setupInvites: [],
};

let pool: Pool | null = null;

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

function getPool(): Pool {
  if (pool) return pool;
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    throw Object.assign(new Error('DATABASE_URL is not configured.'), { status: 503 });
  }

  const isLocal = /(^|@)(localhost|127\.0\.0\.1|::1)(:|\/|$)/.test(connectionString);
  pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
  return pool;
}

function parseState(value: unknown): DirectAppState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('PostgreSQL app state is invalid.'), { status: 503 });
  }
  const state = value as Partial<DirectAppState>;
  return {
    ...structuredClone(EMPTY_STATE),
    ...state,
    users: Array.isArray(state.users) ? state.users : [],
    tokens: state.tokens && typeof state.tokens === 'object' ? state.tokens : {},
    setupInvites: Array.isArray(state.setupInvites) ? state.setupInvites : [],
  };
}

export async function readDirectAppState(): Promise<DirectAppState> {
  const result = await getPool().query<{ state: unknown }>(
    'select state from club_git_app_state where id = 1'
  );
  if (!result.rows[0]) {
    throw Object.assign(new Error('PostgreSQL app state has not been initialized.'), { status: 503 });
  }
  return parseState(result.rows[0].state);
}

export async function updateDirectAppState<T>(
  update: (state: DirectAppState) => T | Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await client.query<{ revision: string; state: unknown }>(
      'select revision, state from club_git_app_state where id = 1 for update'
    );
    if (!result.rows[0]) {
      throw Object.assign(new Error('PostgreSQL app state has not been initialized.'), { status: 503 });
    }

    const state = parseState(result.rows[0].state);
    const value = await update(state);
    const saved = await client.query(
      `update club_git_app_state
          set state = $1::jsonb, revision = revision + 1, updated_at = now()
        where id = 1 and revision = $2
        returning revision`,
      [JSON.stringify(state), result.rows[0].revision]
    );
    if (!saved.rows[0]) {
      throw Object.assign(
        new Error('Les données ont changé simultanément. Veuillez réessayer votre action.'),
        { status: 409 }
      );
    }
    await client.query('commit');
    return value;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
