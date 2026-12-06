import { NextRequest, NextResponse } from 'next/server';
import { getPermittedSitesForUser, requireAuth } from '@/lib/auth';
import { getDb, type SqlParam } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;
  const { user } = auth;

  const sites = await getPermittedSitesForUser(user);
  if (sites.length === 0) {
    return NextResponse.json({ alarms: [], sites: [] });
  }

  const siteFilter = req.nextUrl.searchParams.get('siteId');
  const statusFilter = req.nextUrl.searchParams.get('status');
  const severityFilter = req.nextUrl.searchParams.get('severity');
  const limit = Math.min(200, Math.max(10, Number(req.nextUrl.searchParams.get('limit') || 100)));

  const allowedIds = sites.map((s) => s.id);
  const targetSiteIds = siteFilter && allowedIds.includes(siteFilter) ? [siteFilter] : allowedIds;

  const placeholders = targetSiteIds.map(() => '?').join(',');
  const conditions: string[] = [`a.site_id IN (${placeholders})`];
  const params: SqlParam[] = [...targetSiteIds];

  if (statusFilter && ['active', 'acknowledged', 'resolved'].includes(statusFilter)) {
    conditions.push(`a.status = ?`);
    params.push(statusFilter);
  }
  if (severityFilter && ['info', 'warning', 'critical'].includes(severityFilter)) {
    conditions.push(`a.severity = ?`);
    params.push(severityFilter);
  }

  const db = getDb();
  const alarms = await db.query(
    `SELECT a.*, s.name AS site_name, s.code AS site_code, u.full_name AS ack_user_name
     FROM alarm_events a
     JOIN sites s ON s.id = a.site_id
     LEFT JOIN users u ON u.id = a.acknowledged_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY a.triggered_at DESC
     LIMIT ?`,
    [...params, limit]
  );

  return NextResponse.json({
    alarms,
    sites: sites.map((s) => ({ id: s.id, name: s.name, code: s.code })),
  });
}
