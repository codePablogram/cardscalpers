'use client';

import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';

type Props = {
  children: ReactNode;
};

export default function AdminLayout({ children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  type AuthStatus = 'checking' | 'authed' | 'guest';
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const authAbortRef = useRef<AbortController | null>(null);

  const isLoginPage = pathname === '/admin/login';

  const buildNext = () => {
    const qs = searchParams?.toString();
    return pathname + (qs ? `?${qs}` : '');
  };

  function hasCookie(name: string): boolean {
    if (typeof document === 'undefined') return false;
    return document.cookie
      .split(';')
      .map((s) => s.trim())
      .some((c) => c === `${name}=1` || c.startsWith(`${name}=1;`) || c.startsWith(`${name}=`));
  }

  // ✅ retorna boolean y NO setea estado adentro (evita carreras)
  const checkSession = async (): Promise<boolean> => {
    if (authAbortRef.current) authAbortRef.current.abort();
    const ac = new AbortController();
    authAbortRef.current = ac;

    // ✅ Preferimos el flag legible por el cliente (lo setea el login route)
    // Esto evita depender de /api/admin/auth/me mientras lo implementas.
    if (hasCookie('sp_admin_present')) return true;

    // Backward compat (opcional): old localStorage token.
    const hasLocal = typeof window !== 'undefined' && !!window.localStorage.getItem('sp_admin_token');
    if (hasLocal) return true;

    // Si más adelante existe /api/admin/auth/me, lo podemos usar como validación fuerte.
    try {
      const res = await fetch('/api/admin/auth/me', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal: ac.signal,
      });
      return res.ok;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      return false;
    }
  };

  // ✅ UN SOLO effect: chequea y redirige (adiós pestañeo)
  useEffect(() => {
    if (isLoginPage) {
      setAuthStatus('guest');
      return;
    }

    let cancelled = false;
    setAuthStatus('checking');

    void (async () => {
      const authed = await checkSession();
      if (cancelled) return;

      if (!authed) {
        setAuthStatus('guest');
        router.replace(`/admin/login?next=${encodeURIComponent(buildNext())}`);
        return;
      }

      setAuthStatus('authed');
    })();

    return () => {
      cancelled = true;
      if (authAbortRef.current) authAbortRef.current.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const linkBaseClass = 'nav-link text-light bg-transparent';

  const isActivePath = (path: string) => pathname === path || pathname.startsWith(path + '/');

  const getLinkClass = (path: string) => {
    return linkBaseClass + (isActivePath(path) ? ' active' : '');
  };

  // Productos agrupa: /admin/products y /admin/catalog
  const isProductsGroupActive = isActivePath('/admin/products') || isActivePath('/admin/catalog');

  // Acordeón: se abre solo si estamos dentro del grupo
  const [isProductsOpen, setIsProductsOpen] = useState<boolean>(() => isProductsGroupActive);

  // While redirecting, avoid flashing protected UI
  if (!isLoginPage && authStatus !== 'authed') {
    return (
      <div
        className="d-flex min-vh-100 align-items-center justify-content-center"
        style={{ background: '#020816', color: '#f9fafb' }}
      >
        <div className="text-secondary">{authStatus === 'checking' ? 'Cargando sesión…' : 'Redirigiendo…'}</div>
      </div>
    );
  }

  if (isLoginPage) {
    return <>{children}</>;
  }

  return (
    <div className="d-flex min-vh-100" style={{ background: '#020816', color: '#f9fafb' }}>
      {/* SIDEBAR */}
      <aside
        className="d-flex flex-column p-3"
        style={{
          width: '260px',
          borderRight: '1px solid rgba(148, 163, 184, 0.25)',
          background: 'radial-gradient(circle at top, #020c1f 0%, #020617 60%)',
        }}
      >
        <div className="d-flex align-items-center mb-4 gap-2">
          <Image
            src="/singleplanet-logo.png"
            alt="Single Planet Mini Logo"
            width={38}
            height={38}
            style={{ borderRadius: '50%' }}
          />
          <div>
            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>Single Planet</div>
            <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>Admin</div>
          </div>
        </div>

        <nav className="flex-grow-1">
          <ul className="nav nav-pills flex-column gap-2">
            {/* Dashboard */}
            <li className="nav-item">
              <a href="/admin/dashboard" className={getLinkClass('/admin/dashboard')}>
                Dashboard
              </a>
            </li>

            {/* Productos (acordeón) */}
            <li className="nav-item">
              <button
                type="button"
                onClick={() => setIsProductsOpen((v) => !v)}
                className={
                  linkBaseClass +
                  ' d-flex align-items-center justify-content-between w-100' +
                  (isProductsGroupActive ? ' active' : '')
                }
                style={{
                  border: 0,
                  textAlign: 'left',
                  background: 'transparent',
                  padding: '0.5rem 1rem',
                  lineHeight: '1.5',
                  fontSize: '1rem',
                  fontWeight: 400,
                  appearance: 'none',
                  WebkitAppearance: 'none',
                }}
                aria-expanded={isProductsOpen}
                aria-controls="products-submenu"
              >
                <span>Productos</span>
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    transform: isProductsOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                    transition: 'transform 160ms ease',
                    opacity: 0.75,
                    lineHeight: 1,
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    style={{ display: 'block' }}
                  >
                    <path
                      d="M9 18l6-6-6-6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </button>

              <div
                id="products-submenu"
                style={{
                  maxHeight: isProductsOpen ? 200 : 0,
                  overflow: 'hidden',
                  transition: 'max-height 180ms ease',
                }}
              >
                <ul
                  className="nav flex-column mt-2"
                  style={{
                    paddingLeft: '18px',
                    gap: '6px',
                    display: 'flex',
                    position: 'relative',
                  }}
                >
                  {/* línea guía sutil (li para mantener ul válido) */}
                  <li
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: '6px',
                      top: '2px',
                      bottom: '2px',
                      width: '1px',
                      background: 'rgba(148, 163, 184, 0.22)',
                      listStyle: 'none',
                    }}
                  />

                  <li className="nav-item">
                    <a
                      href="/admin/products"
                      className={getLinkClass('/admin/products')}
                      style={{
                        fontSize: '0.9rem',
                        paddingTop: '0.35rem',
                        paddingBottom: '0.35rem',
                        opacity: 0.95,
                      }}
                    >
                      Agregar productos
                    </a>
                  </li>

                  <li className="nav-item">
                    <a
                      href="/admin/catalog"
                      className={getLinkClass('/admin/catalog')}
                      style={{
                        fontSize: '0.9rem',
                        paddingTop: '0.35rem',
                        paddingBottom: '0.35rem',
                        opacity: 0.95,
                      }}
                    >
                      Mi catálogo de singles
                    </a>
                  </li>

                  {/* ✅ NUEVO: Sellados */}
                  <li className="nav-item">
                    <a
                      href="/admin/sealed"
                      className={getLinkClass('/admin/sealed')}
                      style={{
                        fontSize: '0.9rem',
                        paddingTop: '0.35rem',
                        paddingBottom: '0.35rem',
                        opacity: 0.95,
                      }}
                    >
                      Sellados
                    </a>
                  </li>
                </ul>
              </div>
            </li>

            {/* Órdenes */}
            <li className="nav-item">
              <a href="/admin/orders" className={getLinkClass('/admin/orders')}>
                Órdenes
              </a>
            </li>

            {/* Eventos */}
            <li className="nav-item">
              <a href="/admin/events" className={getLinkClass('/admin/events')}>
                Eventos
              </a>
            </li>
          </ul>
        </nav>

        <div
          className="mt-3 pt-3"
          style={{
            borderTop: '1px solid rgba(148, 163, 184, 0.25)',
          }}
        >
          <small className="text-secondary">Versión 0.1 · Single Planet</small>
        </div>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <div className="flex-grow-1 d-flex flex-column">
        {/* TOPBAR */}
        <header
          className="d-flex align-items-center justify-content-between px-4"
          style={{
            height: '64px',
            borderBottom: '1px solid rgba(148, 163, 184, 0.25)',
            background: 'linear-gradient(to right, rgba(15, 23, 42, 0.9), rgba(15, 23, 42, 0.6))',
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>Panel administrador</div>
            <div style={{ fontSize: '1rem', fontWeight: 500 }}>Single Planet</div>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-outline-light"
            style={{ fontSize: '0.8rem' }}
            onClick={async () => {
              try {
                // Clear localStorage fallback
                if (typeof window !== 'undefined') {
                  window.localStorage.removeItem('sp_admin_token');
                }

                // Server-side logout should clear the httpOnly cookie
                try {
                  await fetch('/api/admin/auth/login', {
                    method: 'DELETE',
                    credentials: 'include',
                  });
                } catch {
                  // ignore
                }
              } finally {
                router.replace('/admin/login');
              }
            }}
          >
            Cerrar sesión
          </button>
        </header>

        {/* CONTENIDO DE LA PÁGINA */}
        <main className="flex-grow-1 p-4">{children}</main>
      </div>
    </div>
  );
}