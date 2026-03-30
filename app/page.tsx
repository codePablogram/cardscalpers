'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from './home.module.css';

type FeaturedSingle = {
  stockItemId: number;
  apiCardId: string;
  name: string;
  smallImageUrl?: string | null;
  priceCents: number;

  languageCode?: string | null;
  conditionCode?: string | null;

  priceLabel: string;
};

type UpcomingEvent = {
  id: string;
  title: string;
  typeLabel: string;
  startLabel: string;
  priceLabel: string;
  imageUrl?: string | null;
  seatsLabel?: string;
};

type UpcomingEventApiRow = {
  id: number;
  title: string;
  type: string;
  gameCode: string;
  startAt: string;
  timezone: string;
  capacity: number | null;
  entryFeeCents: number;
  imageUrl: string | null;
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

function formatSeatsLabel(capacity: number | null) {
  if (capacity && capacity > 0) return `Cupos: 0/${capacity}`;
  return 'Cupos: +30';
}

export default function HomePage() {
  const router = useRouter();
  const [q, setQ] = useState('');

  const [featuredSingles, setFeaturedSingles] = useState<FeaturedSingle[]>([]);
  const [isLoadingFeatured, setIsLoadingFeatured] = useState(false);
  const [featuredError, setFeaturedError] = useState<string | null>(null);

  const [heroImages, setHeroImages] = useState<string[]>([]);

  const [upcomingEvents, setUpcomingEvents] = useState<UpcomingEvent[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);

  // ===== Carousel featured singles (solo si > 5) =====
  const isSinglesCarousel = useMemo(() => featuredSingles.length > 5, [featuredSingles.length]);
  const singlesCarouselRef = useRef<HTMLDivElement | null>(null);
  const [canSinglesLeft, setCanSinglesLeft] = useState(false);
  const [canSinglesRight, setCanSinglesRight] = useState(false);

  const updateSinglesArrows = useCallback(() => {
    const el = singlesCarouselRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanSinglesLeft(el.scrollLeft > 2);
    setCanSinglesRight(el.scrollLeft < maxScrollLeft - 2);
  }, []);

  const scrollSinglesByPage = useCallback((dir: 'left' | 'right') => {
    const el = singlesCarouselRef.current;
    if (!el) return;
    const amount = Math.max(240, el.clientWidth * 0.92);
    el.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (!isSinglesCarousel) return;
    const el = singlesCarouselRef.current;
    if (!el) return;

    updateSinglesArrows();

    const onScroll = () => updateSinglesArrows();
    el.addEventListener('scroll', onScroll, { passive: true });

    const ro = new ResizeObserver(() => updateSinglesArrows());
    ro.observe(el);

    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [isSinglesCarousel, updateSinglesArrows]);

  // ===== Carousel events (solo si > 3) =====
  const isEventsCarousel = useMemo(() => upcomingEvents.length > 3, [upcomingEvents.length]);
  const eventsCarouselRef = useRef<HTMLDivElement | null>(null);
  const [canEventsLeft, setCanEventsLeft] = useState(false);
  const [canEventsRight, setCanEventsRight] = useState(false);

  const updateEventsArrows = useCallback(() => {
    const el = eventsCarouselRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanEventsLeft(el.scrollLeft > 2);
    setCanEventsRight(el.scrollLeft < maxScrollLeft - 2);
  }, []);

  const scrollEventsByPage = useCallback((dir: 'left' | 'right') => {
    const el = eventsCarouselRef.current;
    if (!el) return;
    const amount = Math.max(320, el.clientWidth * 0.95);
    el.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (!isEventsCarousel) return;
    const el = eventsCarouselRef.current;
    if (!el) return;

    updateEventsArrows();

    const onScroll = () => updateEventsArrows();
    el.addEventListener('scroll', onScroll, { passive: true });

    const ro = new ResizeObserver(() => updateEventsArrows());
    ro.observe(el);

    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [isEventsCarousel, updateEventsArrows]);

  // ===== Load featured singles =====
  useEffect(() => {
    const loadFeatured = async () => {
      setIsLoadingFeatured(true);
      setFeaturedError(null);

      try {
        const res = await fetch('/api/featured-singles', { cache: 'no-store' });
        if (!res.ok) throw new Error('No se pudo cargar Singles Destacados');

        const json = (await res.json()) as {
          ok: boolean;
          data: Array<{
            stockItemId: number;
            apiCardId: string;
            name: string;
            smallImageUrl?: string | null;
            priceCents: number;
            languageCode?: string | null;
            conditionCode?: string | null;
          }>;
        };

        if (!json.ok || !Array.isArray(json.data)) throw new Error('Respuesta inválida de destacados');

        const mapped: FeaturedSingle[] = json.data.map((x) => {
          const priceLabel = `$${Number(x.priceCents ?? 0).toLocaleString('es-CL')}`;
          return {
            stockItemId: x.stockItemId,
            apiCardId: x.apiCardId,
            name: x.name,
            smallImageUrl: x.smallImageUrl ?? null,
            priceCents: Number(x.priceCents ?? 0),
            languageCode: x.languageCode ?? null,
            conditionCode: x.conditionCode ?? null,
            priceLabel,
          };
        });

        setFeaturedSingles(mapped);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error cargando Singles Destacados';
        setFeaturedError(msg);
        setFeaturedSingles([]);
      } finally {
        setIsLoadingFeatured(false);
      }
    };

    void loadFeatured();
  }, []);

  // ===== Load hero images =====
  useEffect(() => {
    const loadHero = async () => {
      try {
        const res = await fetch('/api/hero-cards?limit=30', { cache: 'no-store' });
        const json = (await res.json()) as { ok: boolean; data?: { images: string[] } };
        if (!res.ok || !json.ok) return;

        const imgs = json.data?.images ?? [];
        if (Array.isArray(imgs) && imgs.length) setHeroImages(imgs);
      } catch {
        // silencio
      }
    };

    void loadHero();
  }, []);

  // ===== Load upcoming events (BD) =====
  useEffect(() => {
    const loadEvents = async () => {
      setIsLoadingEvents(true);
      setEventsError(null);

      try {
        const res = await fetch('/api/upcoming-events?limit=12', { cache: 'no-store' });
        if (!res.ok) throw new Error('No se pudo cargar Próximos Eventos');

        const json = (await res.json()) as { ok: boolean; data?: UpcomingEventApiRow[]; error?: string };
        if (!json.ok || !Array.isArray(json.data)) throw new Error(json.error || 'Respuesta inválida de eventos');

        const mapped: UpcomingEvent[] = json.data.map((e) => ({
          id: String(e.id),
          title: String(e.title ?? ''),
          typeLabel: typeToLabel(e.type),
          startLabel: formatStartLabel(e.startAt),
          priceLabel: formatPriceLabel(e.entryFeeCents),
          imageUrl: e.imageUrl ?? null,
          seatsLabel: formatSeatsLabel(e.capacity ?? null),
        }));

        setUpcomingEvents(mapped);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error cargando Próximos Eventos';
        setEventsError(msg);
        setUpcomingEvents([]);
      } finally {
        setIsLoadingEvents(false);
      }
    };

    void loadEvents();
  }, []);

  const goSingle = useCallback(
    (apiCardId: string) => {
      const id = String(apiCardId ?? '').trim();
      if (!id) return;
      router.push(`/singles/${encodeURIComponent(id)}`);
    },
    [router],
  );

  const goEvent = useCallback(
    (id: string) => {
      const safe = String(id ?? '').trim();
      if (!safe) return;
      router.push(`/events/${encodeURIComponent(safe)}`);
    },
    [router],
  );

  return (
    <div className={styles.page}>
      {/* TOPBAR */}
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link className={styles.brand} href="/">
            <span className={styles.brandLogo} aria-hidden="true" />
            <span className={styles.brandText}>SinglePlanet</span>
          </Link>

          <div className={styles.topbarRight}>
            <Link className={styles.loginLink} href="/login">
              Iniciar Sesión <span className={styles.chevron} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className={styles.hero}>
        {heroImages.length ? (
          <div className={styles.heroMedia} aria-hidden="true">
            <div className={styles.heroFan}>
              {heroImages.slice(0, 10).map((src, idx) => (
                <div key={`${src}-${idx}`} className={styles.heroFanCard}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className={styles.heroFanImg} loading="lazy" />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className={styles.heroInner}>
          <div className={styles.heroCard}>
            <h1 className={styles.heroTitle}>Tu marketplace de cartas TCG</h1>
            <p className={styles.heroSubtitle}>Compra singles · Juega eventos · Gana puntos</p>

            {/* ✅ FIX: form + FormData => siempre toma el valor real del input */}
            <form
              className={styles.heroSearchRow}
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const term = String(fd.get('q') ?? '').trim();
                if (!term) return;
                router.push(`/singles?q=${encodeURIComponent(term)}`);
              }}
            >
              <div className={styles.searchBox}>
                <span className={styles.searchIcon} aria-hidden="true" />
                <input
                  name="q"
                  className={styles.searchInput}
                  placeholder="Buscar cartas..."
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>

              <button type="submit" className={styles.searchButton} disabled={!q.trim()}>
                Buscar
              </button>
            </form>

            <div className={styles.heroCtas}>
              <button type="button" className={styles.primaryCta} onClick={() => router.push('/singles')}>
                Ver Catálogo Completo
              </button>

              <button type="button" className={styles.secondaryCta} onClick={() => router.push('/events')}>
                Ver Eventos
              </button>
            </div>
          </div>
        </div>

        <div className={styles.heroBackdrop} aria-hidden="true" />
      </section>

      {/* CONTENT */}
      <main className={styles.main}>
        {/* SINGLES DESTACADOS */}
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionTitleRow}>
              <span className={styles.sectionIcon} aria-hidden="true" />
              <h2 className={styles.sectionTitle}>Singles Destacados</h2>
            </div>
            <div className={styles.sectionDivider} aria-hidden="true" />
          </div>

          <div className={isSinglesCarousel ? styles.featuredWrap : undefined}>
            {isSinglesCarousel ? (
              <>
                <button
                  type="button"
                  className={`${styles.carouselBtn} ${styles.carouselBtnLeft}`}
                  onClick={() => scrollSinglesByPage('left')}
                  disabled={!canSinglesLeft}
                  aria-label="Anterior"
                >
                  ‹
                </button>

                <div ref={singlesCarouselRef} className={styles.featuredViewport} aria-label="Carrusel de destacados">
                  <div className={styles.featuredTrack}>
                    {isLoadingFeatured ? (
                      Array.from({ length: 8 }).map((_, idx) => (
                        <article key={`sk-${idx}`} className={styles.singleCard}>
                          <div className={styles.singleImage} aria-hidden="true" />
                          <div className={styles.singleBody}>
                            <div className={styles.singleName}>Cargando…</div>
                            <div className={styles.singleMeta}>
                              <span className={styles.metaDot} aria-hidden="true" />
                              <span>—</span>
                            </div>
                            <div className={styles.singlePrice}>—</div>
                          </div>
                        </article>
                      ))
                    ) : featuredSingles.length > 0 ? (
                      featuredSingles.map((s) => (
                        <article
                          key={s.stockItemId}
                          className={styles.singleCard}
                          role="button"
                          tabIndex={0}
                          onClick={() => goSingle(s.apiCardId)}
                          onKeyDown={(e) => e.key === 'Enter' && goSingle(s.apiCardId)}
                          aria-label={`Ver ${s.name}`}
                        >
                          <div className={styles.singleImage}>
                            {s.smallImageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={s.smallImageUrl} alt={s.name} className={styles.singleImageImg} loading="lazy" />
                            ) : null}
                          </div>

                          <div className={styles.singleBody}>
                            <div className={styles.singleName}>{s.name}</div>
                            <div className={styles.singleMeta}>
                              <span className={styles.metaDot} aria-hidden="true" />
                              <span>
                                {(s.languageCode ?? '—').toUpperCase()} · {s.conditionCode ?? '—'}
                              </span>
                            </div>
                            <div className={styles.singlePrice}>{s.priceLabel}</div>
                          </div>
                        </article>
                      ))
                    ) : (
                      <div style={{ color: '#9ca3af', fontSize: 14 }}>
                        {featuredError ? featuredError : 'Aún no hay singles destacados con stock.'}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={`${styles.carouselBtn} ${styles.carouselBtnRight}`}
                  onClick={() => scrollSinglesByPage('right')}
                  disabled={!canSinglesRight}
                  aria-label="Siguiente"
                >
                  ›
                </button>
              </>
            ) : (
              <div className={styles.cardsGrid}>
                {isLoadingFeatured ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <article key={`sk-${idx}`} className={styles.singleCard}>
                      <div className={styles.singleImage} aria-hidden="true" />
                      <div className={styles.singleBody}>
                        <div className={styles.singleName}>Cargando…</div>
                        <div className={styles.singleMeta}>
                          <span className={styles.metaDot} aria-hidden="true" />
                          <span>—</span>
                        </div>
                        <div className={styles.singlePrice}>—</div>
                      </div>
                    </article>
                  ))
                ) : featuredSingles.length > 0 ? (
                  featuredSingles.map((s) => (
                    <article
                      key={s.stockItemId}
                      className={styles.singleCard}
                      role="button"
                      tabIndex={0}
                      onClick={() => goSingle(s.apiCardId)}
                      onKeyDown={(e) => e.key === 'Enter' && goSingle(s.apiCardId)}
                      aria-label={`Ver ${s.name}`}
                    >
                      <div className={styles.singleImage}>
                        {s.smallImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={s.smallImageUrl} alt={s.name} className={styles.singleImageImg} loading="lazy" />
                        ) : null}
                      </div>

                      <div className={styles.singleBody}>
                        <div className={styles.singleName}>{s.name}</div>
                        <div className={styles.singleMeta}>
                          <span className={styles.metaDot} aria-hidden="true" />
                          <span>
                            {(s.languageCode ?? '—').toUpperCase()} · {s.conditionCode ?? '—'}
                          </span>
                        </div>
                        <div className={styles.singlePrice}>{s.priceLabel}</div>
                      </div>
                    </article>
                  ))
                ) : (
                  <div style={{ color: '#9ca3af', fontSize: 14 }}>
                    {featuredError ? featuredError : 'Aún no hay singles destacados con stock.'}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* PRÓXIMOS EVENTOS */}
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionTitleRow}>
              <span className={styles.sectionIconAlt} aria-hidden="true" />
              <h2 className={styles.sectionTitle}>Próximos Eventos</h2>
            </div>
            <div className={styles.sectionDivider} aria-hidden="true" />
          </div>

          <div className={isEventsCarousel ? styles.eventsWrap : undefined}>
            {isEventsCarousel ? (
              <>
                <button
                  type="button"
                  className={`${styles.carouselBtn} ${styles.carouselBtnLeft}`}
                  onClick={() => scrollEventsByPage('left')}
                  disabled={!canEventsLeft}
                  aria-label="Anterior"
                >
                  ‹
                </button>

                <div ref={eventsCarouselRef} className={styles.eventsViewport} aria-label="Carrusel de eventos">
                  <div className={styles.eventsTrack}>
                    {isLoadingEvents ? (
                      Array.from({ length: 6 }).map((_, idx) => (
                        <article key={`ev-sk-${idx}`} className={styles.eventCardH}>
                          <div className={styles.eventThumb} aria-hidden="true">
                            <div className={styles.eventThumbFallback} />
                          </div>

                          <div className={styles.eventBodyH}>
                            <div className={styles.eventTitleRow}>
                              <div className={styles.eventName}>Cargando…</div>
                              <div className={styles.eventMeta}>—</div>
                            </div>

                            <div className={styles.eventBottomRow}>
                              <span className={styles.eventBadgeChip}>Evento</span>
                              <div className={styles.eventPrice}>—</div>
                            </div>
                          </div>
                        </article>
                      ))
                    ) : upcomingEvents.length ? (
                      upcomingEvents.map((ev) => (
                        <article
                          key={ev.id}
                          className={styles.eventCardH}
                          role="button"
                          tabIndex={0}
                          onClick={() => goEvent(ev.id)}
                          onKeyDown={(e) => e.key === 'Enter' && goEvent(ev.id)}
                          aria-label={`Ver evento ${ev.title}`}
                        >
                          <div className={styles.eventThumb}>
                            {ev.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={ev.imageUrl} alt="" className={styles.eventThumbImg} loading="lazy" />
                            ) : (
                              <div className={styles.eventThumbFallback} aria-hidden="true" />
                            )}
                          </div>

                          <div className={styles.eventBodyH}>
                            <div className={styles.eventTitleRow}>
                              <div className={styles.eventName}>{ev.title}</div>
                              <div className={styles.eventMeta}>{ev.startLabel}</div>
                            </div>

                            <div className={styles.eventBottomRow}>
                              <span className={styles.eventBadgeChip}>{ev.typeLabel}</span>
                              <div className={styles.eventPrice}>{ev.priceLabel}</div>
                            </div>
                          </div>
                        </article>
                      ))
                    ) : (
                      <div style={{ color: '#9ca3af', fontSize: 14 }}>
                        {eventsError ? eventsError : 'Aún no hay eventos próximos publicados.'}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={`${styles.carouselBtn} ${styles.carouselBtnRight}`}
                  onClick={() => scrollEventsByPage('right')}
                  disabled={!canEventsRight}
                  aria-label="Siguiente"
                >
                  ›
                </button>
              </>
            ) : (
              <div className={styles.eventsGrid3}>
                {isLoadingEvents ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <article key={`ev-sk-${idx}`} className={styles.eventCardH}>
                      <div className={styles.eventThumb} aria-hidden="true">
                        <div className={styles.eventThumbFallback} />
                      </div>

                      <div className={styles.eventBodyH}>
                        <div className={styles.eventTitleRow}>
                          <div className={styles.eventName}>Cargando…</div>
                          <div className={styles.eventMeta}>—</div>
                        </div>

                        <div className={styles.eventBottomRow}>
                          <span className={styles.eventBadgeChip}>Evento</span>
                          <div className={styles.eventPrice}>—</div>
                        </div>
                      </div>
                    </article>
                  ))
                ) : upcomingEvents.length ? (
                  upcomingEvents.slice(0, 3).map((ev) => (
                    <article
                      key={ev.id}
                      className={styles.eventCardH}
                      role="button"
                      tabIndex={0}
                      onClick={() => goEvent(ev.id)}
                      onKeyDown={(e) => e.key === 'Enter' && goEvent(ev.id)}
                      aria-label={`Ver evento ${ev.title}`}
                    >
                      <div className={styles.eventThumb}>
                        {ev.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={ev.imageUrl} alt="" className={styles.eventThumbImg} loading="lazy" />
                        ) : (
                          <div className={styles.eventThumbFallback} aria-hidden="true" />
                        )}
                      </div>

                      <div className={styles.eventBodyH}>
                        <div className={styles.eventTitleRow}>
                          <div className={styles.eventName}>{ev.title}</div>
                          <div className={styles.eventMeta}>{ev.startLabel}</div>
                        </div>

                        <div className={styles.eventBottomRow}>
                          <span className={styles.eventBadgeChip}>{ev.typeLabel}</span>
                          <div className={styles.eventPrice}>{ev.priceLabel}</div>
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <div style={{ color: '#9ca3af', fontSize: 14 }}>
                    {eventsError ? eventsError : 'Aún no hay eventos próximos publicados.'}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className={styles.sectionCtaRow}>
            <button type="button" className={styles.sectionCta} onClick={() => router.push('/events')}>
              Ver todos los eventos <span className={styles.arrow} aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* GANA PUNTOS */}
        <section className={styles.pointsSection}>
          <div className={styles.pointsTitleRow}>
            <span className={styles.pointsSpark} aria-hidden="true" />
            <h2 className={styles.pointsTitle}>Gana puntos en SinglePlanet</h2>
          </div>

          <div className={styles.pointsItems}>
            <div className={styles.pointsItem}>
              <div className={styles.pointsIcon} aria-hidden="true" />
              <div className={styles.pointsLabel}>Compra Singles</div>
            </div>
            <div className={styles.pointsItem}>
              <div className={styles.pointsIconAlt} aria-hidden="true" />
              <div className={styles.pointsLabel}>Juega eventos</div>
            </div>
            <div className={styles.pointsItem}>
              <div className={styles.pointsIconMoney} aria-hidden="true" />
              <div className={styles.pointsLabel}>Gana puntos</div>
            </div>
          </div>

          <div className={styles.pointsCtaRow}>
            <button type="button" className={styles.pointsCta} onClick={() => router.push('/me')}>
              Ver Mis Puntos
            </button>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <nav className={styles.footerNav}>
            <Link className={styles.footerLink} href="/singles">
              Catálogo
            </Link>
            <span className={styles.footerSep} aria-hidden="true">
              |
            </span>
            <Link className={styles.footerLink} href="/events">
              Eventos
            </Link>
            <span className={styles.footerSep} aria-hidden="true">
              |
            </span>
            <Link className={styles.footerLink} href="/contact">
              Contacto
            </Link>
          </nav>

          <div className={styles.footerSocial} aria-hidden="true">
            <span className={styles.socialIcon} />
            <span className={styles.socialIcon} />
          </div>

          <div className={styles.footerCopy}>© 2026 SinglePlanet</div>
        </div>
      </footer>
    </div>
  );
}