import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

const presetSchema = z.object({
  name: z.string().min(1).max(120),
  is_default: z.boolean().optional(),
  config: z.object({
    hiddenSiteIds: z.array(z.string()).default([]),
    hiddenCategories: z.array(z.string()).default([]),
    hiddenSensorKeys: z.array(z.string()).default([]),
    hideSummaryStrip: z.boolean().default(false),
  }),
});

export async function GET() {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const db = getDb();
  const rows = await db.query<{
    id: string;
    name: string;
    is_default: number;
    config_json: string;
    created_at: number;
    updated_at: number;
  }>(`SELECT * FROM user_view_presets WHERE user_id = ? ORDER BY created_at ASC`, [auth.user.id]);

  const presets = rows.map((r) => {
    let config = { hiddenSiteIds: [], hiddenCategories: [], hiddenSensorKeys: [], hideSummaryStrip: false };
    try {
      config = { ...config, ...JSON.parse(r.config_json) };
    } catch {
      // ignore
    }
    return {
      id: r.id,
      name: r.name,
      is_default: Boolean(r.is_default),
      config,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  return NextResponse.json({ presets });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = presetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid preset payload', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  const id = crypto.randomUUID();
  const isDefault = parsed.data.is_default ? 1 : 0;

  if (isDefault) {
    await db.execute(`UPDATE user_view_presets SET is_default = 0 WHERE user_id = ?`, [auth.user.id]);
  }

  await db.execute(
    `INSERT INTO user_view_presets (id, user_id, name, is_default, config_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, auth.user.id, parsed.data.name.trim(), isDefault, JSON.stringify(parsed.data.config), now, now]
  );

  return NextResponse.json(
    {
      preset: {
        id,
        name: parsed.data.name.trim(),
        is_default: Boolean(isDefault),
        config: parsed.data.config,
        created_at: now,
        updated_at: now,
      },
    },
    { status: 201 }
  );
}
