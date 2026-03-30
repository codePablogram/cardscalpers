// app/api/featured-singles/route.ts
import { NextResponse } from 'next/server';
import { getDbPool } from '../_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type FeaturedSingleRow = {
  stockItemId: number;
  apiCardId: string;
  name: string;
  rarity: string | null;
  smallImageUrl: string | null;

  // ✅ lo que necesitamos para el home
  languageCode: string;
  conditionCode: string;

  // ✅ CLP (aunque la columna se llame price_cents)
  priceCents: number;
};

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const storeSlug = url.searchParams.get('storeSlug'); // opcional
    const limitRaw = url.searchParams.get('limit');
    const limit = Math.min(24, Math.max(1, Number(limitRaw || 12) || 12));

    const db = getDbPool();

    const storeJoin = storeSlug ? 'JOIN stores st ON st.id = si.store_id AND st.slug = ?' : '';

    const params: Array<string | number> = [];
    if (storeSlug) params.push(storeSlug);
    params.push(limit);

    const [rows] = await db.query(
      `
      SELECT
        si.id AS stockItemId,
        c.api_card_id AS apiCardId,
        c.name AS name,
        c.rarity AS rarity,
        c.small_image_url AS smallImageUrl,

        si.language_code AS languageCode,
        si.condition_code AS conditionCode,

        si.price_cents AS priceCents
      FROM stock_items si
      ${storeJoin}
      JOIN tcg_cards c ON c.id = si.card_id
      WHERE
        si.is_featured = 1
        AND si.quantity > 0
        AND (si.featured_until IS NULL OR si.featured_until >= NOW())
      ORDER BY
        (si.featured_rank IS NULL) ASC,
        si.featured_rank ASC,
        si.updated_at DESC
      LIMIT ?
      `,
      params,
    );

    const data: FeaturedSingleRow[] = (rows as any[]).map((r) => ({
      stockItemId: Number(r.stockItemId),
      apiCardId: String(r.apiCardId),
      name: String(r.name),
      rarity: r.rarity ?? null,
      smallImageUrl: r.smallImageUrl ?? null,
      languageCode: String(r.languageCode || ''),
      conditionCode: String(r.conditionCode || ''),
      priceCents: Number(r.priceCents ?? 0), // ✅ CLP entero
    }));

    return NextResponse.json(
      { ok: true, data },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error cargando destacados';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}