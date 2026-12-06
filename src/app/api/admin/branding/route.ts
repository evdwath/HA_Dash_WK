import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { getBranding, updateBranding } from '@/lib/branding';

export const dynamic = 'force-dynamic';

const brandingSchema = z.object({
  company_name: z.string().min(1).max(160),
  tagline: z.string().max(255).default(''),
  logo_data_url: z.string().max(750_000).nullable().optional(),
  accent_color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#0284c7'),
  phone: z.string().max(64).default(''),
  email: z.string().max(160).default(''),
  website: z.string().max(255).default(''),
  address: z.string().max(255).default(''),
  report_footer: z.string().max(1000).nullable().optional(),
});

export async function GET() {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const branding = await getBranding();
  return NextResponse.json({ branding });
}

export async function PUT(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if ('response' in auth) return auth.response;

  const body = await req.json();
  const parsed = brandingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid branding fields', details: parsed.error.flatten() }, { status: 400 });
  }

  const branding = await updateBranding(parsed.data);
  return NextResponse.json({ branding });
}
