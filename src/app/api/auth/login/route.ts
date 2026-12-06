import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  attachSessionCookie,
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSession,
  verifyPassword,
} from '@/lib/auth';
import { getDb, type UserRow } from '@/lib/db';

const loginSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(1).max(200),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid email and password are required.' }, { status: 400 });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    const rateKey = `${ip}:${email}`;

    if (!checkLoginRateLimit(rateKey)) {
      return NextResponse.json(
        { error: 'Too many login attempts. Please try again in 15 minutes.' },
        { status: 429 }
      );
    }

    const db = getDb();
    const user = await db.queryOne<UserRow>(
      `SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1`,
      [email]
    );

    if (!user || !user.is_active) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const valid = await verifyPassword(parsed.data.password, user.password_hash);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    clearLoginRateLimit(rateKey);
    const { rawToken, expiresAt } = await createSession(user.id);

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        client_id: user.client_id,
      },
    });
    attachSessionCookie(res, rawToken, expiresAt);
    return res;
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json({ error: 'Authentication failed.' }, { status: 500 });
  }
}
