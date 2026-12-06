import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

const prefSchema = z.object({
  push_enabled: z.boolean(),
  min_severity: z.enum(['info', 'warning', 'critical']),
  cooldown_sec: z.number().int().min(30).max(86400),
});

export async function GET() {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const db = getDb();
  const [pref, subCount] = await Promise.all([
    db.queryOne<{ push_enabled: number; min_severity: string; cooldown_sec: number }>(
      `SELECT push_enabled, min_severity, cooldown_sec FROM notification_preferences WHERE user_id = ?`,
      [auth.user.id]
    ),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?`, [
      auth.user.id,
    ]),
  ]);

  return NextResponse.json({
    preferences: {
      push_enabled: pref ? Boolean(pref.push_enabled) : true,
      min_severity: pref?.min_severity || 'warning',
      cooldown_sec: pref?.cooldown_sec ?? 300,
    },
    subscription_count: Number(subCount?.cnt ?? 0),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = prefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid preferences' }, { status: 400 });
  }

  const db = getDb();
  const enabledInt = parsed.data.push_enabled ? 1 : 0;

  if (db.driver === 'mariadb') {
    await db.execute(
      `INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
       VALUES (?, ?, ?, ?, '{}')
       ON DUPLICATE KEY UPDATE
         push_enabled = VALUES(push_enabled),
         min_severity = VALUES(min_severity),
         cooldown_sec = VALUES(cooldown_sec)`,
      [auth.user.id, enabledInt, parsed.data.min_severity, parsed.data.cooldown_sec]
    );
  } else {
    await db.execute(
      `INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
       VALUES (?, ?, ?, ?, '{}')
       ON CONFLICT(user_id) DO UPDATE SET
         push_enabled = excluded.push_enabled,
         min_severity = excluded.min_severity,
         cooldown_sec = excluded.cooldown_sec`,
      [auth.user.id, enabledInt, parsed.data.min_severity, parsed.data.cooldown_sec]
    );
  }

  return NextResponse.json({ ok: true });
}
