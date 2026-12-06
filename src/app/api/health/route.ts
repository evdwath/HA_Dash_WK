import { NextResponse } from 'next/server';
import { getDb, getDbDriver } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    await db.queryOne('SELECT 1 AS ok');
    await db.queryOne('SELECT COUNT(*) AS cnt FROM users');
    return NextResponse.json({
      ok: true,
      driver: getDbDriver(),
      timestamp: Date.now(),
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || 'DB_ERROR';
    console.error('Healthcheck failed:', err);
    return NextResponse.json(
      { ok: false, driver: getDbDriver(), code, error: 'Database check failed' },
      { status: 500 }
    );
  }
}
