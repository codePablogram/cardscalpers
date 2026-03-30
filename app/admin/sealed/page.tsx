'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type SealedRow = {
  id: string;
  name: string;
  language: string;
  price_cents: number;
  stock: number;
  is_active: number;
  created_at: string;
  image_s3_key: string | null;
};

function formatCLP(n: number) {
  return new Intl.NumberFormat('es-CL').format(n);
}

export default function AdminSealedPage() {
  const router = useRouter();

  const [rows, setRows] = useState<SealedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const total = useMemo(() => rows.length, [rows]);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/admin/sealed', { cache: 'no-store' });
      const json = (await res.json()) as { ok: boolean; data?: SealedRow[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando sellados');
      setRows(json.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error inesperado');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const onDelete = async (id: string) => {
    const ok = window.confirm('¿Eliminar este sellado? Esta acción no se puede deshacer.');
    if (!ok) return;

    try {
      setDeletingId(id);
      setError(null);

      const res = await fetch(`/api/admin/sealed/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Error eliminando');

      // refrescar lista
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error inesperado');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="container-fluid" style={{ maxWidth: 1120 }}>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <div>
          <h1 className="h4 m-0">Sellados</h1>
          <div className="text-secondary" style={{ fontSize: '0.9rem' }}>
            Lista de productos sellados (solo lectura por ahora).
          </div>
          <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
            Total: {total}
          </div>
        </div>

        <div className="d-flex gap-2">
          <button className="btn btn-outline-light" onClick={() => router.refresh()}>
            Refrescar
          </button>
          <a className="btn btn-light" href="/admin/sealed/new">
            + Agregar
          </a>
        </div>
      </div>

      {error && <div className="alert alert-danger py-2">{error}</div>}

      <div
        className="p-3"
        style={{
          border: '1px solid rgba(148, 163, 184, 0.25)',
          borderRadius: 14,
          background: 'rgba(2, 6, 23, 0.45)',
        }}
      >
        <div className="table-responsive">
          <table className="table table-dark table-hover align-middle mb-0">
            <thead>
              <tr style={{ color: 'rgba(255,255,255,0.9)' }}>
                <th>Nombre</th>
                <th>Idioma</th>
                <th className="text-end">Precio</th>
                <th className="text-end">Stock</th>
                <th className="text-center">Activo</th>
                <th className="text-end">Acciones</th>
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td colSpan={6} className="text-secondary">
                    Cargando…
                  </td>
                </tr>
              )}

              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-secondary">
                    No hay sellados aún.
                  </td>
                </tr>
              )}

              {!loading &&
                rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="fw-semibold">{r.name}</div>
                      <div className="text-secondary" style={{ fontSize: '0.82rem' }}>
                        ID: {r.id}
                      </div>
                    </td>
                    <td>{r.language}</td>
                    <td className="text-end">{formatCLP(r.price_cents)}</td>
                    <td className="text-end">{r.stock}</td>
                    <td className="text-center">{r.is_active ? 'Sí' : 'No'}</td>
                    <td className="text-end">
                      <div className="d-flex justify-content-end gap-2">
                        <a className="btn btn-sm btn-outline-light" href={`/admin/sealed/${encodeURIComponent(r.id)}`}>
                          Editar
                        </a>
                        <button
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => void onDelete(r.id)}
                          disabled={deletingId === r.id}
                        >
                          {deletingId === r.id ? 'Eliminando…' : 'Eliminar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}