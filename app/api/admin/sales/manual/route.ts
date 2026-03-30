// app/api/admin/sales/manual/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

// Payload que esperamos recibir desde el panel admin
type ManualSaleItemPayload = {
  stockItemId: number;
  quantity: number;
};

type ManualSalePayload = {
  storeSlug: string; // ej: 'single-planet'
  channel?: string;  // ej: 'admin-panel'
  items: ManualSaleItemPayload[];
  notes?: string;
};

// Fila de stock_items que leemos desde la BD
type DbStockItemRow = {
  id: number;
  store_id: number;
  quantity: number;
  price_cents: number; // entero CLP (lo usamos tal cual)
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ManualSalePayload;

    const storeSlug = body.storeSlug?.trim();
    const channel = body.channel ?? 'admin-panel';
    const notes = body.notes ?? null;
    const items = body.items ?? [];

    if (!storeSlug) {
      return NextResponse.json(
        { ok: false, error: 'Falta storeSlug.' },
        { status: 400 },
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'La venta debe tener al menos un ítem.' },
        { status: 400 },
      );
    }

    // Validación básica de items
    for (const it of items) {
      if (!it.stockItemId || it.quantity <= 0) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Cada ítem debe tener stockItemId y quantity > 0.',
          },
          { status: 400 },
        );
      }
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      // 1) Buscar tienda por slug
      const [storeRowsRaw] = await conn.query(
        'SELECT id FROM stores WHERE slug = ? LIMIT 1',
        [storeSlug],
      );
      const storeRows = storeRowsRaw as { id: number }[];

      const store = storeRows[0];
      if (!store) {
        throw new Error(`Store con slug "${storeSlug}" no encontrada.`);
      }
      const storeId = store.id;

      // 2) Traer todos los stock_items involucrados (con FOR UPDATE)
      const stockItemIds = items.map((it) => it.stockItemId);

      const [stockRowsRaw] = await conn.query(
        `
        SELECT
          si.id,
          si.store_id,
          si.quantity,
          si.price_cents
        FROM stock_items si
        WHERE si.id IN (?)
        FOR UPDATE
        `,
        [stockItemIds],
      );
      const stockRows = stockRowsRaw as DbStockItemRow[];

      if (stockRows.length !== stockItemIds.length) {
        throw new Error(
          'Uno o más stockItemId no existen en la base de datos.',
        );
      }

      // Validar que todos los stock_items pertenecen a esa tienda
      for (const row of stockRows) {
        if (row.store_id !== storeId) {
          throw new Error(
            `El stock_item ${row.id} no pertenece a la tienda "${storeSlug}".`,
          );
        }
      }

      // 3) Validar cantidades y calcular subtotal
      let subtotalCents = 0;

      for (const item of items) {
        const row = stockRows.find((r) => r.id === item.stockItemId);
        if (!row) {
          throw new Error(
            `stock_item_id ${item.stockItemId} no encontrado.`,
          );
        }

        if (item.quantity > row.quantity) {
          throw new Error(
            `No hay stock suficiente para el ítem ${item.stockItemId}. Disponible: ${row.quantity}, solicitado: ${item.quantity}.`,
          );
        }

        // price_cents lo usamos como entero CLP para cada unidad
        const unitPrice = row.price_cents;
        subtotalCents += unitPrice * item.quantity;
      }

      // 4) Para venta manual: comisión 0, total = subtotal
      const commissionCents = 0;
      const totalCents = subtotalCents - commissionCents;

      // 5) Insertar en sales
      const [saleResultRaw] = await conn.query(
        `
        INSERT INTO sales (
          store_id,
          type,
          channel,
          subtotal_cents,
          commission_cents,
          total_cents,
          notes
        )
        VALUES (?, 'manual', ?, ?, ?, ?, ?)
        `,
        [
          storeId,
          channel,
          subtotalCents,
          commissionCents,
          totalCents,
          notes,
        ],
      );
      const saleResult = saleResultRaw as { insertId: number };
      const saleId = saleResult.insertId;

      // 6) Insertar sale_items + actualizar stock_items + registrar en stock_sales
      for (const item of items) {
        const row = stockRows.find((r) => r.id === item.stockItemId)!;
        const unitPrice = row.price_cents;
        const itemSubtotal = unitPrice * item.quantity;

        // sale_items
        await conn.query(
          `
          INSERT INTO sale_items (
            sale_id,
            stock_item_id,
            quantity,
            unit_price_cents,
            subtotal_cents
          )
          VALUES (?, ?, ?, ?, ?)
          `,
          [saleId, row.id, item.quantity, unitPrice, itemSubtotal],
        );

        // stock_items: restar cantidad
        await conn.query(
          `
          UPDATE stock_items
          SET quantity = quantity - ?
          WHERE id = ?
          `,
          [item.quantity, row.id],
        );

        // stock_sales: para tu métrica "Vendidos"
        await conn.query(
          `
          INSERT INTO stock_sales (stock_item_id, quantity)
          VALUES (?, ?)
          `,
          [row.id, item.quantity],
        );
      }

      await conn.commit();

      return NextResponse.json({
        ok: true,
        saleId,
        storeId,
        type: 'manual',
        channel,
        subtotalCents,
        commissionCents,
        totalCents,
        items,
      });
    } catch (err) {
      await conn.rollback();

      const message =
        err instanceof Error
          ? err.message
          : 'Error interno creando la venta manual.';

      console.error('Error en /api/admin/sales/manual:', err);

      return NextResponse.json(
        { ok: false, error: message },
        { status: 500 },
      );
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('Error procesando request de venta manual:', err);
    return NextResponse.json(
      { ok: false, error: 'Error procesando la solicitud.' },
      { status: 500 },
    );
  }
}