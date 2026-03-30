// app/api/admin/events/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../_db';

type UnknownRecord = Record<string, unknown>;

function isRecord(v: unknown): v is UnknownRecord {
  return typeof v === 'object' && v !== null;
}

function normalizeString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function toNullableInt(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : null;
}

function toBoolInt(v: unknown): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v ? 1 : 0;
  const s = normalizeString(v);
  if (!s) return 0;
  if (s === '1' || s.toLowerCase() === 'true' || s.toLowerCase() === 'yes') return 1;
  return 0;
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

// Accepts:
// - "YYYY-MM-DD HH:mm" or "YYYY-MM-DD HH:mm:ss"
// - ISO: "YYYY-MM-DDTHH:mm:ss.sssZ" (or without Z)
// - UI format: "MM/DD/YYYY, HH:mm AM" (like your modal)
function parseToMysqlDateTime(input: unknown): string | null {
  const s = normalizeString(input);
  if (!s) return null;

  // MySQL-ish
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    return s.length === 16 ? `${s}:00` : s;
  }

  // ISO-ish
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    // We want a stable pattern for DB. We'll take the date/time components as-is when possible.
    // Example: 2026-02-21T10:00 -> 2026-02-21 10:00:00
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (m) {
      const [, y, mo, d, hh, mm] = m;
      return `${y}-${mo}-${d} ${hh}:${mm}:00`;
    }
  }

  // UI: MM/DD/YYYY, HH:mm AM/PM
  const m2 = s.match(/^(\d{2})\/(\d{2})\/(\d{4}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m2) {
    const [, mmS, ddS, yyyyS, hhS, minS, apS] = m2;
    const mm = Number(mmS);
    const dd = Number(ddS);
    const yyyy = Number(yyyyS);
    let hh = Number(hhS);
    const min = Number(minS);
    const ap = apS.toUpperCase();

    if (!Number.isFinite(mm) || !Number.isFinite(dd) || !Number.isFinite(yyyy) || !Number.isFinite(hh) || !Number.isFinite(min)) {
      return null;
    }
    if (mm < 1 || mm > 12) return null;
    if (dd < 1 || dd > 31) return null;
    if (hh < 1 || hh > 12) return null;
    if (min < 0 || min > 59) return null;

    // convert to 24h
    if (ap === 'AM') {
      if (hh === 12) hh = 0;
    } else {
      if (hh !== 12) hh += 12;
    }

    return `${yyyy}-${pad2(mm)}-${pad2(dd)} ${pad2(hh)}:${pad2(min)}:00`;
  }

  return null;
}

const ALLOWED_EVENT_STATUS = new Set(['draft', 'published', 'closed', 'cancelled']);
const ALLOWED_EVENT_TYPES = new Set([
  'casual',
  'league_challenge',
  'league_cup',
  'tournament',
  'sealed',
  'other',
  'pre_release',
]);

type StoreRow = { id: number };

type EventRow = {
  id: number;
  store_id: number;
  type: string;
  title: string;
  description: string | null;
  start_at: string;
  end_at: string | null;
  timezone: string;
  capacity: number | null;
  entry_fee_cents: number;
  requires_decklist_pdf: number;
  image_url: string | null;
  status: string;  
  spp_enabled: number;
  spp_top_limit: number | null;
  spp_top_cut: number | null;
  created_at: string;
  updated_at: string;
};

type RegRow = {
  id: number;
  event_id: number;
  player_id: number | null;
  player_identifier_id: number | null;
  identifier_value?: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded';
  paid_cents: number;
  decklist_pdf_url: string | null;
  decklist_uploaded_at: string | null;
  decklist_status:
    | 'not_required'
    | 'missing'
    | 'uploaded'
    | 'approved'
    | 'rejected';
  decklist_notes: string | null;
  created_at: string;
  updated_at: string;
};

function parseId(param: string | undefined): number | null {
  const n = Number(param);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

type RouteParams = { id: string };

export async function GET(
  req: NextRequest,
  ctx: { params: RouteParams | Promise<RouteParams> },
) {
  try {
    // Next.js (dynamic APIs): `params` can be a Promise in newer versions
    const resolvedParams = await ctx.params;
    const eventId = parseId(resolvedParams.id);
    if (!eventId) {
      return NextResponse.json(
        { ok: false, error: 'ID inválido.' },
        { status: 400 },
      );
    }

    const { searchParams } = new URL(req.url);
    const storeSlug = (searchParams.get('storeSlug') || 'single-planet').trim();

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // store_id
      const [storeRaw] = await conn.query(
        'SELECT id FROM stores WHERE slug = ? LIMIT 1',
        [storeSlug],
      );
      const store = (storeRaw as StoreRow[])[0];
      if (!store) {
        return NextResponse.json(
          { ok: false, error: `Store "${storeSlug}" no existe.` },
          { status: 400 },
        );
      }

      // evento
      const [eventRaw] = await conn.query(
        `
        SELECT
          e.id, e.store_id, e.type, e.title, e.description,
          e.start_at, e.end_at, e.timezone, e.capacity,
          e.entry_fee_cents, e.requires_decklist_pdf, e.image_url, e.status,
          e.spp_enabled, e.spp_top_limit, e.spp_top_cut,
          e.created_at, e.updated_at
        FROM events e
        WHERE e.id = ? AND e.store_id = ?
        LIMIT 1
        `,
        [eventId, store.id],
      );

      const ev = (eventRaw as EventRow[])[0];
      if (!ev) {
        return NextResponse.json(
          { ok: false, error: 'Evento no encontrado.' },
          { status: 404 },
        );
      }
      // winners
      const [winnersRaw] = await conn.query(
        `
        SELECT
          id,
          event_id,
          player_identifier_id,
          identifier_value,
          placement,
          created_at
        FROM event_winners
        WHERE event_id = ?
        ORDER BY placement ASC, id ASC
        `,
        [eventId],
      );

      const winners = (winnersRaw as Array<{
        id: number;
        event_id: number;
        player_identifier_id: number | null;
        identifier_value: string;
        placement: number;
        created_at: string;
      }>).map((w) => ({
        id: Number(w.id),
        eventId: Number(w.event_id),
        playerIdentifierId: w.player_identifier_id === null ? null : Number(w.player_identifier_id),
        identifierValue: w.identifier_value,
        placement: Number(w.placement),
        createdAt: w.created_at,
      }));

      // Build quick lookup maps for UI badges
      const winnerByIdentifierId = new Map<number, number>();
      const winnerByIdentifierValue = new Map<string, number>();

      for (const w of winners) {
        if (typeof w.playerIdentifierId === 'number') {
          winnerByIdentifierId.set(w.playerIdentifierId, w.placement);
        }
        if (w.identifierValue) {
          winnerByIdentifierValue.set(String(w.identifierValue), w.placement);
        }
      }

      // registros (inscritos/compras)
      const [regsRaw] = await conn.query(
        `
        SELECT
          r.id, r.event_id, r.player_id, r.player_identifier_id,
          pi.id_value AS identifier_value,
          r.buyer_name, r.buyer_email, r.buyer_phone,
          r.status, r.paid_cents,
          r.decklist_pdf_url, r.decklist_uploaded_at, r.decklist_status, r.decklist_notes,
          r.created_at, r.updated_at
        FROM event_registrations r
        LEFT JOIN player_identifiers pi
          ON pi.id = r.player_identifier_id
        WHERE r.event_id = ? AND r.status <> 'cancelled'
        ORDER BY r.id DESC
        `,
        [eventId],
      );

      const regs = regsRaw as RegRow[];

      // resumen simple
      const totals = regs.reduce(
        (acc, r) => {
          acc.total += 1;
          if (r.status === 'paid') acc.paid += 1;
          if (r.status === 'pending') acc.pending += 1;
          if (r.status === 'cancelled') acc.cancelled += 1;
          if (r.status === 'refunded') acc.refunded += 1;

          const deckMissing =
            r.decklist_status === 'missing' || r.decklist_status === 'rejected';
          const deckUploaded =
            r.decklist_status === 'uploaded' || r.decklist_status === 'approved';

          if (ev.requires_decklist_pdf) {
            if (deckMissing) acc.deckMissing += 1;
            if (deckUploaded) acc.deckUploaded += 1;
          }
          return acc;
        },
        {
          total: 0,
          paid: 0,
          pending: 0,
          cancelled: 0,
          refunded: 0,
          deckMissing: 0,
          deckUploaded: 0,
        },
      );

      return NextResponse.json({
        ok: true,
        storeSlug,
        event: {
          id: ev.id,
          type: ev.type,
          title: ev.title,
          description: ev.description,
          startAt: ev.start_at,
          endAt: ev.end_at,
          timezone: ev.timezone,
          capacity: ev.capacity,
          entryFee: Number(ev.entry_fee_cents),
          entryFeeCents: Number(ev.entry_fee_cents),
          requiresDecklistPdf: Boolean(ev.requires_decklist_pdf),
          imageUrl: ev.image_url,
          status: ev.status,
          sppEnabled: Boolean(ev.spp_enabled),
          sppTopLimit: ev.spp_top_limit === null ? null : Number(ev.spp_top_limit),
          sppTopCut: ev.spp_top_cut === null ? null : Number(ev.spp_top_cut),
          createdAt: ev.created_at,
          updatedAt: ev.updated_at,
        },
        winners,
        registrations: regs.map((r) => {
          const pid = r.player_identifier_id === null ? null : Number(r.player_identifier_id);

          // Best-effort placement lookup:
          // 1) by player_identifier_id (most reliable)
          // 2) fallback by identifier_value if registration has none (rare)
          const winnerPlacement =
            (pid !== null ? winnerByIdentifierId.get(pid) : undefined) ??
            undefined;

          return {
            id: r.id,
            eventId: r.event_id,
            playerId: r.player_id,
            playerIdentifierId: r.player_identifier_id,

            // PopID / Identifier (from player_identifiers via LEFT JOIN)
            identifierValue: (r as any).identifier_value ?? null,
            identifier_value: (r as any).identifier_value ?? null,

            // ✅ Winner/medal helpers for the page
            winnerPlacement: winnerPlacement ?? null,
            placement: winnerPlacement ?? null,
            topPlacement: winnerPlacement ?? null,

            buyerName: r.buyer_name,
            buyerEmail: r.buyer_email,
            buyerPhone: r.buyer_phone,
            status: r.status,
            paidCents: Number(r.paid_cents),
            decklistPdfUrl: r.decklist_pdf_url,
            decklistUploadedAt: r.decklist_uploaded_at,
            decklistStatus: r.decklist_status,
            decklistNotes: r.decklist_notes,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          };
        }),
        summary: totals,
      });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('GET /api/admin/events/[id] error:', err);
    return NextResponse.json(
      { ok: false, error: 'Error interno al cargar detalle del evento.' },
      { status: 500 },
    );
  }
}

export async function PUT(
  req: NextRequest,
  ctx: { params: RouteParams | Promise<RouteParams> },
) {
  try {
    const resolvedParams = await ctx.params;
    const eventId = parseId(resolvedParams.id);
    if (!eventId) {
      return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const storeSlug = (searchParams.get('storeSlug') || 'single-planet').trim();

    let body: UnknownRecord = {};
    try {
      const raw = (await req.json()) as unknown;
      if (isRecord(raw)) body = raw;
    } catch {
      // ignore
    }

    const title = normalizeString(body.title);
    const description = normalizeString(body.description);
    const type = normalizeString(body.type) || 'other';
    const status = normalizeString(body.status) || 'draft';
    const timezone = normalizeString(body.timezone) || 'America/Santiago';

    const startAt = parseToMysqlDateTime(body.startAt ?? body.start_at);
    const endAtRaw = body.endAt ?? body.end_at;
    const endAt = endAtRaw === null || endAtRaw === '' || endAtRaw === undefined
      ? null
      : parseToMysqlDateTime(endAtRaw);

    const capacity = toNullableInt(body.capacity);
    const entryFeeCents = toNullableInt(body.entryFeeCents ?? body.entry_fee_cents ?? body.entryFee ?? body.entry_fee) ?? 0;
    const requiresDecklistPdf = toBoolInt(body.requiresDecklistPdf ?? body.requires_decklist_pdf);

    // === SSP ===
    const sppEnabled = toBoolInt(body.sppEnabled ?? body.spp_enabled);
    const sppTopLimitRaw = toNullableInt(body.sppTopLimit ?? body.spp_top_limit);
    const sppTopCutRaw = toNullableInt(body.sppTopCut ?? body.spp_top_cut);

    // normalizamos rangos (ajusta si quieres)
    const sppTopLimit = sppTopLimitRaw === null ? null : Math.max(1, Math.min(1024, sppTopLimitRaw));
    const sppTopCut = sppTopCutRaw === null ? null : Math.max(1, Math.min(1024, sppTopCutRaw));

    // === WINNERS (opcional) ===
    type WinnerInput = {
      placement: number;
      playerIdentifierId: number | null;
      identifierValue: string;
    };

    const winnersInputRaw = (body.winners ?? body.eventWinners) as unknown;

    let winnersInput: WinnerInput[] | null = null;

    if (Array.isArray(winnersInputRaw)) {
      const parsed: WinnerInput[] = [];

      for (const it of winnersInputRaw) {
        if (!isRecord(it)) continue;

        const placement = toNullableInt(it.placement);
        const playerIdentifierId = toNullableInt(it.playerIdentifierId ?? it.player_identifier_id);
        const identifierValue = normalizeString(it.identifierValue ?? it.identifier_value) ?? '';

        // placement requerido (>=1)
        if (!placement || placement < 1) {
          return NextResponse.json({ ok: false, error: 'Winner inválido: placement debe ser >= 1.' }, { status: 400 });
        }

        // si no hay playerIdentifierId, al menos debe haber identifierValue
        if (!playerIdentifierId && !identifierValue) {
          return NextResponse.json(
            { ok: false, error: `Winner inválido (placement ${placement}): falta playerIdentifierId o identifierValue.` },
            { status: 400 },
          );
        }

        parsed.push({
          placement,
          playerIdentifierId: playerIdentifierId ? Number(playerIdentifierId) : null,
          identifierValue,
        });
      }

      winnersInput = parsed;
    }

    // validación: si SSP está habilitado, debe existir topLimit
    if (sppEnabled === 1 && !sppTopLimit) {
      return NextResponse.json(
        { ok: false, error: 'Debes indicar hasta qué TOP suma Single Planet Points.' },
        { status: 400 },
      );
    }

    if (!title) {
      return NextResponse.json({ ok: false, error: 'Título es requerido.' }, { status: 400 });
    }
    if (!ALLOWED_EVENT_TYPES.has(type)) {
      return NextResponse.json({ ok: false, error: 'Tipo de evento inválido.' }, { status: 400 });
    }
    if (!ALLOWED_EVENT_STATUS.has(status)) {
      return NextResponse.json({ ok: false, error: 'Estado inválido.' }, { status: 400 });
    }
    if (!startAt) {
      return NextResponse.json(
        { ok: false, error: 'Fecha/hora de inicio inválida. Usa formato ISO o "MM/DD/YYYY, HH:mm AM".' },
        { status: 400 },
      );
    }
    if (endAtRaw !== null && endAtRaw !== '' && endAtRaw !== undefined && !endAt) {
      return NextResponse.json(
        { ok: false, error: 'Fecha/hora de término inválida. Usa formato ISO o "MM/DD/YYYY, HH:mm AM".' },
        { status: 400 },
      );
    }

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // store_id
      const [storeRaw] = await conn.query(
        'SELECT id FROM stores WHERE slug = ? LIMIT 1',
        [storeSlug],
      );
      const store = (storeRaw as StoreRow[])[0];
      if (!store) {
        return NextResponse.json(
          { ok: false, error: `Store "${storeSlug}" no existe.` },
          { status: 400 },
        );
      }

      // Ensure event belongs to store
      const [eventRaw] = await conn.query(
        'SELECT id FROM events WHERE id = ? AND store_id = ? LIMIT 1',
        [eventId, store.id],
      );
      const exists = (eventRaw as Array<{ id: number }>)[0];
      if (!exists) {
        return NextResponse.json(
          { ok: false, error: 'Evento no encontrado.' },
          { status: 404 },
        );
      }

      await conn.query(
        `
        UPDATE events
        SET
          title = ?,
          description = ?,
          start_at = ?,
          end_at = ?,
          timezone = ?,
          capacity = ?,
          entry_fee_cents = ?,
          requires_decklist_pdf = ?,
          status = ?,
          spp_enabled = ?,
          spp_top_limit = ?,
          spp_top_cut = ?,
          updated_at = NOW()
        WHERE id = ? AND store_id = ?
        `,
        [
          title,
          description,
          startAt,
          endAt,
          timezone,
          capacity,
          Math.max(0, entryFeeCents),
          requiresDecklistPdf,
          status,
          sppEnabled,
          sppEnabled ? sppTopLimit : null,
          sppEnabled ? sppTopCut : null,
          eventId,
          store.id,
        ],
      );

      // === GUARDAR WINNERS (si vienen en el body) ===
    if (winnersInput !== null) {
      // borra los winners anteriores del evento
      await conn.query('DELETE FROM event_winners WHERE event_id = ?', [eventId]);

      // inserta los nuevos (si hay)
      if (winnersInput.length > 0) {
        const values = winnersInput.map((w) => [
          eventId,
          w.playerIdentifierId,
          w.identifierValue,
          w.placement,
        ]);

        await conn.query(
          `
          INSERT INTO event_winners (
            event_id,
            player_identifier_id,
            identifier_value,
            placement
          )
          VALUES ?
          `,
          [values],
        );
      }
    }

      const [updatedRaw] = await conn.query(
        `
        SELECT
          e.id, e.store_id, e.type, e.title, e.description,
          e.start_at, e.end_at, e.timezone, e.capacity,
          e.entry_fee_cents, e.requires_decklist_pdf, e.image_url, e.status,
          e.spp_enabled, e.spp_top_limit, e.spp_top_cut,
          e.created_at, e.updated_at
        FROM events e
        WHERE e.id = ? AND e.store_id = ?
        LIMIT 1
        `,
        [eventId, store.id],
      );

      const ev = (updatedRaw as EventRow[])[0];
      if (!ev) {
        return NextResponse.json(
          { ok: false, error: 'No se pudo leer el evento actualizado.' },
          { status: 500 },
        );
      }

      return NextResponse.json({
        ok: true,
        storeSlug,
        event: {
          id: ev.id,
          type: ev.type,
          title: ev.title,
          description: ev.description,
          startAt: ev.start_at,
          endAt: ev.end_at,
          timezone: ev.timezone,
          capacity: ev.capacity,
          entryFee: Number(ev.entry_fee_cents),
          entryFeeCents: Number(ev.entry_fee_cents),
          requiresDecklistPdf: Boolean(ev.requires_decklist_pdf),
          imageUrl: ev.image_url,
          status: ev.status,

          sppEnabled: Boolean(ev.spp_enabled),
          sppTopLimit: ev.spp_top_limit === null ? null : Number(ev.spp_top_limit),
          sppTopCut: ev.spp_top_cut === null ? null : Number(ev.spp_top_cut),

          createdAt: ev.created_at,
          updatedAt: ev.updated_at,
        },
      });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('PUT /api/admin/events/[id] error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno actualizando evento.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: RouteParams | Promise<RouteParams> },
) {
  try {
    const resolvedParams = await ctx.params;
    const eventId = parseId(resolvedParams.id);
    if (!eventId) {
      return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const storeSlug = (searchParams.get('storeSlug') || 'single-planet').trim();

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // store_id
      const [storeRaw] = await conn.query(
        'SELECT id FROM stores WHERE slug = ? LIMIT 1',
        [storeSlug],
      );
      const store = (storeRaw as StoreRow[])[0];
      if (!store) {
        return NextResponse.json(
          { ok: false, error: `Store "${storeSlug}" no existe.` },
          { status: 400 },
        );
      }

      // Ensure event belongs to store
      const [eventRaw] = await conn.query(
        'SELECT id, status FROM events WHERE id = ? AND store_id = ? LIMIT 1',
        [eventId, store.id],
      );
      const ev = (eventRaw as Array<{ id: number; status: string }>)[0] ?? null;
      if (!ev) {
        return NextResponse.json(
          { ok: false, error: 'Evento no encontrado.' },
          { status: 404 },
        );
      }

      // If there are registrations (active people enrolled), do NOT allow deletion.
      // We consider "enrolled" any registration that is not cancelled/refunded.
      const [cntRegsRaw] = await conn.query(
        "SELECT COUNT(*) AS n FROM event_registrations WHERE event_id = ? AND status NOT IN ('cancelled','refunded')",
        [eventId],
      );
      const regsCount = Number((cntRegsRaw as Array<{ n: number }>)[0]?.n ?? 0);

      if (regsCount > 0) {
        return NextResponse.json(
          {
            ok: false,
            error: `No se puede eliminar este evento porque tiene ${regsCount} inscripción(es) activa(s). Cancela las inscripciones primero.`,
            eventId,
            registrations: regsCount,
          },
          { status: 409 },
        );
      }

      // If already cancelled and has no active registrations, deletion is allowed.

      // No ACTIVE registrations: we may hard-delete.
      // IMPORTANT: The FK on event_registrations is ON DELETE RESTRICT,
      // so even cancelled/refunded rows will block deleting the event.
      // Since we already validated there are no active registrations,
      // we can safely remove ALL registrations for this event.

      // Clean children first.
      await conn.query('DELETE FROM event_winners WHERE event_id = ?', [eventId]);

      // Remove ALL registrations (including cancelled/refunded) to satisfy FK restriction.
      await conn.query('DELETE FROM event_registrations WHERE event_id = ?', [eventId]);

      // Also remove any SPP ledger lines that were created strictly for this event (optional).
      // NOTE: If you prefer full audit, keep this commented out.
      // await conn.query(
      //   "DELETE FROM store_points_ledger WHERE store_id = ? AND source_type = 'event' AND source_id = ?",
      //   [store.id, eventId],
      // );

      await conn.query('DELETE FROM events WHERE id = ? AND store_id = ? LIMIT 1', [eventId, store.id]);

      return NextResponse.json(
        { ok: true, cancelled: false, hardDeleted: true, eventId },
        { status: 200 },
      );
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('DELETE /api/admin/events/[id] error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno eliminando evento.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}