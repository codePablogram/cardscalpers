// app/singles/SinglesClient.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from './singles.module.css';

type GameOpt = { id: number; name: string };

type CatalogItem = {
  tcgCardId: number;
  apiCardId: string;
  name: string;
  smallImageUrl: string | null;
  minPriceCents: number;
  languages: string[];
};

type SetFacet = {
  id: number;
  name: string;
  series: string | null;
  releaseDate: string | null;
  logoImage: string | null;
  symbolImage: string | null;
};

type Facets = {
  sets: SetFacet[];
  languages: string[];
  supertypes: string[];
};

type ApiResponse = {
  ok: boolean;
  data?: {
    items: CatalogItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    gameId: number;
    facets: {
      sets: SetFacet[];
      languages: string[];
      conditions?: string[];
      rarities?: string[];
      supertypes: string[];
    };
  };
  error?: string;
};

function formatClp(value: number) {
  return `$${Number(value || 0).toLocaleString('es-CL')}`;
}

function normalizeLang(code: string) {
  return (code || '').trim().toUpperCase();
}

function langClass(code: string) {
  const c = normalizeLang(code);
  if (c === 'EN') return styles.badgeEN;
  if (c === 'ES') return styles.badgeES;
  if (c === 'PT') return styles.badgePT;
  if (c === 'JP' || c === 'JA') return styles.badgeJP;
  if (c === 'KR' || c === 'KO') return styles.badgeKR;
  return styles.badgeOther;
}

function safeInt(v: string | null, fallback: number) {
  const n = Number(v ?? '');
  return Number.isFinite(n) ? n : fallback;
}

function parseCsv(v: string | null) {
  return String(v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function toCsv(arr: string[]) {
  return arr.join(',');
}

function uniq(arr: string[]) {
  return Array.from(new Set(arr));
}

export default function SinglesClient({
  initialQ,
  initialPage,
  initialView,
  initialGameId,
  lockGame,
  games,
}: {
  initialQ: string;
  initialPage: number;
  initialView: 'grid' | 'list';
  initialGameId: number;
  lockGame: boolean;
  games: GameOpt[];
}) {
  const router = useRouter();
  const sp = useSearchParams();

  // base
  const [q, setQ] = useState(initialQ);
  const [page, setPage] = useState(initialPage);
  const [view, setView] = useState<'grid' | 'list'>(initialView);
  const [gameId, setGameId] = useState<number>(initialGameId);

  // filtros
  const [setId, setSetId] = useState<number>(0);
  const [langs, setLangs] = useState<string[]>([]);
  const [supertypes, setSupertypes] = useState<string[]>([]);
  const [min, setMin] = useState<string>('');
  const [max, setMax] = useState<string>('');
  const [sort, setSort] = useState<'recent' | 'price_asc' | 'price_desc'>('recent');

  // data
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [facets, setFacets] = useState<Facets>({ sets: [], languages: [], supertypes: [] });

  const [isLoading, setIsLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pageSize = 12;

  // =====================================================
  // URL params "congelados" para deps fijas (NO variable)
  // =====================================================
  const urlQParam = sp.get('q');
  const urlPageParam = sp.get('page');
  const urlViewParam = sp.get('view');
  const urlGameIdParam = sp.get('gameId');
  const urlSetIdParam = sp.get('setId');
  const urlLangsParam = sp.get('langs');
  const urlSuperParam = sp.get('supertype');
  const urlMinParam = sp.get('min');
  const urlMaxParam = sp.get('max');
  const urlSortParam = sp.get('sort');

  // -----------------------------
  // URL -> state (con fallback a initial*)
  // -----------------------------
  useEffect(() => {
    // ✅ fallback: si param no viene, usamos initial*
    const nextQ = (urlQParam === null ? initialQ : urlQParam).toString();

    const nextPage = Math.max(1, safeInt(urlPageParam, initialPage) || 1);

    // ⚠️ ojo: si urlViewParam no viene, dejamos initialView
    const nextView = (urlViewParam === 'list' ? 'list' : 'grid') as 'grid' | 'list';

    const urlGameIdRaw = Math.max(0, safeInt(urlGameIdParam, 0));
    const nextGameId = lockGame ? initialGameId : urlGameIdRaw > 0 ? urlGameIdRaw : initialGameId;

    const nextSetId = Math.max(0, safeInt(urlSetIdParam, 0));
    const nextLangs = uniq(parseCsv(urlLangsParam).map((x) => x.toUpperCase()));
    const nextSuper = uniq(parseCsv(urlSuperParam));

    const nextMin = (urlMinParam ?? '').trim();
    const nextMax = (urlMaxParam ?? '').trim();

    const urlSortRaw = (urlSortParam ?? 'recent').trim();
    const nextSort =
      urlSortRaw === 'price_asc' ? 'price_asc' : urlSortRaw === 'price_desc' ? 'price_desc' : 'recent';

    // ✅ set solo si cambia (evita thrash)
    setQ((prev) => (prev === nextQ ? prev : nextQ));
    setPage((prev) => (prev === nextPage ? prev : nextPage));
    setView((prev) => (prev === nextView ? prev : nextView));
    setGameId((prev) => (prev === nextGameId ? prev : nextGameId));

    setSetId((prev) => (prev === nextSetId ? prev : nextSetId));
    setLangs((prev) => (prev.join('|') === nextLangs.join('|') ? prev : nextLangs));
    setSupertypes((prev) => (prev.join('|') === nextSuper.join('|') ? prev : nextSuper));
    setMin((prev) => (prev === nextMin ? prev : nextMin));
    setMax((prev) => (prev === nextMax ? prev : nextMax));
    setSort((prev) => (prev === nextSort ? prev : nextSort));
  }, [
    // ✅ deps de tamaño FIJO siempre
    urlQParam,
    urlPageParam,
    urlViewParam,
    urlGameIdParam,
    urlSetIdParam,
    urlLangsParam,
    urlSuperParam,
    urlMinParam,
    urlMaxParam,
    urlSortParam,
    lockGame,
    initialGameId,
    initialQ,
    initialPage,
    initialView,
  ]);

  // -----------------------------
  // state -> URL
  // -----------------------------
  const pushUrl = (next: {
    q?: string;
    page?: number;
    view?: 'grid' | 'list';
    gameId?: number;
    setId?: number;
    langs?: string[];
    supertype?: string[];
    min?: string;
    max?: string;
    sort?: 'recent' | 'price_asc' | 'price_desc';
  }) => {
    const nq = (next.q ?? q).trim();
    const np = next.page ?? page;
    const nv = next.view ?? view;

    const ng = lockGame ? initialGameId : next.gameId ?? gameId;

    const nSetId = next.setId ?? setId;
    const nLangs = next.langs ?? langs;
    const nSuper = next.supertype ?? supertypes;
    const nMin = (next.min ?? min).trim();
    const nMax = (next.max ?? max).trim();
    const nSort = next.sort ?? sort;

    const params = new URLSearchParams();

    if (ng > 0) params.set('gameId', String(ng));
    if (nq) params.set('q', nq);
    if (np > 1) params.set('page', String(np));
    if (nv !== 'grid') params.set('view', nv);

    if (nSetId > 0) params.set('setId', String(nSetId));
    if (nLangs.length) params.set('langs', toCsv(nLangs));
    if (nSuper.length) params.set('supertype', toCsv(nSuper));
    if (nMin) params.set('min', nMin);
    if (nMax) params.set('max', nMax);
    if (nSort !== 'recent') params.set('sort', nSort);

    const nextUrl = `/singles${params.toString() ? `?${params.toString()}` : ''}`;

    // ✅ evita push redundante (esto ayuda caleta a que no "se coma" el primer input)
    const currentUrl = `/singles${sp.toString() ? `?${sp.toString()}` : ''}`;
    if (nextUrl === currentUrl) return;

    router.push(nextUrl);
  };

  const onSearch = () => pushUrl({ q, page: 1 });

  // -----------------------------
  // fetch
  // -----------------------------
  const queryKey = useMemo(() => {
    return [
      q.trim(),
      page,
      view,
      gameId,
      setId,
      langs.join('|'),
      supertypes.join('|'),
      min.trim(),
      max.trim(),
      sort,
    ].join('::');
  }, [q, page, view, gameId, setId, langs, supertypes, min, max, sort]);

  useEffect(() => {
    const run = async () => {
      setIsLoading(true);
      setErr(null);

      try {
        const term = q.trim();

        // ✅ seguridad: si gameId es 0, no disparamos fetch
        if (!gameId || gameId <= 0) {
          setItems([]);
          setTotal(0);
          setTotalPages(1);
          setErr('gameId inválido (0). Revisa configuración de juegos.');
          return;
        }

        const params = new URLSearchParams();
        params.set('gameId', String(gameId));
        if (term) params.set('q', term);
        params.set('page', String(page));
        params.set('pageSize', String(pageSize));

        if (setId > 0) params.set('setId', String(setId));
        if (langs.length) params.set('langs', toCsv(langs));
        if (supertypes.length) params.set('supertype', toCsv(supertypes));
        if (min.trim()) params.set('min', min.trim());
        if (max.trim()) params.set('max', max.trim());
        if (sort !== 'recent') params.set('sort', sort);

        const res = await fetch(`/api/singles?${params.toString()}`, { cache: 'no-store' });
        const json = (await res.json()) as ApiResponse;

        if (!res.ok || !json.ok) throw new Error(json.error || 'No se pudo cargar el catálogo');

        const safe = json.data;
        if (!safe || !Array.isArray(safe.items)) throw new Error('Respuesta inválida (items)');

        setItems(safe.items);
        setTotal(safe.total);
        setTotalPages(Math.max(1, safe.totalPages));

        if (safe.facets) {
          setFacets({
            sets: safe.facets.sets ?? [],
            languages: safe.facets.languages ?? [],
            supertypes: safe.facets.supertypes ?? [],
          });
        }
      } catch (e: unknown) {
        setItems([]);
        setTotal(0);
        setTotalPages(1);
        setErr(e instanceof Error ? e.message : 'Error cargando catálogo');
      } finally {
        setIsLoading(false);
      }
    };

    void run();
  }, [queryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // helpers filtros
  const toggleInList = (list: string[], value: string) => {
    const v = value.trim();
    if (!v) return list;
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  };

  const clearAllFilters = () => {
    pushUrl({
      page: 1,
      setId: 0,
      langs: [],
      supertype: [],
      min: '',
      max: '',
      sort: 'recent',
    });
  };

  const hasAnyFilter =
    setId > 0 || langs.length > 0 || supertypes.length > 0 || !!min.trim() || !!max.trim() || sort !== 'recent';

  const canPrev = page > 1;
  const canNext = page < totalPages;

  const currentGameName = useMemo(() => {
    return games.find((g) => g.id === gameId)?.name ?? (games[0]?.name ?? 'Juego');
  }, [games, gameId]);

  const setNameById = useMemo(() => {
    const map = new Map<number, string>();
    facets.sets.forEach((s) => map.set(s.id, s.name));
    return map;
  }, [facets.sets]);

  // chips (texto)
  const chips = useMemo(() => {
    const out: Array<{ key: string; label: string; onRemove: () => void }> = [];

    if (setId > 0) {
      out.push({
        key: `set:${setId}`,
        label: `Set: ${setNameById.get(setId) ?? `#${setId}`}`,
        onRemove: () => pushUrl({ setId: 0, page: 1 }),
      });
    }

    langs.forEach((l) =>
      out.push({
        key: `lang:${l}`,
        label: `Lang: ${l}`,
        onRemove: () => pushUrl({ langs: langs.filter((x) => x !== l), page: 1 }),
      }),
    );

    supertypes.forEach((s) =>
      out.push({
        key: `super:${s}`,
        label: `Type: ${s}`,
        onRemove: () => pushUrl({ supertype: supertypes.filter((x) => x !== s), page: 1 }),
      }),
    );

    if (min.trim()) {
      out.push({
        key: `min:${min.trim()}`,
        label: `Min: ${formatClp(Number(min))}`,
        onRemove: () => pushUrl({ min: '', page: 1 }),
      });
    }

    if (max.trim()) {
      out.push({
        key: `max:${max.trim()}`,
        label: `Max: ${formatClp(Number(max))}`,
        onRemove: () => pushUrl({ max: '', page: 1 }),
      });
    }

    if (sort !== 'recent') {
      out.push({
        key: `sort:${sort}`,
        label: sort === 'price_asc' ? 'Orden: Precio ↑' : 'Orden: Precio ↓',
        onRemove: () => pushUrl({ sort: 'recent', page: 1 }),
      });
    }

    return out;
  }, [setId, setNameById, langs, supertypes, min, max, sort]); // eslint-disable-line

  const summaryMeta = useMemo(() => {
    const activeCount =
      (setId > 0 ? 1 : 0) +
      (langs.length ? 1 : 0) +
      (supertypes.length ? 1 : 0) +
      (min.trim() ? 1 : 0) +
      (max.trim() ? 1 : 0) +
      (sort !== 'recent' ? 1 : 0);

    if (!activeCount) return 'Sin filtros aplicados';
    return `${activeCount} filtro(s) activo(s)`;
  }, [setId, langs.length, supertypes.length, min, max, sort]);

  return (
    <div className={styles.page}>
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

      <main className={styles.main}>
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionTitleRow}>
              <span className={styles.sectionIcon} aria-hidden="true" />
              <div className={styles.sectionTitleStack}>
                <h1 className={styles.sectionTitle}>Catálogo de Singles</h1>
                <p className={styles.sectionSubtitle}>
                  {isLoading ? 'Cargando…' : `${total.toLocaleString('es-CL')} resultados`}
                </p>
              </div>
            </div>

            <div className={styles.controlsRow}>
              <select
                className={styles.gameSelect}
                value={gameId || ''}
                disabled={lockGame || games.length <= 1}
                aria-label="Juego"
                onChange={(e) => {
                  const nextId = Math.max(0, Number(e.target.value) || 0);
                  setGameId(nextId);
                  pushUrl({ gameId: nextId, page: 1 });
                }}
              >
                {games.length <= 1 ? (
                  <option value={initialGameId}>{currentGameName}</option>
                ) : (
                  games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))
                )}
              </select>

              <div className={styles.searchBox}>
                <span className={styles.searchIcon} aria-hidden="true" />
                <input
                  className={styles.searchInput}
                  placeholder="Buscar cartas..."
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && onSearch()}
                />
              </div>

              <button type="button" className={styles.searchButton} onClick={onSearch} disabled={!q.trim()} title="Buscar">
                Buscar
              </button>

              <div className={styles.viewToggle} role="tablist" aria-label="Vista">
                <button
                  type="button"
                  className={`${styles.viewBtn} ${view === 'grid' ? styles.viewBtnActive : ''}`}
                  onClick={() => pushUrl({ view: 'grid', page: 1 })}
                >
                  Cuadrícula
                </button>
                <button
                  type="button"
                  className={`${styles.viewBtn} ${view === 'list' ? styles.viewBtnActive : ''}`}
                  onClick={() => pushUrl({ view: 'list', page: 1 })}
                >
                  Lista
                </button>
              </div>
            </div>

            <details className={styles.filtersAccordion}>
              <summary className={styles.filtersSummary}>
                <div className={styles.filtersSummaryLeft}>
                  <div className={styles.filtersSummaryTitle}>Filtros avanzados</div>
                  <div className={styles.filtersSummaryMeta}>{summaryMeta}</div>
                </div>
                <span className={styles.filtersChevron} aria-hidden="true" />
              </summary>

              <div className={styles.filtersContent}>
                <div className={styles.filtersTopGrid}>
                  <div className={styles.filterGroup}>
                    <div className={styles.filterLabel}>Set</div>
                    <select
                      className={styles.select}
                      value={setId || 0}
                      onChange={(e) => {
                        const next = Math.max(0, Number(e.target.value) || 0);
                        setSetId(next);
                        pushUrl({ setId: next, page: 1 });
                      }}
                    >
                      <option value={0}>Todos los sets</option>
                      {facets.sets.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={styles.filterGroup}>
                    <div className={styles.filterLabel}>Orden</div>
                    <select
                      className={styles.select}
                      value={sort}
                      onChange={(e) => {
                        const v =
                          e.target.value === 'price_asc'
                            ? 'price_asc'
                            : e.target.value === 'price_desc'
                              ? 'price_desc'
                              : 'recent';
                        setSort(v);
                        pushUrl({ sort: v, page: 1 });
                      }}
                    >
                      <option value="recent">Más recientes</option>
                      <option value="price_asc">Precio (menor → mayor)</option>
                      <option value="price_desc">Precio (mayor → menor)</option>
                    </select>
                  </div>

                  <div className={styles.filterGroup}>
                    <div className={styles.filterLabel}>Precio</div>
                    <div className={styles.priceRange}>
                      <input
                        className={styles.priceInput}
                        inputMode="numeric"
                        placeholder="Min"
                        value={min}
                        onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => pushUrl({ min, page: 1 })}
                      />
                      <input
                        className={styles.priceInput}
                        inputMode="numeric"
                        placeholder="Max"
                        value={max}
                        onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => pushUrl({ max, page: 1 })}
                      />
                    </div>
                  </div>

                  <div className={`${styles.filterGroup} ${styles.clearWrap}`}>
                    <div className={styles.filterLabel}>&nbsp;</div>
                    <button
                      type="button"
                      className={styles.clearBtn}
                      onClick={clearAllFilters}
                      disabled={!hasAnyFilter}
                      title="Limpiar filtros"
                    >
                      Limpiar
                    </button>
                  </div>
                </div>

                <div className={styles.filtersBottomGrid}>
                  <div className={styles.filterGroup}>
                    <div className={styles.filterLabel}>Idiomas</div>
                    <div className={styles.pillsWrap}>
                      {facets.languages.map((l) => {
                        const code = l.toUpperCase();
                        const active = langs.includes(code);
                        return (
                          <button
                            key={code}
                            type="button"
                            className={`${styles.pillBtn} ${active ? styles.pillActive : ''}`}
                            onClick={() => {
                              const next = toggleInList(langs, code);
                              setLangs(next);
                              pushUrl({ langs: next, page: 1 });
                            }}
                          >
                            <span className={`${styles.langPill} ${langClass(code)}`}>{code}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className={styles.filterGroup}>
                    <div className={styles.filterLabel}>Supertype</div>
                    <div className={styles.pillsWrap}>
                      {facets.supertypes.map((s) => {
                        const active = supertypes.includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            className={`${styles.pillBtn} ${active ? styles.pillActive : ''}`}
                            onClick={() => {
                              const next = toggleInList(supertypes, s);
                              setSupertypes(next);
                              pushUrl({ supertype: next, page: 1 });
                            }}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {chips.length ? (
                  <div className={styles.appliedRow} aria-label="Filtros aplicados">
                    <div className={styles.appliedLabel}>Aplicados:</div>
                    <div className={styles.appliedChips}>
                      {chips.map((c) => (
                        <button key={c.key} type="button" className={styles.chip} onClick={c.onRemove} title="Quitar">
                          {c.label} <span className={styles.chipX}>×</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </details>

            <div className={styles.sectionDivider} aria-hidden="true" />
          </div>

          {err ? <div className={styles.noticeError}>{err}</div> : null}

          {isLoading ? (
            <div className={view === 'grid' ? styles.cardsGrid : styles.list}>
              {Array.from({ length: pageSize }).map((_, i) =>
                view === 'grid' ? (
                  <article key={i} className={`${styles.singleCard} ${styles.skeleton}`}>
                    <div className={styles.singleImage} />
                    <div className={styles.singleBody}>
                      <div className={styles.singleName}>—</div>
                      <div className={styles.singleMeta}>—</div>
                      <div className={styles.singleBottomRow}>
                        <div className={styles.singlePrice}>—</div>
                      </div>
                      <div className={styles.singleActions}>
                        <div className={styles.primaryBtn} />
                      </div>
                    </div>
                  </article>
                ) : (
                  <article key={i} className={`${styles.listRowTable} ${styles.skeleton}`}>
                    <div className={styles.thumbWrap} />
                    <div className={styles.listCellMain}>
                      <div className={styles.listName}>—</div>
                      <div className={styles.listMeta}>—</div>
                    </div>
                    <div className={styles.listLangCell}>
                      <span className={styles.listLangPill}>—</span>
                    </div>
                    <div className={styles.listPriceCell}>—</div>
                    <div className={styles.listActionsCell}>
                      <div className={styles.secondaryBtn} style={{ width: 110 }} />
                    </div>
                  </article>
                ),
              )}
            </div>
          ) : items.length === 0 ? (
            <div className={styles.noticeMuted}>No encontramos resultados.</div>
          ) : view === 'grid' ? (
            <div className={styles.cardsGrid}>
              {items.map((it) => (
                <article key={it.tcgCardId} className={styles.singleCard} role="group" aria-label={it.name}>
                  <div
                    className={styles.singleImage}
                    role="button"
                    tabIndex={0}
                    onClick={() => router.push(`/singles/${it.apiCardId}`)}
                    onKeyDown={(e) => e.key === 'Enter' && router.push(`/singles/${it.apiCardId}`)}
                    aria-label={`Ver detalle de ${it.name}`}
                  >
                    {it.smallImageUrl ? (
                      <img src={it.smallImageUrl} alt={it.name} className={styles.singleImageImg} loading="lazy" />
                    ) : null}

                    {it.languages?.length ? (
                      <div className={styles.langOverlay} aria-label="Idiomas disponibles">
                        {it.languages.map((lng) => (
                          <span key={lng} className={`${styles.langPill} ${langClass(lng)}`}>
                            {normalizeLang(lng)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className={styles.singleBody}>
                    <div className={styles.singleName}>{it.name}</div>
                    <div className={styles.singleMeta}>Disponible en {it.languages.length} idioma(s)</div>

                    <div className={styles.singleBottomRow}>
                      <div className={styles.singlePrice}>
                        <span className={styles.pricePrefix}>Desde</span>
                        {formatClp(it.minPriceCents)}
                      </div>
                    </div>

                    <div className={styles.singleActions}>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => router.push(`/singles/${it.apiCardId}`)}
                      >
                        Ver detalle
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.list}>
              <div className={styles.listHeader} aria-hidden="true">
                <div>Imagen</div>
                <div>Nombre</div>
                <div>Idiomas</div>
                <div style={{ textAlign: 'right' }}>Precio</div>
                <div style={{ textAlign: 'right' }}>Acción</div>
              </div>

              {items.map((it) => (
                <article
                  key={it.tcgCardId}
                  className={styles.listRowTable}
                  role="button"
                  tabIndex={0}
                  onClick={() => router.push(`/singles/${it.apiCardId}`)}
                  onKeyDown={(e) => e.key === 'Enter' && router.push(`/singles/${it.apiCardId}`)}
                  aria-label={`Ver detalle de ${it.name}`}
                >
                  <div className={styles.thumbWrap}>
                    {it.smallImageUrl ? (
                      <img src={it.smallImageUrl} alt={it.name} className={styles.thumbImg} loading="lazy" />
                    ) : null}
                  </div>

                  <div className={styles.listCellMain}>
                    <div className={styles.listName}>{it.name}</div>
                    <div className={styles.listMeta}>Disponible en {it.languages.length} idioma(s)</div>
                  </div>

                  <div className={styles.listLangCell} aria-label="Idiomas">
                    {(it.languages?.length ? it.languages : ['—']).slice(0, 4).map((lng) => (
                      <span key={lng} className={styles.listLangPill}>
                        <span className={`${styles.langPill} ${langClass(lng)}`}>{normalizeLang(lng)}</span>
                      </span>
                    ))}
                    {it.languages?.length > 4 ? (
                      <span className={styles.listLangPill}>+{it.languages.length - 4}</span>
                    ) : null}
                  </div>

                  <div className={styles.listPriceCell}>
                    <span className={styles.pricePrefix}>Desde</span>
                    {formatClp(it.minPriceCents)}
                  </div>

                  <div className={styles.listActionsCell}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/singles/${it.apiCardId}`);
                      }}
                    >
                      Ver detalle
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className={styles.pagination}>
            <button
              type="button"
              className={styles.pageBtn}
              disabled={!canPrev || isLoading}
              onClick={() => pushUrl({ page: page - 1 })}
            >
              ← Anterior
            </button>

            <div className={styles.pageInfo}>
              Página <strong>{page}</strong> de <strong>{totalPages}</strong>
            </div>

            <button
              type="button"
              className={styles.pageBtn}
              disabled={!canNext || isLoading}
              onClick={() => pushUrl({ page: page + 1 })}
            >
              Siguiente →
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}