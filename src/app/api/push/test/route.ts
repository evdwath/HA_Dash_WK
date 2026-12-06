import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { sendTestPushToUser } from '@/lib/push';

export async function POST() {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const result = await sendTestPushToUser(auth.user.id);
  return NextResponse.json(result);
}
