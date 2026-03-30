// app/api/hero-cards/route.ts
import { NextResponse } from 'next/server';
import { getDbPool } from '../_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function badRequest(message: string) {
  return NextResponse.json(
    { ok: false, error: message },
    { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const db = getDbPool();

    // gameId: igual lógica que /api/singles (si hay 1 juego, auto)
    const gameIdRaw = (url.searchParams.get('gameId') ?? '').trim();
    let gameId: number | null = null;

    if (gameIdRaw) {
      const n = Number(gameIdRaw);
      if (!Number.isFinite(n) || n <= 0) return badRequest('gameId inválido (number)');
      gameId = n;
    } else {
      const [gRows] = await db.query(`SELECT id FROM games ORDER BY id ASC LIMIT 2`);
      const games = (gRows as any[])
        .map((r) => Number(r.id))
        .filter((n) => Number.isFinite(n) && n > 0);

      if (games.length === 1) gameId = games[0];
      else return badRequest('Parámetro requerido: gameId (hay más de un juego)');
    }

    const limit = Math.min(36, Math.max(12, Number(url.searchParams.get('limit') ?? '24') || 24));

    // ✅ solo cartas con stock, sin foil / reverse, random
    const [rows] = await db.query(
      `
      SELECT DISTINCT
        c.small_image_url AS smallImageUrl
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE
        si.quantity > 0
        AND c.game_id = ?
        AND si.is_foil = 0
        AND si.is_reverse_holo = 0
        AND c.small_image_url IS NOT NULL
        AND c.small_image_url <> ''
      ORDER BY RAND()
      LIMIT ?
      `,
      [gameId, limit],
    );

    const images = (rows as any[])
      .map((r) => String(r.smallImageUrl ?? '').trim())
      .filter(Boolean);

    return NextResponse.json(
      { ok: true, data: { gameId, images } },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando hero cards';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}