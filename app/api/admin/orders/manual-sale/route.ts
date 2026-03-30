// app/api/admin/orders/manual-sale/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';
import type { ResultSetHeader } from 'mysql2/promise';

type DiscountPayload =
  | { type: 'percent'; value: number; reason?: string }
  | { type: 'amount'; value: number; reason?: string };

type ManualSaleBody = {
  storeSlug: string;
  channel: 'store' | 'web';
  note?: string;
  discount?: DiscountPayload; // ✅ NUEVO
  items: {
    stockItemId: number;
    quantity: number;
    unitPrice: number; // CLP entero
  }[];
};

type StoreRow = { id: number };

type StockItemRow = {
  id: number;
  store_id: number;
  quantity: number;
  price_cents: number;
};

function clampInt(n: number, min: number, max: number) {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

export async function POST(req: NextRequest) {
  const pool = getDbPool();

  let body: ManualSaleBody;
  try {
    body = (await req.json()) as ManualSaleBody;
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }

  if (!body.storeSlug) {
    return NextResponse.json({ error: 'storeSlug es requerido.' }, { status: 400 });
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: 'La venta debe tener al menos 1 ítem.' }, { status: 400 });
  }

  // items válidos
  const validItems = body.items.filter(
    (i) =>
      Number.isFinite(i.stockItemId) &&
      i.stockItemId > 0 &&
      Number.isFinite(i.quantity) &&
      i.quantity > 0 &&
      Number.isFinite(i.unitPrice) &&
      i.unitPrice > 0,
  );

  if (validItems.length === 0) {
    return NextResponse.json({ error: 'No hay ítems válidos en la venta.' }, { status: 400 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1) Store por slug
    const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [
      body.storeSlug,
    ]);
    const store = (storeRaw as StoreRow[])[0];

    if (!store) {
      await conn.rollback();
      return NextResponse.json(
        { error: `Store con slug "${body.storeSlug}" no encontrada.` },
        { status: 400 },
      );
    }

    const storeId = store.id;

    // 2) Stock items involucrados (FOR UPDATE)
    const stockItemIds = validItems.map((it) => it.stockItemId);
    const placeholders = stockItemIds.map(() => '?').join(',');
    const params: (number | string)[] = [storeId, ...stockItemIds];

    const [stockRaw] = await conn.query(
      `
      SELECT si.id, si.store_id, si.quantity, si.price_cents
      FROM stock_items si
      WHERE si.store_id = ?
        AND si.id IN (${placeholders})
      FOR UPDATE
      `,
      params,
    );

    const stockRows = stockRaw as StockItemRow[];

    if (stockRows.length !== stockItemIds.length) {
      await conn.rollback();
      return NextResponse.json(
        { error: 'Uno o más stock_items no pertenecen a la tienda o no existen.' },
        { status: 400 },
      );
    }

    const stockMap = new Map<number, StockItemRow>();
    for (const row of stockRows) stockMap.set(row.id, row);

    // 3) Validar stock suficiente
    for (const item of validItems) {
      const stock = stockMap.get(item.stockItemId);
      if (!stock) {
        await conn.rollback();
        return NextResponse.json(
          { error: `stockItemId ${item.stockItemId} no encontrado.` },
          { status: 400 },
        );
      }
      if (item.quantity > stock.quantity) {
        await conn.rollback();
        return NextResponse.json(
          {
            error: `Cantidad solicitada (${item.quantity}) supera el stock (${stock.quantity}) para stockItemId ${item.stockItemId}.`,
          },
          { status: 400 },
        );
      }
    }

    // 4) Subtotal
    const subtotalCents = validItems.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0);

    // 5) Descuento (percent o amount)
    let discountCents = 0;
    let discountReason: string | null = null;

    if (body.discount) {
      discountReason = body.discount.reason?.trim() || null;

      if (body.discount.type === 'percent') {
        const pct = clampInt(body.discount.value, 0, 100);
        discountCents = Math.round((subtotalCents * pct) / 100);
      } else if (body.discount.type === 'amount') {
        const amt = clampInt(body.discount.value, 0, subtotalCents);
        discountCents = amt;
      }
    }

    // No permitir que el descuento deje negativo
    if (discountCents > subtotalCents) discountCents = subtotalCents;

    const commissionCents = 0;
    const totalCents = subtotalCents - discountCents - commissionCents;

    // 6) receipt_number correlativo por tienda (FOR UPDATE)
    const [receiptRowsRaw] = await conn.query(
      `
      SELECT COALESCE(MAX(receipt_number), 0) AS maxReceipt
      FROM sales
      WHERE store_id = ?
      FOR UPDATE
      `,
      [storeId],
    );

    const receiptRows = receiptRowsRaw as Array<{ maxReceipt: number }>;
    const nextReceiptNumber = (Number(receiptRows?.[0]?.maxReceipt) || 0) + 1;

    // 7) Insert cabecera en sales (incluye discount + receipt)
    const saleType = body.channel === 'web' ? 'web' : 'manual';

    const [saleResult] = await conn.query(
      `
      INSERT INTO sales
        (store_id, receipt_number, type, channel, subtotal_cents, discount_cents, commission_cents, total_cents, notes, discount_reason)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        storeId,
        nextReceiptNumber,
        saleType,
        body.channel,
        subtotalCents,
        discountCents,
        commissionCents,
        totalCents,
        body.note ?? null,
        discountReason,
      ],
    );

    const saleId = (saleResult as ResultSetHeader).insertId;

    // 8) Insert detalle en sale_items
    const saleItemsValues = validItems.map(() => '(?, ?, ?, ?, ?)').join(', ');
    const saleItemsParams: (number | string)[] = [];

    for (const it of validItems) {
      const unitPriceCents = it.unitPrice;
      const lineSubtotal = it.quantity * unitPriceCents;
      saleItemsParams.push(saleId, it.stockItemId, it.quantity, unitPriceCents, lineSubtotal);
    }

    await conn.query(
      `
      INSERT INTO sale_items
        (sale_id, stock_item_id, quantity, unit_price_cents, subtotal_cents)
      VALUES ${saleItemsValues}
      `,
      saleItemsParams,
    );

    // 9) Descontar stock
    for (const it of validItems) {
      await conn.query(
        `
        UPDATE stock_items
        SET quantity = quantity - ?
        WHERE id = ? AND store_id = ?
        `,
        [it.quantity, it.stockItemId, storeId],
      );
    }

    // 10) Log en stock_sales (histórico simple de unidades vendidas por stock_item)
    // Tabla: stock_sales(id, stock_item_id, quantity, created_at)
    const stockSalesValues = validItems.map(() => '(?, ?)').join(', ');
    const stockSalesParams: number[] = [];

    for (const it of validItems) {
      stockSalesParams.push(it.stockItemId, it.quantity);
    }

    if (stockSalesParams.length > 0) {
      await conn.query(
        `
        INSERT INTO stock_sales (stock_item_id, quantity)
        VALUES ${stockSalesValues}
        `,
        stockSalesParams,
      );
    }

    await conn.commit();

    return NextResponse.json({
      ok: true,
      saleId,
      receiptNumber: nextReceiptNumber,
      subtotalCents,
      discountCents,
      commissionCents,
      totalCents,
    });
  } catch (err: unknown) {
    await conn.rollback();
    console.error('Error registrando venta manual:', err);
    const msg = err instanceof Error ? err.message : 'Error interno al registrar la venta manual.';
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    conn.release();
  }
}