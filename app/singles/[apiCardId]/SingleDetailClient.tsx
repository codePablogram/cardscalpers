// app/singles/[apiCardId]/SingleDetailClient.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import styles from './single-detail.module.css';

type ListingRow = {
  stockItemId: number;

  storeId: number;
  storeName: string;

  languageCode: string;
  conditionCode: string;

  priceCents: number;
  qty: number;

  notes: string | null;
  updatedAt: string | null;
};

type ApiOk = {
  ok: true;
  data: {
    card: {
      tcgCardId: number;
      apiCardId: string;
      name: string;
      gameId: number;
      setId: number | null;
      setName: string | null;
      rarity: string | null;
      supertype: string | null;
      smallImageUrl: string | null;
      largeImageUrl: string | null;
    };
    summary: {
      globalMinPriceCents: number;
      languages: string[];
      conditions: string[];
      listingsCount: number;
      totalStock: number;
      limit: number;
      offset: number;
    };
    listings: ListingRow[];
  };
};

type ApiErr = { ok: false; error: string };
type ApiResponse = ApiOk | ApiErr;

// --- Diccionarios (tooltips + modal) ---
const LANG_LABEL: Record<string, string> = {
  ES: 'Español',
  EN: 'Inglés',
  PT: 'Portugués',
  JP: 'Japonés',
  JA: 'Japonés',
};

const COND_LABEL: Record<string, string> = {
  NM: 'Near Mint (casi sin uso)',
  LP: 'Lightly Played (uso leve)',
  MP: 'Moderately Played (uso moderado)',
  HP: 'Heavily Played (uso alto)',
  DMG: 'Damaged (dañada)',
  DM: 'Damaged (dañada)',
};

function formatClp(value: number) {
  return `$${Number(value || 0).toLocaleString('es-CL')}`;
}

function clampQty(v: number, max: number) {
  const n = Number.isFinite(v) ? v : 1;
  return Math.max(1, Math.min(max, n));
}

// ✅ badges (clases)
function langBadgeClass(code: string) {
  const c = (code || '').trim().toUpperCase();
  if (c === 'EN') return styles.badgeEN;
  if (c === 'ES') return styles.badgeES;
  if (c === 'PT') return styles.badgePT;
  if (c === 'JP' || c === 'JA') return styles.badgeJP;
  return styles.badgeOther;
}

function condBadgeClass(code: string) {
  const c = (code || '').trim().toUpperCase();
  if (c === 'NM') return styles.badgeNM;
  if (c === 'LP') return styles.badgeLP;
  if (c === 'MP') return styles.badgeMP;
  if (c === 'HP') return styles.badgeHP;
  if (c === 'DMG' || c === 'DM') return styles.badgeDMG;
  return styles.badgeOther;
}

function langTitle(code: string) {
  const c = (code || '').trim().toUpperCase();
  return `${c} — ${LANG_LABEL[c] ?? 'Idioma'}`;
}

function condTitle(code: string) {
  const c = (code || '').trim().toUpperCase();
  return `${c} — ${COND_LABEL[c] ?? 'Estado'}`;
}

export default function SingleDetailClient({ apiCardId }: { apiCardId?: string }) {
  const router = useRouter();
  const params = useParams<{ apiCardId?: string }>();

  const cleanId = useMemo(() => {
    const fromParams = (params?.apiCardId ?? '').toString().trim();
    if (fromParams) return fromParams;
    return (apiCardId ?? '').toString().trim();
  }, [params?.apiCardId, apiCardId]);

  const [isLoading, setIsLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<ApiOk['data'] | null>(null);

  const [qtyById, setQtyById] = useState<Record<number, number>>({});
  const [addingId, setAddingId] = useState<number | null>(null);

  const [isLegendOpen, setIsLegendOpen] = useState(false);

  useEffect(() => {
    if (!cleanId) {
      setErr('apiCardId requerido');
      setData(null);
      return;
    }

    const run = async () => {
      setIsLoading(true);
      setErr(null);

      try {
        const res = await fetch(`/api/singles/${encodeURIComponent(cleanId)}`, { cache: 'no-store' });
        const json = (await res.json()) as ApiResponse;

        if (!res.ok || !json.ok) {
          throw new Error((json as ApiErr).error || 'No se pudo cargar el detalle');
        }

        // ✅ NO filtramos aquí: evita “me quedé sin stock” por storeId hardcodeado
        setData(json.data);

        const init: Record<number, number> = {};
        json.data.listings.forEach((l) => (init[l.stockItemId] = 1));
        setQtyById(init);
      } catch (e: unknown) {
        setData(null);
        setErr(e instanceof Error ? e.message : 'Error cargando detalle');
      } finally {
        setIsLoading(false);
      }
    };

    void run();
  }, [cleanId]);

  const onAddToCart = async (stockItemId: number) => {
    if (!data) return;
    const row = data.listings.find((x) => x.stockItemId === stockItemId);
    if (!row) return;

    const wanted = clampQty(qtyById[stockItemId] ?? 1, row.qty);

    setAddingId(stockItemId);
    setErr(null);

    try {
      const res = await fetch('/api/cart/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ stockItemId, quantity: wanted }),
      });

      const json = (await res.json().catch(() => null)) as any;

      if (!res.ok) {
        const msg = json?.error || json?.message || `No se pudo agregar al carrito (${res.status})`;
        throw new Error(msg);
      }

      router.push('/cart');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'No se pudo agregar al carrito');
    } finally {
      setAddingId(null);
    }
  };

  useEffect(() => {
    if (!isLegendOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsLegendOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLegendOpen]);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link className={styles.brand} href="/singles">
            <span className={styles.brandLogo} aria-hidden="true" />
            <span className={styles.brandText}>SinglePlanet</span>
          </Link>

          <div className={styles.topbarRight}>
            <div className={styles.badge} title="apiCardId">
              {cleanId || '—'}
            </div>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.backRow}>
          <button type="button" className={styles.backBtn} onClick={() => router.push('/singles')}>
            ← Volver al catálogo
          </button>
        </div>

        {err ? <div className={styles.noticeError}>{err}</div> : null}

        {isLoading ? (
          <div className={styles.skeletonCard}>Cargando…</div>
        ) : !data ? (
          <div className={styles.noticeMuted}>Sin datos.</div>
        ) : (
          <section className={styles.detailGrid}>
            <div className={styles.cardPanel}>
              <div className={styles.cardMedia}>
                {data.card.largeImageUrl ? (
                  <img className={styles.cardImg} src={data.card.largeImageUrl} alt={data.card.name} />
                ) : data.card.smallImageUrl ? (
                  <img className={styles.cardImg} src={data.card.smallImageUrl} alt={data.card.name} />
                ) : (
                  <div className={styles.cardImgPlaceholder} />
                )}
              </div>
            </div>

            <div className={styles.infoPanel}>
              <div className={styles.headerRow}>
                <h1 className={styles.title}>{data.card.name}</h1>

                <div className={styles.priceTop}>
                  <span className={styles.pricePrefix}>Desde</span>
                  <span className={styles.priceValue}>{formatClp(data.summary.globalMinPriceCents)}</span>
                </div>
              </div>

              <div className={styles.metaRow}>
                {data.card.setName ? <span className={styles.metaPill}>Set: {data.card.setName}</span> : null}
                {data.card.rarity ? <span className={styles.metaPill}>Rarity: {data.card.rarity}</span> : null}
                {data.card.supertype ? <span className={styles.metaPill}>Type: {data.card.supertype}</span> : null}
              </div>

              <div className={styles.smallMeta}>
                {data.summary.listingsCount.toLocaleString('es-CL')} publicación(es) ·{' '}
                {data.summary.languages.length} idioma(s) · {data.summary.conditions.length} condición(es) · Stock total{' '}
                {data.summary.totalStock.toLocaleString('es-CL')}
              </div>

              <div className={styles.trustRow}>
                <span className={styles.trustItem}>✓ Cartas originales</span>
                <span className={styles.trustItem}>✓ Estado verificado</span>
                <span className={styles.trustItem}>✓ Compra protegida</span>

                <button
                  type="button"
                  className={styles.legendLink}
                  onClick={() => setIsLegendOpen(true)}
                  aria-haspopup="dialog"
                  aria-expanded={isLegendOpen}
                >
                  ¿Qué significan los códigos?
                </button>
              </div>

              {isLegendOpen ? (
                <div
                  className={styles.modalOverlay}
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget) setIsLegendOpen(false);
                  }}
                  role="presentation"
                >
                  <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Leyenda de códigos">
                    <div className={styles.modalHeader}>
                      <div className={styles.modalTitle}>Códigos</div>
                      <button type="button" className={styles.modalClose} onClick={() => setIsLegendOpen(false)}>
                        ✕
                      </button>
                    </div>

                    <div className={styles.modalBody}>
                      <div className={styles.modalGrid}>
                        <div className={styles.modalCol}>
                          <div className={styles.modalSectionTitle}>Idiomas</div>

                          {(['ES', 'EN', 'PT', 'JP'] as const).map((c) => (
                            <div key={c} className={styles.legendRow}>
                              <span className={`${styles.badgePill} ${langBadgeClass(c)}`}>{c}</span>
                              <span className={styles.legendText}>{LANG_LABEL[c] ?? c}</span>
                            </div>
                          ))}
                        </div>

                        <div className={styles.modalCol}>
                          <div className={styles.modalSectionTitle}>Estado</div>

                          {(['NM', 'LP', 'MP', 'HP', 'DMG'] as const).map((c) => (
                            <div key={c} className={styles.legendRow}>
                              <span className={`${styles.badgePill} ${condBadgeClass(c)}`}>{c}</span>
                              <span className={styles.legendText}>{COND_LABEL[c] ?? c}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className={styles.modalFooter}>
                      <button type="button" className={styles.modalOk} onClick={() => setIsLegendOpen(false)}>
                        Listo
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className={styles.tableWrap}>
                {data.listings.map((l) => {
                  const max = Math.max(1, l.qty || 1);
                  const selected = clampQty(qtyById[l.stockItemId] ?? 1, max);
                  const isAdding = addingId === l.stockItemId;

                  const lang = (l.languageCode || '').trim().toUpperCase();
                  const cond = (l.conditionCode || '').trim().toUpperCase();

                  return (
                    <div key={l.stockItemId} className={styles.offerCard} title={l.notes ?? undefined}>
                      <div className={styles.offerLeft}>
                        <div className={styles.badgeRow}>
                          <span className={`${styles.badgePill} ${langBadgeClass(lang)}`} title={langTitle(lang)}>
                            {lang}
                          </span>
                          <span className={`${styles.badgePill} ${condBadgeClass(cond)}`} title={condTitle(cond)}>
                            {cond}
                          </span>
                        </div>

                        {l.notes ? <div className={styles.offerNote}>{l.notes}</div> : null}
                      </div>

                      <div className={styles.offerMid}>
                        <div className={styles.offerPrice}>{formatClp(l.priceCents)}</div>
                        <div className={styles.offerStock}>Stock: {l.qty}</div>
                      </div>

                      <div className={styles.offerRight}>
                        <select
                          className={styles.qtySelect}
                          value={selected}
                          onChange={(e) =>
                            setQtyById((prev) => ({
                              ...prev,
                              [l.stockItemId]: clampQty(Number(e.target.value || 1), max),
                            }))
                          }
                          disabled={l.qty <= 0 || isAdding}
                          aria-label="Cantidad"
                        >
                          {Array.from({ length: Math.min(max, 10) }).map((_, i) => {
                            const n = i + 1;
                            return (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            );
                          })}
                        </select>

                        <button
                          type="button"
                          onClick={() => void onAddToCart(l.stockItemId)}
                          disabled={l.qty <= 0 || isAdding}
                          className={styles.primaryBtn}
                        >
                          {isAdding ? 'Agregando…' : 'Agregar'}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {!data.listings.length ? (
                  <div className={styles.noticeMuted} style={{ marginTop: 10 }}>
                    No hay stock disponible para esta carta.
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}