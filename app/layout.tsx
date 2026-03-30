import 'bootstrap/dist/css/bootstrap.min.css';
import './globals.css';
import { headers } from 'next/headers';
import { getDbPool } from './api/_db';

export const metadata = {
  title: 'Single Planet – Admin',
  description: 'Panel administrador Single Planet',
};

type StoreRow = {
  id: number;
  name: string;
  publicName: string | null;
  publicDescription: string | null;
  contactEmail: string | null;
  url: string | null;
  contactPhone: string | null;
  whatsappPhone: string | null;
  instagramHandle: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  country: string;
  postalCode: string | null;
  lat: string | null;
  lng: string | null;
  googlePlaceId: string | null;
  googleMapsUrl: string | null;
  timezone: string;
  slug: string;
};

async function getStoreForRequest(): Promise<StoreRow | null> {
  // ✅ Next 16: headers() ES ASYNC
  const h = await headers();
  const host =
    h.get('x-forwarded-host') ||
    h.get('host') ||
    '';

  const hostLc = host.toLowerCase();
  const isLocal =
    hostLc.includes('localhost') ||
    hostLc.includes('127.0.0.1');

  const db = getDbPool();

  // 1️⃣ DEV / LOCAL → tienda 1
  if (isLocal) {
    const [rows] = await db.query(
      `
      SELECT
        s.id,
        s.name,
        s.public_name AS publicName,
        s.public_description AS publicDescription,
        s.contact_email AS contactEmail,
        s.url,
        s.contact_phone AS contactPhone,
        s.whatsapp_phone AS whatsappPhone,
        s.instagram_handle AS instagramHandle,
        s.address_line1 AS addressLine1,
        s.address_line2 AS addressLine2,
        s.city,
        s.region,
        s.country,
        s.postal_code AS postalCode,
        CAST(s.lat AS CHAR) AS lat,
        CAST(s.lng AS CHAR) AS lng,
        s.google_place_id AS googlePlaceId,
        s.google_maps_url AS googleMapsUrl,
        s.timezone,
        s.slug
      FROM stores s
      WHERE s.id = 1
      LIMIT 1
      `,
    );

    return (rows as StoreRow[])?.[0] ?? null;
  }

  // 2️⃣ PROD → resolver por URL
  const cleanHost = hostLc.replace(/^www\./, '');

  const candidates = [
    `https://${cleanHost}`,
    `http://${cleanHost}`,
    cleanHost,
  ];

  const [rows] = await db.query(
    `
    SELECT
      s.id,
      s.name,
      s.public_name AS publicName,
      s.public_description AS publicDescription,
      s.contact_email AS contactEmail,
      s.url,
      s.contact_phone AS contactPhone,
      s.whatsapp_phone AS whatsappPhone,
      s.instagram_handle AS instagramHandle,
      s.address_line1 AS addressLine1,
      s.address_line2 AS addressLine2,
      s.city,
      s.region,
      s.country,
      s.postal_code AS postalCode,
      CAST(s.lat AS CHAR) AS lat,
      CAST(s.lng AS CHAR) AS lng,
      s.google_place_id AS googlePlaceId,
      s.google_maps_url AS googleMapsUrl,
      s.timezone,
      s.slug
    FROM stores s
    WHERE s.url IN (?,?,?)
    LIMIT 1
    `,
    candidates,
  );

  return (rows as StoreRow[])?.[0] ?? null;
}

function buildInstagramUrl(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  if (v.startsWith('http://') || v.startsWith('https://')) return v;
  return `https://www.instagram.com/${v.replace(/^@/, '')}/`;
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const store = await getStoreForRequest();

  const storeName = store?.publicName || store?.name || 'Single Planet';
  const tagline = store?.publicDescription || 'Un planeta de singles';
  const email = store?.contactEmail;
  const instagramUrl = buildInstagramUrl(store?.instagramHandle || null);
  const mapsUrl = store?.googleMapsUrl;

  const addressLine1 = store?.addressLine1;
  const addressLine2 = store?.addressLine2;
  const city = store?.city;
  const region = store?.region;
  const country = store?.country || 'Chile';

  return (
    <html lang="es">
      <body style={{ minHeight: '100vh' }}>
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1 }}>{children}</div>

          {/* ===== FOOTER ===== */}
          <footer
            className="border-top"
            style={{
              background:
                'radial-gradient(900px 420px at 10% 0%, rgba(79,99,255,0.10), transparent 60%), radial-gradient(900px 420px at 86% 0%, rgba(8,145,178,0.08), transparent 62%), #0b1220',
              color: 'rgba(255,255,255,0.88)',
            }}
          >
            <div className="container" style={{ maxWidth: 1120 }}>
              <div className="row g-4 py-4">
                <div className="col-12 col-md-5">
                  <div className="fw-bold mb-2">{storeName}</div>
                  <div style={{ color: 'rgba(255,255,255,0.72)', fontWeight: 700 }}>
                    {tagline}
                  </div>
                  <div className="mt-3" style={{ color: 'rgba(255,255,255,0.70)', fontWeight: 650 }}>
                    Tienda de TCG · Singles · Eventos · Torneos organizados
                  </div>
                </div>

                <div className="col-12 col-md-4">
                  <div className="fw-bold mb-2">Contacto</div>
                  {email && (
                    <div>
                      <a
                        href={`mailto:${email}`}
                        style={{ color: 'rgba(255,255,255,0.9)' }}
                      >
                        {email}
                      </a>
                    </div>
                  )}
                  {instagramUrl && (
                    <div className="mt-1">
                      <a
                        href={instagramUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'rgba(255,255,255,0.9)' }}
                      >
                        Instagram
                      </a>
                    </div>
                  )}
                </div>

                <div className="col-12 col-md-3">
                  <div className="fw-bold mb-2">Ubicación</div>
                  {addressLine1 && <div>{addressLine1}</div>}
                  <div>
                    {[addressLine2, city, region, country].filter(Boolean).join(', ')}
                  </div>
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-outline-light mt-2"
                    >
                      Ver en Google Maps
                    </a>
                  )}
                </div>
              </div>

              <div
                className="py-3"
                style={{
                  borderTop: '1px solid rgba(255,255,255,0.10)',
                  color: 'rgba(255,255,255,0.6)',
                  fontSize: '0.9rem',
                }}
              >
                © {new Date().getFullYear()} {storeName}. Todos los derechos reservados.
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}