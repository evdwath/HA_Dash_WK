import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getVapidPublicKey } from '@/lib/push';

export async function GET() {
  const auth = await requireAuth();
  if ('response' in auth) return auth.response;

  const publicKey = getVapidPublicKey();
  return NextResponse.json({
    configured: Boolean(publicKey),
    publicKey,
  });
}
