'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';

type GameRow = { id: number; code: string; name: string };

type SealedRow = {
  id: string;
  name: string;
  description: string | null;
  game_id: number;
  language: string;
  price_cents: number;
  stock: number;
  image_s3_key: string | null;
  is_active: number;
};

function RichTextEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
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
    <div style={{ border: '1px solid rgba(148,163,184,0.25)', borderRadius: 12, overflow: 'hidden', background: 'rgba(2,6,23,0.25)' }}>
      <div className="d-flex flex-wrap gap-2 p-2" style={{ borderBottom: '1px solid rgba(148,163,184,0.18)', background: 'rgba(2,6,23,0.35)' }}>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('bold')}>B</button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('italic')}>I</button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('underline')}>U</button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('formatBlock', 'H3')}>Título</button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('formatBlock', 'P')}>Párrafo</button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('insertUnorderedList')}>• Lista</button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('insertOrderedList')}>1. Lista</button>
        <div style={{ width: 1, background: 'rgba(148,163,184,0.25)' }} />
        <button type="button" className="btn btn-sm btn-outline-light" onClick={addLink}>Link</button>
        <button type="button" className="btn btn-sm btn-outline-light" onClick={() => exec('unlink')}>Unlink</button>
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

async function uploadImagesToServer(files: File[]): Promise<string[]> {
  const fd = new FormData();
  for (const f of files) fd.append('files', f);

  const res = await fetch('/api/admin/uploads/sealed', { method: 'POST', body: fd });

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

export default function AdminSealedEditPage() {
  const router = useRouter();
  const params = useParams();

  const id = (params?.id ?? '') as string;

  const [games, setGames] = useState<GameRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [gameId, setGameId] = useState<number | ''>('');
  const [language, setLanguage] = useState('ES');
  const [priceCents, setPriceCents] = useState('0');
  const [stock, setStock] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const [currentImageKey, setCurrentImageKey] = useState<string | null>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  // ✅ URL de miniatura ACTUAL (sirve si tu backend hace proxy o firma)
  // Si no existe este endpoint, te lo creo altiro en el siguiente paso.
  const currentThumbUrl = useMemo(() => {
    if (!currentImageKey) return null;
    return `/api/admin/sealed/image?key=${encodeURIComponent(currentImageKey)}&v=${Date.now()}`;
  }, [currentImageKey]);

  useEffect(() => {
    if (!id) return;

    let cancelled = false;

    void (async () => {
      try {
        setLoading(true);
        setError(null);

        const [gamesRes, itemRes] = await Promise.all([
          fetch('/api/admin/games', { cache: 'no-store' }),
          fetch(`/api/admin/sealed/${encodeURIComponent(id)}`, { cache: 'no-store' }),
        ]);

        const gamesJson = (await gamesRes.json()) as { ok: boolean; data?: GameRow[]; error?: string };
        const itemJson = (await itemRes.json()) as { ok: boolean; data?: SealedRow; error?: string };

        if (!gamesRes.ok || !gamesJson.ok) throw new Error(gamesJson.error || 'Error cargando games');
        if (!itemRes.ok || !itemJson.ok || !itemJson.data) throw new Error(itemJson.error || 'No encontrado');

        if (cancelled) return;

        setGames(gamesJson.data ?? []);

        const it = itemJson.data;
        setName(it.name);
        setDescriptionHtml(it.description ?? '');
        setGameId(it.game_id);
        setLanguage(it.language);
        setPriceCents(String(it.price_cents));
        setStock(String(it.stock));
        setIsActive(!!it.is_active);
        setCurrentImageKey(it.image_s3_key ?? null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Error inesperado');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setError(null);

      if (!id) throw new Error('ID inválido');
      if (!gameId) throw new Error('Debes seleccionar un juego');

      let imageS3Key = currentImageKey;

      if (imageFile) {
        if (!imageFile.type.startsWith('image/')) throw new Error('La imagen debe ser image/*');
        if (imageFile.size > 5 * 1024 * 1024) throw new Error('Imagen demasiado grande (máx 5MB)');

        const [key] = await uploadImagesToServer([imageFile]);
        imageS3Key = key ?? null;
      }

      const res = await fetch(`/api/admin/sealed/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: descriptionHtml.trim() ? descriptionHtml : null,
          gameId,
          language,
          priceCents: Number(priceCents),
          stock: Number(stock),
          imageS3Key,
          isActive,
        }),
      });

      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Error guardando');

      // ✅ refresca miniatura si se subió una nueva
      if (imageFile) {
        setCurrentImageKey(imageS3Key ?? null);
        setImageFile(null);
        setImagePreviewUrl(null);
      }

      router.replace('/admin/sealed');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    const ok = window.confirm('¿Eliminar este sellado? Esta acción no se puede deshacer.');
    if (!ok) return;

    try {
      setDeleting(true);
      setError(null);

      const res = await fetch(`/api/admin/sealed/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Error eliminando');

      router.replace('/admin/sealed');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error inesperado');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="container-fluid" style={{ maxWidth: 920 }}>
        <div className="text-secondary">Cargando…</div>
      </div>
    );
  }

  return (
    <div className="container-fluid" style={{ maxWidth: 920 }}>
      <div className="mb-3 d-flex align-items-center justify-content-between">
        <div>
          <h1 className="h4 m-0">Editar sellado</h1>
          <div className="text-secondary" style={{ fontSize: '0.9rem' }}>
            ID: {id}
          </div>
        </div>

        <a className="btn btn-outline-light" href="/admin/sealed">
          Volver
        </a>
      </div>

      <form
        onSubmit={onSave}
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
            <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>

          <div className="col-12">
            <label className="form-label">Descripción</label>
            <RichTextEditor value={descriptionHtml} onChange={setDescriptionHtml} />
          </div>

          <div className="col-12">
            <label className="form-label">Imagen (S3)</label>
            <input className="form-control" type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] ?? null)} />
            <div className="text-secondary mt-1" style={{ fontSize: '0.82rem' }}>
              Si subes una nueva, reemplaza la principal.
            </div>

            {/* Preview NUEVA (prioridad) */}
            {imagePreviewUrl && (
              <div className="mt-2" style={{ maxWidth: 420 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreviewUrl}
                  alt="Preview nueva"
                  style={{ width: '100%', borderRadius: 12, border: '1px solid rgba(148,163,184,0.25)' }}
                />
              </div>
            )}

            {/* Miniatura ACTUAL (solo si no hay nueva seleccionada) */}
            {!imagePreviewUrl && currentThumbUrl && (
              <div className="mt-2" style={{ maxWidth: 420 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentThumbUrl}
                  alt="Imagen actual"
                  style={{ width: '100%', borderRadius: 12, border: '1px solid rgba(148,163,184,0.25)' }}
                />
                <div className="text-secondary mt-1" style={{ fontSize: '0.8rem' }}>
                  Imagen actual.
                </div>
              </div>
            )}

            {!imagePreviewUrl && !currentThumbUrl && (
              <div className="text-secondary mt-2" style={{ fontSize: '0.85rem' }}>
                Sin imagen.
              </div>
            )}
          </div>

          <div className="col-12 col-md-4">
            <label className="form-label">Juego</label>
            <select className="form-select" value={gameId} onChange={(e) => setGameId(Number(e.target.value))} required>
              {games.map((g) => (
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

          <div className="col-12 col-md-4 d-flex align-items-end">
            <div className="form-check">
              <input className="form-check-input" type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} id="isActive" />
              <label className="form-check-label" htmlFor="isActive">
                Activo
              </label>
            </div>
          </div>
        </div>

        <div className="d-flex gap-2 mt-4">
          <button className="btn btn-light" type="submit" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>

          <button className="btn btn-outline-danger ms-auto" type="button" onClick={() => void onDelete()} disabled={deleting}>
            {deleting ? 'Eliminando…' : 'Eliminar'}
          </button>
        </div>
      </form>
    </div>
  );
}