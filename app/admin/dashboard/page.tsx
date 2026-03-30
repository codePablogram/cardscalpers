// app/admin/dashboard/page.tsx
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { getDbPool } from '../../api/_db';
import type { RowDataPacket } from 'mysql2/promise';

/** mysql2 devuelve RowDataPacket[]; tipamos encima con unknown para parsear seguro */
type SummaryRowRaw = RowDataPacket & {
  totalSales: unknown;
  totalUnits: unknown;
  totalAmount: unknown; // CLP
};

type TopCardRowRaw = RowDataPacket & {
  name: unknown;
  setName: unknown;
  unitsSold: unknown;
  totalAmount: unknown;
};

type LastSaleRowRaw = RowDataPacket & {
  id: unknown;
  createdAt: unknown;
  totalUnits: unknown;
  totalAmount: unknown;
};

type DaySalesRowRaw = RowDataPacket & {
  day: unknown; // 'YYYY-MM-DD' (o Date según driver)
  totalSales: unknown;
  totalAmount: unknown;
};

function toNumber(v: unknown) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toString(v: unknown) {
  return typeof v === 'string' ? v : String(v ?? '');
}

function clp(n: number) {
  return `$${Math.round(n).toLocaleString('es-CL')}`;
}

function safePct(today: number, yesterday: number) {
  if (yesterday <= 0) {
    if (today <= 0) return { label: '0%', tone: 'neutral' as const };
    return { label: 'Nuevo', tone: 'good' as const }; // evita Infinity
  }
  const pct = ((today - yesterday) / yesterday) * 100;
  const rounded = Math.round(pct);
  const sign = rounded > 0 ? '+' : '';
  return {
    label: `${sign}${rounded}%`,
    tone: rounded >= 0 ? ('good' as const) : ('bad' as const),
  };
}

// YYYY-MM-DD en HORA LOCAL (evita bug de toISOString/UTC)
function toLocalKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

// Normaliza lo que venga de MySQL (Date | string | Buffer) a 'YYYY-MM-DD'
function normalizeDayKey(v: unknown) {
  if (v instanceof Date) {
    const d = new Date(v);
    d.setHours(12, 0, 0, 0);
    return toLocalKey(d);
  }
  const s = toString(v);
  // si viene como '2026-01-16T00:00:00.000Z' o '2026-01-16 00:00:00'
  return s.length >= 10 ? s.slice(0, 10) : s;
}

export default async function AdminDashboardPage() {
  const storeId = 1; // Single Planet
  const pool = getDbPool();
  const conn = await pool.getConnection();

  try {
    // -------- 1) Resumen global ----------
    const [globalRaw] = await conn.query<SummaryRowRaw[]>(
      `
      SELECT
        COUNT(DISTINCT s.id)                  AS totalSales,
        COALESCE(SUM(si.quantity), 0)         AS totalUnits,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
      `,
      [storeId],
    );

    const global = {
      totalSales: toNumber(globalRaw?.[0]?.totalSales),
      totalUnits: toNumber(globalRaw?.[0]?.totalUnits),
      totalAmount: toNumber(globalRaw?.[0]?.totalAmount),
    };

    // -------- 2) Hoy ----------
    const [todayRaw] = await conn.query<SummaryRowRaw[]>(
      `
      SELECT
        COUNT(DISTINCT s.id)                  AS totalSales,
        COALESCE(SUM(si.quantity), 0)         AS totalUnits,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
        AND DATE(s.created_at) = CURDATE()
      `,
      [storeId],
    );

    const today = {
      totalSales: toNumber(todayRaw?.[0]?.totalSales),
      totalUnits: toNumber(todayRaw?.[0]?.totalUnits),
      totalAmount: toNumber(todayRaw?.[0]?.totalAmount),
    };

    // -------- 3) Ayer ----------
    const [yesterdayRaw] = await conn.query<SummaryRowRaw[]>(
      `
      SELECT
        COUNT(DISTINCT s.id)                  AS totalSales,
        COALESCE(SUM(si.quantity), 0)         AS totalUnits,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
        AND DATE(s.created_at) = (CURDATE() - INTERVAL 1 DAY)
      `,
      [storeId],
    );

    const yesterday = {
      totalSales: toNumber(yesterdayRaw?.[0]?.totalSales),
      totalUnits: toNumber(yesterdayRaw?.[0]?.totalUnits),
      totalAmount: toNumber(yesterdayRaw?.[0]?.totalAmount),
    };

    const amountDelta = safePct(today.totalAmount, yesterday.totalAmount);
    const salesDelta = safePct(today.totalSales, yesterday.totalSales);

    // -------- 4) Mes actual ----------
    const [monthRaw] = await conn.query<SummaryRowRaw[]>(
      `
      SELECT
        COUNT(DISTINCT s.id)                  AS totalSales,
        COALESCE(SUM(si.quantity), 0)         AS totalUnits,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
        AND YEAR(s.created_at) = YEAR(CURDATE())
        AND MONTH(s.created_at) = MONTH(CURDATE())
      `,
      [storeId],
    );

    const month = {
      totalSales: toNumber(monthRaw?.[0]?.totalSales),
      totalUnits: toNumber(monthRaw?.[0]?.totalUnits),
      totalAmount: toNumber(monthRaw?.[0]?.totalAmount),
    };

    // -------- 5) Top cartas ----------
    // OJO: en stock_items la FK es card_id (no tcg_card_id)
    const [topCardsRaw] = await conn.query<TopCardRowRaw[]>(
      `
      SELECT
        c.name                                AS name,
        ts.name                               AS setName,
        COALESCE(SUM(si.quantity), 0)         AS unitsSold,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sale_items si
      JOIN sales s         ON s.id = si.sale_id
      JOIN stock_items st  ON st.id = si.stock_item_id
      JOIN tcg_cards c     ON c.id = st.card_id
      JOIN tcg_sets ts     ON ts.id = c.set_id
      WHERE s.store_id = ?
      GROUP BY c.id, c.name, ts.name
      ORDER BY unitsSold DESC
      LIMIT 8
      `,
      [storeId],
    );

    const topCards = topCardsRaw.map((r) => ({
      name: toString(r.name),
      setName: toString(r.setName),
      unitsSold: toNumber(r.unitsSold),
      totalAmount: toNumber(r.totalAmount),
    }));

    const maxUnitsSold = Math.max(1, ...topCards.map((r) => r.unitsSold));

    // -------- 6) Últimas ventas ----------
    const [lastSalesRaw] = await conn.query<LastSaleRowRaw[]>(
      `
      SELECT
        s.id                                  AS id,
        s.created_at                          AS createdAt,
        COALESCE(SUM(si.quantity), 0)         AS totalUnits,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
      GROUP BY s.id, s.created_at
      ORDER BY s.created_at DESC
      LIMIT 8
      `,
      [storeId],
    );

    const lastSales = lastSalesRaw.map((r) => ({
      id: toNumber(r.id),
      createdAt: r.createdAt ? new Date(String(r.createdAt)) : new Date(),
      totalUnits: toNumber(r.totalUnits),
      totalAmount: toNumber(r.totalAmount),
    }));

    // -------- 7) Ventas últimos 14 días ----------
    const [dailyRaw] = await conn.query<DaySalesRowRaw[]>(
      `
      SELECT
        DATE(s.created_at)                    AS day,
        COUNT(DISTINCT s.id)                  AS totalSales,
        COALESCE(SUM(si.subtotal_cents), 0)   AS totalAmount
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      WHERE s.store_id = ?
        AND s.created_at >= (CURDATE() - INTERVAL 13 DAY)
      GROUP BY DATE(s.created_at)
      ORDER BY day ASC
      `,
      [storeId],
    );

    const dailyMap = new Map<string, { day: string; totalSales: number; totalAmount: number }>();

    for (const r of dailyRaw) {
      const day = normalizeDayKey(r.day); // ✅ clave compatible con JS local
      dailyMap.set(day, {
        day,
        totalSales: toNumber(r.totalSales),
        totalAmount: toNumber(r.totalAmount),
      });
    }

    const dailySeries: { day: string; totalSales: number; totalAmount: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setHours(12, 0, 0, 0); // evita saltos timezone/DST
      d.setDate(d.getDate() - i);
      const key = toLocalKey(d); // ✅ NO usar toISOString()
      dailySeries.push(dailyMap.get(key) ?? { day: key, totalSales: 0, totalAmount: 0 });
    }

    const maxDayAmount = Math.max(1, ...dailySeries.map((x) => x.totalAmount));
    const minDayAmount = Math.min(...dailySeries.map((x) => x.totalAmount));

    const todayLabel = format(new Date(), "d 'de' MMMM yyyy", { locale: es });
    const monthLabel = format(new Date(), 'MMMM yyyy', { locale: es });

    const historicalAvgTicket = global.totalSales > 0 ? Math.round(global.totalAmount / global.totalSales) : 0;

    const bannerTone =
      amountDelta.tone === 'good' || salesDelta.tone === 'good'
        ? 'admin-dashboard-banner--good'
        : amountDelta.tone === 'bad' || salesDelta.tone === 'bad'
          ? 'admin-dashboard-banner--bad'
          : 'admin-dashboard-banner--neutral';

    // ✅ FIX BARRAS: usar PX (no %) para que SIEMPRE se vea
    const CHART_H = 220; // debe coincidir con .admin-bars height
    const CHART_PAD = 18; // margen “visual” para que no llegue a tope

    return (
      <div className="container-fluid py-4">
        {/* Header + banner */}
        <div className="d-flex align-items-start justify-content-between gap-3 flex-wrap mb-4">
          <div>
            <div className="admin-catalog-chip">
              <span className="me-1">📊</span> Dashboard de tu tienda
            </div>
            <h1 className="h3 mb-1 text-light" style={{ letterSpacing: '-0.02em' }}>
              Single Planet · Ventas & KPIs
            </h1>
            <p className="text-secondary mb-0 admin-catalog-header-text">
              Resumen real de ventas (boleta + detalle), tendencias y rendimiento por día.
            </p>
          </div>

          <div className={`admin-dashboard-banner ${bannerTone}`}>
            <div className="admin-dashboard-banner-icon">📈</div>
            <div>
              <div className="admin-dashboard-banner-title">Hoy vs Ayer</div>
              <div className="admin-dashboard-banner-sub">
                <span className="me-2">
                  <strong>{amountDelta.label}</strong> en monto
                </span>
                ·
                <span className="ms-2">
                  <strong>{salesDelta.label}</strong> en ventas
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* KPIs */}
        <div className="row g-3 mb-4">
          <div className="col-md-3">
            <div className="admin-kpi-card admin-kpi-card--hot">
              <div className="admin-kpi-top">
                <div>
                  <div className="admin-kpi-label">Ventas de hoy</div>
                  <div className="admin-kpi-sub">{todayLabel}</div>
                </div>
                <div className="admin-kpi-icon">🔥</div>
              </div>
              <div className="admin-kpi-value">{clp(today.totalAmount)}</div>
              <div className="admin-kpi-footer">
                {today.totalSales} ventas · {today.totalUnits} cartas
              </div>
            </div>
          </div>

          <div className="col-md-3">
            <div className="admin-kpi-card admin-kpi-card--month">
              <div className="admin-kpi-top">
                <div>
                  <div className="admin-kpi-label">Mes en curso</div>
                  <div className="admin-kpi-sub">{monthLabel}</div>
                </div>
                <div className="admin-kpi-icon">🗓️</div>
              </div>
              <div className="admin-kpi-value">{clp(month.totalAmount)}</div>
              <div className="admin-kpi-footer">
                {month.totalSales} ventas · {month.totalUnits} cartas
              </div>
            </div>
          </div>

          <div className="col-md-3">
            <div className="admin-kpi-card admin-kpi-card--history">
              <div className="admin-kpi-top">
                <div>
                  <div className="admin-kpi-label">Histórico</div>
                  <div className="admin-kpi-sub">Desde primera venta</div>
                </div>
                <div className="admin-kpi-icon">🏆</div>
              </div>
              <div className="admin-kpi-value">{clp(global.totalAmount)}</div>
              <div className="admin-kpi-footer">
                {global.totalSales} ventas · {global.totalUnits} cartas
              </div>
            </div>
          </div>

          <div className="col-md-3">
            <div className="admin-kpi-card admin-kpi-card--ticket">
              <div className="admin-kpi-top">
                <div>
                  <div className="admin-kpi-label">Ticket promedio</div>
                  <div className="admin-kpi-sub">Promedio histórico</div>
                </div>
                <div className="admin-kpi-icon">💳</div>
              </div>
              <div className="admin-kpi-value">{clp(historicalAvgTicket)}</div>
              <div className="admin-kpi-footer">Basado en todas las ventas registradas</div>
            </div>
          </div>
        </div>

        {/* Row: Chart + KPI list */}
        <div className="row g-3 mb-4">
          <div className="col-lg-8">
            <div className="admin-panel">
              <div className="admin-panel-header">
                <div className="admin-panel-title">📊 Ventas últimos 14 días</div>
                <div className="admin-panel-sub">Monto por día</div>
              </div>

              <div className="admin-panel-body">
                <div className="admin-bars">
                  {dailySeries.map((d) => {
                    const barPx =
                      d.totalAmount > 0
                        ? Math.max(6, Math.round((d.totalAmount / maxDayAmount) * (CHART_H - CHART_PAD)))
                        : 3;

                    const dayLabel = d.day.slice(8, 10);
                    const title = `${d.day} · ${clp(d.totalAmount)} · ${d.totalSales} ventas`;

                    return (
                      <div key={d.day} className="admin-bars-col">
                        <div
                          className={d.totalAmount > 0 ? 'admin-bars-bar admin-bars-bar--on' : 'admin-bars-bar'}
                          style={{ height: `${barPx}px` }}
                          title={title}
                        />
                        <div className="admin-bars-label">{dayLabel}</div>
                      </div>
                    );
                  })}
                </div>

                <div className="admin-bars-minmax">
                  <div>Min: {clp(minDayAmount)}</div>
                  <div>Max: {clp(maxDayAmount)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-lg-4">
            <div className="admin-panel">
              <div className="admin-panel-header">
                <div className="admin-panel-title">⚡ KPIs inteligentes</div>
                <div className="admin-panel-sub">Hoy vs Ayer (sin “Infinity”)</div>
              </div>

              <div className="admin-panel-body">
                <div className="admin-kpi-list">
                  <div className="admin-kpi-row">
                    <div>
                      <div className="admin-kpi-row-title">Hoy (monto)</div>
                      <div className="admin-kpi-row-sub">
                        Ayer: {clp(yesterday.totalAmount)} · {amountDelta.label}
                      </div>
                    </div>
                    <div className="admin-kpi-row-right">
                      <div className="admin-kpi-row-value">{clp(today.totalAmount)}</div>
                      <div
                        className={
                          amountDelta.tone === 'good'
                            ? 'admin-kpi-pill admin-kpi-pill--good'
                            : amountDelta.tone === 'bad'
                              ? 'admin-kpi-pill admin-kpi-pill--bad'
                              : 'admin-kpi-pill'
                        }
                      >
                        {amountDelta.tone === 'good' ? 'OK' : amountDelta.tone === 'bad' ? 'BAJA' : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="admin-kpi-row">
                    <div>
                      <div className="admin-kpi-row-title">Hoy (ventas)</div>
                      <div className="admin-kpi-row-sub">
                        Ayer: {yesterday.totalSales} · {salesDelta.label}
                      </div>
                    </div>
                    <div className="admin-kpi-row-right">
                      <div className="admin-kpi-row-value">{today.totalSales}</div>
                      <div
                        className={
                          salesDelta.tone === 'good'
                            ? 'admin-kpi-pill admin-kpi-pill--good'
                            : salesDelta.tone === 'bad'
                              ? 'admin-kpi-pill admin-kpi-pill--bad'
                              : 'admin-kpi-pill'
                        }
                      >
                        {salesDelta.tone === 'good' ? 'OK' : salesDelta.tone === 'bad' ? 'BAJA' : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="admin-kpi-row">
                    <div>
                      <div className="admin-kpi-row-title">Unidades hoy</div>
                      <div className="admin-kpi-row-sub">Cartas vendidas hoy</div>
                    </div>
                    <div className="admin-kpi-row-right">
                      <div className="admin-kpi-row-value">{today.totalUnits}</div>
                      <div className="admin-kpi-pill admin-kpi-pill--good">OK</div>
                    </div>
                  </div>

                  <div className="admin-kpi-row">
                    <div>
                      <div className="admin-kpi-row-title">Promedio por venta</div>
                      <div className="admin-kpi-row-sub">Ticket promedio histórico</div>
                    </div>
                    <div className="admin-kpi-row-right">
                      <div className="admin-kpi-row-value">{clp(historicalAvgTicket)}</div>
                      <div className="admin-kpi-pill admin-kpi-pill--good">OK</div>
                    </div>
                  </div>

                  <div className="admin-tip">
                    Tip: si quieres “boleta real” (folio/número), hay que agregar un campo en <code>sales</code> (ej:{' '}
                    <code>receipt_number</code>) y guardarlo al crear la venta.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Row: Top + Last sales */}
        <div className="row g-3">
          <div className="col-lg-7">
            <div className="admin-panel">
              <div className="admin-panel-header">
                <div className="admin-panel-title">🏅 Top cartas más vendidas</div>
                <div className="admin-panel-sub">Ranking por unidades vendidas</div>
              </div>

              <div className="admin-panel-body p-0">
                {topCards.length === 0 ? (
                  <p className="text-secondary p-3 mb-0" style={{ fontSize: '0.9rem' }}>
                    Aún no hay ventas suficientes para mostrar un ranking.
                  </p>
                ) : (
                  <div className="table-responsive admin-catalog-table-wrapper mb-0">
                    <table className="table table-dark table-sm align-middle admin-catalog-table mb-0">
                      <thead>
                        <tr>
                          <th style={{ width: '44px' }}>#</th>
                          <th>Carta</th>
                          <th>Set</th>
                          <th className="text-end" style={{ width: '110px' }}>
                            Unidades
                          </th>
                          <th className="text-end" style={{ width: '130px' }}>
                            Monto
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {topCards.map((row, index) => {
                          const pct = Math.round((row.unitsSold / maxUnitsSold) * 100);
                          return (
                            <tr key={`${row.name}-${row.setName}`}>
                              <td>{index + 1}</td>
                              <td>
                                <div className="d-flex flex-column">
                                  <span>{row.name}</span>
                                  <div className="admin-dashboard-bar-wrapper mt-1">
                                    <div className="admin-dashboard-bar-fill" style={{ width: `${pct}%` }} />
                                  </div>
                                </div>
                              </td>
                              <td>{row.setName}</td>
                              <td className="text-end">{row.unitsSold}</td>
                              <td className="text-end">{clp(row.totalAmount)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="col-lg-5">
            <div className="admin-panel">
              <div className="admin-panel-header">
                <div className="admin-panel-title">🧾 Últimas ventas</div>
                <div className="admin-panel-sub">Las más recientes</div>
              </div>

              <div className="admin-panel-body p-0">
                {lastSales.length === 0 ? (
                  <p className="text-secondary p-3 mb-0" style={{ fontSize: '0.9rem' }}>
                    Aún no hay ventas registradas.
                  </p>
                ) : (
                  <div className="table-responsive admin-catalog-table-wrapper mb-0">
                    <table className="table table-dark table-sm align-middle admin-catalog-table mb-0">
                      <thead>
                        <tr>
                          <th style={{ width: '70px' }}>ID</th>
                          <th>Fecha</th>
                          <th className="text-end" style={{ width: '90px' }}>
                            Cartas
                          </th>
                          <th className="text-end" style={{ width: '130px' }}>
                            Total
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {lastSales.map((sale) => (
                          <tr key={sale.id}>
                            <td>#{sale.id}</td>
                            <td>{format(sale.createdAt, 'dd-MM-yyyy HH:mm', { locale: es })}</td>
                            <td className="text-end">{sale.totalUnits}</td>
                            <td className="text-end">{clp(sale.totalAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Inline CSS */}
        <style>{`
          .admin-dashboard-banner{
            display:flex; align-items:center; gap:12px;
            padding:14px 16px; border-radius:999px;
            border:1px solid rgba(255,255,255,0.10);
            background: rgba(17, 24, 39, 0.55);
            backdrop-filter: blur(10px);
            min-width: 320px;
          }
          .admin-dashboard-banner-icon{
            width:36px; height:36px; border-radius:12px;
            display:flex; align-items:center; justify-content:center;
            background: rgba(255,255,255,0.06);
          }
          .admin-dashboard-banner-title{ color:#e5e7eb; font-weight:700; font-size:.9rem; line-height:1.1; }
          .admin-dashboard-banner-sub{ color:#cbd5e1; font-size:.9rem; }
          .admin-dashboard-banner--good{ box-shadow: 0 0 0 1px rgba(34,197,94,0.20) inset, 0 20px 60px rgba(34,197,94,0.08); }
          .admin-dashboard-banner--bad{ box-shadow: 0 0 0 1px rgba(239,68,68,0.20) inset, 0 20px 60px rgba(239,68,68,0.08); }
          .admin-dashboard-banner--neutral{ box-shadow: 0 0 0 1px rgba(148,163,184,0.18) inset; }

          .admin-kpi-card{
            border-radius: 22px;
            padding: 18px 18px 16px;
            background: rgba(17, 24, 39, 0.55);
            border: 1px solid rgba(255,255,255,0.10);
            backdrop-filter: blur(10px);
            box-shadow: 0 22px 70px rgba(0,0,0,0.35);
            height: 100%;
          }
          .admin-kpi-card--hot{ box-shadow: 0 0 0 1px rgba(34,197,94,0.20) inset, 0 22px 70px rgba(34,197,94,0.06); }
          .admin-kpi-card--month{ box-shadow: 0 0 0 1px rgba(59,130,246,0.20) inset, 0 22px 70px rgba(59,130,246,0.06); }
          .admin-kpi-card--history{ box-shadow: 0 0 0 1px rgba(168,85,247,0.20) inset, 0 22px 70px rgba(168,85,247,0.06); }
          .admin-kpi-card--ticket{ box-shadow: 0 0 0 1px rgba(245,158,11,0.20) inset, 0 22px 70px rgba(245,158,11,0.06); }

          .admin-kpi-top{ display:flex; align-items:flex-start; justify-content:space-between; gap:10px; }
          .admin-kpi-label{ color:#e5e7eb; font-weight:700; font-size:1rem; }
          .admin-kpi-sub{ color:#9ca3af; font-size:.92rem; margin-top:2px; }
          .admin-kpi-icon{
            width:36px; height:36px; border-radius:14px;
            display:flex; align-items:center; justify-content:center;
            background: rgba(255,255,255,0.06);
            font-size: 1.05rem;
          }
          .admin-kpi-value{
            margin-top: 14px;
            color: #f8fafc;
            font-weight: 800;
            font-size: 2rem;
            letter-spacing: -0.03em;
          }
          .admin-kpi-footer{ margin-top: 6px; color:#cbd5e1; font-size:.95rem; }

          .admin-panel{
            border-radius: 22px;
            background: rgba(17, 24, 39, 0.55);
            border: 1px solid rgba(255,255,255,0.10);
            backdrop-filter: blur(10px);
            box-shadow: 0 22px 70px rgba(0,0,0,0.35);
            overflow: hidden;
            height: 100%;
          }
          .admin-panel-header{
            padding: 14px 16px;
            border-bottom: 1px solid rgba(148,163,184,0.18);
            display:flex;
            align-items:center;
            justify-content:space-between;
            gap:12px;
          }
          .admin-panel-title{ color:#e5e7eb; font-weight:800; font-size:1.05rem; }
          .admin-panel-sub{ color:#9ca3af; font-size:.95rem; }
          .admin-panel-body{ padding: 16px; }

          .admin-bars{
            display:flex;
            align-items:flex-end;
            gap:10px;
            height: 220px;
          }
          /* ✅ importante: darle “estructura” al column, pero ya no dependemos de % */
          .admin-bars-col{
            flex:1;
            min-width:0;
            display:flex;
            flex-direction:column;
            align-items:stretch;
            justify-content:flex-end;
          }
          .admin-bars-bar{
            width:100%;
            border-radius: 14px;
            background: rgba(148,163,184,0.12);
            border: 1px solid rgba(255,255,255,0.06);
          }
          .admin-bars-bar--on{
            background: linear-gradient(180deg, rgba(34,197,94,0.95), rgba(34,197,94,0.20));
            box-shadow: 0 18px 40px rgba(34,197,94,0.12);
          }
          .admin-bars-label{
            margin-top:10px;
            text-align:center;
            font-size:.9rem;
            color:#9ca3af;
          }
          .admin-bars-minmax{
            margin-top:12px;
            display:flex;
            justify-content:space-between;
            color:#9ca3af;
            font-size:.95rem;
          }

          .admin-kpi-list{ display:flex; flex-direction:column; gap:14px; }
          .admin-kpi-row{
            display:flex; align-items:center; justify-content:space-between; gap:12px;
            padding-bottom: 14px;
            border-bottom: 1px solid rgba(148,163,184,0.14);
          }
          .admin-kpi-row:last-child{ border-bottom:none; padding-bottom:0; }
          .admin-kpi-row-title{ color:#e5e7eb; font-weight:800; }
          .admin-kpi-row-sub{ color:#9ca3af; margin-top:2px; }
          .admin-kpi-row-right{ text-align:right; }
          .admin-kpi-row-value{ color:#f8fafc; font-weight:900; font-size:1.35rem; letter-spacing:-0.02em; }
          .admin-kpi-pill{
            margin-top:6px;
            display:inline-flex;
            align-items:center;
            justify-content:center;
            border-radius:999px;
            padding: 4px 10px;
            font-size:.8rem;
            color:#cbd5e1;
            border:1px solid rgba(255,255,255,0.10);
            background: rgba(255,255,255,0.04);
          }
          .admin-kpi-pill--good{
            color:#bbf7d0;
            border-color: rgba(34,197,94,0.28);
            background: rgba(34,197,94,0.10);
          }
          .admin-kpi-pill--bad{
            color:#fecaca;
            border-color: rgba(239,68,68,0.28);
            background: rgba(239,68,68,0.10);
          }
          .admin-tip{
            margin-top: 8px;
            padding: 12px 12px;
            border-radius: 16px;
            border: 1px solid rgba(255,255,255,0.10);
            background: rgba(255,255,255,0.04);
            color: #cbd5e1;
            font-size: .92rem;
          }
          .admin-tip code{
            color:#e5e7eb;
            font-weight:700;
          }
        `}</style>
      </div>
    );
  } finally {
    conn.release();
  }
}