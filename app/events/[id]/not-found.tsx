// app/events/[id]/not-found.tsx
import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f5f7ff', padding: 24 }}>
      <div style={{ maxWidth: 520, background: '#fff', borderRadius: 16, padding: 18, border: '1px solid rgba(0,0,0,0.08)' }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Evento no encontrado</h1>
        <p style={{ color: '#4b5563' }}>Puede que el evento no exista o no esté publicado.</p>
        <Link href="/events" style={{ fontWeight: 800, color: '#111827', textDecoration: 'none' }}>
          ← Volver a Eventos
        </Link>
      </div>
    </div>
  );
}