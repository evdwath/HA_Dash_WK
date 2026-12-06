import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getDb, type ClientRow } from '@/lib/db';

export const dynamic = 'force-dynamic';

const clientSchema = z.object({
  name: z.string().min(1).max(160),
  contact_name: z.string().max(160).default(''),
  contact_email: z.string().max(160).default(''),
  contact_phone: z.string().max(64).default(''),
  notes: z.string().max(2000).nullable().optional(),
});

export async function GET() {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const db = getDb();
  const clients = await db.query<ClientRow>(`SELECT * FROM clients ORDER BY name ASC`);
  return NextResponse.json({ clients });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = clientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid client data', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.execute(
    `INSERT INTO clients (id, name, contact_name, contact_email, contact_phone, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      parsed.data.name.trim(),
      parsed.data.contact_name.trim(),
      parsed.data.contact_email.trim(),
      parsed.data.contact_phone.trim(),
      parsed.data.notes || null,
      now,
    ]
  );

  const client = await db.queryOne<ClientRow>(`SELECT * FROM clients WHERE id = ?`, [id]);
  return NextResponse.json({ client }, { status: 201 });
}
