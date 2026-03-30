// app/events/page.tsx
import Link from 'next/link';
import styles from './events.module.css';
import { getDbPool } from '../api/_db';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DEFAULT_POKEMON_EVENT_IMAGE =
  'https://cardscalpers.s3.us-east-1.amazonaws.com/events/other.png';

type EventListRow = {
  id: number;
  title: string;
  type: string;
  gameCode: string;
  startAt: string;
  capacity: number | null;
  entryFeeCents: number;
  imageUrl: string | null;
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

async function getEvents() {
  const db = getDbPool();
  const [rows] = await db.query(
    `
    SELECT
      e.id,
      e.title,
      e.type,
      e.game_code AS gameCode,
      e.start_at AS startAt,
      e.capacity,
      e.entry_fee_cents AS entryFeeCents,
      e.image_url AS imageUrl,
      (
        SELECT COUNT(1)
        FROM event_registrations r
        WHERE r.event_id = e.id
          AND r.status IN ('pending','paid')
      ) AS regCount
    FROM events e
    WHERE
      e.status = 'published'
      AND e.start_at >= NOW()
    ORDER BY e.start_at ASC
    LIMIT 120
    `,
  );

  return (rows as EventListRow[]).map((ev) => {
    const finalImageUrl =
      !ev.imageUrl && ev.gameCode === 'pokemon'
        ? DEFAULT_POKEMON_EVENT_IMAGE
        : ev.imageUrl;

    const cap = Number(ev.capacity ?? 0);
    const capDefined = Number.isFinite(cap) && cap > 0;
    const used = Number(ev.regCount ?? 0);
    const remaining = capDefined ? Math.max(0, cap - used) : null;

    return {
      ...ev,
      imageUrl: finalImageUrl,
      remaining,
      capDefined,
    };
  });
}

export default async function EventsPage() {
  const events = await getEvents();

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandLogo} aria-hidden />
            <span className={styles.brandText}>SinglePlanet</span>
          </Link>

          <div className={styles.topbarRight}>
            <Link href="/" className={styles.loginLink}>
              Iniciar Sesión <span className={styles.chevron} aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionTitleRow}>
            <span className={styles.sectionIcon} aria-hidden />
            <div className={styles.sectionTitleStack}>
              <h1 className={styles.sectionTitle}>Eventos</h1>
              <p className={styles.sectionSubtitle}>
                Publicados y próximos (aún no realizados)
              </p>
            </div>
          </div>
          <div className={styles.sectionDivider} />
        </div>

        {events.length === 0 ? (
          <div className={styles.noticeMuted}>No hay eventos próximos por ahora.</div>
        ) : (
          <div className={styles.cardsGrid}>
            {events.map((ev) => {
              const dateLabel = formatStartLabel(ev.startAt);
              const priceLabel = formatPriceLabel(ev.entryFeeCents);

              const availability = ev.capDefined
                ? ev.remaining! > 0
                  ? { text: `Disponible · Quedan ${ev.remaining}`, tone: 'ok' as const }
                  : { text: 'Cupos agotados', tone: 'full' as const }
                : { text: 'Cupos por confirmar', tone: 'muted' as const };

              return (
                <Link key={ev.id} href={`/events/${ev.id}`} className={styles.eventCard}>
                  <div className={styles.cardMedia}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={styles.cardImg} src={ev.imageUrl ?? ''} alt="" />
                  </div>

                  <div className={styles.cardBody}>
                    <div className={styles.cardTitleRow}>
                      <div className={styles.cardTitle}>{ev.title}</div>
                      <div className={styles.cardPrice}>{priceLabel}</div>
                    </div>

                    <div className={styles.cardMeta}>{dateLabel}</div>

                    <div className={styles.pillsRow}>
                      <span className={styles.pill}>{typeToLabel(ev.type)}</span>
                      <span className={styles.pill}>{ev.gameCode}</span>
                      <span
                        className={`${styles.pill} ${
                          availability.tone === 'ok'
                            ? styles.pillOk
                            : availability.tone === 'full'
                            ? styles.pillFull
                            : styles.pillMuted
                        }`}
                      >
                        {availability.text}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}