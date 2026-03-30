// app/events/[id]/page.tsx
import Link from 'next/link';
import { notFound } from 'next/navigation';
import styles from '../../singles/[apiCardId]/single-detail.module.css';
import { getDbPool } from '../../api/_db';
import sanitizeHtml from 'sanitize-html';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DEFAULT_POKEMON_EVENT_IMAGE =
  'https://cardscalpers.s3.us-east-1.amazonaws.com/events/other.png';

type EventRow = {
  id: number;
  storeId: number;
  title: string;
  description: string | null;
  type: string;
  gameCode: string;
  startAt: string;
  endAt: string | null;
  timezone: string;
  capacity: number | null;
  maxTicketsPerOrder: number;
  entryFeeCents: number;
  requiresDecklistPdf: 0 | 1;
  imageUrl: string | null;
  decklistUploadMode: 'checkout' | 'later';
  status: string;
  sppEnabled: 0 | 1;
  sppTopLimit: number | null;
  sppTopCut: number | null;
  regCount: number;
};

function typeToLabel(type: string) {
  const t = String(type || '').toLowerCase();
  switch (t) {
    case 'league_challenge':
      return 'League Challenge';
    case 'league_cup':
      return 'League Cup';
    case 'pre_release':
      return 'Pre-release';
    case 'tournament':
      return 'Torneo';
    case 'sealed':
      return 'Sellado';
    case 'casual':
      return 'Casual';
    default:
      return 'Evento';
  }
}

function formatStartLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Fecha por confirmar';

  const parts = new Intl.DateTimeFormat('es-CL', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = get('weekday').replace('.', '');
  const day = get('day');
  const month = get('month').replace('.', '');
  const hour = get('hour');
  const minute = get('minute');

  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  return `${cap(weekday)} ${day} ${cap(month)} · ${hour}:${minute}`;
}

function formatPriceLabel(entryFeeCents: number) {
  const n = Number(entryFeeCents ?? 0);
  if (!n) return 'Gratis';
  return `$${n.toLocaleString('es-CL')}`;
}

// ✅ Sanitiza el HTML del editor para renderizarlo con seguridad
function sanitizeEventDescription(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [
      'b',
      'strong',
      'i',
      'em',
      'u',
      'br',
      'p',
      'div',
      'span',
      'ul',
      'ol',
      'li',
      'a',
      'blockquote',
      'hr',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      div: ['style'],
      span: ['style'],
      p: ['style'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: (_tagName, attribs) => {
        const href = attribs.href || '#';
        const safeHref =
          href.startsWith('http') || href.startsWith('mailto:') ? href : '#';

        return {
          tagName: 'a',
          attribs: {
            href: safeHref,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
        };
      },
    },
  });
}

async function getEventById(idRaw: string) {
  const id = Number(String(idRaw ?? '').trim());
  if (!Number.isFinite(id) || id <= 0) return null;

  const db = getDbPool();
  const [rows] = await db.query(
    `
    SELECT
      e.id,
      e.store_id AS storeId,
      e.title,
      e.description,
      e.type,
      e.game_code AS gameCode,
      e.start_at AS startAt,
      e.end_at AS endAt,
      e.timezone AS timezone,
      e.capacity,
      e.max_tickets_per_order AS maxTicketsPerOrder,
      e.entry_fee_cents AS entryFeeCents,
      e.requires_decklist_pdf AS requiresDecklistPdf,
      e.image_url AS imageUrl,
      e.decklist_upload_mode AS decklistUploadMode,
      e.status,
      e.spp_enabled AS sppEnabled,
      e.spp_top_limit AS sppTopLimit,
      e.spp_top_cut AS sppTopCut,
      (
        SELECT COUNT(1)
        FROM event_registrations r
        WHERE r.event_id = e.id
          AND r.status IN ('pending','paid')
      ) AS regCount
    FROM events e
    WHERE
      e.id = ?
      AND e.status = 'published'
    LIMIT 1
    `,
    [id],
  );

  const ev = (rows as EventRow[])?.[0];
  if (!ev) return null;

  const finalImageUrl =
    !ev.imageUrl && ev.gameCode === 'pokemon'
      ? DEFAULT_POKEMON_EVENT_IMAGE
      : ev.imageUrl;

  return { ...ev, imageUrl: finalImageUrl };
}

export default async function EventPage({
  params,
}: {
  // ✅ LO DEJAMOS EXACTO COMO LO TENÍAS para no romper la ruta
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ev = await getEventById(id);
  if (!ev) notFound();

  const priceLabel = formatPriceLabel(ev.entryFeeCents);
  const dateLabel = formatStartLabel(ev.startAt);
  const usedSeats = Number(ev.regCount ?? 0);

  const cap = Number(ev.capacity ?? 0);
  const capDefined = Number.isFinite(cap) && cap > 0;
  const remainingSeats = capDefined ? Math.max(0, cap - usedSeats) : null;

  const capacityStatus = capDefined
    ? remainingSeats! > 0
      ? { text: `Disponible · Quedan ${remainingSeats}`, tone: 'ok' as const }
      : { text: 'Cupos agotados', tone: 'full' as const }
    : { text: 'Cupos por confirmar', tone: 'muted' as const };

  const descHtml = ev.description ? sanitizeEventDescription(ev.description) : null;

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandLogo} aria-hidden />
            <span className={styles.brandText}>SinglePlanet</span>
          </Link>

          <div className={styles.topbarRight}>
            <span className={styles.badge}>{ev.gameCode || 'tcg'}</span>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.backRow}>
          <Link href="/events" className={styles.backBtn}>
            ← Volver a eventos
          </Link>
        </div>

        <div className={styles.detailGrid}>
          <section className={styles.cardPanel}>
            <div className={styles.cardMedia}>
              {ev.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.cardImg} src={ev.imageUrl} alt="" />
              ) : (
                <div className={styles.cardImgPlaceholder} />
              )}
            </div>

            <div className={styles.metaRow}>
              <span className={styles.metaPill}>{typeToLabel(ev.type)}</span>
              <span className={styles.metaPill}>{priceLabel}</span>
              <span className={styles.metaPill}>{ev.gameCode || 'tcg'}</span>
              <span className={styles.metaPill}>{ev.timezone}</span>
            </div>
          </section>

          <section className={styles.infoPanel}>
            <div className={styles.headerRow}>
              <h1 className={styles.title}>{ev.title}</h1>

              <div className={styles.priceTop}>
                <span className={styles.pricePrefix}>Entrada</span>
                <span className={styles.priceValue}>{priceLabel}</span>
              </div>
            </div>

            <div className={styles.smallMeta}>
              <div>
                <strong>Fecha:</strong> {dateLabel}
              </div>

              <div>
                <strong>Cupos:</strong>{' '}
                <span
                  style={{
                    fontWeight: 900,
                    color:
                      capacityStatus.tone === 'ok'
                        ? 'rgb(22, 163, 74)'
                        : capacityStatus.tone === 'full'
                        ? 'rgb(220, 38, 38)'
                        : 'rgba(11, 18, 32, 0.65)',
                  }}
                >
                  {capacityStatus.text}
                </span>
              </div>

              <div>
                <strong>Máx. por compra:</strong> {ev.maxTicketsPerOrder}
              </div>

              <div>
                <strong>Decklist:</strong>{' '}
                {ev.requiresDecklistPdf ? 'Requerida' : 'No requerida'}
                {ev.requiresDecklistPdf
                  ? ` · ${
                      ev.decklistUploadMode === 'checkout'
                        ? 'En el checkout'
                        : 'Más tarde'
                    }`
                  : ''}
              </div>
            </div>

            <div className={styles.tableWrap} style={{ marginTop: 14 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Descripción</div>

              {descHtml ? (
                <div
                  style={{
                    color: 'rgba(11, 18, 32, 0.72)',
                    fontWeight: 750,
                    lineHeight: 1.55,
                  }}
                  dangerouslySetInnerHTML={{ __html: descHtml }}
                />
              ) : (
                <div className={styles.noticeMuted}>
                  <strong>Descripción</strong>
                  <div style={{ marginTop: 6 }}>
                    Pronto agregaremos más información del evento.
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={capDefined && (remainingSeats ?? 0) <= 0}
              >
                Inscribirme
              </button>

              <Link href="/events" className={styles.backBtn}>
                Ver más eventos
              </Link>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}