'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type EventType =
  | 'casual'
  | 'league_challenge'
  | 'league_cup'
  | 'tournament'
  | 'sealed'
  | 'other'
  | 'pre_release';

type EventStatus = 'draft' | 'published' | 'closed' | 'cancelled';

function toDatetimeLocalValue(d: Date) {
  // yyyy-MM-ddTHH:mm for <input type="datetime-local" />
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function stripTextFromHtml(html: string) {
  return String(html || '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function normalizeHtmlOrNull(html: string) {
  const text = stripTextFromHtml(html);
  return text ? html : null;
}

type RichTextEditorProps = {
  value: string;
  onChange: (nextHtml: string) => void;
  placeholder?: string;
};

function RichTextEditor({ value, onChange, placeholder }: RichTextEditorProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  // keep DOM in sync when value changes externally
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.innerHTML !== value) el.innerHTML = value || '';
  }, [value]);

  const apply = (cmd: string, arg?: string) => {
    // keep focus inside editor
    ref.current?.focus();
    // execCommand is deprecated but still widely supported and is fine for a simple admin editor
    document.execCommand(cmd, false, arg);
    onChange(ref.current?.innerHTML ?? '');
  };

  const isEmpty = !stripTextFromHtml(value);

  return (
    <div>
      <div className="d-flex flex-wrap gap-2 mb-2">
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => apply('bold')}>
          <strong>B</strong>
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => apply('italic')}>
          <em>I</em>
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => apply('underline')}>
          <span style={{ textDecoration: 'underline' }}>U</span>
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => apply('insertUnorderedList')}>
          • Lista
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => {
            const url = window.prompt('Link (https://...)');
            if (!url) return;
            apply('createLink', url);
          }}
        >
          🔗 Link
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => apply('removeFormat')}>
          Limpiar formato
        </button>
      </div>

      <div style={{ position: 'relative' }}>
        {isEmpty && (
          <div
            className="text-secondary"
            style={{
              position: 'absolute',
              top: 10,
              left: 12,
              pointerEvents: 'none',
              fontSize: '0.9rem',
              opacity: 0.85,
            }}
          >
            {placeholder || 'Escribe la descripción del evento…'}
          </div>
        )}

        <div
          ref={ref}
          className="form-control"
          contentEditable
          suppressContentEditableWarning
          onInput={() => onChange(ref.current?.innerHTML ?? '')}
          style={{
            minHeight: 140,
            padding: '10px 12px',
            background: '#0b1220',
            color: '#e2e8f0',
            borderColor: '#334155',
          }}
        />
      </div>

      <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
        Tip: puedes dar formato (negrita, listas, links). Esto se guardará para mostrarse en la página del evento.
      </div>
    </div>
  );
}

export default function AdminEventsNewPage() {
  const router = useRouter();

  // Defaults (Chile)
  const now = useMemo(() => new Date(), []);
  const defaultStart = useMemo(() => {
    const d = new Date(now);
    d.setHours(d.getHours() + 24);
    d.setMinutes(0, 0, 0);
    return d;
  }, [now]);

  const defaultEnd = useMemo(() => {
    const d = new Date(defaultStart);
    d.setHours(d.getHours() + 3);
    return d;
  }, [defaultStart]);

  const [title, setTitle] = useState('');
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [type, setType] = useState<EventType>('casual');
  const [status, setStatus] = useState<EventStatus>('draft');
  const [timezone, setTimezone] = useState('America/Santiago');

  // datetime-local strings
  const [startAt, setStartAt] = useState<string>(toDatetimeLocalValue(defaultStart));
  const [endAt, setEndAt] = useState<string>(toDatetimeLocalValue(defaultEnd));

  const [capacity, setCapacity] = useState<string>(''); // optional
  const [entryFee, setEntryFee] = useState<string>('0'); // CLP entero
  const [requiresDecklist, setRequiresDecklist] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [sppEnabled, setSppEnabled] = useState(false);
  const [sppTopLimit, setSppTopLimit] = useState<string>(''); // string por el input

  const requiresDecklistLock = useMemo(() => {
    // For Pokémon: League Challenge, League Cup, Pre-Release normally require decklist.
    // Leave it editable, but give a good default.
    return type === 'league_challenge' || type === 'league_cup' || type === 'pre_release';
  }, [type]);

  // When changing type, helpfully toggle default decklist requirement
  const handleTypeChange = (newType: EventType) => {
    setType(newType);
    if (newType === 'league_challenge' || newType === 'league_cup' || newType === 'pre_release') {
      setRequiresDecklist(true);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('El título es obligatorio.');
      return;
    }

    // Basic numeric validations
    const fee = Number(entryFee || '0');
    if (!Number.isFinite(fee) || fee < 0) {
      setError('El valor de inscripción debe ser un número válido (CLP).');
      return;
    }

    const cap = capacity.trim() ? Number(capacity) : null;
    if (cap !== null && (!Number.isInteger(cap) || cap <= 0)) {
      setError('La capacidad debe ser un entero mayor a 0 (o déjala vacía).');
      return;
    }

    // Dates
    if (!startAt) {
      setError('La fecha/hora de inicio es obligatoria.');
      return;
    }
    if (sppEnabled) {
      const top = Number(sppTopLimit);
      if (!Number.isInteger(top) || top <= 0) {
        setError('Debes indicar hasta qué TOP suma Single Planet Points.');
        return;
      }
    }
    // Build payload to match the API we created
    const payload = {
      storeSlug: 'single-planet',
      type,
      title: cleanTitle,
      description: normalizeHtmlOrNull(descriptionHtml),
      startAt,
      endAt: endAt?.trim() ? endAt : null,
      timezone,
      capacity: cap,
      entryFee: Math.floor(fee),
      requiresDecklistPdf: Boolean(requiresDecklist),
      status,
      sppEnabled,
      sppTopLimit: sppEnabled ? Number(sppTopLimit) : null,
    };
    console.log('CREATE EVENT payload:', payload);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let msg = 'No se pudo crear el evento.';
        try {
          const j = (await res.json()) as { error?: string };
          if (j?.error) msg = j.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      setSuccess('Evento creado correctamente.');

      // go back to list
      router.push('/admin/events');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al crear el evento.';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container-fluid" style={{ maxWidth: 980 }}>
      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="h4 text-light mb-1">Nuevo evento</h1>
          <p className="text-secondary mb-0" style={{ fontSize: '0.9rem' }}>
            Crea un evento para que luego se publique en la web (ligas, cups, challenges, pre-release, etc).
          </p>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => router.push('/admin/events')}
        >
          Volver
        </button>
      </div>

      <div className="card border-0" style={{ background: '#020617' }}>
        <div className="card-body">
          <form onSubmit={handleSubmit} className="row g-3">
            <div className="col-12">
              <label className="form-label text-light">Título</label>
              <input
                className="form-control"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: League Challenge Enero, Liga casual miércoles, Pre-release..."
              />
            </div>

            <div className="col-12">
              <label className="form-label text-light">Descripción (opcional)</label>
              <RichTextEditor
                value={descriptionHtml}
                onChange={setDescriptionHtml}
                placeholder="Detalles: formato, premios, reglas de inscripción, horario, etc."
              />
            </div>

            <div className="col-md-4">
              <label className="form-label text-light">Tipo</label>
              <select
                className="form-select"
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as EventType)}
              >
                <option value="casual">Casual</option>
                <option value="league_challenge">League Challenge</option>
                <option value="league_cup">League Cup</option>
                <option value="pre_release">Pre-release</option>
                <option value="tournament">Torneo</option>
                <option value="sealed">Sellado</option>
                <option value="other">Otro</option>
              </select>
              {requiresDecklistLock && (
                <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                  Tip: este tipo normalmente requiere decklist.
                </div>
              )}
            </div>

            <div className="col-md-4">
              <label className="form-label text-light">Estado</label>
              <select className="form-select" value={status} onChange={(e) => setStatus(e.target.value as EventStatus)}>
                <option value="draft">Draft</option>
                <option value="published">Publicado</option>
                <option value="closed">Cerrado</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>

            <div className="col-md-4">
              <label className="form-label text-light">Zona horaria</label>
              <input className="form-control" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </div>

            <div className="col-md-6">
              <label className="form-label text-light">Inicio</label>
              <input
                type="datetime-local"
                className="form-control"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                required
              />
            </div>

            <div className="col-md-6">
              <label className="form-label text-light">Fin (opcional)</label>
              <input
                type="datetime-local"
                className="form-control"
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
              />
            </div>

            <div className="col-md-4">
              <label className="form-label text-light">Capacidad (opcional)</label>
              <input
                type="number"
                min={1}
                step={1}
                className="form-control"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                placeholder="Ej: 32"
              />
            </div>

            <div className="col-md-4">
              <label className="form-label text-light">Inscripción (CLP)</label>
              <input
                type="number"
                min={0}
                step={100}
                className="form-control"
                value={entryFee}
                onChange={(e) => setEntryFee(e.target.value)}
              />
              <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                Se guarda como entero en CLP.
              </div>
            </div>

            <div className="col-md-4 d-flex align-items-end">
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="requiresDecklist"
                  checked={requiresDecklist}
                  onChange={(e) => setRequiresDecklist(e.target.checked)}
                />
                <label className="form-check-label text-light" htmlFor="requiresDecklist">
                  Requiere decklist (PDF)
                </label>
                <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                  Si no la suben al comprar, luego se pedirá por correo.
                </div>
              </div>
            </div>
            {/* SSP */}
            <div className="mt-3 p-3 rounded" style={{ background: '#0b1220', border: '1px solid #1e293b' }}>
              <div className="d-flex justify-content-between align-items-center">
                <div>
                  <div className="text-light" style={{ fontWeight: 800 }}>
                    Single Planet Points (SSP)
                  </div>
                  <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
                    Activa si este evento entrega SSP a los ganadores.
                  </div>
                </div>

                <div className="form-check form-switch m-0">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="sppEnabled"
                    checked={sppEnabled}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setSppEnabled(on);
                      if (!on) setSppTopLimit('');
                    }}
                  />
                </div>
              </div>

              {sppEnabled && (
                <div className="mt-3">
                  <label className="form-label text-light mb-1">Hasta qué TOP suma SSP</label>
                  <input
                    className="form-control"
                    inputMode="numeric"
                    value={sppTopLimit}
                    onChange={(e) => setSppTopLimit(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                    placeholder="Ej: 4 (Top 4)"
                  />
                  <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                    Ej: 1, 2, 4, 8, 16…
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className="col-12">
                <div className="alert alert-danger py-2 px-3 mb-0" style={{ fontSize: '0.85rem' }}>
                  {error}
                </div>
              </div>
            )}

            {success && (
              <div className="col-12">
                <div className="alert alert-success py-2 px-3 mb-0" style={{ fontSize: '0.85rem' }}>
                  {success}
                </div>
              </div>
            )}

            <div className="col-12 d-flex justify-content-end gap-2 mt-2">
              <button type="button" className="btn btn-outline-secondary" onClick={() => router.push('/admin/events')}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-success" disabled={saving}>
                {saving ? 'Creando…' : 'Crear evento'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
