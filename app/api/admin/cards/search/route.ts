// app/api/admin/cards/search/route.ts
import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool } from '../../../_db';

// ----------------------
// Tipos de filas desde BD
// ----------------------
interface DbCardRow extends RowDataPacket {
  api_card_id: string;
  name: string;
  supertype: string | null;
  rarity: string | null;
  number_in_set: string | null;
  hp: string | null;
  types: string | null;
  small_image_url: string | null;
  large_image_url: string | null;
  flavor_text: string | null;
  api_set_id: string;
  set_name: string;
  series: string | null;
  ptcgo_code: string | null;
  release_date: string | null;
  printed_total: number | null;
  total: number | null;
  symbol_image: string | null;
  logo_image: string | null;
}

// Helper para normalizar el parámetro "name"
function normalizeNameParam(name: string | null): string | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  return `%${trimmed}%`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const nameParam = searchParams.get('name');
    const storeSlug = searchParams.get('storeSlug') || 'single-planet';

    const likeName = normalizeNameParam(nameParam);

    if (!likeName) {
      return NextResponse.json(
        { ok: false, error: 'Falta el parámetro "name".' },
        { status: 400 },
      );
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // Buscamos SOLO cartas que tengan stock para esa tienda
      const [rows] = await conn.query<DbCardRow[]>(
        `
        SELECT
          c.api_card_id,
          c.name,
          c.supertype,
          c.rarity,
          c.number_in_set,
          c.hp,
          c.types,
          c.small_image_url,
          c.large_image_url,
          c.flavor_text,
          s.api_set_id,
          s.name AS set_name,
          s.series,
          s.ptcgo_code,
          s.release_date,
          s.printed_total,
          s.total,
          s.symbol_image,
          s.logo_image
        FROM stock_items si
        INNER JOIN stores st ON st.id = si.store_id
        INNER JOIN tcg_cards c ON c.id = si.card_id
        INNER JOIN tcg_sets s ON s.id = c.set_id
        WHERE st.slug = ?
          AND c.name LIKE ?
        GROUP BY c.id
        ORDER BY c.name ASC
        `,
        [storeSlug, likeName],
      );

      const dbRows: DbCardRow[] = rows;

      // Adaptamos al mismo formato general que la API externa
      const data = dbRows.map((row) => {
        const typesArr =
          typeof row.types === 'string' && row.types.length > 0
            ? row.types.split(',').map((t) => t.trim())
            : undefined;

        return {
          id: row.api_card_id,
          name: row.name,
          images: {
            small: row.small_image_url ?? '',
            large: row.large_image_url ?? undefined,
          },
          set: {
            id: row.api_set_id,
            name: row.set_name,
            series: row.series ?? undefined,
            ptcgoCode: row.ptcgo_code ?? undefined,
            releaseDate: row.release_date ?? undefined,
            printedTotal:
              typeof row.printed_total === 'number'
                ? row.printed_total
                : undefined,
            total:
              typeof row.total === 'number' ? row.total : undefined,
            images: {
              symbol: row.symbol_image ?? undefined,
              logo: row.logo_image ?? undefined,
            },
          },
          rarity: row.rarity ?? undefined,
          supertype: row.supertype ?? undefined,
          hp: row.hp ?? undefined,
          number: row.number_in_set ?? undefined,
          types: typesArr,
          flavorText: row.flavor_text ?? undefined,
        };
      });

      const total = data.length;

      return NextResponse.json({
        ok: true,
        source: 'db',
        page: 1,
        limit: total,
        total,
        totalPages: 1,
        data,
      });
    } catch (err: unknown) {
      console.error('Error buscando cartas en BD:', err);
      return NextResponse.json(
        { ok: false, error: 'Error interno al buscar en BD.' },
        { status: 500 },
      );
    } finally {
      conn.release();
    }
  } catch (err: unknown) {
    console.error('Error en handler /api/admin/cards/search:', err);
    return NextResponse.json(
      { ok: false, error: 'Error procesando la solicitud.' },
      { status: 500 },
    );
  }
}