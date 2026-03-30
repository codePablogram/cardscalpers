import { NextResponse } from 'next/server';
import { getDbPool } from '../../../../_db';

type WinnerRow = {
  eventId: number;
  playerIdentifierId: number;
  identifierValue: string;
  placement: number;

  // snake_case friendly (por si lo usas en UI)
  event_id?: number;
  player_identifier_id?: number;
  identifier_value?: string;
};

function getStoreSlug(req: Request): string {
  const url = new URL(req.url);
  return (url.searchParams.get('storeSlug') || 'single-planet').trim();
}

function parseId(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

// GET /api/admin/events/:id/winners?storeSlug=...
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const storeSlug = getStoreSlug(req);

    // Next.js 16 / Turbopack: `params` es Promise
    const { id } = await ctx.params;
    const eventId = parseId(id);

    if (!eventId) {
      return NextResponse.json({ ok: false, error: 'ID de evento inválido.' }, { status: 400 });
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // store_id
      const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
      const store = (storeRaw as Array<{ id: number }>)[0] ?? null;

      if (!store) {
        return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
      }

      // Validar que el evento sea de la tienda
      const [evRaw] = await conn.query(
        'SELECT id FROM events WHERE id = ? AND store_id = ? LIMIT 1',
        [eventId, store.id],
      );
      const ev = (evRaw as Array<{ id: number }>)[0] ?? null;

      if (!ev) {
        return NextResponse.json({ ok: false, error: 'Evento no encontrado.' }, { status: 404 });
      }

      // Winners
      const [rowsRaw] = await conn.query(
        `
        SELECT
          event_id,
          player_identifier_id,
          identifier_value,
          placement
        FROM event_winners
        WHERE event_id = ?
        ORDER BY placement ASC
        `,
        [eventId],
      );

      const winners: WinnerRow[] = (rowsRaw as any[]).map((r) => ({
        eventId: Number(r.event_id),
        playerIdentifierId: Number(r.player_identifier_id),
        identifierValue: String(r.identifier_value),
        placement: Number(r.placement),

        event_id: Number(r.event_id),
        player_identifier_id: Number(r.player_identifier_id),
        identifier_value: String(r.identifier_value),
      }));

      return NextResponse.json({ ok: true, winners }, { status: 200 });
    } finally {
      conn.release();
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno cargando winners.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}