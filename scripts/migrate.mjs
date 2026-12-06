import fs from 'node:fs';
import path from 'node:path';
import { loadEnvFiles, splitSqlStatements } from './env-loader.mjs';

loadEnvFiles();

const driver = (process.env.DB_DRIVER || 'mariadb').toLowerCase() === 'sqlite' ? 'sqlite' : 'mariadb';
const migrationPath = path.resolve(process.cwd(), 'db', 'migrations', driver, '001_initial.sql');

if (!fs.existsSync(migrationPath)) {
  console.error(`Migration file not found: ${migrationPath}`);
  process.exit(1);
}

const sql = fs.readFileSync(migrationPath, 'utf8');

async function run() {
  if (driver === 'sqlite') {
    const dbPath = path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/dev.sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    db.exec(sql);
    console.log(`[db:migrate] SQLite schema applied cleanly to ${dbPath}`);
    db.close();
  } else {
    const mysql = await import('mysql2/promise');
    const conn = await mysql.default.createConnection({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_NAME || 'waterplant_monitor',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      multipleStatements: true,
    });
    const statements = splitSqlStatements(sql);
    for (const stmt of statements) {
      await conn.query(stmt);
    }
    await conn.end();
    console.log(`[db:migrate] MariaDB schema applied cleanly to ${process.env.DB_NAME}`);
  }
}

run().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
