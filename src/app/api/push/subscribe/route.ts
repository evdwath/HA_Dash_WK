import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { getDb } from '@/lib/db';

const subSchema = z.object({
  endpoint: z.string().url().max(512),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = subSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid push subscription' }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  const ua = (req.headers.get('user-agent') || '').slice(0, 250);
  const { endpoint, keys } = parsed.data;

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM push_subscriptions WHERE endpoint = ?`,
    [endpoint]
  );

  if (existing) {
    await db.execute(
      `UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ? WHERE id = ?`,
      [auth.user.id, keys.p256dh, keys.auth, ua, existing.id]
    );
  } else {
    await db.execute(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), auth.user.id, endpoint, keys.p256dh, keys.auth, ua, now]
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const body = await req.json().catch(() => ({}));
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
  const db = getDb();

  if (endpoint) {
    await db.execute(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`, [
      auth.user.id,
      endpoint,
    ]);
  } else {
    await db.execute(`DELETE FROM push_subscriptions WHERE user_id = ?`, [auth.user.id]);
  }

  return NextResponse.json({ ok: true });
}
