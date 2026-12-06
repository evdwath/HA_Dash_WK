import { createMariaDbClient } from './mariadb';
import { createSqliteClient } from './sqlite';
import type { DbClient, DbDriver } from './types';

let cachedDb: DbClient | null = null;

export function getDbDriver(): DbDriver {
  const raw = (process.env.DB_DRIVER || 'mariadb').toLowerCase();
  return raw === 'sqlite' ? 'sqlite' : 'mariadb';
}

export function getDb(): DbClient {
  if (!cachedDb) {
    const driver = getDbDriver();
    cachedDb = driver === 'sqlite' ? createSqliteClient() : createMariaDbClient();
  }
  return cachedDb;
}

export * from './types';
