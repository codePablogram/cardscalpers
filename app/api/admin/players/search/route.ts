import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

type StoreRow = { id: number };

type PlayerSearchRow = {
  id: number;
  first_name: string;
  last_name: string;
  birth_date: string; // YYYY-MM-DD
  email: string | null;
  last_email: string | null;
  last_phone: string | null;
  player_identifier_id: number | null;
  id_value: string | null; // PopID
};

function getString(v: string | null | undefined) {
  return (v ?? '').trim();
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const q = getString(searchParams.get('q'));
    const storeSlug = getString(searchParams.get('storeSlug')) || 'single-planet';

    if (!q) {
      return NextResponse.json({ ok: false, error: 'q es requerido.' }, { status: 400 });
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // Validamos que la tienda exista (aunque el jugador puede ser global)
      const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
      const store = (storeRaw as StoreRow[])[0];
      if (!store) {
        return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
      }

      // Búsqueda por PopID (pokemon), nombre o apellido.
      // Nota: no filtramos por store_id porque el jugador puede participar en distintas tiendas.
      const like = `%${q}%`;

      const [rowsRaw] = await conn.query(
        `
        SELECT
          p.id,
          p.first_name,
          p.last_name,
          p.birth_date,
          p.email,
          (
            SELECT er.buyer_email
            FROM event_registrations er
            WHERE er.player_id = p.id
              AND er.buyer_email IS NOT NULL
              AND er.buyer_email <> ''
            ORDER BY er.created_at DESC, er.id DESC
            LIMIT 1
          ) AS last_email,
          (
            SELECT er.buyer_phone
            FROM event_registrations er
            WHERE er.player_id = p.id
              AND er.buyer_phone IS NOT NULL
              AND er.buyer_phone <> ''
            ORDER BY er.created_at DESC, er.id DESC
            LIMIT 1
          ) AS last_phone,
          pi.id AS player_identifier_id,
          pi.id_value
        FROM players p
        LEFT JOIN player_identifiers pi
          ON pi.player_id = p.id
         AND pi.game_code = 'pokemon'
         AND pi.id_type = 'popid'
        WHERE
          pi.id_value LIKE ?
          OR p.first_name LIKE ?
          OR p.last_name LIKE ?
          OR CONCAT(p.first_name, ' ', p.last_name) LIKE ?
        ORDER BY
          (pi.id_value = ?) DESC,
          p.last_name ASC,
          p.first_name ASC,
          p.id DESC
        LIMIT 25
        `,
        [like, like, like, like, q],
      );

      const data = (rowsRaw as PlayerSearchRow[]).map((r) => ({
        id: Number(r.id),
        firstName: r.first_name,
        lastName: r.last_name,
        birthDate: r.birth_date,
        popId: r.id_value,
        playerIdentifierId: r.player_identifier_id ? Number(r.player_identifier_id) : null,
        email: (r.email ?? r.last_email ?? null) as string | null,
        phone: (r.last_phone ?? null) as string | null,
      }));

      return NextResponse.json({ ok: true, storeSlug, q, count: data.length, data });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('GET /api/admin/players/search error:', err);
    return NextResponse.json({ ok: false, error: 'Error interno al buscar jugadores.' }, { status: 500 });
  }
}