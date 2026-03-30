import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../../../_db';

type EventRow = {
  id: number;
  store_id: number;
  game_code: string;
  type: string;
  requires_decklist_pdf: number;
  capacity: number | null;
  entry_fee_cents: number;
};

type DecklistStatus = 'upload_pending' | 'in_store' | 'physical' | 'uploaded' | 'approved' | 'rejected' | 'not_required';

type CreateAdminRegistrationBody = {
  buyerName?: string | null;
  buyerEmail?: string | null;
  buyerPhone?: string | null;

  // Admin: puede ser cortesía o pagado en tienda
  isComp?: boolean; // default false
  paidCents?: number | null; // si isComp=false, monto pagado (CLP en cents)
  adminNote?: string | null;

  // Pokémon (solo aplica a Challenge/Cup por ahora)
  playerFirstName?: string | null;
  playerLastName?: string | null;
  playerBirthDate?: string | null; // YYYY-MM-DD
  playerPopId?: string | null;

  // Si el evento requiere decklist: el admin puede marcar entrega física/en tienda
  decklistStatus?: DecklistStatus | null;
};

function parseId(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  if (i <= 0) return null;
  return i;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function normalizeString(v: unknown): string | null {
  const s = v === null || v === undefined ? '' : String(v);
  const t = s.trim();
  return t ? t : null;
}

function isPokemonCompetitiveEvent(ev: Pick<EventRow, 'game_code' | 'type'>) {
  // Hoy: solo Pokémon y solo eventos competitivos que piden identificador (PopID)
  if ((ev.game_code || '').toLowerCase() !== 'pokemon') return false;
  return ev.type === 'league_challenge' || ev.type === 'league_cup';
}

function isValidBirthDate(v: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function normalizeDecklistStatus(input: unknown): DecklistStatus | null {
  const v = normalizeString(input);
  if (!v) return null;
  const allowed: DecklistStatus[] = ['upload_pending', 'in_store', 'physical', 'uploaded', 'approved', 'rejected', 'not_required'];
  return (allowed as string[]).includes(v) ? (v as DecklistStatus) : null;
}

function clampInt(n: unknown, min: number, max: number): number {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

function parseRegistrationIdFromReq(req: NextRequest): number | null {
  // Accept `registrationId` (preferred) or `id` as query params; also accept JSON body.
  const url = new URL(req.url);
  const q1 = url.searchParams.get('registrationId');
  const q2 = url.searchParams.get('id');
  const fromQuery = q1 ?? q2;
  const parsed = parseId(fromQuery);
  return parsed;
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> | { id: string } },
) {
  const pool = getDbPool();

  // ✅ Next.js 16: params puede venir como Promise
  const resolvedParams = await Promise.resolve(ctx.params);
  const eventId = parseId(resolvedParams?.id);

  if (!eventId) {
    return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
  }

  let body: CreateAdminRegistrationBody = {};
  try {
    const raw = (await req.json()) as unknown;
    if (isRecord(raw)) body = raw as CreateAdminRegistrationBody;
  } catch {
    // body opcional
  }

  const buyerName = normalizeString(body.buyerName);
  const buyerEmail = normalizeString(body.buyerEmail);
  const buyerPhone = normalizeString(body.buyerPhone);

  // Email obligatorio (lo usamos para contacto y seguimiento)
  if (!buyerEmail) {
    return NextResponse.json({ ok: false, error: 'Email es requerido.' }, { status: 400 });
  }

  const isComp = body.isComp === true; // default false
  const adminNote = normalizeString(body.adminNote);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1) Traer evento + lock
    const [evRaw] = await conn.query(
      `
      SELECT id, store_id, game_code, type, requires_decklist_pdf, capacity, entry_fee_cents
      FROM events
      WHERE id = ?
      FOR UPDATE
      `,
      [eventId],
    );

    const ev = (evRaw as EventRow[])[0];
    if (!ev) {
      await conn.rollback();
      return NextResponse.json({ ok: false, error: 'Evento no existe.' }, { status: 404 });
    }

    // 2) Validar cupos (si tiene capacity)
    if (ev.capacity !== null) {
      const [countRaw] = await conn.query(
        `SELECT COUNT(*) AS c FROM event_registrations WHERE event_id = ? AND status = 'paid'`,
        [eventId],
      );
      const c = Number((countRaw as Array<{ c: number }>)[0]?.c || 0);
      if (c >= ev.capacity) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'Evento sin cupos disponibles.' }, { status: 400 });
      }
    }

    // 3) Determinar si este evento requiere datos de jugador (PopID) y decklist
    const requiresDeck = Boolean(ev.requires_decklist_pdf);

    // decklistStatus final (nunca usamos "missing"; si requiere, por defecto queda pendiente de upload)
    let decklistStatus: DecklistStatus = requiresDeck ? 'upload_pending' : 'not_required';
    const requestedDecklistStatus = normalizeDecklistStatus(body.decklistStatus);
    if (requiresDeck && (requestedDecklistStatus === 'in_store' || requestedDecklistStatus === 'physical')) {
      decklistStatus = requestedDecklistStatus;
    }

    // 3.5) Si es Challenge/Cup Pokémon, crear/obtener player + PopID y amarrarlo a la inscripción
    let playerId: number | null = null;
    let playerIdentifierId: number | null = null;

    if (isPokemonCompetitiveEvent(ev)) {
      const firstName = normalizeString(body.playerFirstName);
      const lastName = normalizeString(body.playerLastName);
      const birthDate = normalizeString(body.playerBirthDate);
      const popId = normalizeString(body.playerPopId);

      if (!firstName) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'Nombre es requerido.' }, { status: 400 });
      }
      if (!lastName) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'Apellido es requerido.' }, { status: 400 });
      }
      if (!birthDate || !isValidBirthDate(birthDate)) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: 'Fecha de nacimiento inválida. Usa formato YYYY-MM-DD.' },
          { status: 400 },
        );
      }
      if (!popId) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'PopID es requerido.' }, { status: 400 });
      }

      // 1) ¿Existe ya el identificador global? (PopID es único por juego+tipo+valor)
      const [piRaw] = await conn.query(
        `
        SELECT id, player_id
        FROM player_identifiers
        WHERE game_code = 'pokemon' AND id_type = 'popid' AND id_value = ?
        LIMIT 1
        FOR UPDATE
        `,
        [popId],
      );

      const existingPi = (piRaw as Array<{ id: number; player_id: number }>)[0];

      if (existingPi) {
        playerIdentifierId = existingPi.id;
        playerId = existingPi.player_id;
      } else {
        // 2) Obtener/crear player dentro de la tienda del evento.
        //    Nota: el PopID es global (player_identifiers). Si el PopID ya existe, usamos su player.
        //    Si el PopID NO existe, creamos/buscamos un player por (store_id + email) para esta tienda.
        const [pExistingRaw] = await conn.query(
          `
          SELECT id
          FROM players
          WHERE store_id = ? AND email = ?
          LIMIT 1
          FOR UPDATE
          `,
          [ev.store_id, buyerEmail],
        );

        const existingPlayer = (pExistingRaw as Array<{ id: number }>)[0];

        if (existingPlayer?.id) {
          playerId = existingPlayer.id;

          // Mantener datos del jugador relativamente actualizados (sin ser invasivos)
          await conn.query(
            `
            UPDATE players
            SET first_name = ?, last_name = ?, birth_date = ?
            WHERE id = ?
            `,
            [firstName, lastName, birthDate, playerId],
          );
        } else {
          // Crear player
          const [pIns] = await conn.query(
            `
            INSERT INTO players (store_id, first_name, last_name, email, birth_date)
            VALUES (?, ?, ?, ?, ?)
            `,
            [ev.store_id, firstName, lastName, buyerEmail, birthDate],
          );

          playerId = (pIns as { insertId?: number }).insertId || null;
          if (!playerId) {
            await conn.rollback();
            return NextResponse.json({ ok: false, error: 'No se pudo crear el player.' }, { status: 500 });
          }
        }

        // 3) Crear identificador (PopID) para ese player
        const [piIns] = await conn.query(
          `
          INSERT INTO player_identifiers (player_id, game_code, id_type, id_value)
          VALUES (?, 'pokemon', 'popid', ?)
          `,
          [playerId, popId],
        );

        playerIdentifierId = (piIns as { insertId?: number }).insertId || null;
        if (!playerIdentifierId) {
          await conn.rollback();
          return NextResponse.json({ ok: false, error: 'No se pudo crear el identificador (PopID).' }, { status: 500 });
        }
      }

      // En eventos Pokémon, si el admin no pasó buyerName, lo completamos desde el jugador
      // (solo para mantener consistencia visual)
      if (!buyerName) {
        // eslint-disable-next-line no-param-reassign
        body.buyerName = `${firstName} ${lastName}`.trim();
      }
    }

    // 4) Insert registro
    // En admin: siempre queda como "paid" (inscrito confirmado).
    // - cortesía => paid_cents = 0
    // - pagado en tienda => paid_cents = monto pagado
    const status = 'paid';

    const fallbackFee = clampInt(ev.entry_fee_cents ?? 0, 0, 2_000_000_000);
    const requestedPaid = body.paidCents === null || body.paidCents === undefined
      ? null
      : clampInt(body.paidCents, 0, 2_000_000_000);

    const paidCents = isComp ? 0 : (requestedPaid !== null ? requestedPaid : fallbackFee);

    const finalBuyerName = normalizeString(body.buyerName) ?? buyerName;

    // 4.1) Re-activar inscripción cancelada (solo si tenemos player_identifier_id)
    // Esto permite “eliminar” (cancelled) y luego volver a inscribir al mismo jugador sin crear filas nuevas.
    let registrationId = 0;
    let revived = false;

    if (playerIdentifierId) {
      const [revRaw] = await conn.query(
        `
        SELECT id
        FROM event_registrations
        WHERE event_id = ? AND player_identifier_id = ? AND status = 'cancelled'
        LIMIT 1
        FOR UPDATE
        `,
        [eventId, playerIdentifierId],
      );

      const rev = (revRaw as Array<{ id: number }>)[0];
      if (rev?.id) {
        registrationId = Number(rev.id);
        revived = true;

        await conn.query(
          `
          UPDATE event_registrations
          SET
            player_id = ?,
            buyer_name = ?,
            buyer_email = ?,
            buyer_phone = ?,
            source = 'admin',
            is_comp = ?,
            admin_note = ?,
            status = 'paid',
            paid_cents = ?,
            decklist_status = ?,
            updated_at = NOW()
          WHERE id = ?
          `,
          [
            playerId,
            finalBuyerName,
            buyerEmail,
            buyerPhone,
            isComp ? 1 : 0,
            adminNote,
            paidCents,
            decklistStatus,
            registrationId,
          ],
        );
      }
    }

    // 4.2) Si no había una cancelada que revivir, creamos una nueva
    if (!registrationId) {
      const [insRaw] = await conn.query(
        `
        INSERT INTO event_registrations
          (
            event_id,
            player_id,
            player_identifier_id,
            buyer_name,
            buyer_email,
            buyer_phone,
            source,
            is_comp,
            admin_note,
            status,
            paid_cents,
            decklist_status
          )
        VALUES
          (?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?)
        `,
        [
          eventId,
          playerId,
          playerIdentifierId,
          finalBuyerName,
          buyerEmail,
          buyerPhone,
          isComp ? 1 : 0,
          adminNote,
          status,
          paidCents,
          decklistStatus,
        ],
      );

      registrationId = (insRaw as { insertId?: number }).insertId || 0;
      if (!registrationId) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: 'No se pudo crear la inscripción.' }, { status: 500 });
      }
    }

    // Si fue pagado en tienda, registramos el pago (esto alimenta recaudación/auditoría)
    if (!isComp && paidCents > 0) {
      await conn.query(
        `
        INSERT INTO event_payments (registration_id, provider, provider_ref, amount_cents, currency, status)
        VALUES (?, 'in_store', NULL, ?, 'CLP', 'paid')
        `,
        [registrationId, paidCents],
      );
    }

    await conn.commit();

    return NextResponse.json({
      ok: true,
      registrationId,
      eventId,
      status,
      paidCents,
      isComp,
      decklistStatus,
      revived,
      paymentRecorded: !isComp && paidCents > 0,
    });
  } catch (err: unknown) {
    await conn.rollback();

    // MySQL duplicate key (ej: uq_event_player_identifier)
    const isDup =
      typeof err === 'object' &&
      err !== null &&
      (
        (err as { code?: string }).code === 'ER_DUP_ENTRY' ||
        (err as { errno?: number }).errno === 1062 ||
        (err as { sqlState?: string }).sqlState === '23000'
      );

    if (isDup) {
      return NextResponse.json(
        { ok: false, error: 'Ese jugador (identificador) ya está inscrito en este evento.' },
        { status: 400 },
      );
    }

    console.error('POST /api/admin/events/[id]/registrations error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno al registrar inscripción admin.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  } finally {
    conn.release();
  }
}
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> | { id: string } },
) {
  const pool = getDbPool();

  // ✅ Next.js 16: params puede venir como Promise
  const resolvedParams = await Promise.resolve(ctx.params);
  const eventId = parseId(resolvedParams?.id);

  if (!eventId) {
    return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
  }

  // 1) registrationId por querystring
  let registrationId = parseRegistrationIdFromReq(req);

  // 2) fallback: registrationId en body JSON
  if (!registrationId) {
    try {
      const raw = (await req.json()) as unknown;
      if (isRecord(raw)) {
        const v = (raw as Record<string, unknown>).registrationId ?? (raw as Record<string, unknown>).id;
        registrationId = parseId(v);
      }
    } catch {
      // ignore
    }
  }

  if (!registrationId) {
    return NextResponse.json({ ok: false, error: 'registrationId es requerido.' }, { status: 400 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock de la inscripción y validación de pertenencia al evento
    const [regRaw] = await conn.query(
      `
      SELECT id, event_id, status
      FROM event_registrations
      WHERE id = ?
      FOR UPDATE
      `,
      [registrationId],
    );

    const reg = (regRaw as Array<{ id: number; event_id: number; status: string }>)[0];

    if (!reg) {
      await conn.rollback();
      return NextResponse.json({ ok: false, error: 'Inscripción no existe.' }, { status: 404 });
    }

    if (Number(reg.event_id) !== eventId) {
      await conn.rollback();
      return NextResponse.json({ ok: false, error: 'Inscripción no pertenece a este evento.' }, { status: 400 });
    }

    // Si ya está cancelada, respondemos OK idempotente
    if (String(reg.status) === 'cancelled') {
      await conn.commit();
      return NextResponse.json({ ok: true, registrationId, eventId, alreadyCancelled: true });
    }

    // Cancelamos (soft delete) para mantener auditoría.
    await conn.query(
      `
      UPDATE event_registrations
      SET status = 'cancelled',
          updated_at = NOW()
      WHERE id = ?
      `,
      [registrationId],
    );

    // Si existe pago asociado, lo marcamos como cancelled (sin borrar historial)
    // (Al re-inscribir, se generará un nuevo pago 'paid' si corresponde)
    await conn.query(
      `
      UPDATE event_payments
      SET status = 'cancelled', updated_at = NOW()
      WHERE registration_id = ? AND status = 'paid'
      `,
      [registrationId],
    );

    await conn.commit();

    return NextResponse.json({ ok: true, registrationId, eventId });
  } catch (err: unknown) {
    await conn.rollback();
    console.error('DELETE /api/admin/events/[id]/registrations error:', err);
    const msg = err instanceof Error ? err.message : 'Error interno eliminando inscripción.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  } finally {
    conn.release();
  }
}