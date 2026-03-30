// app/api/admin/stock/check/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

type StoreRow = { id: number };

type StockCheckRow = {
  quantity: number;
  price_cents: number;
  language_code: string;
  condition_code: string;
  is_foil: number;
  is_reverse_holo: number;
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const storeSlug = searchParams.get('storeSlug')?.trim() || '';
    const apiCardId = searchParams.get('apiCardId')?.trim() || '';
    const languageCode = searchParams.get('languageCode')?.trim() || '';
    const conditionCode = searchParams.get('conditionCode')?.trim() || '';
    const isFoil = searchParams.get('isFoil') === 'true';
    const isReverseHolo = searchParams.get('isReverseHolo') === 'true';

    if (!storeSlug || !apiCardId || !languageCode || !conditionCode) {
      return NextResponse.json({ exists: false }, { status: 200 });
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // 1) store_id
      const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [
        storeSlug,
      ]);
      const store = (storeRaw as StoreRow[])[0];
      if (!store) return NextResponse.json({ exists: false }, { status: 200 });

      /**
       * ✅ OJO:
       * - Tu tabla es tcg_cards (no cards)
       * - Asumo que stock_items tiene si.card_id que referencia tcg_cards.id
       *   (si en tu schema es si.tcg_card_id, cambia SOLO esa parte del JOIN)
       */
      const [rowsRaw] = await conn.query(
        `
        SELECT
          si.quantity,
          si.price_cents,
          si.language_code,
          si.condition_code,
          si.is_foil,
          si.is_reverse_holo
        FROM stock_items si
        JOIN tcg_cards c ON c.id = si.card_id
        WHERE si.store_id = ?
          AND c.api_card_id = ?
          AND si.language_code = ?
          AND si.condition_code = ?
          AND si.is_foil = ?
          AND si.is_reverse_holo = ?
        LIMIT 1
        `,
        [
          store.id,
          apiCardId,
          languageCode,
          conditionCode,
          isFoil ? 1 : 0,
          isReverseHolo ? 1 : 0,
        ],
      );

      const row = (rowsRaw as StockCheckRow[])[0];
      if (!row) return NextResponse.json({ exists: false }, { status: 200 });

      return NextResponse.json({
        exists: true,
        quantity: row.quantity,
        price: row.price_cents,
        languageCode: row.language_code,
        conditionCode: row.condition_code,
        isFoil: Boolean(row.is_foil),
        isReverseHolo: Boolean(row.is_reverse_holo),
      });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('GET /api/admin/stock/check error:', err);
    return NextResponse.json({ exists: false }, { status: 200 });
  }
}