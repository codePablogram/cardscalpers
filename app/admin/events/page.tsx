'use client';

import { useEffect, useMemo, useRef, useState, ChangeEvent, FormEvent } from 'react';

type EventStatus = 'draft' | 'published' | 'closed' | 'cancelled';

type EventType =
  | 'casual'
  | 'league_challenge'
  | 'league_cup'
  | 'tournament'
  | 'sealed'
  | 'other'
  | 'pre_release';

type AdminEventRow = {
  id: number;
  storeId?: number;
  type: EventType;
  title: string;
  description?: string | null;
  startAt: string; // ISO
  endAt?: string | null;
  timezone?: string;
  capacity?: number | null;
  registeredCount?: number;
  remainingCapacity?: number | null;
  entryFeeCents?: number;
  requiresDecklistPdf?: boolean;
  status: EventStatus;
  createdAt?: string;
  updatedAt?: string;
  sppEnabled?: boolean;
  sppTopLimit?: number | null;
};

type UnknownRecord = Record<string, unknown>;

type PlayerSearchRow = {
  playerId: number;
  playerIdentifierId?: number | null;
  firstName: string;
  lastName: string;
  birthDate: string; // ISO YYYY-MM-DD
  popId: string;
  email?: string | null;
};

function isRecord(v: unknown): v is UnknownRecord {
  return typeof v === 'object' && v !== null;
}

function getString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function getNumber(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function getBoolean(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'yes' || s === 'y' || s === 'on') return true;
    if (s === '0' || s === 'false' || s === 'no' || s === 'n' || s === 'off' || s === '') return false;
    // Unknown string: prefer fallback to avoid enabling accidentally
    return fallback;
  }
  return fallback;
}

function pick(rec: UnknownRecord, ...keys: string[]): unknown {
  for (const k of keys) {
    if (k in rec) return rec[k];
  }
  return undefined;
}

function normalizeEventRow(raw: unknown): AdminEventRow | null {
  if (!isRecord(raw)) return null;

  const id = getNumber(pick(raw, 'id'));
  if (!Number.isFinite(id) || id <= 0) return null;

  const type = getString(pick(raw, 'type'), 'other') as EventType;
  const status = getString(pick(raw, 'status'), 'draft') as EventStatus;

  return {
    id,
    storeId:
      getNumber(pick(raw, 'storeId', 'store_id'), undefined as unknown as number) ||
      undefined,
    type,
    title: getString(pick(raw, 'title')),
    description:
      typeof pick(raw, 'description') === 'string'
        ? (pick(raw, 'description') as string)
        : null,
    startAt: getString(pick(raw, 'startAt', 'start_at')),
    endAt:
      typeof pick(raw, 'endAt', 'end_at') === 'string'
        ? (pick(raw, 'endAt', 'end_at') as string)
        : null,
    timezone: getString(pick(raw, 'timezone'), 'America/Santiago'),
    capacity: (() => {
      const v = pick(raw, 'capacity');
      if (v === null || v === undefined) return null;
      const n = getNumber(v, NaN);
      return Number.isFinite(n) ? n : null;
    })(),
    registeredCount: (() => {
      const v = pick(raw, 'registeredCount', 'registered_count');
      const n = getNumber(v, NaN);
      return Number.isFinite(n) ? n : undefined;
    })(),
    remainingCapacity: (() => {
      const v = pick(raw, 'remainingCapacity', 'remaining_capacity');
      if (v === null) return null;
      if (v === undefined) return undefined;
      const n = getNumber(v, NaN);
      return Number.isFinite(n) ? n : undefined;
    })(),
    entryFeeCents: getNumber(pick(raw, 'entryFeeCents', 'entry_fee_cents'), 0),
    requiresDecklistPdf: getBoolean(
      pick(raw, 'requiresDecklistPdf', 'requires_decklist_pdf'),
      false,
    ),
    sppEnabled: getBoolean(pick(raw, 'sppEnabled', 'spp_enabled'), false),
    sppTopLimit: (() => {
      const v = pick(raw, 'sppTopLimit', 'spp_top_limit');
      if (v === null || v === undefined) return null;
      const n = getNumber(v, NaN);
      return Number.isFinite(n) ? n : null;
    })(),
    status,
    createdAt:
      typeof pick(raw, 'createdAt', 'created_at') === 'string'
        ? (pick(raw, 'createdAt', 'created_at') as string)
        : undefined,
    updatedAt:
      typeof pick(raw, 'updatedAt', 'updated_at') === 'string'
        ? (pick(raw, 'updatedAt', 'updated_at') as string)
        : undefined,
  };
}

function formatCLP(n: number) {
  return `$${Math.max(0, Math.floor(n)).toLocaleString('es-CL')}`;
}

function formatDateTime(iso: string) {
  // Muestra en local (America/Santiago en tu máquina) y evita reventar si viene raro
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-CL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function registrationsUrl(eventId: number) {
  return `/api/admin/events/${eventId}/registrations`;
}

function isPokemonEvent(type: EventType) {
  return type === 'league_challenge' || type === 'league_cup';
}

type DecklistDelivery = 'upload' | 'in_store' | 'physical';

function decklistDeliveryLabel(v: DecklistDelivery) {
  switch (v) {
    case 'in_store':
      return 'Entregar en tienda';
    case 'physical':
      return 'Entregar lista física';
    case 'upload':
    default:
      return 'Subir PDF (online)';
  }
}

// ✅ Fecha nacimiento DD/MM/YYYY (UI) -> YYYY-MM-DD (API)
function normalizeBirthDateInput(v: string) {
  // Solo dígitos y '/' y largo máximo DD/MM/YYYY
  return v.replace(/[^0-9/]/g, '').slice(0, 10);
}

function ddmmyyyyToIso(v: string): string | null {
  // Espera DD/MM/YYYY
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
}

function isoToDdmmyyyy(iso: string): string {
  // iso esperado: YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function normalizePopId(v: string) {
  // PopID suele venir alfanumérico; limpiamos espacios y lo dejamos en mayúsculas
  return v.replace(/\s+/g, '').toUpperCase().slice(0, 64);
}

function normalizeNameInput(v: string) {
  return v.replace(/\s+/g, ' ').trimStart();
}

function typeLabel(t: EventType) {
  switch (t) {
    case 'league_challenge':
      return 'League Challenge';
    case 'league_cup':
      return 'League Cup';
    case 'pre_release':
      return 'Pre-Release';
    case 'sealed':
      return 'Sellado';
    case 'tournament':
      return 'Torneo';
    case 'casual':
      return 'Liga casual';
    case 'other':
    default:
      return 'Otro';
  }
}

function statusBadge(status: EventStatus) {
  switch (status) {
    case 'published':
      return <span className="badge rounded-pill bg-success">Publicado</span>;
    case 'closed':
      return <span className="badge rounded-pill bg-secondary">Cerrado</span>;
    case 'cancelled':
      return <span className="badge rounded-pill bg-danger">Cancelado</span>;
    case 'draft':
    default:
      return <span className="badge rounded-pill bg-warning text-dark">Borrador</span>;
  }
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// API: el backend normalmente valida patrones estrictos.
// El input `datetime-local` entrega "YYYY-MM-DDTHH:mm" (hora local).
// Enviamos un formato *sin timezone* y con segundos: "YYYY-MM-DDTHH:mm:00"
// y para MySQL: "YYYY-MM-DD HH:mm:00".
function datetimeLocalToIsoLocal(value: string): string | null {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  // Normalizamos agregando segundos.
  return `${v}:00`;
}

function datetimeLocalToMysql(value: string): string | null {
  const isoLocal = datetimeLocalToIsoLocal(value);
  if (!isoLocal) return null;
  return isoLocal.replace('T', ' ');
}

function parseNullableIntFromInput(v: string): number | null {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const n = Math.floor(Number(t));
  if (!Number.isFinite(n)) return null;
  return n;
}

export default function AdminEventsPage() {
  const [events, setEvents] = useState<AdminEventRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Editar evento (modal)
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<AdminEventRow | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStartAt, setEditStartAt] = useState('');
  const [editEndAt, setEditEndAt] = useState('');
  const [editTimezone, setEditTimezone] = useState('America/Santiago');
  const [editCapacity, setEditCapacity] = useState<string>('');
  const [editEntryFeeCents, setEditEntryFeeCents] = useState<string>('0');
  const [editRequiresDecklistPdf, setEditRequiresDecklistPdf] = useState(false);
  const [editStatus, setEditStatus] = useState<EventStatus>('draft');
  const [editSppEnabled, setEditSppEnabled] = useState(false);
  const [editSppTopLimit, setEditSppTopLimit] = useState<string>('');

  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  // Inscripción admin (gratis)
  const [isRegOpen, setIsRegOpen] = useState(false);
  const [regEvent, setRegEvent] = useState<AdminEventRow | null>(null);

  // Datos compra/inscripción (generales)
  const [regName, setRegName] = useState(''); // se usa para eventos NO Pokémon
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regNote, setRegNote] = useState('');

  // Datos jugador (Pokémon)
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regBirthDate, setRegBirthDate] = useState(''); // DD/MM/YYYY
  const [regPopId, setRegPopId] = useState('');

  // Buscar jugador existente (Pokémon)
  const [playerSearchQ, setPlayerSearchQ] = useState('');
  const [playerSearchLoading, setPlayerSearchLoading] = useState(false);
  const [playerSearchError, setPlayerSearchError] = useState<string | null>(null);
  const [playerSearchResults, setPlayerSearchResults] = useState<PlayerSearchRow[]>([]);
  const [playerSearchOpen, setPlayerSearchOpen] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Lista (si el evento la requiere)
  const [regDecklistDelivery, setRegDecklistDelivery] =
    useState<DecklistDelivery>('physical');

  const [isSubmittingReg, setIsSubmittingReg] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  const openRegModal = (ev: AdminEventRow) => {
    setRegEvent(ev);

    // generales
    setRegName('');
    setRegEmail('');
    setRegPhone('');
    setRegNote('');

    // Pokémon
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

    // Lista: para Pokémon por defecto es física; si no requiere lista, igual dejamos valor por defecto
    setRegDecklistDelivery(isPokemonEvent(ev.type) ? 'physical' : 'upload');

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
    setRegEvent(null);
  };

  const selectExistingPlayer = (p: PlayerSearchRow) => {
    setSelectedPlayerId(p.playerId);
    setRegFirstName(p.firstName);
    setRegLastName(p.lastName);
    setRegPopId(p.popId);
    setRegBirthDate(isoToDdmmyyyy(p.birthDate));
    if (p.email && p.email.includes('@')) {
      // Autocompleta email si viene disponible (players o última inscripción)
      setRegEmail(p.email);
    }
    setPlayerSearchOpen(false);
  };

  const runPlayerSearch = async (q: string) => {
    const trimmed = q.trim();
    setPlayerSearchQ(q);

    // Reglas: buscamos solo si hay 2+ chars o si parece PopID (>=5)
    if (trimmed.length < 2) {
      setPlayerSearchResults([]);
      setPlayerSearchError(null);
      setPlayerSearchOpen(false);
      return;
    }

    // abort previo
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setPlayerSearchLoading(true);
    setPlayerSearchError(null);
    setPlayerSearchOpen(true);

    try {
      const params = new URLSearchParams({
        storeSlug: 'single-planet',
        q: trimmed,
      });

      const res = await fetch(`/api/admin/players/search?${params.toString()}`, {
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
              const playerId = getNumber(pick(r, 'playerId', 'player_id', 'id'), 0);
              const playerIdentifierId = getNumber(pick(r, 'playerIdentifierId', 'player_identifier_id'), 0) || null;
              const firstName = getString(pick(r, 'firstName', 'first_name'));
              const lastName = getString(pick(r, 'lastName', 'last_name'));

              // API puede venir como YYYY-MM-DD o con tiempo (YYYY-MM-DDTHH:mm:ssZ)
              const birthRaw = getString(pick(r, 'birthDate', 'birth_date'));
              const birthDate = birthRaw.includes('T') ? birthRaw.split('T')[0] : birthRaw;

              const popId = getString(pick(r, 'popId', 'pop_id', 'id_value'));
              // Puede venir como `email` (players) o como `buyerEmail/buyer_email` (registrations)
              const emailRaw = pick(r, 'email', 'buyerEmail', 'buyer_email');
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

  const onSubmitReg = async (e: FormEvent) => {
    e.preventDefault();
    if (!regEvent) return;

    const email = regEmail.trim();
    const phone = regPhone.trim();
    const note = regNote.trim();

    const pokemon = isPokemonEvent(regEvent.type);

    // Email obligatorio para cualquier inscripción admin
    if (!email) {
      setRegError('Email es requerido.');
      return;
    }
    // (mínima validación) evita strings sin @
    if (!email.includes('@')) {
      setRegError('Email inválido.');
      return;
    }

    let birthIso: string | null = null;

    // Validaciones
    if (pokemon) {
      const first = regFirstName.trim();
      const last = regLastName.trim();
      const birthRaw = regBirthDate.trim();
      birthIso = ddmmyyyyToIso(birthRaw);
      const popid = regPopId.trim();

      if (!first) {
        setRegError('Nombre es requerido.');
        return;
      }
      if (!last) {
        setRegError('Apellido es requerido.');
        return;
      }
      if (!birthRaw) {
        setRegError('Fecha de nacimiento es requerida.');
        return;
      }
      if (!birthIso) {
        setRegError('Fecha de nacimiento inválida. Usa formato DD/MM/YYYY.');
        return;
      }
      if (!popid) {
        setRegError('PopID es requerido.');
        return;
      }
    } else {
      const name = regName.trim();
      if (!name) {
        setRegError('Nombre es requerido.');
        return;
      }
    }

    setIsSubmittingReg(true);
    setRegError(null);
    setRegSuccess(null);

    try {
      // Compatibilidad: seguimos enviando buyerName, pero para Pokémon lo construimos.
      const buyerName = pokemon
        ? `${regFirstName.trim()} ${regLastName.trim()}`.trim()
        : regName.trim();

      // Si el evento requiere lista y el admin marca entrega física/en tienda,
      // mandamos un estado inicial para no dejarlo como "missing".
      const wantsDecklistPhysical =
        Boolean(regEvent.requiresDecklistPdf) && regDecklistDelivery !== 'upload';

      const payload: Record<string, unknown> = {
        buyerName,
        buyerEmail: email,
        buyerPhone: phone || null,
        adminNote: note || null,
        isComp: true,
      };

      if (pokemon) {
        payload.playerFirstName = regFirstName.trim();
        payload.playerLastName = regLastName.trim();
        payload.playerBirthDate = birthIso; // ✅ ISO YYYY-MM-DD
        payload.playerPopId = regPopId.trim();
        if (selectedPlayerId) {
          payload.playerId = selectedPlayerId;
        }
      }

      if (wantsDecklistPhysical) {
        payload.decklistStatus = regDecklistDelivery; // 'in_store' | 'physical'
      }

      const res = await fetch(registrationsUrl(regEvent.id), {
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

      setRegSuccess('Jugador inscrito (gratis) correctamente.');
      setRegError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error registrando inscripción.';
      setRegError(msg);
    } finally {
      setIsSubmittingReg(false);
    }
  };

  const loadEvents = async () => {
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/admin/events', { cache: 'no-store' });
      if (!res.ok) throw new Error('Error al consultar /api/admin/events');

      const json = (await res.json()) as unknown;

      // Soporta 2 formatos:
      // 1) { ok: true, data: [...] }
      // 2) [ ... ]
      const data: unknown = isRecord(json) && 'data' in json ? (json as UnknownRecord).data : json;

      if (!Array.isArray(data)) {
        throw new Error('Respuesta inválida desde /api/admin/events');
      }

      const normalized = data
        .map((row) => normalizeEventRow(row))
        .filter((v): v is AdminEventRow => v !== null);

      setEvents(normalized);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error cargando eventos.';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const openEditModal = (ev: AdminEventRow) => {
    // Primero abrimos con lo que viene del listado (instantáneo)
    setEditEvent(ev);
    setEditTitle(ev.title || '');
    setEditDescription(ev.description || '');
    setEditStartAt(toDatetimeLocalValue(ev.startAt));
    setEditEndAt(toDatetimeLocalValue(ev.endAt ?? null));
    setEditTimezone(ev.timezone || 'America/Santiago');
    setEditCapacity(ev.capacity === null || ev.capacity === undefined ? '' : String(ev.capacity));
    setEditEntryFeeCents(String(ev.entryFeeCents ?? 0));
    setEditRequiresDecklistPdf(getBoolean(ev.requiresDecklistPdf, false));
    setEditStatus(ev.status || 'draft');

    // OJO: esto puede venir malo del listado, pero lo seteamos igual por mientras
    setEditSppEnabled(getBoolean(ev.sppEnabled, false));
    setEditSppTopLimit(ev.sppTopLimit === null || ev.sppTopLimit === undefined ? '' : String(ev.sppTopLimit));

    setEditError(null);
    setEditSuccess(null);
    setIsEditOpen(true);

    // Luego: refrescamos desde el detalle (fuente de verdad) para SPP
    void (async () => {
      try {
        const qs = new URLSearchParams({ storeSlug: 'single-planet' });
        const res = await fetch(`/api/admin/events/${ev.id}?${qs.toString()}`, { cache: 'no-store' });
        const json = (await res.json()) as unknown;

        // Soporta: { ok:true, event:{...} } | { ok:true, data:{...} } | { ok:true, data:{ event:{...} } } | { ...evento }
        const candidateA = isRecord(json) && (json as UnknownRecord).ok === true ? (json as UnknownRecord) : null;
        const dataAny = candidateA && isRecord(candidateA.data) ? (candidateA.data as UnknownRecord) : null;

        const rawEvent =
          (candidateA && isRecord(candidateA.event)
            ? candidateA.event
            : dataAny && isRecord(dataAny.event)
              ? dataAny.event
              : candidateA && isRecord(candidateA.data)
                ? candidateA.data
                : json) as unknown;

        // Lee SPP directo o anidado en `spp`
        const readSppEnabled = (obj: unknown): boolean => {
          if (!isRecord(obj)) return false;

          const direct = pick(obj, 'sppEnabled', 'spp_enabled');
          if (direct !== undefined) return getBoolean(direct, false);

          const sppAny = (obj as UnknownRecord).spp;
          if (isRecord(sppAny)) {
            const v = pick(sppAny as UnknownRecord, 'enabled', 'spp_enabled', 'sppEnabled');
            if (v !== undefined) return getBoolean(v, false);
          }
          return false;
        };

        const readSppTopLimit = (obj: unknown): number | null => {
          if (!isRecord(obj)) return null;

          const direct = pick(obj, 'sppTopLimit', 'spp_top_limit');
          if (direct !== undefined) {
            const n = getNumber(direct, NaN);
            return Number.isFinite(n) ? Math.floor(n) : null;
          }

          const sppAny = (obj as UnknownRecord).spp;
          if (isRecord(sppAny)) {
            const v = pick(sppAny as UnknownRecord, 'topLimit', 'top_limit', 'spp_top_limit', 'limit');
            if (v !== undefined) {
              const n = getNumber(v, NaN);
              return Number.isFinite(n) ? Math.floor(n) : null;
            }
          }
          return null;
        };

        const sppEnabledFromApi = readSppEnabled(rawEvent);
        const sppTopLimitFromApi = readSppTopLimit(rawEvent);

        // ✅ Esto es lo que arregla tu “Deshabilitado”
        setEditSppEnabled(Boolean(sppEnabledFromApi));
        setEditSppTopLimit(sppTopLimitFromApi === null ? '' : String(sppTopLimitFromApi));

        // Opcional: refrescar el resto si se puede normalizar
        const normalized = normalizeEventRow(rawEvent);
        if (normalized) {
          setEditTitle(normalized.title || '');
          setEditDescription(normalized.description || '');
          setEditStartAt(toDatetimeLocalValue(normalized.startAt));
          setEditEndAt(toDatetimeLocalValue(normalized.endAt ?? null));
          setEditTimezone(normalized.timezone || 'America/Santiago');
          setEditCapacity(normalized.capacity === null || normalized.capacity === undefined ? '' : String(normalized.capacity));
          setEditEntryFeeCents(String(normalized.entryFeeCents ?? 0));
          setEditRequiresDecklistPdf(getBoolean(normalized.requiresDecklistPdf, false));
          setEditStatus(normalized.status || 'draft');
        }
      } catch {
        // Silencioso: el modal ya abrió
      }
    })();
  };

  const closeEditModal = () => {
    setIsEditOpen(false);
    setEditEvent(null);
    setEditError(null);
    setEditSuccess(null);
    setEditSppEnabled(false);
    setEditSppTopLimit('');
  };

  const onSubmitEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editEvent) return;

    const title = editTitle.trim();
    if (!title) return void setEditError('Título es requerido.');

    const startAtMysql = datetimeLocalToMysql(editStartAt);
    if (!startAtMysql) return void setEditError('Fecha/hora de inicio inválida.');

    const endAtMysql = editEndAt ? datetimeLocalToMysql(editEndAt) : null;
    if (editEndAt && !endAtMysql) return void setEditError('Fecha/hora de término inválida.');

    const capacity = parseNullableIntFromInput(editCapacity);
    if (capacity !== null && capacity < 0) return void setEditError('Capacidad debe ser >= 0 o vacío.');

    const fee = parseNullableIntFromInput(editEntryFeeCents) ?? 0;
    if (fee < 0) return void setEditError('Entrada debe ser >= 0.');

    const pokemon = isPokemonEvent(editEvent.type);
    if (pokemon && editSppEnabled) {
      const topLimit = parseNullableIntFromInput(editSppTopLimit);
      if (topLimit === null || topLimit < 1) {
        return void setEditError('TOP límite es requerido y debe ser >= 1 cuando SPP está habilitado.');
      }
    }

    setIsSavingEdit(true);
    setEditError(null);
    setEditSuccess(null);

    try {
      const payload: Record<string, unknown> = {
        title,
        description: editDescription.trim() || null,

        // Backend: preferimos snake_case
        start_at: startAtMysql,
        end_at: endAtMysql,
        timezone: (editTimezone || 'America/Santiago').trim(),

        capacity: capacity === null ? null : capacity,
        entry_fee_cents: fee,
        requires_decklist_pdf: Boolean(editRequiresDecklistPdf) ? 1 : 0,
      };
      if (pokemon) {
        payload.spp_enabled = editSppEnabled ? 1 : 0;
        payload.spp_top_limit = editSppEnabled ? (parseNullableIntFromInput(editSppTopLimit) ?? null) : null;
      }
      payload.status = editStatus;

      const res = await fetch(`/api/admin/events/${editEvent.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as unknown;
      if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error actualizando evento.')
          : 'Error actualizando evento.';
        throw new Error(msg);
      }

      setEditSuccess('Evento actualizado.');
      await loadEvents();
      // cerrar modal luego de refrescar
      setTimeout(() => closeEditModal(), 250);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error actualizando evento.';
      setEditError(msg);
    } finally {
      setIsSavingEdit(false);
    }
  };
  // Soporte para eliminar eventos
  const [isDeletingId, setIsDeletingId] = useState<number | null>(null);

  const deleteEvent = async (ev: AdminEventRow) => {
    const ok = window.confirm(`¿Eliminar el evento #${ev.id} (${ev.title})?\n\nEsta acción no se puede deshacer.`);
    if (!ok) return;

    setIsDeletingId(ev.id);
    try {
      const qs = new URLSearchParams({ storeSlug: 'single-planet' });
      const res = await fetch(`/api/admin/events/${ev.id}?${qs.toString()}`, { method: 'DELETE' });
      let json: unknown = null;
      try { json = await res.json(); } catch { json = null; }

      if (!res.ok || (isRecord(json) && (json as UnknownRecord).ok === false)) {
        const msg = isRecord(json)
          ? getString((json as UnknownRecord).error, 'Error eliminando evento.')
          : 'Error eliminando evento.';
        throw new Error(msg);
      }

      await loadEvents();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error eliminando evento.';
      alert(msg);
    } finally {
      setIsDeletingId(null);
    }
  };

  const totals = useMemo(() => {
    const published = events.filter((e) => e.status === 'published').length;
    const draft = events.filter((e) => e.status === 'draft').length;
    return { total: events.length, published, draft };
  }, [events]);

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="h4 text-light mb-1">Eventos</h1>
          <p className="text-secondary mb-0" style={{ fontSize: '0.9rem' }}>
            Administración de eventos (ligas, cups, challenges, pre-release, sellados, etc).
          </p>
        </div>

        <div className="d-flex gap-2">
          <a href="/admin/events/new" className="btn btn-sm btn-success" style={{ fontWeight: 600 }}>
            + Crear evento
          </a>
        </div>
      </div>

      <div className="d-flex gap-3 mb-3">
        <div className="admin-catalog-stat-card">
          <div className="admin-catalog-stat-label">Total eventos</div>
          <div className="admin-catalog-stat-value">{totals.total.toLocaleString('es-CL')}</div>
        </div>
        <div className="admin-catalog-stat-card admin-catalog-stat-card--green">
          <div className="admin-catalog-stat-label">Publicados</div>
          <div className="admin-catalog-stat-value">{totals.published.toLocaleString('es-CL')}</div>
        </div>
        <div className="admin-catalog-stat-card">
          <div className="admin-catalog-stat-label">Borradores</div>
          <div className="admin-catalog-stat-value">{totals.draft.toLocaleString('es-CL')}</div>
        </div>
      </div>

      {errorMsg && (
        <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: '0.85rem' }}>
          {errorMsg}
        </div>
      )}

      {isLoading ? (
        <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
          Cargando eventos…
        </p>
      ) : events.length === 0 ? (
        <div className="card border-0" style={{ background: '#020617' }}>
          <div className="card-body">
            <p className="text-secondary mb-0" style={{ fontSize: '0.9rem' }}>
              Aún no tienes eventos creados.
            </p>
          </div>
        </div>
      ) : (
        <div className="table-responsive">
          <table className="table table-dark table-sm align-middle admin-catalog-table">
            <thead>
              <tr>
                <th>Título</th>
                <th>Tipo</th>
                <th>Inicio</th>
                <th>Estado</th>
                <th className="text-end">Cupos restantes</th>
                <th className="text-end">Entrada</th>
                <th className="text-center">Lista</th>
                <th className="text-end">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{ev.title}</td>
                  <td>
                    <span
                      className="badge rounded-pill"
                      style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                    >
                      {typeLabel(ev.type)}
                    </span>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(ev.startAt)}</td>
                  <td>{statusBadge(ev.status)}</td>
                  <td className="text-end">
                    {ev.capacity === null || ev.capacity === undefined ? (
                      <span style={{ opacity: 0.6 }}>—</span>
                    ) : (
                      <div style={{ lineHeight: 1.1 }}>
                        <div className="text-light" style={{ fontWeight: 800 }}>
                          {Math.max(
                            0,
                            (ev.remainingCapacity ?? (ev.capacity - (ev.registeredCount ?? 0))) as number,
                          ).toLocaleString('es-CL')}
                        </div>
                        <div className="text-secondary" style={{ fontSize: '0.75rem' }}>
                          Inscritos: {(ev.registeredCount ?? 0).toLocaleString('es-CL')} / {ev.capacity.toLocaleString('es-CL')}
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="text-end">{formatCLP(ev.entryFeeCents ?? 0)}</td>
                  <td className="text-center">
                    {ev.requiresDecklistPdf ? (
                      <span className="badge rounded-pill bg-info text-dark">Requiere</span>
                    ) : (
                      <span style={{ opacity: 0.6 }}>—</span>
                    )}
                  </td>
                  <td className="text-end">
                    <div className="d-flex justify-content-end gap-1">
                      <a href={`/admin/events/${ev.id}`} className="btn btn-sm btn-outline-light" style={{ fontSize: '0.8rem' }}>
                        Ver
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        style={{ fontSize: '0.8rem' }}
                        onClick={() => openEditModal(ev)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        style={{ fontSize: '0.8rem' }}
                        disabled={isDeletingId === ev.id}
                        onClick={() => void deleteEvent(ev)}
                        title="Eliminar evento"
                      >
                        {isDeletingId === ev.id ? 'Eliminando…' : 'Eliminar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 text-secondary" style={{ fontSize: '0.8rem' }}>
        Nota: “Crear” y “Ver” están operativos. “Editar” lo implementamos en el siguiente paso.
      </div>

      {isRegOpen && regEvent && (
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
                  <h5 className="modal-title text-light">Inscribir jugador (gratis)</h5>
                  <button type="button" className="btn-close btn-close-white" onClick={closeRegModal} />
                </div>

                <form onSubmit={onSubmitReg}>
                  <div className="modal-body">
                    <div className="mb-3 p-3 rounded" style={{ background: '#0b1220', border: '1px solid #1e293b' }}>
                      <div className="d-flex justify-content-between align-items-start gap-2">
                        <div>
                          <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
                            Evento
                          </div>
                          <div className="text-light" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                            {regEvent.title}
                          </div>
                          <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
                            {formatDateTime(regEvent.startAt)}
                          </div>
                        </div>
                        <span className="badge rounded-pill" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
                          {typeLabel(regEvent.type)}
                        </span>
                      </div>
                    </div>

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
                      {isPokemonEvent(regEvent.type) ? (
                        <>
                          <div className="col-12">
                            <div
                              ref={searchBoxRef}
                              className="p-3 rounded"
                              style={{
                                background: '#0b1220',
                                border: '1px solid #1e293b',
                              }}
                            >
                              <div className="d-flex justify-content-between align-items-center mb-2">
                                <div>
                                  <div className="text-light" style={{ fontWeight: 700 }}>Buscar jugador existente</div>
                                  <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                                    Busca por PopID, nombre o apellido. Selecciona para autocompletar.
                                  </div>
                                </div>
                                {selectedPlayerId ? (
                                  <span className="badge rounded-pill bg-success">Seleccionado</span>
                                ) : (
                                  <span className="badge rounded-pill" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>Opcional</span>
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
                                  placeholder="Ej: 123456 (PopID) o Pablo o San Martín"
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
                                            <div className="text-secondary" style={{ fontSize: '0.75rem', opacity: 0.85 }}>
                                              playerId: #{p.playerId}{p.playerIdentifierId ? ` · identId: #${p.playerIdentifierId}` : ''}
                                            </div>
                                          </div>
                                          <span className="badge rounded-pill" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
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
                              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                setRegBirthDate(normalizeBirthDateInput(e.target.value))
                              }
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
                              placeholder="PopID (texto)"
                              required
                            />
                          </div>

                          {Boolean(regEvent.requiresDecklistPdf) && (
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
                      ) : (
                        <>
                          <div className="col-12">
                            <label className="form-label text-light">Nombre y apellido *</label>
                            <input
                              className="form-control admin-catalog-modal-input"
                              value={regName}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => setRegName(e.target.value)}
                              placeholder="Ej: Juan Pérez"
                              required
                            />
                          </div>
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
                          placeholder="Invitado / staff / premio, etc."
                        />
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer border-secondary">
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={closeRegModal}>
                      Cerrar
                    </button>

                    <button type="submit" className="btn btn-sm btn-info" disabled={isSubmittingReg}>
                      {isSubmittingReg ? 'Inscribiendo…' : 'Inscribir gratis'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}

      {isEditOpen && editEvent && (
        <>
          <div
            className="modal-backdrop fade show"
            style={{ zIndex: 1040, background: 'rgba(15,23,42,0.75)' }}
            onClick={closeEditModal}
          />

          <div className="modal fade show d-block" tabIndex={-1} style={{ zIndex: 1050 }}>
            <div className="modal-dialog modal-dialog-centered modal-lg">
              <div className="modal-content admin-catalog-modal">
                <div className="modal-header border-secondary">
                  <div>
                    <h5 className="modal-title text-light mb-0">Editar evento</h5>
                    <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                      #{editEvent.id} · {typeLabel(editEvent.type)}
                    </div>
                  </div>
                  <button type="button" className="btn-close btn-close-white" onClick={closeEditModal} />
                </div>

                <form onSubmit={onSubmitEdit}>
                  <div className="modal-body">
                    {editError && (
                      <div className="alert alert-danger py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {editError}
                      </div>
                    )}

                    {editSuccess && (
                      <div className="alert alert-success py-1 px-2 mb-3" style={{ fontSize: '0.85rem' }}>
                        {editSuccess}
                      </div>
                    )}

                    <div className="row g-3">
                      <div className="col-12">
                        <label className="form-label text-light">Título *</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={editTitle}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditTitle(e.target.value)}
                          required
                        />
                      </div>

                      <div className="col-12">
                        <label className="form-label text-light">Descripción</label>
                        <textarea
                          className="form-control admin-catalog-modal-input"
                          value={editDescription}
                          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setEditDescription(e.target.value)}
                          rows={3}
                        />
                      </div>

                      <div className="col-12 col-md-6">
                        <label className="form-label text-light">Inicio *</label>
                        <input
                          type="datetime-local"
                          className="form-control admin-catalog-modal-input"
                          value={editStartAt}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditStartAt(e.target.value)}
                          required
                        />
                      </div>

                      <div className="col-12 col-md-6">
                        <label className="form-label text-light">Término (opcional)</label>
                        <input
                          type="datetime-local"
                          className="form-control admin-catalog-modal-input"
                          value={editEndAt}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditEndAt(e.target.value)}
                        />
                      </div>

                      <div className="col-12 col-md-6">
                        <label className="form-label text-light">Zona horaria</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={editTimezone}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditTimezone(e.target.value)}
                          placeholder="America/Santiago"
                        />
                      </div>

                      <div className="col-12 col-md-3">
                        <label className="form-label text-light">Capacidad</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={editCapacity}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditCapacity(e.target.value)}
                          placeholder="Vacío = sin límite"
                          inputMode="numeric"
                        />
                        <div className="text-secondary mt-1" style={{ fontSize: '0.75rem' }}>
                          Vacío = sin límite
                        </div>
                      </div>

                      <div className="col-12 col-md-3">
                        <label className="form-label text-light">Entrada (cents)</label>
                        <input
                          className="form-control admin-catalog-modal-input"
                          value={editEntryFeeCents}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => setEditEntryFeeCents(e.target.value)}
                          inputMode="numeric"
                        />
                        <div className="text-secondary mt-1" style={{ fontSize: '0.75rem' }}>
                          Se muestra como CLP.
                        </div>
                      </div>

                      {isPokemonEvent(editEvent.type) && (
                        <>
                          <div className="col-12">
                            <div className="p-3 rounded" style={{ background: '#0b1220', border: '1px solid #1e293b' }}>
                              <div className="d-flex justify-content-between align-items-center mb-2">
                                <div className="text-light" style={{ fontWeight: 800 }}>Puntos (SPP)</div>
                                <span
                                  className="badge rounded-pill"
                                  style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                                >
                                  {editSppEnabled ? 'Habilitado' : 'Deshabilitado'}
                                </span>
                              </div>

                              <div className="form-check mb-2">
                                <input
                                  className="form-check-input"
                                  type="checkbox"
                                  id="sppEnabled_edit"
                                  checked={editSppEnabled}
                                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                    const v = e.target.checked;
                                    setEditSppEnabled(v);
                                    if (!v) setEditSppTopLimit('');
                                  }}
                                />
                                <label className="form-check-label text-light" htmlFor="sppEnabled_edit">
                                  Este evento suma puntos (SPP)
                                </label>
                              </div>

                              <div className="row g-2">
                                <div className="col-12 col-md-4">
                                  <label className="form-label text-light">TOP límite</label>
                                  <input
                                    className="form-control admin-catalog-modal-input"
                                    value={editSppTopLimit}
                                    onChange={(e: ChangeEvent<HTMLInputElement>) => setEditSppTopLimit(e.target.value)}
                                    inputMode="numeric"
                                    placeholder="Ej: 8"
                                    disabled={!editSppEnabled}
                                  />
                                  <div className="text-secondary mt-1" style={{ fontSize: '0.75rem' }}>
                                    Requerido si SPP está habilitado.
                                  </div>
                                </div>
                                <div className="col-12 col-md-8">
                                  <div className="text-secondary" style={{ fontSize: '0.8rem', marginTop: 30 }}>
                                    Controla hasta qué TOP se asignan puntos (por ejemplo TOP 8). Si está deshabilitado, no se mostrará la asignación de puntos en el detalle.
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      <div className="col-12 col-md-6">
                        <label className="form-label text-light">Estado</label>
                        <select
                          className="form-select admin-catalog-modal-input"
                          value={editStatus}
                          onChange={(e: ChangeEvent<HTMLSelectElement>) => setEditStatus(e.target.value as EventStatus)}
                        >
                          <option value="draft">Borrador</option>
                          <option value="published">Publicado</option>
                          <option value="closed">Cerrado</option>
                          <option value="cancelled">Cancelado</option>
                        </select>
                      </div>

                      <div className="col-12">
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="requiresDecklistPdf_edit"
                            checked={editRequiresDecklistPdf}
                            onChange={(e: ChangeEvent<HTMLInputElement>) => setEditRequiresDecklistPdf(e.target.checked)}
                          />
                          <label className="form-check-label text-light" htmlFor="requiresDecklistPdf_edit">
                            Requiere lista (decklist)
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer border-secondary">
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={closeEditModal}>
                      Cerrar
                    </button>

                    <button type="submit" className="btn btn-sm btn-info" disabled={isSavingEdit}>
                      {isSavingEdit ? 'Guardando…' : 'Guardar cambios'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}