import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getDbPool } from '../../../../_db';

type StoreRow = { id: number };

type PlayerRow = {
  id: number;
  store_id: number;
  first_name: string;
  last_name: string;
  email: string;
};

type LedgerRow = {
  id: number;
  store_id: number;
  player_id: number;
  amount_cents: number;
  balance_after: number;
  reason: string;
  source_type: string;
  source_id: number | null;
  unique_key: string;
  created_at: string;
};

type RouteParams = { id: string };

type CreatePointsBody = {
  amountCents: number; // positivo = gana, negativo = usa
  reason: string;
  sourceType?: 'event' | 'registration' | 'admin' | 'purchase' | 'refund' | 'manual';
  sourceId?: number | null;
  uniqueKey?: string;
  allowNegative?: boolean; // default false
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseId(v: unknown): number | null {
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

function normStr(v: unknown, maxLen = 255): string {
  const s = (v ?? '').toString().trim();
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function getStoreSlug(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  return (searchParams.get('storeSlug') || 'single-planet').trim();
}

async function getStoreId(conn: any, storeSlug: string): Promise<number | null> {
  const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
  const store = (storeRaw as StoreRow[])[0];
  return store?.id ? Number(store.id) : null;
}

async function getPlayer(conn: any, playerId: number): Promise<PlayerRow | null> {
  const [pRaw] = await conn.query(
    `
    SELECT id, store_id, first_name, last_name, email
    FROM players
    WHERE id = ?
    LIMIT 1
    `,
    [playerId],
  );
  const p = (pRaw as PlayerRow[])[0];
  return p?.id ? p : null;
}

async function getCurrentBalanceForUpdate(conn: any, storeId: number, playerId: number): Promise<number> {
  // Bloquea la última fila (si existe) para evitar carreras
  const [lastRaw] = await conn.query(
    `
    SELECT id, balance_after
    FROM store_points_ledger
    WHERE store_id = ? AND player_id = ?
    ORDER BY id DESC
    LIMIT 1
    FOR UPDATE
    `,
    [storeId, playerId],
  );

  const last = (lastRaw as Array<{ id: number; balance_after: number }>)[0];
  return last ? Number(last.balance_after || 0) : 0;
}

export async function GET(req: NextRequest, ctx: { params: RouteParams | Promise<RouteParams> }) {
  try {
    const resolvedParams = await Promise.resolve(ctx.params);
    const playerId = parseId(resolvedParams?.id);

    if (!playerId) {
      return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
    }

    const storeSlug = getStoreSlug(req);

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      const storeId = await getStoreId(conn, storeSlug);
      if (!storeId) {
        return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
      }

      const player = await getPlayer(conn, playerId);
      if (!player) {
        return NextResponse.json({ ok: false, error: 'Player no existe.' }, { status: 404 });
      }

      if (Number(player.store_id) !== Number(storeId)) {
        return NextResponse.json(
          { ok: false, error: 'Player no pertenece a esta tienda.' },
          { status: 400 },
        );
      }

      const [balRaw] = await conn.query(
        `
        SELECT balance_after
        FROM store_points_ledger
        WHERE store_id = ? AND player_id = ?
        ORDER BY id DESC
        LIMIT 1
        `,
        [storeId, playerId],
      );
      const balRow = (balRaw as Array<{ balance_after: number }>)[0];
      const balanceCents = balRow ? Number(balRow.balance_after || 0) : 0;

      const [rowsRaw] = await conn.query(
        `
        SELECT id, store_id, player_id, amount_cents, balance_after, reason, source_type, source_id, unique_key, created_at
        FROM store_points_ledger
        WHERE store_id = ? AND player_id = ?
        ORDER BY id DESC
        LIMIT 50
        `,
        [storeId, playerId],
      );

      const rows = (rowsRaw as LedgerRow[]).map((r) => ({
        id: Number(r.id),
        storeId: Number(r.store_id),
        playerId: Number(r.player_id),
        amountCents: Number(r.amount_cents),
        balanceAfter: Number(r.balance_after),
        reason: r.reason,
        sourceType: r.source_type,
        sourceId: r.source_id === null ? null : Number(r.source_id),
        uniqueKey: r.unique_key,
        createdAt: r.created_at,
      }));

      return NextResponse.json({
        ok: true,
        storeSlug,
        storeId,
        player: {
          id: Number(player.id),
          firstName: player.first_name,
          lastName: player.last_name,
          email: player.email,
        },
        balanceCents,
        balanceLabel: `${Math.max(0, Math.floor(balanceCents)).toLocaleString('es-CL')} SPP`,
        rows,
      });
    } finally {
      conn.release();
    }
  } catch (err: unknown) {
    console.error('GET /api/admin/players/[id]/points error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno cargando puntos.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: { params: RouteParams | Promise<RouteParams> }) {
  try {
    const resolvedParams = await Promise.resolve(ctx.params);
    const playerId = parseId(resolvedParams?.id);

    if (!playerId) {
      return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
    }

    const storeSlug = getStoreSlug(req);

    let body: CreatePointsBody | null = null;
    try {
      const raw = (await req.json()) as unknown;
      if (isRecord(raw)) body = raw as CreatePointsBody;
    } catch {
      // ignore
    }

    if (!body) {
      return NextResponse.json({ ok: false, error: 'Body inválido.' }, { status: 400 });
    }

    const amountCents = clampInt(body.amountCents, -2_000_000_000, 2_000_000_000);
    const reason = normStr(body.reason, 255);

    if (!amountCents) {
      return NextResponse.json({ ok: false, error: 'amountCents debe ser distinto de 0.' }, { status: 400 });
    }

    if (!reason) {
      return NextResponse.json({ ok: false, error: 'reason es requerido.' }, { status: 400 });
    }

    const sourceType = (body.sourceType || 'admin') as CreatePointsBody['sourceType'];
    const sourceId = body.sourceId === undefined ? null : body.sourceId === null ? null : parseId(body.sourceId);

    // uniqueKey: si no viene, generamos uno (evita reintentos idénticos manuales en UI)
    // OJO: si quieres evitar duplicado lógico (ej Top8 premio), manda uniqueKey determinístico desde UI.
    const uniqueKey = normStr(body.uniqueKey, 100) || `spp:${storeSlug}:${playerId}:${Date.now()}:${crypto.randomUUID()}`;

    const allowNegative = body.allowNegative === true;

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const storeId = await getStoreId(conn, storeSlug);
      if (!storeId) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
      }

      const player = await getPlayer(conn, playerId);
      if (!player) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'Player no existe.' }, { status: 404 });
      }

      if (Number(player.store_id) !== Number(storeId)) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: 'Player no pertenece a esta tienda.' },
          { status: 400 },
        );
      }

      const current = await getCurrentBalanceForUpdate(conn, storeId, playerId);
      const nextBalance = current + amountCents;

      if (!allowNegative && nextBalance < 0) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: 'Saldo insuficiente para descontar esa cantidad.' },
          { status: 400 },
        );
      }

      // Insert ledger
      await conn.query(
        `
        INSERT INTO store_points_ledger
          (store_id, player_id, amount_cents, balance_after, reason, source_type, source_id, unique_key)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [storeId, playerId, amountCents, nextBalance, reason, sourceType, sourceId, uniqueKey],
      );

      await conn.commit();

      return NextResponse.json({
        ok: true,
        storeSlug,
        storeId,
        playerId,
        amountCents,
        balanceAfter: nextBalance,
        balanceLabel: `${Math.max(0, Math.floor(nextBalance)).toLocaleString('es-CL')} SPP`,
        uniqueKey,
      });
    } catch (err: unknown) {
      await conn.rollback();

      const isDup =
        typeof err === 'object' &&
        err !== null &&
        ((err as { code?: string }).code === 'ER_DUP_ENTRY' ||
          (err as { errno?: number }).errno === 1062 ||
          (err as { sqlState?: string }).sqlState === '23000');

      if (isDup) {
        return NextResponse.json(
          { ok: false, error: 'Movimiento duplicado (uniqueKey ya existe).' },
          { status: 409 },
        );
      }

      console.error('POST /api/admin/players/[id]/points error:', err);
      const msg = err instanceof Error ? err.message : 'Error interno asignando puntos.';
      return NextResponse.json({ ok: false, error: msg }, { status: 500 });
    } finally {
      conn.release();
    }
  } catch (err: unknown) {
    console.error('POST /api/admin/players/[id]/points fatal error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno asignando puntos.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
