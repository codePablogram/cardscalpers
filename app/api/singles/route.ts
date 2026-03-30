// app/api/singles/route.ts
import { NextResponse } from 'next/server';
import { getDbPool } from '../_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type Item = {
  tcgCardId: number;
  apiCardId: string;
  name: string;
  smallImageUrl: string | null;
  minPriceCents: number;
  languages: string[];
};

type SetFacet = {
  id: number;
  name: string;
  series: string | null;
  releaseDate: string | null;
  logoImage: string | null;
  symbolImage: string | null;
};

function badRequest(message: string) {
  return NextResponse.json(
    { ok: false, error: message },
    { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}

function parseCsv(raw: string | null): string[] {
  return String(raw ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function parseIntSafe(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function upperCsv(raw: string | null): string[] {
  return parseCsv(raw).map((x) => x.toUpperCase());
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const db = getDbPool();

    // -------------------------
    // gameId: obligatorio lógico
    // -------------------------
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

    // -------------------------
    // base params
    // -------------------------
    const qRaw = (url.searchParams.get('q') ?? '').trim();
    const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
    const pageSize = Math.min(24, Math.max(6, Number(url.searchParams.get('pageSize') ?? '12') || 12));
    const offset = (page - 1) * pageSize;

    // filtros
    const setId = parseIntSafe(url.searchParams.get('setId'));
    const langs = upperCsv(url.searchParams.get('langs'));
    const conds = upperCsv(url.searchParams.get('conds'));

    // (estos los dejamos como strings tal cual venga; si quieres, normalizamos luego)
    const rarities = parseCsv(url.searchParams.get('rarity'));
    const supertypes = parseCsv(url.searchParams.get('supertype'));

    const minPrice = parseIntSafe(url.searchParams.get('min'));
    const maxPrice = parseIntSafe(url.searchParams.get('max'));
    const sort = (url.searchParams.get('sort') ?? 'recent').trim(); // recent | price_asc | price_desc

    // -------------------------
    // WHERE (items)
    // -------------------------
    const where: string[] = [
      'si.quantity > 0',
      'c.game_id = ?',
      'si.is_foil = 0',
      'si.is_reverse_holo = 0',
    ];
    const params: Array<string | number> = [gameId];

    if (qRaw) {
      where.push('c.name LIKE ?');
      params.push(`%${qRaw}%`);
    }

    if (setId != null) {
      if (!Number.isFinite(setId) || setId <= 0) return badRequest('setId inválido (number)');
      where.push('c.set_id = ?');
      params.push(setId);
    }

    if (langs.length) {
      where.push(`si.language_code IN (${langs.map(() => '?').join(',')})`);
      params.push(...langs);
    }

    if (conds.length) {
      where.push(`si.condition_code IN (${conds.map(() => '?').join(',')})`);
      params.push(...conds);
    }

    if (rarities.length) {
      where.push(`c.rarity IN (${rarities.map(() => '?').join(',')})`);
      params.push(...rarities);
    }

    if (supertypes.length) {
      where.push(`c.supertype IN (${supertypes.map(() => '?').join(',')})`);
      params.push(...supertypes);
    }

    if (minPrice != null) {
      if (!Number.isFinite(minPrice) || minPrice < 0) return badRequest('min inválido (>= 0)');
      where.push('si.price_cents >= ?');
      params.push(minPrice);
    }

    if (maxPrice != null) {
      if (!Number.isFinite(maxPrice) || maxPrice < 0) return badRequest('max inválido (>= 0)');
      where.push('si.price_cents <= ?');
      params.push(maxPrice);
    }

    // -------------------------
    // ORDER BY (items)
    // -------------------------
    const orderBy =
      sort === 'price_asc'
        ? 'minPriceCents ASC, lastUpdated DESC'
        : sort === 'price_desc'
          ? 'minPriceCents DESC, lastUpdated DESC'
          : 'lastUpdated DESC';

    // -------------------------
    // facets (SOLO con stock, por game)
    // Nota: por ahora NO dependen de q/otros filtros.
    // Esto mantiene el header estable y rápido.
    // -------------------------
    const facetBaseWhere = [
      'si.quantity > 0',
      'c.game_id = ?',
      'si.is_foil = 0',
      'si.is_reverse_holo = 0',
    ];
    const facetParams: Array<string | number> = [gameId];

    const [setRows] = await db.query(
      `
      SELECT
        s.id,
        s.name,
        s.series,
        DATE_FORMAT(s.release_date, '%Y-%m-%d') AS releaseDate,
        s.logo_image AS logoImage,
        s.symbol_image AS symbolImage
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      JOIN tcg_sets s ON s.id = c.set_id
      WHERE ${facetBaseWhere.join(' AND ')}
      GROUP BY s.id, s.name, s.series, s.release_date, s.logo_image, s.symbol_image
      ORDER BY
        (s.release_date IS NULL) ASC,
        s.release_date DESC,
        s.name ASC
      `,
      facetParams,
    );

    const sets: SetFacet[] = (setRows as any[]).map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      series: r.series ?? null,
      releaseDate: r.releaseDate ?? null,
      logoImage: r.logoImage ?? null,
      symbolImage: r.symbolImage ?? null,
    }));

    const [langRows] = await db.query(
      `
      SELECT DISTINCT si.language_code AS code
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${facetBaseWhere.join(' AND ')}
      ORDER BY si.language_code ASC
      `,
      facetParams,
    );

    const languages = (langRows as any[])
      .map((r) => String(r.code ?? '').trim().toUpperCase())
      .filter(Boolean);

    const [condRows] = await db.query(
      `
      SELECT DISTINCT si.condition_code AS code
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${facetBaseWhere.join(' AND ')}
      ORDER BY si.condition_code ASC
      `,
      facetParams,
    );

    const conditions = (condRows as any[])
      .map((r) => String(r.code ?? '').trim().toUpperCase())
      .filter(Boolean);

    const [rarityRows] = await db.query(
      `
      SELECT DISTINCT c.rarity AS value
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${facetBaseWhere.join(' AND ')}
        AND c.rarity IS NOT NULL
        AND c.rarity <> ''
      ORDER BY c.rarity ASC
      `,
      facetParams,
    );

    const raritiesFacet = (rarityRows as any[])
      .map((r) => String(r.value ?? '').trim())
      .filter(Boolean);

    const [superRows] = await db.query(
      `
      SELECT DISTINCT c.supertype AS value
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${facetBaseWhere.join(' AND ')}
        AND c.supertype IS NOT NULL
        AND c.supertype <> ''
      ORDER BY c.supertype ASC
      `,
      facetParams,
    );

    const supertypesFacet = (superRows as any[])
      .map((r) => String(r.value ?? '').trim())
      .filter(Boolean);

    // -------------------------
    // total (distinct cards with stock) - con filtros
    // -------------------------
    const [totalRows] = await db.query(
      `
      SELECT COUNT(DISTINCT c.id) AS total
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${where.join(' AND ')}
      `,
      params,
    );

    const total = Number((totalRows as any[])?.[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    // -------------------------
    // items (one row per tcg_card)
    // -------------------------
    const [rows] = await db.query(
      `
      SELECT
        c.id AS tcgCardId,
        c.api_card_id AS apiCardId,
        c.name AS name,
        c.small_image_url AS smallImageUrl,
        MIN(si.price_cents) AS minPriceCents,
        GROUP_CONCAT(DISTINCT si.language_code ORDER BY si.language_code SEPARATOR ',') AS languagesCsv,
        MAX(si.updated_at) AS lastUpdated
      FROM stock_items si
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE ${where.join(' AND ')}
      GROUP BY c.id, c.api_card_id, c.name, c.small_image_url
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
      `,
      [...params, pageSize, offset],
    );

    const items: Item[] = (rows as any[]).map((r) => {
      const langsOut = String(r.languagesCsv ?? '')
        .split(',')
        .map((x) => (x || '').trim().toUpperCase())
        .filter(Boolean);

      return {
        tcgCardId: Number(r.tcgCardId),
        apiCardId: String(r.apiCardId),
        name: String(r.name),
        smallImageUrl: r.smallImageUrl ?? null,
        minPriceCents: Number(r.minPriceCents ?? 0),
        languages: langsOut,
      };
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          items,
          total,
          page,
          pageSize,
          totalPages,
          gameId,
          facets: {
            sets,
            languages,
            conditions,
            rarities: raritiesFacet,
            supertypes: supertypesFacet,
          },
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando catálogo';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}