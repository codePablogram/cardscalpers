import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

const STORE_SLUG = 'single-planet';

type SealedRow = {
  id: string;
  name: string;
  description: string | null;
  game_id: number;
  language: string;
  price_cents: number;
  stock: number;
  image_s3_key: string | null;
  is_active: number;
  created_at: string;
};

export async function GET(_req: NextRequest) {
  try {
    const pool = getDbPool();

    const [rows] = await pool.query(
      `
      SELECT
        sp.id,
        sp.name,
        sp.description,
        sp.game_id,
        sp.language,
        sp.price_cents,
        sp.stock,
        sp.image_s3_key,
        sp.is_active,
        sp.created_at
      FROM sealed_products sp
      INNER JOIN stores st ON st.id = sp.store_id
      WHERE st.slug = ?
      ORDER BY sp.created_at DESC
      `,
      [STORE_SLUG],
    );

    return NextResponse.json({
      ok: true,
      total: (rows as SealedRow[]).length,
      data: rows as SealedRow[],
    });
  } catch (err: unknown) {
    console.error('Error cargando sellados admin:', err);
    return NextResponse.json(
      { ok: false, error: 'Error interno cargando sellados' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name: string;
      description?: string | null;
      gameId: number; // games.id (BIGINT)
      language: string;
      priceCents: number;
      stock: number;
      imageS3Key?: string | null;
      isActive?: boolean;
    };

    // Validación mínima
    if (!body?.name?.trim()) {
      return NextResponse.json({ ok: false, error: 'name requerido' }, { status: 400 });
    }
    if (!Number.isFinite(body.gameId) || body.gameId <= 0) {
      return NextResponse.json({ ok: false, error: 'gameId inválido' }, { status: 400 });
    }
    if (!body?.language?.trim()) {
      return NextResponse.json({ ok: false, error: 'language requerido' }, { status: 400 });
    }
    if (!Number.isFinite(body.priceCents) || body.priceCents < 0) {
      return NextResponse.json({ ok: false, error: 'priceCents inválido' }, { status: 400 });
    }
    if (!Number.isFinite(body.stock) || body.stock < 0) {
      return NextResponse.json({ ok: false, error: 'stock inválido' }, { status: 400 });
    }

    const pool = getDbPool();

    // insert por slug de tienda
    const [result] = await pool.query(
      `
      INSERT INTO sealed_products (
        id,
        store_id,
        name,
        description,
        game_id,
        language,
        price_cents,
        stock,
        image_s3_key,
        is_active
      )
      SELECT
        UUID(),
        st.id,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?
      FROM stores st
      WHERE st.slug = ?
      LIMIT 1
      `,
      [
        body.name.trim(),
        body.description?.trim() || null,
        body.gameId,
        body.language.trim(),
        Math.trunc(body.priceCents),
        Math.trunc(body.stock),
        body.imageS3Key ?? null,
        body.isActive === false ? 0 : 1,
        STORE_SLUG,
      ],
    );

    // @ts-expect-error mysql2 types
    const affectedRows = (result as any).affectedRows ?? 0;
    if (affectedRows === 0) {
      return NextResponse.json({ ok: false, error: 'store no encontrada' }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error('Error creando sellado:', err);
    return NextResponse.json(
      { ok: false, error: 'Error interno creando sellado' },
      { status: 500 },
    );
  }
}