import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { hashToken, requireRole } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const db = getDb();
  const rawApiKey = `wp_${crypto.randomBytes(24).toString('hex')}`;
  const res = await db.execute(
    `UPDATE sites SET api_key_hash = ?, api_key_prefix = ? WHERE id = ?`,
    [hashToken(rawApiKey), rawApiKey.slice(0, 14), id]
  );
  if (res.changes === 0) {
    return NextResponse.json({ error: 'Site not found' }, { status: 404 });
  }

  return NextResponse.json({ api_key: rawApiKey, api_key_prefix: rawApiKey.slice(0, 14) });
}
