'use client';

import { useMemo, useState, FormEvent } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';

type LoginOk = { ok: true };
type LoginErr = { ok: false; error?: string };

type LoginResponse = LoginOk | LoginErr;

function parseLoginResponse(json: unknown): LoginResponse {
  if (!json || typeof json !== 'object') return { ok: false, error: 'Respuesta inválida del servidor.' };
  const anyJson = json as any;
  if (anyJson.ok === true) return { ok: true };
  return { ok: false, error: typeof anyJson.error === 'string' ? anyJson.error : 'Credenciales inválidas.' };
}

export default function AdminLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // por ahora seguimos la convención: admin trabaja con single-planet fijo
  const storeSlug = 'single-planet';

  const nextPath = useMemo(() => {
    const n = (searchParams?.get('next') || '').trim();
    // hardening: solo permitimos rutas internas
    if (!n || !n.startsWith('/')) return '';
    if (n.startsWith('//')) return '';
    return n;
  }, [searchParams]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/admin/auth/login?storeSlug=${encodeURIComponent(storeSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // IMPORTANT: allow cookie set by the route
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), password }),
      });

      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }

      const parsed = parseLoginResponse(json);

      if (!res.ok || !parsed.ok) {
        throw new Error(parsed.ok ? 'Credenciales inválidas.' : parsed.error || 'Credenciales inválidas.');
      }

      // ✅ La sesión queda en cookie httpOnly (no localStorage)
      router.replace(nextPath || '/admin/events');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Ocurrió un error inesperado';
      setErrorMsg(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="d-flex flex-column align-items-center justify-content-center min-vh-100 p-4">
      {/* LOGO CENTRADO */}
      <div className="mb-4">
        <Image
          src="/singleplanet-logo.png"
          alt="Single Planet Logo"
          width={170}
          height={170}
          style={{
            filter: 'drop-shadow(0px 0px 16px rgba(0, 136, 255, 0.7))',
            borderRadius: '50%',
          }}
        />
      </div>

      {/* CARD DEL LOGIN */}
      <div
        className="card shadow-lg p-4"
        style={{
          background: 'rgba(10, 20, 45, 0.95)',
          border: '1px solid rgba(0, 120, 255, 0.4)',
          borderRadius: '20px',
          minWidth: '360px',
          maxWidth: '420px',
        }}
      >
        <h3 className="text-center text-light mb-3">Panel Administrador</h3>

        <p className="text-center text-secondary mb-4" style={{ fontSize: '0.85rem' }}>
          Acceso exclusivo para administradores.
        </p>

        {/* MENSAJE DE ERROR */}
        {errorMsg && (
          <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: '0.85rem' }}>
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="mb-3 text-start">
            <label className="form-label text-light">Email</label>
            <input
              type="email"
              className="form-control"
              placeholder="usuario"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isSubmitting}
              autoComplete="email"
            />
          </div>

          <div className="mb-3 text-start">
            <label className="form-label text-light">Contraseña</label>
            <input
              type="password"
              className="form-control"
              placeholder="********"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isSubmitting}
              autoComplete="current-password"
            />
          </div>

          <button
            type="submit"
            className="btn w-100 mt-2"
            disabled={isSubmitting}
            style={{
              background: '#1e90ff',
              color: '#fff',
              fontWeight: 'bold',
            }}
          >
            {isSubmitting ? 'Ingresando…' : 'Ingresar'}
          </button>

          {nextPath && (
            <div className="text-center text-secondary mt-3" style={{ fontSize: '0.8rem' }}>
              Luego de ingresar te enviaremos a <span style={{ color: '#38bdf8' }}>{nextPath}</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}