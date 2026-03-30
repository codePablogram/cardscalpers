

// app/api/admin/stock/[stockItemId]/featured/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../../_db';

type ParamsContext = {
  params: Promise<{ stockItemId: string }>;
};

type Body = {
  isFeatured?: boolean | number | string;
};

function toBoolInt(v: unknown): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v ? 1 : 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'yes' || s === 'on') return 1;
  }
  return 0;
}

export async function PUT(req: NextRequest, { params }: ParamsContext) {
  try {
    const { stockItemId } = await params;
    const idNum = Number(stockItemId);

    if (!Number.isInteger(idNum) || idNum <= 0) {
      return NextResponse.json({ ok: false, error: 'stockItemId inválido.' }, { status: 400 });
    }

    let body: Body = {};
    try {
      body = (await req.json()) as Body;
    } catch {
      body = {};
    }

    // Explicit value preferred; if missing, we toggle.
    const hasExplicit = body.isFeatured !== undefined;
    const explicitVal = toBoolInt(body.isFeatured);

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // Ensure exists + read current.
      const [curRaw] = await conn.query(
        'SELECT id, is_featured FROM stock_items WHERE id = ? LIMIT 1',
        [idNum],
      );
      const cur = (curRaw as Array<{ id: number; is_featured: number }>)[0] ?? null;
      if (!cur) {
        return NextResponse.json({ ok: false, error: 'Stock item no encontrado.' }, { status: 404 });
      }

      const nextVal = hasExplicit ? explicitVal : (Number(cur.is_featured) === 1 ? 0 : 1);

      await conn.query(
        'UPDATE stock_items SET is_featured = ?, updated_at = NOW() WHERE id = ? LIMIT 1',
        [nextVal, idNum],
      );

      return NextResponse.json({ ok: true, stockItemId: idNum, isFeatured: nextVal === 1 });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('PUT /api/admin/stock/[stockItemId]/featured error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno al actualizar destacado.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function GET(_req: NextRequest, { params }: ParamsContext) {
  try {
    const { stockItemId } = await params;
    const idNum = Number(stockItemId);

    if (!Number.isInteger(idNum) || idNum <= 0) {
      return NextResponse.json({ ok: false, error: 'stockItemId inválido.' }, { status: 400 });
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      const [curRaw] = await conn.query(
        'SELECT id, is_featured FROM stock_items WHERE id = ? LIMIT 1',
        [idNum],
      );
      const cur = (curRaw as Array<{ id: number; is_featured: number }>)[0] ?? null;
      if (!cur) {
        return NextResponse.json({ ok: false, error: 'Stock item no encontrado.' }, { status: 404 });
      }

      return NextResponse.json({ ok: true, stockItemId: idNum, isFeatured: Number(cur.is_featured) === 1 });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('GET /api/admin/stock/[stockItemId]/featured error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}