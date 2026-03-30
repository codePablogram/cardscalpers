// app/api/admin/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDbPool } from '../../../_db';

type UnknownRecord = Record<string, unknown>;

function isRecord(v: unknown): v is UnknownRecord {
  return typeof v === 'object' && v !== null;
}

function getString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function base64UrlEncode(input: Buffer | string): string {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return b
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signJwtHS256(payload: UnknownRecord, secret: string): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const h = base64UrlEncode(JSON.stringify(header));
  const p = base64UrlEncode(JSON.stringify(payload));
  const data = `${h}.${p}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

const COOKIE_NAME = 'sp_admin';
const SESSION_DAYS = 7;

export async function POST(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const storeSlug = (url.searchParams.get('storeSlug') || 'single-planet').trim();

    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }

    if (!isRecord(body)) return jsonError('Body inválido.', 400);

    const email = getString(body.email).trim().toLowerCase();
    const password = getString(body.password);

    if (!email || !email.includes('@')) return jsonError('Email inválido.', 400);
    if (!password) return jsonError('Password es requerido.', 400);

    const secret = process.env.ADMIN_JWT_SECRET || '';
    if (!secret) return jsonError('Falta configurar ADMIN_JWT_SECRET en el entorno.', 500);

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      const [storeRaw] = await conn.query(
        'SELECT id FROM stores WHERE slug = ? LIMIT 1',
        [storeSlug],
      );
      const store = (storeRaw as Array<{ id: number }>)[0] ?? null;
      const storeId: number | null = store?.id ?? null;

      const [adminRaw] = await conn.query(
        `
        SELECT id, store_id, email, password_hash, role, is_active
        FROM admin_users
        WHERE LOWER(email) = ?
          AND ( ? IS NULL OR store_id = ? OR store_id IS NULL )
        ORDER BY (store_id IS NULL) ASC
        LIMIT 1
        `,
        [email, storeId, storeId],
      );

      const admin =
        (adminRaw as Array<{
          id: number;
          store_id: number | null;
          email: string;
          password_hash: string;
          role: string;
          is_active: number;
        }>)[0] ?? null;

      if (!admin) return jsonError('Credenciales inválidas.', 401);
      if (Number(admin.is_active) !== 1) return jsonError('Usuario deshabilitado.', 403);

      const hash = String(admin.password_hash || '').trim();
      const ok = hash ? await bcrypt.compare(password, hash) : false;
      if (!ok) return jsonError('Credenciales inválidas.', 401);

      const now = Math.floor(Date.now() / 1000);
      const exp = now + SESSION_DAYS * 24 * 60 * 60;

      const token = signJwtHS256(
        {
          sub: String(admin.id),
          email: admin.email,
          role: admin.role,
          storeId: admin.store_id,
          iat: now,
          exp,
        },
        secret,
      );

      await conn.query('UPDATE admin_users SET last_login_at = NOW() WHERE id = ? LIMIT 1', [admin.id]);

      const maxAge = SESSION_DAYS * 24 * 60 * 60;

      const res = NextResponse.json({ ok: true }, { status: 200 });

      // Real session (httpOnly)
      res.cookies.set({
        name: COOKIE_NAME,
        value: token,
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge,
      });

      // Presence flag (readable by client-side layout). Not a secret.
      res.cookies.set({
        name: `${COOKIE_NAME}_present`,
        value: '1',
        httpOnly: false,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge,
      });

      return res;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('POST /api/admin/auth/login error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true }, { status: 200 });

  // Clear real session
  res.cookies.set({
    name: COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });

  // Clear presence flag
  res.cookies.set({
    name: `${COOKIE_NAME}_present`,
    value: '',
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });

  return res;
}