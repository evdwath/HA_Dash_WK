import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canUserAccessSite, requireRole } from '@/lib/auth';
import { getDb, type AlarmEventRow } from '@/lib/db';

const ackSchema = z.object({
  note: z.string().max(500).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin', 'technician']);
  if ('response' in auth) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => ({}));
  const parsed = ackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid acknowledgement note' }, { status: 400 });
  }

  const db = getDb();
  const alarm = await db.queryOne<AlarmEventRow>(`SELECT * FROM alarm_events WHERE id = ?`, [id]);
  if (!alarm) {
    return NextResponse.json({ error: 'Alarm not found' }, { status: 404 });
  }

  if (!(await canUserAccessSite(user, alarm.site_id))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (alarm.status === 'resolved') {
    return NextResponse.json({ error: 'Alarm is already resolved' }, { status: 400 });
  }

  const now = Date.now();
  await db.execute(
    `UPDATE alarm_events
     SET status = 'acknowledged', acknowledged_by = ?, acknowledged_at = ?, ack_note = ?
     WHERE id = ?`,
    [user.id, now, parsed.data.note?.trim() || null, id]
  );

  return NextResponse.json({ ok: true });
}
