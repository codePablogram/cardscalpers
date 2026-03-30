// app/api/admin/stock/[stockItemId]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

const pool = getDbPool();

// En Next 16 params es un Promise, así que lo tipamos así:
type ParamsContext = {
  params: Promise<{ stockItemId: string }>;
};

type PutBody = {
  quantity?: number;
  price?: number; // CLP entero, lo guardamos en price_cents
  languageCode?: string;
  conditionCode?: string;
  isFeatured?: boolean;
};

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}

export async function PUT(req: NextRequest, { params }: ParamsContext) {
  try {
    const { stockItemId } = await params;

    const idNum = Number(stockItemId);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      return NextResponse.json({ error: 'stockItemId inválido.' }, { status: 400 });
    }

    let body: PutBody | null = null;
    try {
      body = (await req.json()) as PutBody;
    } catch {
      body = null;
    }

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
    }

    const { quantity, price, languageCode, conditionCode, isFeatured } = body;

    const hasStockEditFields =
      quantity !== undefined ||
      price !== undefined ||
      languageCode !== undefined ||
      conditionCode !== undefined;

    const hasFeaturedField = isFeatured !== undefined;

    // Si NO viene nada útil:
    if (!hasStockEditFields && !hasFeaturedField) {
      return NextResponse.json({ error: 'No hay campos para actualizar.' }, { status: 400 });
    }

    // -----------------------------
    // MODO B: solo toggle destacado
    // -----------------------------
    if (!hasStockEditFields && hasFeaturedField) {
      if (!isBool(isFeatured)) {
        return NextResponse.json({ error: 'isFeatured debe ser boolean.' }, { status: 400 });
      }

      const [result] = await pool.execute(
        `
        UPDATE stock_items
        SET is_featured = ?
        WHERE id = ?
        `,
        [isFeatured ? 1 : 0, idNum],
      );

      const { affectedRows } = result as { affectedRows?: number };
      if (!affectedRows) {
        return NextResponse.json({ error: 'Stock item no encontrado.' }, { status: 404 });
      }

      return NextResponse.json({ ok: true });
    }

    // -----------------------------
    // MODO A: editar stock completo
    // -----------------------------
    // Validaciones básicas
    if (!Number.isInteger(quantity ?? NaN) || (quantity as number) <= 0) {
      return NextResponse.json({ error: 'La cantidad debe ser un entero mayor a 0.' }, { status: 400 });
    }

    if (!Number.isInteger(price ?? NaN) || (price as number) <= 0) {
      return NextResponse.json({ error: 'El precio debe ser un entero mayor a 0.' }, { status: 400 });
    }

    if (!languageCode || !conditionCode) {
      return NextResponse.json({ error: 'Faltan idioma o condición.' }, { status: 400 });
    }

    // Si viene isFeatured junto con el edit completo, también lo guardamos
    let query = `
      UPDATE stock_items
      SET
        quantity       = ?,
        price_cents    = ?,
        language_code  = ?,
        condition_code = ?
    `;
    const paramsArr: any[] = [quantity, price, languageCode, conditionCode];

    if (hasFeaturedField) {
      if (!isBool(isFeatured)) {
        return NextResponse.json({ error: 'isFeatured debe ser boolean.' }, { status: 400 });
      }
      query += `, is_featured = ?`;
      paramsArr.push(isFeatured ? 1 : 0);
    }

    query += ` WHERE id = ?`;
    paramsArr.push(idNum);

    const [result] = await pool.execute(query, paramsArr);

    const { affectedRows } = result as { affectedRows?: number };
    if (!affectedRows) {
      return NextResponse.json({ error: 'Stock item no encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error en PUT /api/admin/stock/[stockItemId]:', err);
    return NextResponse.json({ error: 'Error interno al actualizar el stock.' }, { status: 500 });
  }
}