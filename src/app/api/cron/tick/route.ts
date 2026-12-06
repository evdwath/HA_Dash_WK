import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { runWatchdogTick } from '@/lib/watchdog';

export const dynamic = 'force-dynamic';

async function handleCron(req: NextRequest) {
  const expectedSecret = process.env.CRON_SECRET || '';
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const querySecret = req.nextUrl.searchParams.get('secret') || '';

  let authorized = Boolean(expectedSecret && (bearer === expectedSecret || querySecret === expectedSecret));
  if (!authorized) {
    const user = await getCurrentUser();
    if (user?.role === 'admin') authorized = true;
  }

  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized cron call' }, { status: 401 });
  }

  const summary = await runWatchdogTick();
  return NextResponse.json({ ok: true, ...summary });
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}
