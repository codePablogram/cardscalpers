import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

type StoreRow = { id: number };

type EventRow = {
  id: number;
  store_id: number;
  type: string;
  title: string;
  description: string | null;
  image_url: string | null;
  start_at: string; // ISO
  end_at: string | null; // ISO
  timezone: string;
  capacity: number | null;
  entry_fee_cents: number;
  requires_decklist_pdf: number;
  status: string;
  spp_enabled: number;
  spp_top_limit: number | null;
  created_at: string;
  updated_at: string;
};

type CreateEventBody = {
  storeSlug: string;
  type?: 'casual' | 'league_challenge' | 'league_cup' | 'tournament' | 'sealed' | 'other' | 'pre_release';
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  startAt: string; // ISO string
  endAt?: string | null; // ISO string
  timezone?: string;
  capacity?: number | null;
  entryFee?: number; // CLP entero
  requiresDecklistPdf?: boolean;
  status?: 'draft' | 'published' | 'closed' | 'cancelled';
  sppEnabled?: boolean;
  sppTopLimit?: number | null;
};

function toMysqlDatetime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error('Fecha inválida.');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function clampInt(n: unknown, min: number, max: number): number {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    // Para admin: permitimos pasar storeSlug por query.
    // Si no viene, por ahora usamos single-planet (igual que el resto del admin).
    const storeSlug = (searchParams.get('storeSlug') || 'single-planet').trim();

    // Filtros opcionales
    const status = (searchParams.get('status') || '').trim();
    const type = (searchParams.get('type') || '').trim();
    const q = (searchParams.get('q') || '').trim();

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // 1) Resolver store_id
      const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
      const store = (storeRaw as StoreRow[])[0];
      if (!store) {
        return NextResponse.json({ ok: false, error: `Store \"${storeSlug}\" no existe.` }, { status: 400 });
      }

      const where: string[] = ['e.store_id = ?'];
      const params: Array<string | number> = [store.id];

      if (status) {
        where.push('e.status = ?');
        params.push(status);
      }

      if (type) {
        where.push('e.type = ?');
        params.push(type);
      }

      if (q) {
        // busca por título (y opcionalmente descripción)
        where.push('(e.title LIKE ? OR e.description LIKE ?)');
        params.push(`%${q}%`, `%${q}%`);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

      // 2) Listado
      const [rowsRaw] = await conn.query(
        `
        SELECT
          e.id,
          e.store_id,
          e.type,
          e.title,
          e.description,
          e.image_url,
          e.start_at,
          e.end_at,
          e.timezone,
          e.capacity,
          e.entry_fee_cents,
          e.requires_decklist_pdf,
          e.status,
          e.created_at,
          e.updated_at
        FROM events e
        ${whereSql}
        ORDER BY e.start_at DESC, e.id DESC
        `,
        params,
      );

      // 3) Conteo de inscritos por evento (solo válidos)
      // Regla: en el admin los "inscritos" deben contar solo los que están pagados o comp (admin)
      // y nunca cancelados/refunded.
      const eventRows = rowsRaw as EventRow[];
      const eventIds = eventRows.map((r) => r.id).filter((id) => Number.isFinite(id) && id > 0);

      const countsByEvent = new Map<number, number>();

      if (eventIds.length > 0) {
        const [countsRaw] = await conn.query(
          `
          SELECT
            er.event_id AS eventId,
            COUNT(*) AS cnt
          FROM event_registrations er
          WHERE er.event_id IN (?)
            AND er.status NOT IN ('cancelled','refunded')
            AND (er.status = 'paid' OR er.is_comp = 1)
          GROUP BY er.event_id
          `,
          [eventIds],
        );

        for (const row of countsRaw as Array<{ eventId: number; cnt: number }>) {
          countsByEvent.set(Number(row.eventId), Number(row.cnt) || 0);
        }
      }

      const data = eventRows.map((r) => {
        const registeredCount = countsByEvent.get(r.id) ?? 0;
        const remainingCapacity = r.capacity === null ? null : Math.max(0, Number(r.capacity) - registeredCount);

        return {
          id: r.id,
          type: r.type,
          title: r.title,
          description: r.description,
          imageUrl: r.image_url,
          startAt: r.start_at,
          endAt: r.end_at,
          timezone: r.timezone,
          capacity: r.capacity,
          registeredCount,
          remainingCapacity,
          entryFee: Number(r.entry_fee_cents),
          entryFeeCents: Number(r.entry_fee_cents),
          requiresDecklistPdf: Boolean(r.requires_decklist_pdf),
          status: r.status,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

      return NextResponse.json({ ok: true, storeSlug, count: data.length, data });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('GET /api/admin/events error:', err);
    return NextResponse.json({ ok: false, error: 'Error interno al listar eventos.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const pool = getDbPool();

  let body: CreateEventBody;
  try {
    body = (await req.json()) as CreateEventBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  const storeSlug = (body?.storeSlug || '').trim();
  const title = (body?.title || '').trim();
  const type = (body?.type || 'casual') as CreateEventBody['type'];
  const status = (body?.status || 'draft') as CreateEventBody['status'];
  const timezone = (body?.timezone || 'America/Santiago').trim() || 'America/Santiago';

  if (!storeSlug) {
    return NextResponse.json({ ok: false, error: 'storeSlug es requerido.' }, { status: 400 });
  }
  if (!title) {
    return NextResponse.json({ ok: false, error: 'title es requerido.' }, { status: 400 });
  }
  if (!body?.startAt) {
    return NextResponse.json({ ok: false, error: 'startAt es requerido.' }, { status: 400 });
  }

  // Normalizaciones numéricas
  const entryFee = clampInt(body.entryFee ?? 0, 0, 2_000_000_000);
  const capacity = body.capacity === null || body.capacity === undefined ? null : clampInt(body.capacity, 1, 1_000_000);

  // requiresDecklistPdf
  const requiresDecklistPdf = Boolean(body.requiresDecklistPdf);

  // === Single Planet Points (SSP) ===
  const sppEnabled = Boolean(body.sppEnabled);
  const sppTopLimit =
    body.sppTopLimit === null || body.sppTopLimit === undefined
      ? null
      : clampInt(body.sppTopLimit, 1, 1024);

  if (sppEnabled && !sppTopLimit) {
    return NextResponse.json(
      { ok: false, error: 'Debes indicar hasta qué TOP suma Single Planet Points.' },
      { status: 400 },
    );
  }

  // Fechas a DATETIME
  let startAtSql: string;
  let endAtSql: string | null = null;
  try {
    startAtSql = toMysqlDatetime(body.startAt);
    if (body.endAt) endAtSql = toMysqlDatetime(body.endAt);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Fecha inválida.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }

  // Validar end >= start
  if (endAtSql) {
    const startMs = new Date(body.startAt).getTime();
    const endMs = new Date(body.endAt as string).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs < startMs) {
      return NextResponse.json({ ok: false, error: 'endAt no puede ser anterior a startAt.' }, { status: 400 });
    }
  }

  const description = body.description ?? null;

  const explicitImageUrl = (body.imageUrl ?? null);
  const trimmedImageUrl = typeof explicitImageUrl === 'string' ? explicitImageUrl.trim() : null;

  const DEFAULT_EVENT_IMAGES: Record<string, string> = {
    league_challenge: 'https://cardscalpers.s3.us-east-1.amazonaws.com/events/challenge.png',
    league_cup: 'https://cardscalpers.s3.us-east-1.amazonaws.com/events/cup.png',
  };

  const imageUrl = trimmedImageUrl || DEFAULT_EVENT_IMAGES[String(type)] || null;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1) Resolver store_id
    const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
    const store = (storeRaw as StoreRow[])[0];
    if (!store) {
      await conn.rollback();
      return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
    }

    // 2) Insert evento
    const [result] = await conn.query(
      `
      INSERT INTO events
        (store_id, type, title, description, image_url, start_at, end_at, timezone, capacity, entry_fee_cents, requires_decklist_pdf, status, spp_enabled, spp_top_limit)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        store.id,
        type,
        title,
        description,
        imageUrl,
        startAtSql,
        endAtSql,
        timezone,
        capacity,
        entryFee,
        requiresDecklistPdf ? 1 : 0,
        status,
        sppEnabled ? 1 : 0,
        sppEnabled ? sppTopLimit : null,
      ],
    );

    const insertId = (result as { insertId?: number }).insertId || 0;

    await conn.commit();

    return NextResponse.json({
      ok: true,
      id: insertId,
      storeSlug,
      event: {
        id: insertId,
        type,
        title,
        description,
        imageUrl,
        startAt: body.startAt,
        endAt: body.endAt ?? null,
        timezone,
        capacity,
        entryFee,
        entryFeeCents: entryFee,
        requiresDecklistPdf,
        status,
      },
    });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/admin/events error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno al crear evento.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  } finally {
    conn.release();
  }
}