import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

// -------------------------
// Tipos del resultado final
// -------------------------
export type CatalogStockRow = {
  stockItemId: number;
  languageCode: string;
  conditionCode: string;
  quantity: number;
  price: number; // entero CLP (usando price_cents tal como está en la tabla)
  sold: number;  // viene desde stock_sales
  isFeatured: boolean;
};

export type CatalogCardRow = {
  apiCardId: string;
  name: string;
  rarity?: string | null;
  smallImage: string | null;
  setName: string;
  setSeries?: string | null;
  stock: CatalogStockRow[];
};

// -------------------------
// Tipo para las filas de BD
// -------------------------
type DbRow = {
  api_card_id: string;
  card_name: string;
  rarity: string | null;
  small_image_url: string | null;

  set_name: string;
  series: string | null;

  stock_item_id: number;
  language_code: string;
  condition_code: string;
  quantity: number;
  price_cents: number;
  is_featured: number;

  sold_quantity: number; // SUM de stock_sales.quantity
};

// Por ahora, todo admin está amarrado a la tienda single-planet.
// (Más adelante lo sacamos de la sesión)
const STORE_SLUG = 'single-planet';

// -------------------------
// ENDPOINT
// -------------------------
export async function GET(_req: NextRequest) {
  try {
    const pool = getDbPool();

    const [rows] = await pool.query(
      `
      SELECT
        c.api_card_id,
        c.name AS card_name,
        c.rarity,
        c.small_image_url,

        s.name AS set_name,
        s.series,

        si.id AS stock_item_id,
        si.language_code,
        si.condition_code,
        si.quantity,
        si.price_cents,
        si.is_featured,

        COALESCE(SUM(ss.quantity), 0) AS sold_quantity
      FROM stock_items si
      INNER JOIN stores st ON st.id = si.store_id
      INNER JOIN tcg_cards c ON c.id = si.card_id
      INNER JOIN tcg_sets s ON s.id = c.set_id
      LEFT JOIN stock_sales ss ON ss.stock_item_id = si.id
      WHERE st.slug = ?
      GROUP BY
        c.api_card_id,
        c.name,
        c.rarity,
        c.small_image_url,
        s.name,
        s.series,
        si.id,
        si.language_code,
        si.condition_code,
        si.quantity,
        si.price_cents,
        si.is_featured
      ORDER BY c.name ASC, si.language_code ASC, si.condition_code ASC
      `,
      [STORE_SLUG],
    );

    const typed = rows as DbRow[];

    // -------------------------
    // AGRUPAMOS POR CARTA
    // -------------------------
    const map = new Map<string, CatalogCardRow>();

    for (const r of typed) {
      let entry = map.get(r.api_card_id);

      if (!entry) {
        entry = {
          apiCardId: r.api_card_id,
          name: r.card_name,
          rarity: r.rarity,
          smallImage: r.small_image_url,
          setName: r.set_name,
          setSeries: r.series,
          stock: [],
        };
        map.set(r.api_card_id, entry);
      }

      entry.stock.push({
        stockItemId: r.stock_item_id,
        languageCode: r.language_code,
        conditionCode: r.condition_code,
        quantity: r.quantity,
        // usamos price_cents tal cual como entero CLP
        price: r.price_cents,
        sold: r.sold_quantity ?? 0,
        isFeatured: Number(r.is_featured) === 1,
      });
    }

    const data = Array.from(map.values());
    const totalUnits = typed.reduce((acc, r) => acc + r.quantity, 0);

    return NextResponse.json({
      ok: true,
      totalCards: data.length,
      totalUnits,
      data,
    });
  } catch (err: unknown) {
    console.error('Error cargando catálogo:', err);
    return NextResponse.json(
      { ok: false, error: 'Error interno cargando catálogo' },
      { status: 500 },
    );
  }
}