'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type GameRow = { id: number; code: string; name: string };

function RichTextEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (html: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    if (ref.current.innerHTML.trim() === '' && value.trim() !== '') {
      ref.current.innerHTML = value;
    }
  }, [value]);

  const exec = (cmd: string, arg?: string) => {
    document.execCommand(cmd, false, arg);
    if (ref.current) onChange(ref.current.innerHTML);
    ref.current?.focus();
  };

  const addLink = () => {
    const url = window.prompt('URL del link (https://...)');
    if (!url) return;
    exec('createLink', url);
  };

  return (
    <div
      style={{
        border: '1px solid rgba(148,163,184,0.25)',
        borderRadius: 12,
        overflow: 'hidden',
        background: 'rgba(2,6,23,0.25)',
      }}
    >
      <div
        className="d-flex flex-wrap gap-2 p-2"
        style={{
          borderBottom: '1px solid rgba(148,163,184,0.18)',
          background: 'rgba(2,6,23,0.35)',
        }}
      >
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('bold')}>
          B
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('italic')}>
          I
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('underline')}>
          U
        </button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('formatBlock', 'H3')}>
          Título
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('formatBlock', 'P')}>
          Párrafo
        </button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('insertUnorderedList')}>
          • Lista
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('insertOrderedList')}>
          1. Lista
        </button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={addLink}>
          Link
        </button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('unlink')}>
          Unlink
        </button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => {
            if (!ref.current) return;
            ref.current.innerHTML = '';
            onChange('');
          }}
        >
          Limpiar
        </button>
      </div>

      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={() => ref.current && onChange(ref.current.innerHTML)}
        className="p-3"
        style={{ minHeight: 140, outline: 'none', color: '#f9fafb' }}
      />
      <div className="px-3 pb-2 text-secondary" style={{ fontSize: '0.8rem' }}>
        (Se guarda como HTML)
      </div>
    </div>
  );
}

// ✅ Upload server-side (evita CORS/presign)
async function uploadImagesToServer(files: File[]): Promise<string[]> {
  const fd = new FormData();
  for (const f of files) fd.append('files', f);

  const res = await fetch('/api/admin/uploads/sealed', {
    method: 'POST',
    body: fd,
  });

  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // ignore
  }

  if (!res.ok || !json?.ok || !Array.isArray(json.keys)) {
    throw new Error(json?.error || `Error subiendo imagen (status ${res.status})`);
  }

  return json.keys as string[];
}

export default function AdminSealedNewPage() {
  const router = useRouter();

  const [games, setGames] = useState<GameRow[]>([]);
  const [loadingGames, setLoadingGames] = useState(true);

  const [name, setName] = useState('');
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [gameId, setGameId] = useState<number | ''>('');
  const [language, setLanguage] = useState('ES');
  const [priceCents, setPriceCents] = useState('0');
  const [stock, setStock] = useState('0');

  // Imagen (por ahora 1 para cerrar NEW)
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        setLoadingGames(true);
        const res = await fetch('/api/admin/games', { cache: 'no-store' });
        const json = (await res.json()) as { ok: boolean; data?: GameRow[]; error?: string };
        if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando games');
        if (!cancelled) {
          const list = json.data ?? [];
          setGames(list);
          if (list.length > 0) setGameId(list[0].id);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Error inesperado');
      } finally {
        if (!cancelled) setLoadingGames(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setError(null);

      if (!gameId) throw new Error('Debes seleccionar un juego');

      // 1) subir imagen al server → devuelve key(s)
      let imageS3Key: string | null = null;

      if (imageFile) {
        if (!imageFile.type.startsWith('image/')) throw new Error('La imagen debe ser image/*');
        if (imageFile.size > 5 * 1024 * 1024) throw new Error('Imagen demasiado grande (máx 5MB)');

        const [key] = await uploadImagesToServer([imageFile]);
        imageS3Key = key ?? null;
      }

      // 2) crear sellado en BD
      const res = await fetch('/api/admin/sealed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: descriptionHtml.trim() ? descriptionHtml : null,
          gameId,
          language,
          priceCents: Number(priceCents),
          stock: Number(stock),
          imageS3Key, // legacy principal por ahora
        }),
      });

      const json = (await res.json()) as { ok: boolean; id?: string; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Error creando sellado');

      router.replace('/admin/sealed');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container-fluid" style={{ maxWidth: 920 }}>
      <div className="mb-3">
        <h1 className="h4 m-0">Nuevo sellado</h1>
        <div className="text-secondary" style={{ fontSize: '0.9rem' }}>
          Crea un producto sellado para la tienda.
        </div>
      </div>

      <form
        onSubmit={onSubmit}
        className="p-4"
        style={{
          border: '1px solid rgba(148, 163, 184, 0.25)',
          borderRadius: 14,
          background: 'rgba(2, 6, 23, 0.45)',
        }}
      >
        {error && <div className="alert alert-danger py-2">{error}</div>}

        <div className="row g-3">
          <div className="col-12">
            <label className="form-label">Nombre</label>
            <input
              className="form-control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Booster Box – Temporal Forces"
              required
            />
          </div>

          <div className="col-12">
            <label className="form-label">Descripción</label>
            <RichTextEditor value={descriptionHtml} onChange={setDescriptionHtml} />
          </div>

          <div className="col-12">
            <label className="form-label">Imagen (S3)</label>
            <input
              className="form-control"
              type="file"
              accept="image/*"
              onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
            />
            {imagePreviewUrl && (
              <div className="mt-2" style={{ maxWidth: 420 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreviewUrl}
                  alt="Preview"
                  style={{
                    width: '100%',
                    borderRadius: 12,
                    border: '1px solid rgba(148,163,184,0.25)',
                  }}
                />
                <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                  La imagen se sube al servidor al presionar “Crear sellado”.
                </div>
              </div>
            )}
          </div>

          <div className="col-12 col-md-4">
            <label className="form-label">Juego</label>
            <select
              className="form-select"
              value={gameId}
              onChange={(e) => setGameId(Number(e.target.value))}
              disabled={loadingGames}
              required
            >
              {loadingGames && <option>Cargando…</option>}
              {!loadingGames &&
                games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="col-12 col-md-4">
            <label className="form-label">Idioma</label>
            <select className="form-select" value={language} onChange={(e) => setLanguage(e.target.value)} required>
              <option value="ES">Español</option>
              <option value="EN">Inglés</option>
              <option value="JP">Japonés</option>
            </select>
          </div>

          <div className="col-12 col-md-4">
            <label className="form-label">Stock</label>
            <input className="form-control" value={stock} onChange={(e) => setStock(e.target.value)} inputMode="numeric" required />
          </div>

          <div className="col-12 col-md-4">
            <label className="form-label">Precio (CLP)</label>
            <input className="form-control" value={priceCents} onChange={(e) => setPriceCents(e.target.value)} inputMode="numeric" required />
          </div>
        </div>

        <div className="d-flex gap-2 mt-4">
          <button className="btn btn-light" type="submit" disabled={saving}>
            {saving ? 'Guardando…' : 'Crear sellado'}
          </button>
          <a className="btn btn-outline-light" href="/admin/sealed">
            Cancelar
          </a>
        </div>
      </form>
    </div>
  );
}