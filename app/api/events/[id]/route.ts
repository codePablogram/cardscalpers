// app/api/events/[id]/route.ts
import { NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DEFAULT_POKEMON_EVENT_IMAGE =
  'https://cardscalpers.s3.us-east-1.amazonaws.com/events/other.png';

type EventRow = {
  id: number;
  title: string;
  type: string;
  gameCode: string;
  startAt: string;
  capacity: number | null;
  entryFeeCents: number;
  imageUrl: string | null;
};

function badRequest(message: string) {
  return NextResponse.json(
    { ok: false, error: message },
    { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}

export async function GET(_: Request, ctx: { params: { id: string } }) {
  try {
    const raw = String(ctx.params.id ?? '').trim();
    const id = Number(raw);

    if (!Number.isFinite(id) || id <= 0) return badRequest('id inválido');

    const db = getDbPool();

    const [rows] = await db.query(
      `
      SELECT
        e.id,
        e.title,
        e.type,
        e.game_code AS gameCode,
        e.start_at AS startAt,
        e.capacity,
        e.entry_fee_cents AS entryFeeCents,
        e.image_url AS imageUrl
      FROM events e
      WHERE
        e.id = ?
        AND e.status = 'published'
      LIMIT 1
      `,
      [id],
    );

    const ev = (rows as EventRow[])?.[0];
    if (!ev) {
      return NextResponse.json(
        { ok: false, error: 'Evento no encontrado' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }

    const finalImageUrl =
      !ev.imageUrl && ev.gameCode === 'pokemon' ? DEFAULT_POKEMON_EVENT_IMAGE : ev.imageUrl;

    return NextResponse.json(
      {
        ok: true,
        data: {
          id: ev.id,
          title: ev.title,
          type: ev.type,
          gameCode: ev.gameCode,
          startAt: ev.startAt,
          capacity: ev.capacity,
          entryFeeCents: ev.entryFeeCents,
          imageUrl: finalImageUrl,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando evento';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}