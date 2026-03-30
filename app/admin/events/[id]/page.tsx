'use client';

import { useEffect, useMemo, useRef, useState, ChangeEvent, FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
/* ===========================
   TIPOS BASE
=========================== */

type EventType =
  | 'casual'
  | 'league_challenge'
  | 'league_cup'
  | 'tournament'
  | 'sealed'
  | 'pre_release'
  | 'other';

type EventStatus = 'draft' | 'published' | 'closed' | 'cancelled';

type AdminEvent = {
  id: number;
  type: EventType | string;
  title: string;
  imageUrl?: string | null;
  description: string | null;
  startAt: string;
  endAt: string | null;
  timezone: string;
  capacity: number | null;
  entryFeeCents: number;
  requiresDecklistPdf: boolean;
  status: EventStatus | string;
  sppEnabled?: boolean;
  sppTopLimit?: number | null;
  sppTopCut?: number | null;
  createdAt: string;
  updatedAt: string;
};

type Registration = {
  id: number;
  eventId: number;
  playerId?: number | null;
  buyerName: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded' | string;
  paidCents: number;
  decklistPdfUrl: string | null;
  decklistUploadedAt: string | null;
  decklistStatus:
    | 'not_required'
    | 'missing'
    | 'uploaded'
    | 'approved'
    | 'rejected'
    | string;
  decklistNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

type Summary = {
  total: number;
  paid: number;
  pending: number;
  cancelled: number;
  refunded: number;
  deckMissing: number;
  deckUploaded: number;
};

type EventWinnerRow = {
  eventId: number;
  playerIdentifierId: number;
  identifierValue: string;
  placement: number;

  // (opcional) por si el backend responde en snake_case
  event_id?: number;
  player_identifier_id?: number;
  identifier_value?: string;
};

type WinnersApiOk = {
  ok: true;
  winners: EventWinnerRow[];
};

type WinnersApiErr = {
  ok: false;
  error?: string;
};

type WinnersApiResponse = WinnersApiOk | WinnersApiErr;

/* ===========================
   HELPERS FORMATO
=========================== */

function formatCLP(n: number) {
  return `$${Number(n || 0).toLocaleString('es-CL')}`;
}

function formatDateTime(dt: string | null | undefined) {
  if (!dt) return '-';
  const s = String(dt).replace('T', ' ').slice(0, 19);
  const [datePart, timePart] = s.split(' ');
  if (!datePart) return s;

  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return s;

  const hhmm = timePart ? timePart.slice(0, 5) : '';
  return `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}${
    hhmm ? `, ${hhmm}` : ''
  }`;
}

function typeLabel(t: string) {
  switch (t) {
    case 'league_challenge':
      return 'League Challenge';
    case 'league_cup':
      return 'League Cup';
    case 'pre_release':
      return 'Pre-release';
    case 'sealed':
      return 'Sellado';
    case 'tournament':
      return 'Torneo';
    case 'casual':
      return 'Casual';
    default:
      return t;
  }
}

function statusBadgeClass(s: string) {
  switch (s) {
    case 'published':
      return 'badge bg-success';
    case 'draft':
      return 'badge bg-secondary';
    case 'closed':
      return 'badge bg-dark';
    case 'cancelled':
      return 'badge bg-danger';
    default:
      return 'badge bg-secondary';
  }
}

function deckBadge(s: string) {
  switch (s) {
    case 'approved':
      return 'badge bg-success';
    case 'uploaded':
      return 'badge bg-primary';
    case 'missing':
      return 'badge bg-warning text-dark';
    case 'rejected':
      return 'badge bg-danger';
    case 'not_required':
      return 'badge bg-secondary';
    default:
      return 'badge bg-secondary';
  }
}

/* ===========================
   HELPERS GENÉRICOS
=========================== */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

type UnknownRecord = Record<string, unknown>;

function getString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function getNumber(v: unknown, fallback = 0): number {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string'
        ? Number(v)
        : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function pick(rec: UnknownRecord, ...keys: string[]): unknown {
  for (const k of keys) {
    if (k in rec) return rec[k];
  }
  return undefined;
}

function isPokemonEvent(type: string) {
  return type === 'league_challenge' || type === 'league_cup';
}

/* ===========================
   API RESPONSE
=========================== */

type ApiOkResponse = {
  ok: true;
  event: AdminEvent;
  registrations: Registration[];
  summary?: Summary | null;
};

type ApiErrResponse = {
  ok: false;
  error?: string;
};

type ApiResponse = ApiOkResponse | ApiErrResponse;

function parseApiResponse(json: unknown): ApiResponse {
  if (!isRecord(json)) {
    return { ok: false, error: 'Respuesta inválida del servidor.' };
  }

  if (json.ok === true) {
    return {
      ok: true,
      event: json.event as AdminEvent,
      registrations: Array.isArray(json.registrations)
        ? (json.registrations as Registration[])
        : [],
      summary: (json.summary as Summary | null | undefined) ?? null,
    };
  }

  return {
    ok: false,
    error: typeof json.error === 'string' ? json.error : undefined,
  };
}

export default function AdminEventDetailPage() {
  const params = useParams();

  // `useParams()` puede venir vacío en el primer render. Además, `id` puede venir como string o string[].
  const idStr = useMemo(() => {
    const raw = (params as Record<string, string | string[] | undefined>)?.id;
    const v = Array.isArray(raw) ? raw[0] : raw;
    return typeof v === 'string' ? v : '';
  }, [params]);

  // Validamos que sea un entero positivo (evita casos como "new", "undefined", etc.)
  const eventId = useMemo(() => {
    if (!idStr) return NaN;
    if (!/^\d+$/.test(idStr)) return NaN;
    return Number(idStr);
  }, [idStr]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  // Buscador en el listado de inscritos (para asignar puntos rápido)
  const [registrationsSearch, setRegistrationsSearch] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);

  // Admin: crear inscripción manual (pagado en tienda o cortesía)
  const [isRegOpen, setIsRegOpen] = useState(false);
  const [regMode, setRegMode] = useState<'paid_in_store' | 'comp'>('paid_in_store');

  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regNote, setRegNote] = useState('');

  // Datos jugador (Pokémon)
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regBirthDate, setRegBirthDate] = useState(''); // DD/MM/YYYY
  const [regPopId, setRegPopId] = useState('');

  // Buscar jugador existente (Pokémon)
  type PlayerSearchRow = {
    playerId: number;
    playerIdentifierId?: number | null;
    firstName: string;
    lastName: string;
    birthDate: string; // ISO YYYY-MM-DD
    popId: string;
    email?: string | null;
  };

  const [playerSearchQ, setPlayerSearchQ] = useState('');
  const [playerSearchLoading, setPlayerSearchLoading] = useState(false);
  const [playerSearchError, setPlayerSearchError] = useState<string | null>(null);
  const [playerSearchResults, setPlayerSearchResults] = useState<PlayerSearchRow[]>([]);
  const [playerSearchOpen, setPlayerSearchOpen] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Lista (si el evento la requiere)
  type DecklistDelivery = 'upload' | 'in_store' | 'physical';
  const [regDecklistDelivery, setRegDecklistDelivery] = useState<DecklistDelivery>('physical');

  const [isSubmittingReg, setIsSubmittingReg] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  // Admin: cancelar/eliminar inscripción (soft-cancel)
  const [isCancellingId, setIsCancellingId] = useState<number | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Admin: asignar puntos a una inscripción
  const [isPointsOpen, setIsPointsOpen] = useState(false);
  const [pointsRegistration, setPointsRegistration] = useState<Registration | null>(null);
  const [pointsValue, setPointsValue] = useState(''); // entero
  const [pointsPlacement, setPointsPlacement] = useState(''); // entero (TOP/posición)
  const [pointsReason, setPointsReason] = useState('');
  const [isSubmittingPoints, setIsSubmittingPoints] = useState(false);
  const [pointsBusyRegId, setPointsBusyRegId] = useState<number | null>(null);
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [pointsSuccess, setPointsSuccess] = useState<string | null>(null);

  // por ahora seguimos la convención: admin trabaja con single-planet fijo
  const storeSlug = 'single-planet';

  // Puntos: SOLO si el evento está configurado para puntaje (SPP) de forma explícita
  // y tiene un TOP límite válido (evita Boolean("0") === true y eventos mal configurados).
  const boolish = (v: unknown): boolean => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v === 1;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (s === '1' || s === 'true' || s === 'yes' || s === 'y') return true;
      if (s === '0' || s === 'false' || s === 'no' || s === 'n' || s === '') return false;
      // any other string is ambiguous; treat as false to avoid enabling by mistake
      return false;
    }
    return false;
  };

  const eventRec: UnknownRecord | null = event ? (event as unknown as UnknownRecord) : null;
  const sppEnabledEvent = boolish(eventRec ? pick(eventRec, 'sppEnabled', 'spp_enabled') : undefined);
  // Regla UI: si el evento está configurado con sppEnabled=true, mostramos puntos.
  // El TOP límite aplica solo para validar el placement en el modal/acción.
  const pointsEnabled = sppEnabledEvent;

  type PointsState = {
    mode: 'assign' | 'remove';
    existingPoints: number | null;
    existingPlacement: number | null;
  };

  type PointsGuardRow = {
    hasPoints: boolean;
    placement: number | null;
    amount: number | null;
  };

  const [pointsGuard, setPointsGuard] = useState<Record<number, PointsGuardRow>>({});
  const [winnersMap, setWinnersMap] = useState<{
    byPlayerIdentifierId: Record<number, number>;
    byIdentifierValue: Record<string, number>;
  }>({ byPlayerIdentifierId: {}, byIdentifierValue: {} });
  const [pointsState, setPointsState] = useState<PointsState>({
    mode: 'assign',
    existingPoints: null,
    existingPlacement: null,
  });
    
  

  const getExistingPoints = (r: Registration): number | null => {
    const anyR = r as any;
    const candidates = [
      anyR.points,
      anyR.pointsValue,
      anyR.points_value,
      anyR.pointsAmount,
      anyR.points_amount,
      anyR.amountPoints,
      anyR.amount_points,
      anyR.sppPoints,
      anyR.spp_points,
    ];

    for (const v of candidates) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) return v;
      if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) && Number(v) !== 0) return Number(v);
    }

    // fallback: flags/id
    if (
      anyR.pointsAssigned === true ||
      anyR.points_assigned === true ||
      (typeof anyR.pointsId === 'number' && anyR.pointsId > 0) ||
      (typeof anyR.points_id === 'number' && anyR.points_id > 0)
    ) {
      return 1; // señal de que existe, aunque no sepamos el monto
    }

    return null;
  };

  const getExistingPlacement = (r: Registration): number | null => {
    const anyR = r as any;
    const candidates = [anyR.placement, anyR.top, anyR.sppPlacement, anyR.spp_placement];
    for (const v of candidates) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
      if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
    }
    return null;
  };

  const hasPointsAssigned = (r: Registration): boolean => {
    const guard = pointsGuard[r.id];
    if (guard && guard.hasPoints) return true;

    // Si backend no entrega puntos en registrations, igual podemos inferir por winners.
    const anyR = r as any;
    const pid = typeof anyR.playerIdentifierId === 'number' ? anyR.playerIdentifierId : null;
    const idvRaw = anyR.identifierValue ?? anyR.identifier_value ?? null;
    const idv = typeof idvRaw === 'string' && idvRaw.trim() ? idvRaw.trim() : null;

    if (pid && winnersMap.byPlayerIdentifierId[pid]) return true;
    if (idv && winnersMap.byIdentifierValue[idv]) return true;

    const existing = getExistingPoints(r);
    return existing !== null;
  };

  const getRegistrationPopId = (r: Registration): string | null => {
    const anyR = r as any;

    const candidates: unknown[] = [
      anyR.identifierValue,
      anyR.identifier_value,
      anyR.popId,
      anyR.pop_id,
      anyR.playerPopId,
      anyR.player_pop_id,
      anyR.id_value,
      // anidados
      anyR.playerIdentifier?.idValue,
      anyR.playerIdentifier?.id_value,
      anyR.player_identifier?.id_value,
      anyR.player_identifier?.idValue,
      anyR.player_identifiers?.id_value,
      anyR.player_identifiers?.idValue,
      anyR.identifier?.id_value,
      anyR.identifier?.idValue,
    ];

    for (const v of candidates) {
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    }

    return null;
  };

  // ✅ Regla: en el listado NO queremos mostrar cancelados / refunded (como estaba antes)
  const isVisibleRegistration = (r: Registration) => {
    const st = String(r.status || '').toLowerCase();
    // No mostramos cancelados / reembolsados en el listado
    if (st === 'cancelled' || st === 'canceled') return false;
    if (st === 'refunded') return false;
    return true;
  };

  // Normaliza campos snake_case -> camelCase y agrega campos útiles para winners.
  // Importante: esto debe vivir a nivel del componente (no dentro de submitPoints).
  const normalizeRegistration = (r: Registration): Registration => {
    const anyR = r as any;

    // playerId
    if ((anyR.playerId == null || anyR.playerId === 0) && typeof anyR.player_id === 'number') {
      anyR.playerId = anyR.player_id;
    }

    // eventId
    if ((anyR.eventId == null || anyR.eventId === 0) && typeof anyR.event_id === 'number') {
      anyR.eventId = anyR.event_id;
    }

    // playerIdentifierId (se usa para mapear winners)
    if (anyR.playerIdentifierId == null) {
      const pid = anyR.player_identifier_id ?? anyR.playerIdentifierID ?? null;
      if (typeof pid === 'number') anyR.playerIdentifierId = pid;
    }

    // identifierValue (PopID). Puede venir plano o anidado según el JOIN del backend.
    if (!anyR.identifierValue) {
      const nestedIdv =
        // posibles JOINs anidados
        anyR.playerIdentifier?.idValue ??
        anyR.playerIdentifier?.id_value ??
        anyR.player_identifier?.id_value ??
        anyR.player_identifier?.idValue ??
        anyR.player_identifiers?.id_value ??
        anyR.player_identifiers?.idValue ??
        anyR.identifier?.id_value ??
        anyR.identifier?.idValue ??
        null;

      const idv =
        anyR.identifier_value ??
        anyR.popId ??
        anyR.pop_id ??
        anyR.playerPopId ??
        anyR.player_pop_id ??
        anyR.id_value ??
        nestedIdv ??
        null;

      if (typeof idv === 'string' && idv.trim()) anyR.identifierValue = idv.trim();
      if (typeof idv === 'number' && Number.isFinite(idv)) anyR.identifierValue = String(idv);
    }

    return r;
  };

  const parseWinnersApiResponse = (json: unknown): WinnersApiResponse => {
    if (!isRecord(json)) return { ok: false, error: 'Respuesta inválida del servidor.' };
    if ((json as any).ok === true) {
      const winners = Array.isArray((json as any).winners) ? ((json as any).winners as any[]) : [];
      const normalized: EventWinnerRow[] = winners
        .map((w): EventWinnerRow | null => {
          if (!isRecord(w)) return null;
          const ww = w as UnknownRecord;
          const eventId = getNumber(pick(ww, 'eventId', 'event_id'), 0);
          const playerIdentifierId = getNumber(pick(ww, 'playerIdentifierId', 'player_identifier_id'), 0);
          const identifierValue = getString(pick(ww, 'identifierValue', 'identifier_value'));
          const placement = getNumber(pick(ww, 'placement'), 0);
          if (!eventId || !playerIdentifierId || !identifierValue || !placement) return null;
          return { eventId, playerIdentifierId, identifierValue, placement };
        })
        .filter((x): x is EventWinnerRow => x !== null);

      return { ok: true, winners: normalized };
    }

    return {
      ok: false,
      error: typeof (json as any).error === 'string' ? (json as any).error : undefined,
    };
  };

  const loadWinners = async (evId: number, regs: Registration[]) => {
    // Nota: este endpoint debe existir en backend. Si no existe, simplemente no rompe la página.
    try {
      const res = await fetch(
        `/api/admin/events/${evId}/winners?storeSlug=${encodeURIComponent(storeSlug)}`,
        { cache: 'no-store' },
      );

      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }

      if (!res.ok) return;

      const parsed = parseWinnersApiResponse(json);
      if (!parsed.ok) return;

      const byPlayerIdentifierId: Record<number, number> = {};
      const byIdentifierValue: Record<string, number> = {};

      for (const w of parsed.winners) {
        if (w.eventId !== evId) continue;
        if (w.playerIdentifierId) byPlayerIdentifierId[w.playerIdentifierId] = w.placement;
        if (w.identifierValue) byIdentifierValue[String(w.identifierValue)] = w.placement;
      }

      setWinnersMap({ byPlayerIdentifierId, byIdentifierValue });

      // También actualizamos pointsGuard en base a winners, para que el badge vuelva tras recargar.
      // Intentamos calzar por player_identifier_id/identifier_value si vienen en registration.
      setPointsGuard((prev) => {
        const next: Record<number, PointsGuardRow> = { ...prev };

        for (const r of regs) {
          const anyR = r as any;
          const pid = typeof anyR.playerIdentifierId === 'number' ? anyR.playerIdentifierId : null;
          const idvRaw = anyR.identifierValue ?? anyR.identifier_value ?? null;
          const idv = typeof idvRaw === 'string' && idvRaw.trim() ? idvRaw.trim() : null;

          const plc =
            (pid && byPlayerIdentifierId[pid]) ||
            (idv && byIdentifierValue[idv]) ||
            null;

          // Si encontramos winner, marcamos hasPoints=true (la UI bloquea doble asignación)
          if (plc) {
            next[r.id] = {
              hasPoints: true,
              amount: next[r.id]?.amount ?? null,
              placement: plc,
            };
          }
        }

        return next;
      });
    } catch {
      // silencioso
    }
  };
  
  const loadEvent = async () => {
    if (!Number.isFinite(eventId) || eventId <= 0) return;

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(
        `/api/admin/events/${eventId}?storeSlug=${encodeURIComponent(storeSlug)}`,
        { cache: 'no-store' },
      );

      const rawJson: unknown = await res.json();
      const parsed = parseApiResponse(rawJson);

      if (!res.ok || !parsed.ok) {
        const msg = parsed.ok
          ? 'No se pudo cargar el evento.'
          : parsed.error || 'No se pudo cargar el evento.';
        throw new Error(msg);
      }

      setEvent(parsed.event);

      // ✅ Importante: filtramos acá para que cancelados/refunded NO vuelvan a aparecer.
      const visibleRegs = (Array.isArray(parsed.registrations) ? parsed.registrations : [])
        .filter(isVisibleRegistration)
        .map(normalizeRegistration);

      setRegistrations(visibleRegs);

      // Carga winners usando la lista actual (evita closure stale)
      void loadWinners(eventId, visibleRegs);

      // Best-effort: inicializamos/actualizamos guard de puntos desde campos que vengan en registrations.
      // IMPORTANTE: si el backend NO entrega info de puntos, NO debemos pisar un guard previo (por ejemplo, justo después de asignar).
      setPointsGuard((prev) => {
        const next: Record<number, PointsGuardRow> = { ...prev };

        for (const r of visibleRegs) {
          const amt = getExistingPoints(r);
          const plc = getExistingPlacement(r);

          const backendSaysHasPoints = amt !== null;
          const prevRow = prev[r.id];

          // Si backend afirma puntos, confiamos.
          if (backendSaysHasPoints) {
            next[r.id] = {
              hasPoints: true,
              amount: typeof amt === 'number' && amt !== 1 ? amt : prevRow?.amount ?? null,
              placement: plc ?? prevRow?.placement ?? null,
            };
            continue;
          }

          // Si backend no dice nada, preservamos un guard previo true.
          if (prevRow?.hasPoints) {
            next[r.id] = {
              hasPoints: true,
              amount: prevRow.amount ?? null,
              placement: prevRow.placement ?? null,
            };
            continue;
          }

          // Caso normal: no hay puntos.
          next[r.id] = { hasPoints: false, amount: null, placement: null };
        }

        // Limpieza: si un registro ya no está visible, opcionalmente lo puedes borrar del guard
        // (lo dejamos, porque no afecta la UI)

        return next;
      });

      setSummary(parsed.summary ?? null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error cargando el evento.';
      setErrorMsg(msg);
      setEvent(null);
      setRegistrations([]);
      setSummary(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // No mostramos error hasta que exista un id en la URL
    if (!idStr) return;

    if (!Number.isFinite(eventId) || eventId <= 0) {
      setErrorMsg('ID inválido.');
      setEvent(null);
      setRegistrations([]);
      setSummary(null);
      return;
    }

    setErrorMsg(null);
  }, [idStr, eventId]);

  useEffect(() => {
    if (!Number.isFinite(eventId) || eventId <= 0) return;
    void loadEvent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  // Cerrar dropdown de búsqueda al click afuera
  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      const el = searchBoxRef.current;
      if (!el) return;
      if (ev.target instanceof Node && el.contains(ev.target)) return;
      setPlayerSearchOpen(false);
    };

    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isoToDdmmyyyy = (iso: string): string => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };

  const selectExistingPlayer = (p: PlayerSearchRow) => {
    setSelectedPlayerId(p.playerId);
    setRegFirstName(p.firstName);
    setRegLastName(p.lastName);
    setRegPopId(p.popId);
    setRegBirthDate(isoToDdmmyyyy(p.birthDate));
    if (p.email && p.email.includes('@')) setRegEmail(p.email);
    setPlayerSearchOpen(false);
  };

  const runPlayerSearch = async (q: string) => {
    const trimmed = q.trim();
    setPlayerSearchQ(q);

    if (trimmed.length < 2) {
      setPlayerSearchResults([]);
      setPlayerSearchError(null);
      setPlayerSearchOpen(false);
      return;
    }

    if (searchAbortRef.current) searchAbortRef.current.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setPlayerSearchLoading(true);
    setPlayerSearchError(null);
    setPlayerSearchOpen(true);

    try {
      const sp = new URLSearchParams({ storeSlug, q: trimmed });
      const res = await fetch(`/api/admin/players/search?${sp.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });

      const json = (await res.json()) as unknown;

      if (!res.ok || !isRecord(json) || (json as UnknownRecord).ok === false) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error buscando jugadores.')
          : 'Error buscando jugadores.';
        throw new Error(msg);
      }

      const data = (json as UnknownRecord).data;
      const rows: PlayerSearchRow[] = Array.isArray(data)
        ? data
            .map((r): PlayerSearchRow | null => {
              if (!isRecord(r)) return null;
              const rr = r as UnknownRecord;

              const playerId = getNumber(pick(rr, 'playerId', 'player_id', 'id'), 0);
              const playerIdentifierId =
                getNumber(pick(rr, 'playerIdentifierId', 'player_identifier_id'), 0) || null;

              const firstName = getString(pick(rr, 'firstName', 'first_name'));
              const lastName = getString(pick(rr, 'lastName', 'last_name'));

              const birthRaw = getString(pick(rr, 'birthDate', 'birth_date'));
              const birthDate = birthRaw.includes('T') ? birthRaw.split('T')[0] : birthRaw;

              const popId = getString(pick(rr, 'popId', 'pop_id', 'id_value'));

              const emailRaw = pick(rr, 'email', 'buyerEmail', 'buyer_email');
              const email = typeof emailRaw === 'string' && emailRaw.trim() ? emailRaw.trim() : null;

              if (!playerId || !firstName || !lastName || !birthDate || !popId) return null;
              return { playerId, playerIdentifierId, firstName, lastName, birthDate, popId, email };
            })
            .filter((x): x is PlayerSearchRow => x !== null)
        : [];

      setPlayerSearchResults(rows);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Error buscando jugadores.';
      setPlayerSearchError(msg);
      setPlayerSearchResults([]);
    } finally {
      setPlayerSearchLoading(false);
    }
  };

  const openRegModal = () => {
    if (!event) return;

    setRegMode('paid_in_store');
    setRegEmail('');
    setRegPhone('');
    setRegNote('');

    setRegFirstName('');
    setRegLastName('');
    setRegBirthDate('');
    setRegPopId('');

    setPlayerSearchQ('');
    setPlayerSearchLoading(false);
    setPlayerSearchError(null);
    setPlayerSearchResults([]);
    setPlayerSearchOpen(false);
    setSelectedPlayerId(null);

    setRegDecklistDelivery(isPokemonEvent(String(event.type)) ? 'physical' : 'upload');

    setRegError(null);
    setRegSuccess(null);
    setIsRegOpen(true);
  };

  const closeRegModal = () => {
    setPlayerSearchOpen(false);
    setPlayerSearchResults([]);
    setPlayerSearchError(null);
    setSelectedPlayerId(null);
    setIsRegOpen(false);
  };

  const cancelRegistration = async (registrationId: number) => {
    if (!event) return;

    const ok = window.confirm(
      `¿Eliminar (cancelar) la inscripción #${registrationId}?\n\nEsto NO borra datos: la dejará como cancelada para auditoría.`,
    );
    if (!ok) return;

    setIsCancellingId(registrationId);
    setCancelError(null);

    try {
      const qp = new URLSearchParams({
        storeSlug,
        registrationId: String(registrationId),
      });

      const res = await fetch(`/api/admin/events/${event.id}/registrations?${qp.toString()}`, {
        method: 'DELETE',
      });

      let json: unknown = null;
      try {
        json = (await res.json()) as unknown;
      } catch {
        json = null;
      }

      if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error eliminando inscripción.')
          : 'Error eliminando inscripción.';
        throw new Error(msg);
      }

      // ✅ CLAVE: lo sacamos del UI altiro (como estaba antes).
      setRegistrations((prev) => prev.filter((r) => r.id !== registrationId));

      // (Opcional) refrescar resumen/estado desde backend
      void loadEvent();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error eliminando inscripción.';
      setCancelError(msg);
    } finally {
      setIsCancellingId(null);
    }
  };

 const removePointsImmediate = async (r: Registration) => {
  
  if (!event) return;
  if (!pointsEnabled) return;

  const guard = pointsGuard[r.id];
  const alreadyHasPoints = guard?.hasPoints ? true : hasPointsAssigned(r);
  if (!alreadyHasPoints) return;

  const playerIdRaw = (r as any).playerId ?? (r as any).player_id ?? null;
  const playerId = typeof playerIdRaw === 'number' ? playerIdRaw : null;
  if (!playerId) {
    alert('Esta inscripción no tiene playerId asociado.');
    return;
  }

  setIsSubmittingPoints(true);
  setPointsBusyRegId(r.id);

  try {
    const qp = new URLSearchParams({
      storeSlug,
      registrationId: String(r.id),
    });

    const res = await fetch(`/api/admin/events/${event.id}/points?${qp.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'remove_all',

        // Identidad
        playerId,
        player_id: playerId,

        // Contexto
        eventId: event.id,
        event_id: event.id,
        registrationId: r.id,
        registration_id: r.id,

        // Ledger context (para que backend pueda borrar por source)
        sourceType: 'event',
        source_type: 'event',
        sourceId: event.id,
        source_id: event.id,

        // Unique key (si backend lo usa para localizar/borrar)
        uniqueKey: `spp:event:${event.id}:player:${playerId}`,
        unique_key: `spp:event:${event.id}:player:${playerId}`,

        // Nota
        reason: `Reversión total de puntos evento #${event.id}`,
      }),
    });

    let json: unknown = null;
    try {
      json = (await res.json()) as unknown;
    } catch {
      json = null;
    }

    if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
      const msg = isRecord(json)
        ? getString((json as UnknownRecord).error, 'Error quitando puntos.')
        : 'Error quitando puntos.';
      throw new Error(msg);
    }

    setPointsGuard((prev) => {
      const next = { ...prev };
      next[r.id] = { hasPoints: false, amount: null, placement: null };
      return next;
    });

    await loadEvent();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error quitando puntos.';
    alert(msg);
  } finally {
    setIsSubmittingPoints(false);
    setPointsBusyRegId(null);
  }
};


  const openPointsModal = (r: Registration) => {
    const guard = pointsGuard[r.id];
    const existingPoints = guard?.hasPoints ? (guard.amount ?? 1) : getExistingPoints(r);
    const existingPlacement = guard?.hasPoints ? guard.placement : getExistingPlacement(r);

    setPointsRegistration(r);
    setPointsValue('');
    setPointsPlacement('');
    setPointsReason('');
    setPointsError(null);
    setPointsSuccess(null);

    if (existingPoints !== null) {
      setPointsState({
        mode: 'remove',
        existingPoints: existingPoints === 1 ? null : existingPoints, // 1 fue señal; lo dejamos null si no sabemos monto
        existingPlacement,
      });
    } else {
      setPointsState({ mode: 'assign', existingPoints: null, existingPlacement: null });
    }

    setIsPointsOpen(true);
  };

  const closePointsModal = () => {
    setIsPointsOpen(false);
    setPointsRegistration(null);
    setPointsValue('');
    setPointsPlacement('');
    setPointsReason('');
    setPointsError(null);
    setPointsSuccess(null);
    setPointsState({ mode: 'assign', existingPoints: null, existingPlacement: null });
  };

  const submitPoints = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;
    if (!pointsRegistration) return;

    if (!pointsEnabled) {
      return void setPointsError('Este evento no está configurado para puntaje.');
    }

    const guard = pointsGuard[pointsRegistration.id];
    const alreadyHasPoints = guard?.hasPoints ? true : hasPointsAssigned(pointsRegistration);
    const isRemoveMode = pointsState.mode === 'remove';

    // Regla dura: si ya tiene puntos, jamás permitir otra asignación (solo reversa).
    if (!isRemoveMode && alreadyHasPoints) {
      setPointsState((prev) => ({
        ...prev,
        mode: 'remove',
        existingPoints: guard?.amount ?? prev.existingPoints,
        existingPlacement: guard?.placement ?? prev.existingPlacement,
      }));
      return void setPointsError('Este jugador ya tiene puntos en este evento. Solo puedes quitarlos (revertir).');
    }

    const isRemoveMode2 = pointsState.mode === 'remove';

    // Si el evento tiene SPP habilitado, placement (TOP) es requerido y debe estar dentro del límite.
    const sppEnabled = boolish(eventRec ? pick(eventRec, 'sppEnabled', 'spp_enabled') : undefined);
    const sppTopLimit = eventRec ? (pick(eventRec, 'sppTopLimit', 'spp_top_limit') as unknown) : undefined;

    let placement: number | null = null;

    if (sppEnabled) {
      // En remove-mode, si existe placement previo lo usamos, si no pedimos uno
      const pr = (pointsPlacement || '').trim() || (pointsState.existingPlacement ? String(pointsState.existingPlacement) : '');
      if (!pr) {
        return void setPointsError('Debes seleccionar el TOP (placement) para asociar estos puntos.');
      }

      const pn = Number(pr);
      if (!Number.isInteger(pn) || pn < 1) {
        return void setPointsError('TOP inválido. Debe ser un entero >= 1.');
      }

      const topLimitNum = getNumber(sppTopLimit, 0);
      if (topLimitNum > 0 && pn > topLimitNum) {
        return void setPointsError(`TOP inválido. Este evento suma SPP solo hasta TOP ${topLimitNum}.`);
      }

      placement = pn;
    }

    // Puntos
    let amount = 0;

    if (isRemoveMode2) {
      // Si sabemos cuántos puntos se asignaron, los revertimos exacto.
      if (typeof pointsState.existingPoints === 'number' && Number.isFinite(pointsState.existingPoints)) {
        amount = -Math.abs(pointsState.existingPoints);
      } else {
        // No sabemos el monto: pedimos al admin ingresar cuánto quiere revertir
        const raw = pointsValue.trim();
        if (!raw) return void setPointsError('Debes ingresar cuántos puntos quieres quitar.');

        const n = Number(raw);
        if (!Number.isInteger(n) || n <= 0) {
          return void setPointsError('Monto inválido. Usa un entero positivo (sin decimales).');
        }

        amount = -Math.abs(n);
      }
    } else {
      const raw = pointsValue.trim();
      if (!raw) return void setPointsError('Debes ingresar puntos.');

      const n = Number(raw);
      if (!Number.isInteger(n)) {
        return void setPointsError('Puntos inválidos. Usa un número entero (sin decimales).');
      }

      amount = n;
    }

    setIsSubmittingPoints(true);
    setPointsBusyRegId(pointsRegistration.id);
    setPointsError(null);
    setPointsSuccess(null);

    try {
      const qp = new URLSearchParams({
        storeSlug,
        registrationId: String(pointsRegistration.id),
      });

      const playerId = pointsRegistration.playerId ?? null;
      // fallback por si el backend devolvió snake_case
      const playerIdFixed = playerId ?? ((pointsRegistration as any).player_id ?? null);
      const finalPlayerId = typeof playerIdFixed === 'number' ? playerIdFixed : null;
      if (!finalPlayerId) {
        return void setPointsError('Esta inscripción no tiene playerId asociado.');
      }
      // POST /api/admin/events/:eventId/points?storeSlug=...&registrationId=...
      const res = await fetch(`/api/admin/events/${event.id}/points?${qp.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // ✅ Identidad requerida por el endpoint /events/:id/points
          playerId: finalPlayerId,
          player_id: finalPlayerId,

          // Contexto
          eventId: event.id,
          event_id: event.id,
          registrationId: pointsRegistration.id,
          registration_id: pointsRegistration.id,

          // Puntos (mandamos camelCase + snake_case para compatibilidad)
          amountCents: amount,
          amount_cents: amount,
          amount_points: amount,

          // TOP/Placement
          placement,

          // Ledger context (store_points_ledger usa source_type/source_id + unique_key)
          sourceType: 'event',
          source_type: 'event',
          sourceId: event.id,
          source_id: event.id,

          // Unique key estable para evitar duplicados lógicos
          uniqueKey: `spp:event:${event.id}:player:${finalPlayerId}`,
          unique_key: `spp:event:${event.id}:player:${finalPlayerId}`,

          // Nota / reason (NOT NULL en DB)
          reason:
            pointsReason.trim() ||
            (pointsState.mode === 'remove'
              ? `Reversión de puntos evento #${event.id}`
              : `Asignación manual evento #${event.id}`),
        }),
      });

      let json: unknown = null;
      try {
        json = (await res.json()) as unknown;
      } catch {
        json = null;
      }

      if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error asignando puntos.')
          : 'Error asignando puntos.';
        throw new Error(msg);
      }

      // Actualizamos guard local: bloquea dobles asignaciones en esta sesión.
      setPointsGuard((prev) => {
        const next = { ...prev };
        if (pointsState.mode === 'remove') {
          next[pointsRegistration.id] = { hasPoints: false, amount: null, placement: null };
        } else {
          next[pointsRegistration.id] = { hasPoints: true, amount: amount, placement };
        }
        return next;
      });
      setPointsSuccess('Puntos asignados correctamente.');
      void loadEvent();
      setTimeout(() => closePointsModal(), 350);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error asignando puntos.';
      setPointsError(msg);
    } finally {
      setIsSubmittingPoints(false);
      setPointsBusyRegId(null);
    }
  };

  const normalizeNameInput = (v: string) => v.replace(/\s+/g, ' ').trimStart();
  const normalizePopId = (v: string) => v.replace(/\s+/g, '').toUpperCase().slice(0, 64);
  const normalizeBirthDateInput = (v: string) => v.replace(/[^0-9/]/g, '').slice(0, 10);
  const normalizeIntInput = (v: string) => v.replace(/[^0-9-]/g, '').slice(0, 9);

  const ddmmyyyyToIso = (v: string): string | null => {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(v)) return null;
    const [ddS, mmS, yyyyS] = v.split('/');
    const dd = Number(ddS);
    const mm = Number(mmS);
    const yyyy = Number(yyyyS);
    if (!Number.isFinite(dd) || !Number.isFinite(mm) || !Number.isFinite(yyyy)) return null;
    if (yyyy < 1900 || yyyy > 2100) return null;
    if (mm < 1 || mm > 12) return null;
    const lastDay = new Date(yyyy, mm, 0).getDate();
    if (dd < 1 || dd > lastDay) return null;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${yyyy}-${pad(mm)}-${pad(dd)}`;
  };

  const decklistDeliveryLabel = (v: DecklistDelivery) => {
    switch (v) {
      case 'in_store':
        return 'Entregar en tienda';
      case 'physical':
        return 'Entregar lista física';
      case 'upload':
      default:
        return 'Subir PDF (online)';
    }
  };

  const onSubmitReg = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;

    const email = regEmail.trim();
    const phone = regPhone.trim();
    const note = regNote.trim();

    if (!email) {
      setRegError('Email es requerido.');
      return;
    }
    if (!email.includes('@')) {
      setRegError('Email inválido.');
      return;
    }

    const pokemon = isPokemonEvent(String(event.type));

    let birthIso: string | null = null;
    if (pokemon) {
      const first = regFirstName.trim();
      const last = regLastName.trim();
      const birthRaw = regBirthDate.trim();
      birthIso = ddmmyyyyToIso(birthRaw);
      const popid = regPopId.trim();

      if (!first) return void setRegError('Nombre es requerido.');
      if (!last) return void setRegError('Apellido es requerido.');
      if (!birthRaw) return void setRegError('Fecha de nacimiento es requerida.');
      if (!birthIso) return void setRegError('Fecha inválida. Usa DD/MM/YYYY.');
      if (!popid) return void setRegError('PopID es requerido.');
    }

    setIsSubmittingReg(true);
    setRegError(null);
    setRegSuccess(null);

    try {
      const isComp = regMode === 'comp';
      const paidCents = isComp ? 0 : Number(event.entryFeeCents || 0);

      const wantsDecklistPhysical =
        Boolean(event.requiresDecklistPdf) && regDecklistDelivery !== 'upload';

      const payload: Record<string, unknown> = {
        // Buyer/contact (send camelCase + snake_case to match API expectations)
        buyerName: pokemon ? `${regFirstName.trim()} ${regLastName.trim()}`.trim() : null,
        buyer_name: pokemon ? `${regFirstName.trim()} ${regLastName.trim()}`.trim() : null,

        buyerEmail: email,
        buyer_email: email,

        buyerPhone: phone || null,
        buyer_phone: phone || null,

        adminNote: note || null,
        admin_note: note || null,

        // Admin registration mode
        isComp,
        is_comp: isComp,

        paidCents,
        paid_cents: paidCents,

        // We always create as paid from admin (in-store or comp)
        status: 'paid',
      };

      // Extra hint for backend logic (optional)
      payload.adminRegistrationMode = regMode;
      payload.admin_registration_mode = regMode;

      if (pokemon) {
        payload.playerFirstName = regFirstName.trim();
        payload.player_first_name = regFirstName.trim();

        payload.playerLastName = regLastName.trim();
        payload.player_last_name = regLastName.trim();

        payload.playerBirthDate = birthIso;
        payload.player_birth_date = birthIso;

        payload.playerPopId = regPopId.trim();
        payload.player_pop_id = regPopId.trim();

        if (selectedPlayerId) {
          payload.playerId = selectedPlayerId;
          payload.player_id = selectedPlayerId;
        }
      }

      if (wantsDecklistPhysical) {
        payload.decklistStatus = regDecklistDelivery; // 'in_store' | 'physical'
        payload.decklist_status = regDecklistDelivery;
      }

      const res = await fetch(`/api/admin/events/${event.id}/registrations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as unknown;
      if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error registrando inscripción.')
          : 'Error registrando inscripción.';
        throw new Error(msg);
      }

      setRegSuccess(isComp ? 'Inscripción cortesía creada.' : 'Inscripción pagada en tienda creada.');
      await loadEvent();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error registrando inscripción.';
      setRegError(msg);
    } finally {
      setIsSubmittingReg(false);
    }
  };

  const revenue = useMemo(() => {
    return registrations.reduce((acc, r) => {
      const st = String(r.status || '').toLowerCase();
      return acc + (st === 'paid' ? Number(r.paidCents || 0) : 0);
    }, 0);
  }, [registrations]);

  const totalRegistrations = registrations.length;

  const filteredRegistrations = useMemo(() => {
    const q = registrationsSearch.trim().toLowerCase();
    if (!q) return registrations;

    return registrations.filter((r) => {
      const anyR = r as any;
      const id = String(r.id || '');
      const name = String(r.buyerName || '').toLowerCase();
      const email = String(r.buyerEmail || '').toLowerCase();

      // Para Pokémon: intentamos calzar PopID / identifierValue si viene normalizado
      const identifierValue = (getRegistrationPopId(r) || '').toLowerCase();

      return (
        id.includes(q) ||
        name.includes(q) ||
        email.includes(q) ||
        (identifierValue ? identifierValue.includes(q) : false)
      );
    });
  }, [registrations, registrationsSearch]);

  const filteredCount = filteredRegistrations.length;

  const deckUploadedCount = useMemo(() => {
    return registrations.reduce((acc, r) => acc + (r.decklistPdfUrl ? 1 : 0), 0);
  }, [registrations]);

  const deckMissingCount = useMemo(() => {
    return registrations.reduce((acc, r) => acc + (r.decklistPdfUrl ? 0 : 1), 0);
  }, [registrations]);

  return (
    <>
      <div className="container-fluid">
        <div className="d-flex justify-content-between align-items-start mb-3">
          <div>
            <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
              Eventos / Detalle
            </div>
            <h1 className="h4 text-light mb-2">{event?.title || 'Evento'}</h1>
            {event && (
              <div className="d-flex gap-2 align-items-center flex-wrap">
                <span className="badge rounded-pill bg-primary">{typeLabel(event.type)}</span>
                <span className={statusBadgeClass(event.status)} style={{ borderRadius: '999px' }}>
                  {String(event.status).toUpperCase()}
                </span>
                {event.requiresDecklistPdf && (
                  <span className="badge rounded-pill bg-info text-dark">Requiere lista</span>
                )}
              </div>
            )}
          </div>

          <div className="d-flex gap-2">
            <Link href="/admin/events" className="btn btn-sm btn-outline-light">
              Volver
            </Link>
            <button type="button" className="btn btn-sm btn-secondary" disabled>
              Editar
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: '0.85rem' }}>
            {errorMsg}
          </div>
        )}

        {isLoading && (
          <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
            Cargando…
          </p>
        )}

        {event && (
          <>
            <div className="row g-3 mb-4">
              <div className="col-lg-7">
                <div
                  className="card border-0 shadow-sm"
                  style={{ background: 'rgba(15,23,42,0.55)', color: '#e5e7eb' }}
                >
                  <div className="card-body">
                    {event.imageUrl &&
                      (() => {
                        const isLeagueLogo =
                          event.type === 'league_challenge' || event.type === 'league_cup';

                        if (isLeagueLogo) {
                          return (
                            <div className="mb-3">
                              <div
                                style={{
                                  width: '100%',
                                  minHeight: '160px',
                                  borderRadius: '12px',
                                  border: '1px solid rgba(148, 163, 184, 0.25)',
                                  background: 'rgba(2, 8, 22, 0.55)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  padding: '18px',
                                }}
                              >
                                <div
                                  style={{
                                    background: '#ffffff',
                                    borderRadius: '14px',
                                    padding: '14px',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <img
                                    src={event.imageUrl}
                                    alt={event.title}
                                    style={{
                                      width: '132px',
                                      height: '132px',
                                      objectFit: 'contain',
                                      display: 'block',
                                    }}
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div className="mb-3">
                            <img
                              src={event.imageUrl}
                              alt={event.title}
                              style={{
                                width: '100%',
                                height: '160px',
                                objectFit: 'cover',
                                borderRadius: '12px',
                                border: '1px solid rgba(148, 163, 184, 0.25)',
                              }}
                            />
                          </div>
                        );
                      })()}

                    <div className="row g-3">
                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Inicio
                        </div>
                        <div style={{ fontWeight: 600 }}>{formatDateTime(event.startAt)}</div>
                      </div>
                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Término
                        </div>
                        <div style={{ fontWeight: 600 }}>{formatDateTime(event.endAt)}</div>
                      </div>

                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Zona horaria
                        </div>
                        <div style={{ fontWeight: 600 }}>{event.timezone}</div>
                      </div>

                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Cupos
                        </div>
                        <div style={{ fontWeight: 600 }}>{event.capacity ?? 'Sin límite'}</div>
                      </div>

                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Entrada
                        </div>
                        <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                          {event.entryFeeCents > 0 ? formatCLP(event.entryFeeCents) : '$0'}
                        </div>
                      </div>

                      <div className="col-md-6">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Descripción
                        </div>
                        <div style={{ opacity: 0.95 }}>{event.description || '—'}</div>
                      </div>
                    </div>

                    <div className="mt-3 text-secondary" style={{ fontSize: '0.8rem' }}>
                      Creado: {formatDateTime(event.createdAt)} · Actualizado: {formatDateTime(event.updatedAt)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="col-lg-5">
                <div className="row g-3">
                  <div className="col-6">
                    <div className="card border-0 shadow-sm" style={{ background: 'rgba(15,23,42,0.55)' }}>
                      <div className="card-body">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Inscritos
                        </div>
                        <div className="text-light" style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                          {totalRegistrations}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="col-6">
                    <div className="card border-0 shadow-sm" style={{ background: 'rgba(15,23,42,0.55)' }}>
                      <div className="card-body">
                        <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                          Recaudación
                        </div>
                        <div className="text-light" style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                          {formatCLP(revenue)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {event.requiresDecklistPdf && (
                    <>
                      <div className="col-6">
                        <div className="card border-0 shadow-sm" style={{ background: 'rgba(15,23,42,0.55)' }}>
                          <div className="card-body">
                            <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                              Listas subidas
                            </div>
                            <div className="text-light" style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                              {deckUploadedCount}
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="col-6">
                        <div className="card border-0 shadow-sm" style={{ background: 'rgba(15,23,42,0.55)' }}>
                          <div className="card-body">
                            <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                              Listas faltantes
                            </div>
                            <div className="text-light" style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                              {deckMissingCount}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="card border-0 shadow-sm" style={{ background: 'rgba(15,23,42,0.55)' }}>
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <div>
                    <h2 className="h6 text-light mb-0">Inscripciones / Compras</h2>
                    <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                      Admin: registra pagado en tienda o cortesía.
                      {registrations.length > 0 && registrationsSearch.trim() ? (
                        <>
                          {' '}· Mostrando <strong>{filteredCount}</strong> de <strong>{registrations.length}</strong>
                        </>
                      ) : null}
                    </div>

                    {registrations.length > 0 && (
                      <div className="mt-2" style={{ maxWidth: 420 }}>
                        <div className="input-group input-group-sm">
                          <span
                            className="input-group-text"
                            style={{ background: '#0f172a', border: '1px solid #1e293b', color: '#94a3b8' }}
                          >
                            🔎
                          </span>
                          <input
                            className="form-control"
                            value={registrationsSearch}
                            onChange={(e) => setRegistrationsSearch(e.target.value)}
                            placeholder="Buscar inscrito: nombre, email, PopID o #ID"
                            style={{ background: '#0b1220', border: '1px solid #1e293b', color: '#e5e7eb' }}
                          />
                          <button
                            type="button"
                            className="btn btn-outline-secondary"
                            onClick={() => setRegistrationsSearch('')}
                            disabled={!registrationsSearch.trim()}
                            title="Limpiar"
                          >
                            Limpiar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-info"
                      style={{ fontWeight: 700 }}
                      onClick={openRegModal}
                    >
                      + Registrar
                    </button>

                    <button type="button" className="btn btn-sm btn-outline-light" disabled>
                      Exportar
                    </button>
                  </div>
                </div>

                {cancelError && (
                  <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: '0.85rem' }}>
                    {cancelError}
                  </div>
                )}

                {filteredRegistrations.length === 0 ? (
                  <p className="text-secondary mb-0" style={{ fontSize: '0.9rem' }}>
                    {registrations.length === 0
                      ? 'Aún no hay inscripciones para este evento.'
                      : 'No hay resultados para tu búsqueda.'}
                  </p>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-dark table-sm align-middle mb-0">
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>PopID</th>
                          <th>Comprador</th>
                          <th>Email</th>
                          <th className="text-end">Pagado</th>
                          {event.requiresDecklistPdf && <th>Lista</th>}
                          {event.requiresDecklistPdf && <th>PDF</th>}
                          <th>Creado</th>
                          {isPokemonEvent(String(event.type)) && pointsEnabled && <th className="text-end">Puntos</th>}
                          <th className="text-end">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRegistrations.map((r) => (
                          <tr key={r.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>#{r.id}</td>
                            <td style={{ whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                              {getRegistrationPopId(r) || '—'}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }}>{r.buyerName || '—'}</td>
                            <td>{r.buyerEmail || '—'}</td>
                            <td className="text-end">{formatCLP(r.paidCents)}</td>

                            {event.requiresDecklistPdf && (
                              <td>
                                <span className={deckBadge(String(r.decklistStatus))} style={{ borderRadius: '999px' }}>
                                  {String(r.decklistStatus).replaceAll('_', ' ').toUpperCase()}
                                </span>
                              </td>
                            )}

                            {event.requiresDecklistPdf && (
                              <td>
                                {r.decklistPdfUrl ? (
                                  <a
                                    href={r.decklistPdfUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-sm btn-outline-light"
                                  >
                                    Ver PDF
                                  </a>
                                ) : (
                                  <span className="text-secondary">—</span>
                                )}
                              </td>
                            )}

                            <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.createdAt)}</td>

                            {isPokemonEvent(String(event.type)) && pointsEnabled && (
                              <td className="text-end" style={{ whiteSpace: 'nowrap' }}>
                                {(() => {
                                  const anyR = r as any;
                                  const pid =
                                    typeof anyR.playerIdentifierId === 'number'
                                      ? anyR.playerIdentifierId
                                      : typeof anyR.player_identifier_id === 'number'
                                        ? anyR.player_identifier_id
                                        : null;

                                  const idv = getRegistrationPopId(r);

                                  const placement =
                                    pointsGuard[r.id]?.placement ??
                                    (pid && winnersMap.byPlayerIdentifierId[pid] ? winnersMap.byPlayerIdentifierId[pid] : null) ??
                                    (idv && winnersMap.byIdentifierValue[idv] ? winnersMap.byIdentifierValue[idv] : null) ??
                                    getExistingPlacement(r);

                                  // PATCH: update points logic per instructions
                                  const hasAnyPoints = hasPointsAssigned(r);
                                  const hasTop = Boolean(placement);
                                  const canOnlyRemove = hasTop || hasAnyPoints;

                                  return (
                                    <div className="d-inline-flex align-items-center gap-2">
                                      {placement ? (
                                        <span className="badge bg-primary" style={{ borderRadius: '999px' }}>
                                          TOP {placement}
                                        </span>
                                      ) : null}

                                      <button
                                        type="button"
                                        className={`btn btn-sm ${canOnlyRemove ? 'btn-outline-danger' : 'btn-outline-warning'}`}
                                        disabled={pointsBusyRegId === r.id}
                                        onClick={() => {
                                          if (pointsBusyRegId === r.id) return;

                                          if (canOnlyRemove) {
                                            void removePointsImmediate(r);
                                            return;
                                          }
                                          openPointsModal(r);
                                        }}
                                        title={canOnlyRemove ? 'Quitar puntos' : 'Asignar puntos'}
                                      >
                                        {pointsBusyRegId === r.id ? (
                                          <span className="d-inline-flex align-items-center gap-2">
                                            <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                                            Procesando…
                                          </span>
                                        ) : (
                                          (canOnlyRemove ? 'Quitar puntos' : '+ Puntos')
                                        )}
                                      </button>
                                    </div>
                                  );
                                })()}
                              </td>
                            )}

                            <td className="text-end" style={{ whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                disabled={(() => {
                                  const st = String(r.status || '').toLowerCase();
                                  return (
                                    isCancellingId !== null ||
                                    st === 'cancelled' ||
                                    st === 'canceled' ||
                                    st === 'refunded'
                                  );
                                })()}
                                onClick={() => void cancelRegistration(r.id)}
                                title="Cancelar inscripción"
                              >
                                {isCancellingId === r.id ? 'Eliminando…' : 'Eliminar'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {isRegOpen && event && (
        <>
          <div
            className="modal-backdrop fade show"
            style={{ zIndex: 1040, background: 'rgba(15,23,42,0.75)' }}
            onClick={closeRegModal}
          />

          <div className="modal fade show d-block" tabIndex={-1} style={{ zIndex: 1050 }}>
            <div className="modal-dialog modal-dialog-centered">
              <div className="modal-content admin-catalog-modal">
                <div className="modal-header border-secondary">
                  <div>
                    <h5 className="modal-title text-light mb-0">Registrar inscripción</h5>
                    <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                      {event.title}
                    </div>
                  </div>
                  <button type="button" className="btn-close btn-close-white" onClick={closeRegModal} />
                </div>

                <form onSubmit={onSubmitReg}>
                  <div className="modal-body">
                    {regError && (
                      <div className="alert alert-danger py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {regError}
                      </div>
                    )}

                    {regSuccess && (
                      <div className="alert alert-success py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {regSuccess}
                      </div>
                    )}

                    <div className="row g-3">
                      <div className="col-12">
                        <div className="p-3 rounded" style={{ background: '#0b1220', border: '1px solid #1e293b' }}>
                          <div className="d-flex justify-content-between align-items-center mb-2">
                            <div className="text-light" style={{ fontWeight: 800 }}>
                              Tipo de registro
                            </div>
                            <span
                              className="badge rounded-pill"
                              style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                            >
                              {regMode === 'comp' ? 'Cortesía' : 'Pagado en tienda'}
                            </span>
                          </div>

                          <div className="d-flex gap-2 flex-wrap">
                            <button
                              type="button"
                              className={`btn btn-sm ${regMode === 'paid_in_store' ? 'btn-info' : 'btn-outline-secondary'}`}
                              onClick={() => setRegMode('paid_in_store')}
                            >
                              Pagado en tienda ({formatCLP(Number(event.entryFeeCents || 0))})
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${regMode === 'comp' ? 'btn-success' : 'btn-outline-secondary'}`}
                              onClick={() => setRegMode('comp')}
                            >
                              Cortesía / Gratis
                            </button>
                          </div>

                          <div className="text-secondary mt-2" style={{ fontSize: '0.8rem' }}>
                            Este registro quedará como <strong>pagado</strong> (admin) y contará para los cupos del evento.
                          </div>
                        </div>
                      </div>

                      {isPokemonEvent(String(event.type)) && (
                        <>
                          <div className="col-12">
                            <div
                              ref={searchBoxRef}
                              className="p-3 rounded"
                              style={{ background: '#0b1220', border: '1px solid #1e293b' }}
                            >
                              <div className="d-flex justify-content-between align-items-center mb-2">
                                <div>
                                  <div className="text-light" style={{ fontWeight: 700 }}>
                                    Buscar jugador existente
                                  </div>
                                  <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                                    Busca por PopID, nombre o apellido. Selecciona para autocompletar.
                                  </div>
                                </div>
                                {selectedPlayerId ? (
                                  <span className="badge rounded-pill bg-success">Seleccionado</span>
                                ) : (
                                  <span
                                    className="badge rounded-pill"
                                    style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                                  >
                                    Opcional
                                  </span>
                                )}
                              </div>

                              <div className="input-group">
                                <span
                                  className="input-group-text"
                                  style={{ background: '#0f172a', border: '1px solid #1e293b', color: '#94a3b8' }}
                                >
                                  🔎
                                </span>
                                <input
                                  className="form-control admin-catalog-modal-input"
                                  value={playerSearchQ}
                                  onChange={(e: ChangeEvent<HTMLInputElement>) => void runPlayerSearch(e.target.value)}
                                  placeholder="Ej: 5095657 o Pablo o San Martín"
                                  style={{ background: '#0b1220' }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary"
                                  onClick={() => {
                                    setPlayerSearchQ('');
                                    setPlayerSearchResults([]);
                                    setPlayerSearchError(null);
                                    setPlayerSearchOpen(false);
                                    setSelectedPlayerId(null);
                                  }}
                                  title="Limpiar búsqueda"
                                >
                                  Limpiar
                                </button>
                              </div>

                              {playerSearchError && (
                                <div className="text-danger mt-2" style={{ fontSize: '0.85rem' }}>
                                  {playerSearchError}
                                </div>
                              )}

                              {playerSearchOpen && (
                                <div
                                  className="mt-2 rounded"
                                  style={{
                                    background: '#020617',
                                    border: '1px solid #1e293b',
                                    maxHeight: 220,
                                    overflow: 'auto',
                                  }}
                                >
                                  {playerSearchLoading ? (
                                    <div className="p-2 text-secondary" style={{ fontSize: '0.85rem' }}>
                                      Buscando…
                                    </div>
                                  ) : playerSearchResults.length === 0 ? (
                                    <div className="p-2 text-secondary" style={{ fontSize: '0.85rem' }}>
                                      Sin resultados.
                                    </div>
                                  ) : (
                                    playerSearchResults.map((p) => (
                                      <button
                                        key={p.playerId}
                                        type="button"
                                        className="w-100 text-start"
                                        style={{
                                          background: 'transparent',
                                          border: 'none',
                                          padding: '10px 12px',
                                          cursor: 'pointer',
                                        }}
                                        onClick={() => selectExistingPlayer(p)}
                                      >
                                        <div className="d-flex justify-content-between align-items-center">
                                          <div>
                                            <div className="text-light" style={{ fontWeight: 700 }}>
                                              {p.firstName} {p.lastName}
                                            </div>
                                            <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                                              PopID: <span style={{ color: '#38bdf8' }}>{p.popId}</span> · Nac: {isoToDdmmyyyy(p.birthDate)}
                                              {p.email ? (
                                                <>
                                                  {' '}· <span style={{ opacity: 0.9 }}>{p.email}</span>
                                                </>
                                              ) : null}
                                            </div>
                                          </div>
                                          <span
                                            className="badge rounded-pill"
                                            style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                                          >
                                            {p.popId}
                                          </span>
                                        </div>
                                      </button>
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="col-12">
                            <div className="d-flex align-items-center gap-2">
                              <span className="text-secondary" style={{ fontSize: '0.8rem' }}>
                                Si no existe, completa los campos de abajo para crearlo.
                              </span>
                              <div className="flex-grow-1" style={{ height: 1, background: '#1e293b' }} />
                            </div>
                          </div>

                          <div className="col-12 col-md-6">
                            <label className="form-label text-light">Nombre *</label>
                            <input
                              className="form-control admin-catalog-modal-input"
                              value={regFirstName}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => setRegFirstName(normalizeNameInput(e.target.value))}
                              placeholder="Ej: Juan"
                              required
                            />
                          </div>

                          <div className="col-12 col-md-6">
                            <label className="form-label text-light">Apellido *</label>
                            <input
                              className="form-control admin-catalog-modal-input"
                              value={regLastName}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => setRegLastName(normalizeNameInput(e.target.value))}
                              placeholder="Ej: Pérez"
                              required
                            />
                          </div>

                          <div className="col-12 col-md-6">
                            <label className="form-label text-light">Fecha de nacimiento *</label>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="form-control admin-catalog-modal-input"
                              value={regBirthDate}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => setRegBirthDate(normalizeBirthDateInput(e.target.value))}
                              placeholder="DD/MM/AAAA"
                              required
                            />
                          </div>

                          <div className="col-12 col-md-6">
                            <label className="form-label text-light">PopID *</label>
                            <input
                              className="form-control admin-catalog-modal-input"
                              value={regPopId}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => setRegPopId(normalizePopId(e.target.value))}
                              placeholder="PopID"
                              required
                            />
                          </div>

                          {Boolean(event.requiresDecklistPdf) && (
                            <div className="col-12">
                              <label className="form-label text-light">Entrega de lista</label>
                              <select
                                className="form-select admin-catalog-modal-input"
                                value={regDecklistDelivery}
                                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                                  setRegDecklistDelivery(e.target.value as DecklistDelivery)
                                }
                              >
                                <option value="physical">{decklistDeliveryLabel('physical')}</option>
                                <option value="in_store">{decklistDeliveryLabel('in_store')}</option>
                                <option value="upload">{decklistDeliveryLabel('upload')}</option>
                              </select>
                              <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                                Si el jugador aún no tiene lista, marca “Entregar lista física / en tienda”.
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      <div className="col-12">
                        <label className="form-label text-light">Email *</label>
                        <input
                          type="email"
                          className="form-control admin-catalog-modal-input"
                          value={regEmail}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setRegEmail(e.target.value)}
                          placeholder="correo@ejemplo.com"
                          required
                        />
                      </div>

                      <div className="col-12">
                        <label className="form-label text-light">Teléfono (opcional)</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={regPhone}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setRegPhone(e.target.value)}
                          placeholder="+56 9 1234 5678"
                        />
                      </div>

                      <div className="col-12">
                        <label className="form-label text-light">Nota admin (opcional)</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={regNote}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setRegNote(e.target.value)}
                          placeholder="Staff / premio / invitado, etc."
                        />
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer border-secondary">
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={closeRegModal}>
                      Cerrar
                    </button>

                    <button
                      type="submit"
                      className="btn btn-sm btn-info"
                      style={{ fontWeight: 800 }}
                      disabled={isSubmittingReg}
                    >
                      {isSubmittingReg
                        ? 'Registrando…'
                        : regMode === 'comp'
                          ? 'Registrar cortesía'
                          : 'Registrar pagado'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}

      {isPointsOpen && event && pointsRegistration && pointsEnabled && (
        <>
          <div
            className="modal-backdrop fade show"
            style={{ zIndex: 1040, background: 'rgba(15,23,42,0.75)' }}
            onClick={closePointsModal}
          />

          <div className="modal fade show d-block" tabIndex={-1} style={{ zIndex: 1050 }}>
            <div className="modal-dialog modal-dialog-centered">
              <div className="modal-content admin-catalog-modal">
                <div className="modal-header border-secondary">
                  <div>
                    <h5 className="modal-title text-light mb-0">
                      {pointsState.mode === 'remove' ? 'Quitar puntos' : 'Asignar puntos'}
                    </h5>
                    <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                      {event.title} · Inscripción #{pointsRegistration.id}
                    </div>
                  </div>
                  <button type="button" className="btn-close btn-close-white" onClick={closePointsModal} />
                </div>

                <form onSubmit={submitPoints}>
                  <div className="modal-body">
                    {pointsError && (
                      <div className="alert alert-danger py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {pointsError}
                      </div>
                    )}

                    {pointsSuccess && (
                      <div className="alert alert-success py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {pointsSuccess}
                      </div>
                    )}

                    <div className="p-3 rounded" style={{ background: '#0b1220', border: '1px solid #1e293b' }}>
                      <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                        Jugador
                      </div>
                      <div className="text-light" style={{ fontWeight: 800 }}>
                        {pointsRegistration.buyerName || '—'}
                      </div>
                      <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                        {pointsRegistration.buyerEmail || '—'}
                      </div>
                    </div>

                    <div className="row g-3 mt-1">
                      {pointsState.mode === 'remove' && (
                        <div className="col-12">
                          <div className="alert alert-warning py-2 px-3 mb-0" style={{ fontSize: '0.85rem' }}>
                            Esta inscripción ya tiene puntos asignados. Aquí solo puedes <strong>revertir</strong> esos puntos.
                            {typeof pointsState.existingPoints === 'number' ? (
                              <> Se revertirán <strong>{Math.abs(pointsState.existingPoints)}</strong> puntos.</>
                            ) : (
                              <> No se pudo determinar el monto exacto; ingresa cuántos puntos quieres quitar.</>
                            )}
                          </div>
                        </div>
                      )}
                      {boolish(eventRec ? pick(eventRec, 'sppEnabled', 'spp_enabled') : undefined) && (
                        <div className="col-12">
                          <label className="form-label text-light">TOP / Placement *</label>
                          <select
                            className="form-select admin-catalog-modal-input"
                            value={pointsPlacement}
                            onChange={(e: ChangeEvent<HTMLSelectElement>) => setPointsPlacement(e.target.value)}
                            required
                          >
                            <option value="">Selecciona TOP…</option>
                            {(() => {
                              const limitRaw = eventRec ? pick(eventRec, 'sppTopLimit', 'spp_top_limit') : undefined;
                              const max = getNumber(limitRaw, 0) > 0 ? getNumber(limitRaw, 0) : 64;
                              return Array.from({ length: max }, (_, i) => i + 1).map((v) => (
                                <option key={v} value={String(v)}>
                                  TOP {v}
                                </option>
                              ));
                            })()}
                          </select>
                          <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                            Se guardará el puntaje asociado al TOP seleccionado (según configuración del evento).
                          </div>
                        </div>
                      )}

                      <div className="col-12">
                        <label className="form-label text-light">
                          {pointsState.mode === 'remove' ? 'Puntos a quitar' : 'Puntos (entero)'}{pointsState.mode === 'remove' && typeof pointsState.existingPoints === 'number' ? '' : ' *'}
                        </label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          inputMode="numeric"
                          value={pointsValue}
                          onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            setPointsValue(normalizeIntInput(e.target.value))
                          }
                          placeholder="Ej: 100"
                          required={!(pointsState.mode === 'remove' && typeof pointsState.existingPoints === 'number')}
                        />
                        <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                          {pointsState.mode === 'remove'
                            ? 'Si no aparece el monto automático, escribe cuántos puntos quieres revertir.'
                            : 'Sin decimales. Puedes usar negativo si corresponde.'}
                        </div>
                      </div>

                      <div className="col-12">
                        <label className="form-label text-light">Motivo / nota (opcional)</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={pointsReason}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setPointsReason(e.target.value)}
                          placeholder="Ej: premio, corrección, bonus, etc."
                        />
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer border-secondary">
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={closePointsModal}>
                      Cerrar
                    </button>

                    <button
                      type="submit"
                      className="btn btn-sm btn-warning"
                      style={{ fontWeight: 800 }}
                      disabled={isSubmittingPoints}
                    >
                      {isSubmittingPoints ? (pointsState.mode === 'remove' ? 'Quitando…' : 'Asignando…') : (pointsState.mode === 'remove' ? 'Quitar puntos' : 'Asignar puntos')}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}