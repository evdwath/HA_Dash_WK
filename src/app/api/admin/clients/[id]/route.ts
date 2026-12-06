import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getDb } from '@/lib/db';

const updateClientSchema = z.object({
  name: z.string().min(1).max(160),
  contact_name: z.string().max(160).default(''),
  contact_email: z.string().max(160).default(''),
  contact_phone: z.string().max(64).default(''),
  notes: z.string().max(2000).nullable().optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const body = await req.json();
  const parsed = updateClientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid client payload' }, { status: 400 });
  }

  const db = getDb();
  const res = await db.execute(
    `UPDATE clients SET name = ?, contact_name = ?, contact_email = ?, contact_phone = ?, notes = ? WHERE id = ?`,
    [
      parsed.data.name.trim(),
      parsed.data.contact_name.trim(),
      parsed.data.contact_email.trim(),
      parsed.data.contact_phone.trim(),
      parsed.data.notes || null,
      id,
    ]
  );
  if (res.changes === 0) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;
  const { id } = await context.params;

  const db = getDb();
  const res = await db.execute(`DELETE FROM clients WHERE id = ?`, [id]);
  if (res.changes === 0) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
