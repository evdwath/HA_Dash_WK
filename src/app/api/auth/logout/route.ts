import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { clearSessionCookie, deleteSessionByToken, SESSION_COOKIE_NAME } from '@/lib/auth';

export async function POST() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    await deleteSessionByToken(rawToken);
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
