import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

type Payload = {
  sub?: string;
  email?: string;
  role?: string;
  storeId?: number | null;
  iat?: number;
  exp?: number;
};

const COOKIE_NAME = 'sp_admin';

function base64UrlDecodeToString(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64').toString('utf8');
}

function verifyJwtHS256(token: string, secret: string): Payload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [h, p, sig] = parts;
  const data = `${h}.${p}`;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  if (sig !== expectedSig) return null;

  try {
    const payload = JSON.parse(base64UrlDecodeToString(p)) as Payload;
    return payload;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const secret = process.env.ADMIN_JWT_SECRET || '';
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'ADMIN_JWT_SECRET no configurado.' },
      { status: 500 },
    );
  }

  const token = req.cookies.get(COOKIE_NAME)?.value || '';
  if (!token) {
    return NextResponse.json({ ok: false, authed: false }, { status: 401 });
  }

  const payload = verifyJwtHS256(token, secret);
  if (!payload) {
    return NextResponse.json({ ok: false, authed: false }, { status: 401 });
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp <= now) {
    return NextResponse.json(
      { ok: false, authed: false, error: 'Sesión expirada.' },
      { status: 401 },
    );
  }

  return NextResponse.json({
    ok: true,
    authed: true,
    user: {
      id: payload.sub || null,
      email: payload.email || null,
      role: payload.role || null,
      storeId: payload.storeId ?? null,
    },
  });
}