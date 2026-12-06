import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { DbClient, ExecuteResult, SqlParam } from './types';

function normalizeParams(params: SqlParam[] = []): (string | number | null)[] {
  return params.map((p) => {
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p === undefined) return null;
    return p;
  });
}

function wrapMariaConnection(conn: Pool | PoolConnection): DbClient {
  const client: DbClient = {
    driver: 'mariadb',
    async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, normalizeParams(params));
      return rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
      const rows = await client.query<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<ExecuteResult> {
      const [res] = await conn.execute<ResultSetHeader>(sql, normalizeParams(params));
      return {
        changes: res.affectedRows ?? 0,
        lastInsertId: res.insertId ? Number(res.insertId) : undefined,
      };
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if ('getConnection' in conn) {
        const connection = await conn.getConnection();
        try {
          await connection.beginTransaction();
          const txClient = wrapMariaConnection(connection);
          const result = await fn(txClient);
          await connection.commit();
          return result;
        } catch (err) {
          await connection.rollback();
          throw err;
        } finally {
          connection.release();
        }
      }
      return fn(client);
    },
    async upsertRollupHour({ siteId, sensorId, bucketMs, val, activeSecondsDelta }) {
      await client.execute(
        `INSERT INTO sensor_rollups_hourly
          (site_id, sensor_id, bucket_ms, min_val, max_val, avg_val, sum_val, sample_count, active_seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE
           min_val = LEAST(COALESCE(min_val, VALUES(min_val)), VALUES(min_val)),
           max_val = GREATEST(COALESCE(max_val, VALUES(max_val)), VALUES(max_val)),
           sum_val = sum_val + VALUES(sum_val),
           sample_count = sample_count + 1,
           avg_val = (sum_val + VALUES(sum_val)) / (sample_count + 1),
           active_seconds = active_seconds + VALUES(active_seconds)`,
        [siteId, sensorId, bucketMs, val, val, val, val, activeSecondsDelta]
      );
    },
  };
  return client;
}

let poolInstance: Pool | null = null;

export function createMariaDbClient(): DbClient {
  if (!poolInstance) {
    poolInstance = mysql.createPool({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_NAME || 'waterplant_monitor',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      supportBigNumbers: true,
      bigNumberStrings: false,
    });
  }
  return wrapMariaConnection(poolInstance);
}
