import { NextResponse } from 'next/server';
import { getDbPool } from '../_db';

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

export async function GET() {
  try {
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
        e.status = 'published'
        AND e.start_at >= NOW()
      ORDER BY e.start_at ASC
      LIMIT 6
      `,
    );

    const data = (rows as EventRow[]).map((ev) => {
      const finalImageUrl =
        !ev.imageUrl && ev.gameCode === 'pokemon'
          ? DEFAULT_POKEMON_EVENT_IMAGE
          : ev.imageUrl;

      return {
        id: ev.id,
        title: ev.title,
        type: ev.type,
        gameCode: ev.gameCode,
        startAt: ev.startAt,
        capacity: ev.capacity,
        entryFeeCents: ev.entryFeeCents,
        imageUrl: finalImageUrl,
      };
    });

    return NextResponse.json(
      { ok: true, data },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando eventos';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}