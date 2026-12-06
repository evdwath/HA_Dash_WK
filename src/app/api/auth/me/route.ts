import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getBranding } from '@/lib/branding';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [user, branding] = await Promise.all([getCurrentUser(), getBranding()]);
  return NextResponse.json({ user, branding });
}
