// app/api/singles/[apiCardId]/route.ts
import { NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const STORE_ID = 1; // ✅ SinglePlanet = tienda fija

function notFound(message = 'Single no encontrado') {
  return NextResponse.json(
    { ok: false, error: message },
    { status: 404, headers: { 'Cache-Control': 'no-store' } },
  );
}

function badRequest(message: string) {
  return NextResponse.json(
    { ok: false, error: message },
    { status: 400, headers: { 'Cache-Control': 'no-store' } },
  );
}

function safeInt(raw: string | null) {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function upperCsv(raw: string | null): string[] {
  return String(raw ?? '')
    .split(',')
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
}

// ✅ fallback por si Next no inyecta params (anti-bug)
function readApiCardIdFallback(req: Request) {
  const seg = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  return seg.trim();
}

export async function GET(req: Request, { params }: { params: { apiCardId?: string } }) {
  try {
    const apiCardId = String(params?.apiCardId ?? readApiCardIdFallback(req)).trim();
    if (!apiCardId) return badRequest('apiCardId requerido');

    const url = new URL(req.url);
    const db = getDbPool();

    const limit = Math.min(200, Math.max(20, safeInt(url.searchParams.get('limit')) ?? 80));
    const offset = Math.max(0, safeInt(url.searchParams.get('offset')) ?? 0);

    const langs = upperCsv(url.searchParams.get('langs'));
    const conds = upperCsv(url.searchParams.get('conds'));

    const minPrice = safeInt(url.searchParams.get('min'));
    const maxPrice = safeInt(url.searchParams.get('max'));

    // ------------------------------------------------
    // 1) Carta base
    // ------------------------------------------------
    const [cardRows] = await db.query(
      `
      SELECT
        c.id AS tcgCardId,
        c.api_card_id AS apiCardId,
        c.name,
        c.game_id AS gameId,
        c.set_id AS setId,
        s.name AS setName,
        c.rarity,
        c.supertype,
        c.small_image_url AS smallImageUrl,
        c.large_image_url AS largeImageUrl
      FROM tcg_cards c
      LEFT JOIN tcg_sets s ON s.id = c.set_id
      WHERE c.api_card_id = ?
      LIMIT 1
      `,
      [apiCardId],
    );

    const base = (cardRows as any[])?.[0];
    if (!base) return notFound();

    const card = {
      tcgCardId: Number(base.tcgCardId),
      apiCardId: String(base.apiCardId),
      name: String(base.name),
      gameId: Number(base.gameId),
      setId: base.setId ? Number(base.setId) : null,
      setName: base.setName ?? null,
      rarity: base.rarity ?? null,
      supertype: base.supertype ?? null,
      smallImageUrl: base.smallImageUrl ?? null,
      largeImageUrl: base.largeImageUrl ?? null,
    };

    // ------------------------------------------------
    // 2) Listings reales (1 fila = 1 stock_item) - TIENDA 1
    // ------------------------------------------------
    const where: string[] = [
      'si.quantity > 0',
      'si.is_foil = 0',
      'si.is_reverse_holo = 0',
      'si.card_id = ?',
      'si.store_id = ?', // ✅ fijo
    ];
    const qParams: Array<string | number> = [card.tcgCardId, STORE_ID];

    if (langs.length) {
      where.push(`UPPER(si.language_code) IN (${langs.map(() => '?').join(',')})`);
      qParams.push(...langs);
    }

    if (conds.length) {
      where.push(`UPPER(si.condition_code) IN (${conds.map(() => '?').join(',')})`);
      qParams.push(...conds);
    }

    if (minPrice != null) {
      if (minPrice < 0) return badRequest('min inválido');
      where.push('si.price_cents >= ?');
      qParams.push(minPrice);
    }

    if (maxPrice != null) {
      if (maxPrice < 0) return badRequest('max inválido');
      where.push('si.price_cents <= ?');
      qParams.push(maxPrice);
    }

    const [listingRows] = await db.query(
      `
      SELECT
        si.id AS stockItemId,
        UPPER(si.language_code) AS languageCode,
        UPPER(si.condition_code) AS conditionCode,
        si.price_cents AS priceCents,
        si.quantity AS qty,
        si.notes AS notes,
        si.updated_at AS updatedAt
      FROM stock_items si
      WHERE ${where.join(' AND ')}
      ORDER BY
        si.price_cents ASC,
        si.updated_at DESC,
        si.id ASC
      LIMIT ? OFFSET ?
      `,
      [...qParams, limit, offset],
    );

    const listings = (listingRows as any[]).map((r) => ({
      stockItemId: Number(r.stockItemId),

      languageCode: String(r.languageCode ?? '').trim().toUpperCase(),
      conditionCode: String(r.conditionCode ?? '').trim().toUpperCase(),

      priceCents: Number(r.priceCents ?? 0),
      qty: Number(r.qty ?? 0),

      notes: r.notes ?? null,
      updatedAt: r.updatedAt ? String(r.updatedAt) : null,
    }));

    // ------------------------------------------------
    // 3) Summary / facets locales (desde listings)
    // ------------------------------------------------
    const languages = Array.from(new Set(listings.map((x) => x.languageCode))).sort();
    const conditions = Array.from(new Set(listings.map((x) => x.conditionCode))).sort();
    const globalMinPriceCents = listings.length ? Math.min(...listings.map((x) => x.priceCents)) : 0;
    const totalStock = listings.reduce((acc, x) => acc + (Number.isFinite(x.qty) ? x.qty : 0), 0);

    return NextResponse.json(
      {
        ok: true,
        data: {
          card,
          summary: {
            globalMinPriceCents,
            languages,
            conditions,
            listingsCount: listings.length,
            totalStock,
            limit,
            offset,
          },
          listings,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando detalle';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}