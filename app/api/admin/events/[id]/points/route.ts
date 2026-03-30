import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getDbPool } from '../../../../_db';

/* ===========================
   HELPERS (auto-contained)
=========================== */
type UnknownRecord = Record<string, unknown>;

function isRecord(v: unknown): v is UnknownRecord {
  return typeof v === 'object' && v !== null;
}

function getString(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function getNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// ✅ Extrae el ID desde rutas tipo: /api/admin/events/4/points
function parseEventIdFromPath(pathname: string): number | null {
  const m = pathname.match(/\/events\/(\d+)\/points(?:\/)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeAction(v: unknown): string {
  return (typeof v === 'string' ? v : '').trim().toLowerCase();
}

function strongUniqueKey(prefix: string): string {
  // randomUUID() + timestamp => practically impossible to collide
  return `${prefix}:${Date.now()}:${randomUUID()}`;
}

/* ===========================
   HANDLER
=========================== */
export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const storeSlug = (url.searchParams.get('storeSlug') || 'single-planet').trim();

    const eventId = parseEventIdFromPath(url.pathname);
    if (!eventId) {
      return NextResponse.json({ ok: false, error: 'ID de evento inválido en la URL.' }, { status: 400 });
    }

    // body
    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }

    if (!isRecord(body)) {
      return NextResponse.json({ ok: false, error: 'Body inválido.' }, { status: 400 });
    }

    const b = body as UnknownRecord;

    // playerId requerido
    const playerId =
      getNumber(b.playerId) ??
      getNumber(b.player_id) ??
      getNumber(b.playerID) ??
      null;

    if (!playerId || playerId <= 0) {
      return NextResponse.json(
        { ok: false, error: 'Falta playerId en el body.' },
        { status: 400 },
      );
    }

    // registrationId (opcional)
    const registrationId =
      getNumber(url.searchParams.get('registrationId')) ??
      getNumber(b.registrationId) ??
      getNumber(b.registration_id) ??
      null;

    // amount (para detectar reversa)
    const amount =
      getNumber(b.amountCents) ??
      getNumber(b.amount_cents) ??
      getNumber(b.amount) ??
      getNumber(b.amount_points) ??
      getNumber(b.points) ??
      getNumber(b.pointsValue) ??
      null;

    const action = normalizeAction(b.action ?? b.pointsAction);

    // Remoción explícita o implícita
    const isRemoval =
      (typeof amount === 'number' && amount < 0) ||
      action === 'remove' ||
      action === 'delete' ||
      action === 'remove_all';

    // placement (TOP) requerido solo al asignar
    const placement =
      getNumber(b.placement) ??
      getNumber(b.topPlacement) ??
      getNumber(b.top_placement) ??
      getNumber(b.top) ??
      null;
    if (!isRemoval) {
      if (!placement || placement <= 0) {
        return NextResponse.json(
          { ok: false, error: 'Falta placement (TOP) en el body. Ej: placement: 1.' },
          { status: 400 },
        );
      }

      if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount) || amount === 0) {
        return NextResponse.json(
          { ok: false, error: 'Falta amountCents (entero) en el body. Ej: amountCents: 1000.' },
          { status: 400 },
        );
      }
    }

    // Resolver identifier para event_winners (opcional, best-effort)
    const bodyPlayerIdentifierId =
      getNumber(b.playerIdentifierId) ??
      getNumber(b.player_identifier_id) ??
      null;

    const bodyIdentifierValue =
      getString(b.identifierValue) ??
      getString(b.identifier_value) ??
      null;

    const pool = getDbPool();
    const conn = await pool.getConnection();

    try {
      // store
      const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [storeSlug]);
      const store = (storeRaw as Array<{ id: number }>)[0] ?? null;

      if (!store) {
        return NextResponse.json({ ok: false, error: `Store "${storeSlug}" no existe.` }, { status: 400 });
      }

      // evento (validar que sea de la tienda y obtener config SPP)
      const [eventRaw] = await conn.query(
        'SELECT id, store_id, spp_enabled, spp_top_limit FROM events WHERE id = ? AND store_id = ? LIMIT 1',
        [eventId, store.id],
      );

      const ev =
        (eventRaw as Array<{ id: number; store_id: number; spp_enabled: number; spp_top_limit: number | null }>)[0] ??
        null;

      if (!ev) {
        return NextResponse.json({ ok: false, error: 'Evento no encontrado.' }, { status: 404 });
      }

      // Solo si SPP enabled
      if (Number(ev.spp_enabled) !== 1) {
        return NextResponse.json(
          { ok: false, error: 'Este evento no está configurado para Single Planet Points (SPP).' },
          { status: 400 },
        );
      }

      // validar top limit (solo asignación)
      if (!isRemoval && ev.spp_top_limit !== null) {
        const lim = Number(ev.spp_top_limit);
        if (Number.isFinite(lim) && lim > 0 && typeof placement === 'number' && placement > lim) {
          return NextResponse.json(
            { ok: false, error: `TOP inválido. Este evento suma SPP solo hasta TOP ${lim}.` },
            { status: 400 },
          );
        }
      }

      // Resolver identifier desde registration si existe (mejor que confiar en body)
      let playerIdentifierId: number | null = bodyPlayerIdentifierId;
      let identifierValue: string | null = bodyIdentifierValue;

      if (registrationId) {
        const [regRaw] = await conn.query(
          `
          SELECT
            r.player_identifier_id,
            pi.id_value AS identifier_value
          FROM event_registrations r
          LEFT JOIN player_identifiers pi ON pi.id = r.player_identifier_id
          WHERE r.id = ? AND r.event_id = ?
          LIMIT 1
          `,
          [registrationId, eventId],
        );

        const reg =
          (regRaw as Array<{ player_identifier_id: number | null; identifier_value: string | null }>)[0] ??
          null;

        if (reg) {
          if (reg.player_identifier_id !== null) playerIdentifierId = Number(reg.player_identifier_id);
          if (reg.identifier_value) identifierValue = String(reg.identifier_value);
        }
      }

      if (!identifierValue) identifierValue = String(playerId);

      // event_winners requiere player_identifier_id (NOT NULL). Si vamos a ASIGNAR, debe existir.
      if (!isRemoval) {
        if (!playerIdentifierId || playerIdentifierId <= 0) {
          return NextResponse.json(
            {
              ok: false,
              error:
                'No se pudo resolver player_identifier_id para este jugador (event_winners lo requiere). Asegura que la inscripción tenga player_identifier_id.',
            },
            { status: 400 },
          );
        }
      }

      // ==========
      // DUP CHECK (ASIGNACIÓN)
      // store_points_ledger no tiene event_id: usamos source_type/source_id
      // ==========
      if (!isRemoval) {
        // 1) ya existe puntaje NETO por EVENTO?
        const [netEventRaw] = await conn.query(
          `
          SELECT COALESCE(SUM(amount_cents), 0) AS net
          FROM store_points_ledger
          WHERE store_id = ?
            AND player_id = ?
            AND source_type = 'event'
            AND source_id = ?
          `,
          [store.id, playerId, eventId],
        );
        const netEvent = Number((netEventRaw as Array<{ net: number }>)[0]?.net ?? 0);
        if (netEvent !== 0) {
          return NextResponse.json(
            {
              ok: false,
              error:
                'Este jugador ya tiene movimientos de puntos para este evento. Debes quitar puntos (reversar) antes de reasignar.',
            },
            { status: 409 },
          );
        }

        // 2) si viene registrationId, también prevenimos puntaje NETO por REGISTRATION
        if (registrationId) {
          const [netRegRaw] = await conn.query(
            `
            SELECT COALESCE(SUM(amount_cents), 0) AS net
            FROM store_points_ledger
            WHERE store_id = ?
              AND player_id = ?
              AND source_type = 'registration'
              AND source_id = ?
            `,
            [store.id, playerId, registrationId],
          );
          const netReg = Number((netRegRaw as Array<{ net: number }>)[0]?.net ?? 0);
          if (netReg !== 0) {
            return NextResponse.json(
              {
                ok: false,
                error:
                  'Este jugador ya tiene movimientos de puntos para esta inscripción. Debes quitar puntos (reversar) antes de reasignar.',
              },
              { status: 409 },
            );
          }
        }
      }

      // ==========
      // REMOCIÓN
      // ==========
      if (isRemoval) {
        await conn.beginTransaction();
        try {
          // 1) balance actual
          const [lastBalRaw] = await conn.query(
            `
            SELECT balance_after
            FROM store_points_ledger
            WHERE store_id = ? AND player_id = ?
            ORDER BY id DESC
            LIMIT 1
            `,
            [store.id, playerId],
          );
          let balance = Number((lastBalRaw as Array<{ balance_after: number }>)[0]?.balance_after ?? 0);

          // 2) net por EVENTO (estado actual del evento)
          const [netEventRaw] = await conn.query(
            `
            SELECT COALESCE(SUM(amount_cents), 0) AS net
            FROM store_points_ledger
            WHERE store_id = ?
              AND player_id = ?
              AND source_type = 'event'
              AND source_id = ?
            `,
            [store.id, playerId, eventId],
          );
          const netEvent = Number((netEventRaw as Array<{ net: number }>)[0]?.net ?? 0);

          // 3) net por REGISTRATION (si aplica)
          let netReg = 0;
          if (registrationId) {
            const [netRegRaw] = await conn.query(
              `
              SELECT COALESCE(SUM(amount_cents), 0) AS net
              FROM store_points_ledger
              WHERE store_id = ?
                AND player_id = ?
                AND source_type = 'registration'
                AND source_id = ?
              `,
              [store.id, playerId, registrationId],
            );
            netReg = Number((netRegRaw as Array<{ net: number }>)[0]?.net ?? 0);
          }

          // Si no hay nada que revertir (ni por event ni por registration), igual limpiamos winners.
          const shouldReverseEvent = Number.isFinite(netEvent) && netEvent !== 0;
          const shouldReverseReg = registrationId ? (Number.isFinite(netReg) && netReg !== 0) : false;

          const baseReasonEvent =
            typeof (b as any).reason === 'string' && (b as any).reason.trim()
              ? String((b as any).reason).trim()
              : `Reversión de puntos evento #${eventId}`;

          // 4) Insert reversal rows (trace) — NEVER DELETE
          if (shouldReverseEvent) {
            const delta = -Math.abs(netEvent);
            balance += delta;
            const uniq = `spp:event:${eventId}:player:${playerId}:rev:${Date.now()}`;

            await conn.query(
              `
              INSERT INTO store_points_ledger (
                store_id,
                player_id,
                amount_cents,
                balance_after,
                reason,
                source_type,
                source_id,
                unique_key
              ) VALUES (?, ?, ?, ?, ?, 'event', ?, ?)
              `,
              [store.id, playerId, delta, balance, baseReasonEvent, eventId, uniq],
            );
          }

          if (shouldReverseReg && registrationId) {
            const delta = -Math.abs(netReg);
            balance += delta;
            const uniq = `spp:registration:${registrationId}:player:${playerId}:rev:${Date.now()}`;

            await conn.query(
              `
              INSERT INTO store_points_ledger (
                store_id,
                player_id,
                amount_cents,
                balance_after,
                reason,
                source_type,
                source_id,
                unique_key
              ) VALUES (?, ?, ?, ?, ?, 'registration', ?, ?)
              `,
              [
                store.id,
                playerId,
                delta,
                balance,
                `Reversión de puntos inscripción #${registrationId} (evento #${eventId})`,
                registrationId,
                uniq,
              ],
            );
          }

          // 5) event_winners: esto sí se borra (estado actual)
          if (playerIdentifierId) {
            await conn.query(
              `
              DELETE FROM event_winners
              WHERE event_id = ? AND player_identifier_id = ?
              `,
              [eventId, playerIdentifierId],
            );
          } else {
            await conn.query(
              `
              DELETE FROM event_winners
              WHERE event_id = ? AND identifier_value = ?
              `,
              [eventId, identifierValue],
            );
          }

          // Si mandaron placement, también libera ese TOP
          if (typeof placement === 'number' && placement > 0) {
            await conn.query(
              `
              DELETE FROM event_winners
              WHERE event_id = ? AND placement = ?
              `,
              [eventId, placement],
            );
          }

          await conn.commit();
          return NextResponse.json({ ok: true, removed: true }, { status: 200 });
        } catch (e) {
          await conn.rollback();
          throw e;
        }
      }

      // ==========
      // ASIGNACIÓN: insertar movimiento en ledger (TRAZA) + luego registrar winner
      // (No borramos movimientos; la reversa inserta otro movimiento negativo)
      // ==========
      await conn.beginTransaction();

      try {
        // 1) balance actual
        const [lastBalRaw] = await conn.query(
          `
          SELECT balance_after
          FROM store_points_ledger
          WHERE store_id = ? AND player_id = ?
          ORDER BY id DESC
          LIMIT 1
          `,
          [store.id, playerId],
        );
        const lastBalance = Number((lastBalRaw as Array<{ balance_after: number }>)[0]?.balance_after ?? 0);

        // 2) delta (amount) y nuevo balance
        const delta = Number(amount);
        const nextBalance = lastBalance + delta;

        // 3) reason (NOT NULL)
        const reasonRaw = (b as any).reason;
        const reason = typeof reasonRaw === 'string' && reasonRaw.trim()
          ? reasonRaw.trim()
          : `Asignación de puntos evento #${eventId} (TOP ${placement})`;

        // 4) unique_key fuerte (evita colisiones incluso si reasignas muchas veces)
        const uniq = strongUniqueKey(
          `spp:event:${eventId}:player:${playerId}:award${registrationId ? `:reg:${registrationId}` : ''}`,
        );

        // 5) insert movimiento (source_type=event)
        await conn.query(
          `
          INSERT INTO store_points_ledger (
            store_id,
            player_id,
            amount_cents,
            balance_after,
            reason,
            source_type,
            source_id,
            unique_key
          ) VALUES (?, ?, ?, ?, ?, 'event', ?, ?)
          `,
          [store.id, playerId, delta, nextBalance, reason, eventId, uniq],
        );

        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      }

      // ==========
      // Winners: NO usamos UPSERT, porque uq_event_placement pisa al ganador si llega el mismo TOP.
      // Regla: un TOP solo puede ser asignado si está libre o si ya pertenece al mismo jugador.
      // Además, un jugador solo puede tener 1 placement por evento (uq_event_identifier).
      // ==========
      await conn.beginTransaction();

      try {
        // 1) TOP tomado por otro jugador?
        const [takenRaw] = await conn.query(
          `SELECT player_identifier_id FROM event_winners WHERE event_id = ? AND placement = ? LIMIT 1`,
          [eventId, placement as number],
        );

        const takenBy =
          (takenRaw as Array<{ player_identifier_id: number }>)[0]?.player_identifier_id ?? null;

        if (takenBy && takenBy !== playerIdentifierId) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, error: `TOP ${placement} ya está asignado a otro jugador.` },
            { status: 409 },
          );
        }

        // 2) El jugador ya tiene placement en este evento?
        const [existingRaw] = await conn.query(
          `SELECT placement FROM event_winners WHERE event_id = ? AND player_identifier_id = ? LIMIT 1`,
          [eventId, playerIdentifierId],
        );

        const existingPlacement =
          (existingRaw as Array<{ placement: number }>)[0]?.placement ?? null;

        if (existingPlacement && existingPlacement !== (placement as number)) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, error: `Este jugador ya tiene TOP ${existingPlacement} en este evento.` },
            { status: 409 },
          );
        }

        // 3) Insertar si está libre; si ya estaba para el mismo jugador, solo actualizamos identifier_value
        if (!takenBy) {
          await conn.query(
            `
            INSERT INTO event_winners (event_id, player_identifier_id, identifier_value, placement)
            VALUES (?, ?, ?, ?)
            `,
            [eventId, playerIdentifierId, identifierValue, placement as number],
          );
        } else {
          await conn.query(
            `
            UPDATE event_winners
            SET identifier_value = ?
            WHERE event_id = ? AND placement = ? AND player_identifier_id = ?
            `,
            [identifierValue, eventId, placement as number, playerIdentifierId],
          );
        }

        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      }

      return NextResponse.json({ ok: true, awarded: true }, { status: 200 });
    } finally {
      conn.release();
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno asignando puntos.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}