import fs from 'node:fs';
import path from 'node:path';
import type { DbClient, ExecuteResult, SqlParam } from './types';

interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): { changes: number; lastInsertRowid?: number | bigint };
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
}

function normalizeParams(params: SqlParam[] = []): (string | number | null)[] {
  return params.map((p) => {
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p === undefined) return null;
    return p;
  });
}

let sqliteInstance: SqliteDatabase | null = null;

function getSqliteConnection(): SqliteDatabase {
  if (!sqliteInstance) {
    const dbPath = path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/dev.sqlite');
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    // Load built-in node:sqlite dynamically so Next.js/Webpack never bundles it for MariaDB cPanel builds.
    const dynamicRequire = eval('require') as NodeRequire;
    const sqliteMod = dynamicRequire('node:sqlite') as { DatabaseSync: new (p: string) => SqliteDatabase };
    const db = new sqliteMod.DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    sqliteInstance = db;
  }
  return sqliteInstance;
}

export function createSqliteClient(): DbClient {
  const db = getSqliteConnection();

  const client: DbClient = {
    driver: 'sqlite',
    async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      const rows = stmt.all(...normalizeParams(params));
      return rows.map((r) => ({ ...(r as Record<string, unknown>) })) as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...normalizeParams(params));
      return row ? ({ ...(row as Record<string, unknown>) } as T) : null;
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<ExecuteResult> {
      const stmt = db.prepare(sql);
      const res = stmt.run(...normalizeParams(params));
      return {
        changes: Number(res.changes ?? 0),
        lastInsertId: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : undefined,
      };
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(client);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async upsertRollupHour({ siteId, sensorId, bucketMs, val, activeSecondsDelta }) {
      await client.execute(
        `INSERT INTO sensor_rollups_hourly
          (site_id, sensor_id, bucket_ms, min_val, max_val, avg_val, sum_val, sample_count, active_seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(site_id, sensor_id, bucket_ms) DO UPDATE SET
           min_val = MIN(COALESCE(min_val, excluded.min_val), excluded.min_val),
           max_val = MAX(COALESCE(max_val, excluded.max_val), excluded.max_val),
           sum_val = sum_val + excluded.sum_val,
           sample_count = sample_count + 1,
           avg_val = (sum_val + excluded.sum_val) / (sample_count + 1),
           active_seconds = active_seconds + excluded.active_seconds`,
        [siteId, sensorId, bucketMs, val, val, val, val, activeSecondsDelta]
      );
    },
  };

  return client;
}
