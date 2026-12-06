import { NextResponse } from 'next/server';
import { getDb, getDbDriver } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    await db.queryOne('SELECT 1 AS ok');
    return NextResponse.json({
      ok: true,
      driver: getDbDriver(),
      timestamp: Date.now(),
    });
  } catch (err) {
    console.error('Healthcheck failed:', err);
    return NextResponse.json({ ok: false, error: 'Database unavailable' }, { status: 500 });
  }
}
