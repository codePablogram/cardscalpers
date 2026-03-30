import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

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
  updated_at: string;
};

function getIdFromReq(req: NextRequest) {
  // Next.js app router entrega params en el segundo arg en runtime,
  // pero para mantenerlo simple: parseamos desde la URL.
  const parts = req.nextUrl.pathname.split('/');
  return parts[parts.length - 1] || '';
}

export async function GET(req: NextRequest) {
  try {
    const id = getIdFromReq(req);
    if (!id) return NextResponse.json({ ok: false, error: 'id requerido' }, { status: 400 });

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
        sp.created_at,
        sp.updated_at
      FROM sealed_products sp
      INNER JOIN stores st ON st.id = sp.store_id
      WHERE st.slug = ? AND sp.id = ?
      LIMIT 1
      `,
      [STORE_SLUG, id],
    );

    const item = (rows as SealedRow[])[0];
    if (!item) return NextResponse.json({ ok: false, error: 'No encontrado' }, { status: 404 });

    return NextResponse.json({ ok: true, data: item });
  } catch (err) {
    console.error('Error GET sellado:', err);
    return NextResponse.json({ ok: false, error: 'Error interno' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const id = getIdFromReq(req);
    if (!id) return NextResponse.json({ ok: false, error: 'id requerido' }, { status: 400 });

    const body = (await req.json()) as {
      name: string;
      description?: string | null;
      gameId: number;
      language: string;
      priceCents: number;
      stock: number;
      imageS3Key?: string | null;
      isActive?: boolean;
    };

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

    const [result] = await pool.query(
      `
      UPDATE sealed_products sp
      INNER JOIN stores st ON st.id = sp.store_id
      SET
        sp.name = ?,
        sp.description = ?,
        sp.game_id = ?,
        sp.language = ?,
        sp.price_cents = ?,
        sp.stock = ?,
        sp.image_s3_key = ?,
        sp.is_active = ?,
        sp.updated_at = NOW()
      WHERE st.slug = ? AND sp.id = ?
      `,
      [
        body.name.trim(),
        body.description ?? null,
        body.gameId,
        body.language.trim(),
        Math.trunc(body.priceCents),
        Math.trunc(body.stock),
        body.imageS3Key ?? null,
        body.isActive === false ? 0 : 1,
        STORE_SLUG,
        id,
      ],
    );

    // @ts-expect-error mysql2 types
    const affectedRows = (result as any).affectedRows ?? 0;
    if (affectedRows === 0) {
      return NextResponse.json({ ok: false, error: 'No encontrado' }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error PUT sellado:', err);
    return NextResponse.json({ ok: false, error: 'Error interno' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = getIdFromReq(req);
    if (!id) return NextResponse.json({ ok: false, error: 'id requerido' }, { status: 400 });

    const pool = getDbPool();

    const [result] = await pool.query(
      `
      DELETE sp
      FROM sealed_products sp
      INNER JOIN stores st ON st.id = sp.store_id
      WHERE st.slug = ? AND sp.id = ?
      `,
      [STORE_SLUG, id],
    );

    // @ts-expect-error mysql2 types
    const affectedRows = (result as any).affectedRows ?? 0;
    if (affectedRows === 0) {
      return NextResponse.json({ ok: false, error: 'No encontrado' }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error DELETE sellado:', err);
    return NextResponse.json({ ok: false, error: 'Error interno' }, { status: 500 });
  }
}