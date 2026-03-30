'use client';

import { useEffect, useMemo, useState, ChangeEvent } from 'react';

// Tipos que vienen del API /api/admin/catalog
type CatalogStockRow = {
  stockItemId: number;
  languageCode: string;
  conditionCode: string;
  quantity: number;
  price: number;
  sold: number;
  isFeatured: boolean;
};

type CatalogCardRow = {
  apiCardId: string;
  name: string;
  rarity?: string | null;
  smallImage: string | null;
  setName: string;
  setSeries?: string | null;
  stock: CatalogStockRow[];
};

type FlatRow = {
  stockItemId: number;
  apiCardId: string;
  name: string;
  smallImage: string | null;
  setName: string;
  languageCode: string;
  conditionCode: string;
  quantity: number;
  price: number;
  sold: number;
  isFeatured: boolean;
};

type SortKey = 'name' | 'priceAsc' | 'priceDesc' | 'soldDesc';

type ManualSaleItem = {
  stockItemId: number;
  name: string;
  smallImage: string | null;
  setName: string;
  languageCode: string;
  conditionCode: string;
  availableQuantity: number;
  unitPrice: number;
  quantity: number;
};

export default function AdminCatalogPage() {
  const [rows, setRows] = useState<FlatRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingFeaturedId, setTogglingFeaturedId] = useState<number | null>(null);

  const [totalCards, setTotalCards] = useState(0);
  const [totalUnits, setTotalUnits] = useState(0);

  // Filtros
  const [filterText, setFilterText] = useState('');
  const [filterLang, setFilterLang] = useState<'all' | 'es' | 'en' | 'pt' | 'jp'>('all');
  const [filterCond, setFilterCond] = useState<'all' | 'NM' | 'LP' | 'MP' | 'HP' | 'D'>('all');
  const [minPrice, setMinPrice] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('name');

  // Edición
  const [editingRow, setEditingRow] = useState<FlatRow | null>(null);
  const [editQuantity, setEditQuantity] = useState<string>('');
  const [editPrice, setEditPrice] = useState<string>('');
  const [editLanguage, setEditLanguage] = useState<'es' | 'en' | 'pt' | 'jp'>('es');
  const [editCondition, setEditCondition] = useState<'NM' | 'LP' | 'MP' | 'HP' | 'D'>('NM');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Venta manual
  const [manualItems, setManualItems] = useState<ManualSaleItem[]>([]);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const [saleError, setSaleError] = useState<string | null>(null);
  const [saleSuccess, setSaleSuccess] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Descuento venta manual
  const [discountMode, setDiscountMode] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState<string>('0');
  const [discountReason, setDiscountReason] = useState<string>('');

  // -----------------------------
  // Cargar catálogo al entrar
  // -----------------------------
  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      setErrorMsg(null);

      try {
        const res = await fetch('/api/admin/catalog');
        if (!res.ok) {
          throw new Error('Error al consultar /api/admin/catalog');
        }

        const json = (await res.json()) as {
          ok: boolean;
          totalCards: number;
          totalUnits: number;
          data: CatalogCardRow[];
        };

        if (!json.ok || !Array.isArray(json.data)) {
          throw new Error('Respuesta inválida desde /api/admin/catalog');
        }

        setTotalCards(json.totalCards ?? json.data.length);
        setTotalUnits(json.totalUnits ?? 0);

        const flat: FlatRow[] = [];
        for (const card of json.data) {
          for (const s of card.stock) {
            flat.push({
              stockItemId: s.stockItemId,
              apiCardId: card.apiCardId,
              name: card.name,
              smallImage: card.smallImage,
              setName: card.setName,
              languageCode: s.languageCode,
              conditionCode: s.conditionCode,
              quantity: s.quantity,
              price: s.price,
              sold: Number(s.sold ?? 0), // fuerza a número
              isFeatured: Boolean((s as any).isFeatured ?? (s as any).is_featured ?? 0),
            });
          }
        }

        setRows(flat);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error cargando el catálogo de tu tienda.';
        setErrorMsg(msg);
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, []);

  // Helper: recalcular unidades
  const recomputeTotals = (newRows: FlatRow[]) => {
    const units = newRows.reduce((acc, r) => acc + r.quantity, 0);
    setTotalUnits(units);
  };

  // -----------------------------
  // Filtros + orden
  // -----------------------------
  const filteredRows = useMemo(() => {
    let result = [...rows];

    const text = filterText.trim().toLowerCase();
    if (text) {
      result = result.filter((r) => {
        const name = r.name.toLowerCase();
        const setName = r.setName.toLowerCase();
        return name.includes(text) || setName.includes(text);
      });
    }

    if (filterLang !== 'all') result = result.filter((r) => r.languageCode === filterLang);
    if (filterCond !== 'all') result = result.filter((r) => r.conditionCode === filterCond);

    const min = minPrice ? Number(minPrice) : null;
    const max = maxPrice ? Number(maxPrice) : null;

    if (min !== null && !Number.isNaN(min)) result = result.filter((r) => r.price >= min);
    if (max !== null && !Number.isNaN(max)) result = result.filter((r) => r.price <= max);

    result.sort((a, b) => {
      switch (sortKey) {
        case 'priceAsc':
          return a.price - b.price;
        case 'priceDesc':
          return b.price - a.price;
        case 'soldDesc':
          return b.sold - a.sold;
        case 'name':
        default:
          return a.name.localeCompare(b.name, 'es');
      }
    });

    return result;
  }, [rows, filterText, filterLang, filterCond, minPrice, maxPrice, sortKey]);

  const handleResetFilters = () => {
    setFilterText('');
    setFilterLang('all');
    setFilterCond('all');
    setMinPrice('');
    setMaxPrice('');
    setSortKey('name');
  };

  const handleChangeNumber =
    (setter: (value: string) => void) =>
    (e: ChangeEvent<HTMLInputElement>) => {
      setter(e.target.value);
    };

  const showingCount = filteredRows.length;

  // -----------------------------
  // Edición
  // -----------------------------
  const openEditModal = (row: FlatRow) => {
    setEditingRow(row);
    setEditQuantity(String(row.quantity));
    setEditPrice(String(row.price));
    setEditLanguage(row.languageCode as 'es' | 'en' | 'pt' | 'jp');
    setEditCondition(row.conditionCode as 'NM' | 'LP' | 'MP' | 'HP' | 'D');
    setEditError(null);
  };

  const closeEditModal = () => setEditingRow(null);

  // ✅ FIX: debe estar a nivel del componente (no dentro de handleSaveEdit)
  const handleToggleFeatured = async (row: FlatRow, next: boolean) => {
    setTogglingFeaturedId(row.stockItemId);

    // optimistic UI
    setRows((prev) =>
      prev.map((r) => (r.stockItemId === row.stockItemId ? { ...r, isFeatured: next } : r)),
    );

    try {
      // Backend debe aceptar `isFeatured` y persistir a `stock_items.is_featured`
      const res = await fetch(`/api/admin/stock/${row.stockItemId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quantity: row.quantity,
          price: row.price,
          languageCode: row.languageCode,
          conditionCode: row.conditionCode,
          isFeatured: next,
        }),
      });

      if (!res.ok) {
        let msg = 'Error al actualizar el destacado.';
        try {
          const json = (await res.json()) as { error?: string };
          if (json?.error) msg = json.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
    } catch (err) {
      // rollback
      setRows((prev) =>
        prev.map((r) => (r.stockItemId === row.stockItemId ? { ...r, isFeatured: !next } : r)),
      );
      const msg = err instanceof Error ? err.message : 'Error al actualizar el destacado.';
      setErrorMsg(msg);
    } finally {
      setTogglingFeaturedId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRow) return;

    const newQuantity = Number(editQuantity || '0');
    const newPrice = Number(editPrice || '0');

    if (!Number.isInteger(newQuantity) || newQuantity <= 0) {
      setEditError('La cantidad debe ser un entero mayor a 0.');
      return;
    }

    if (!Number.isInteger(newPrice) || newPrice <= 0) {
      setEditError('El precio debe ser un entero mayor a 0.');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);

    try {
      const body = {
        quantity: newQuantity,
        price: newPrice,
        languageCode: editLanguage,
        conditionCode: editCondition,
      };

      const res = await fetch(`/api/admin/stock/${editingRow.stockItemId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        let msg = 'Error al actualizar el stock.';
        try {
          const json = (await res.json()) as { error?: string };
          if (json?.error) msg = json.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const updated: FlatRow = {
        ...editingRow,
        quantity: newQuantity,
        price: newPrice,
        languageCode: editLanguage,
        conditionCode: editCondition,
      };

      const newRows = rows.map((r) => (r.stockItemId === editingRow.stockItemId ? updated : r));
      setRows(newRows);
      recomputeTotals(newRows);
      closeEditModal();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al actualizar el stock.';
      setEditError(msg);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // -----------------------------
  // Venta manual: carrito
  // -----------------------------
  const addToManualSale = (row: FlatRow) => {
    if (row.quantity <= 0) {
      setSaleSuccess(null);
      setSaleError('Esta carta no tiene stock disponible para venta.');
      setIsCartOpen(true);
      return;
    }

    setSaleError(null);
    setSaleSuccess(null);

    setManualItems((prev) => {
      const existing = prev.find((i) => i.stockItemId === row.stockItemId);
      if (existing) {
        const newQty = Math.min(existing.quantity + 1, row.quantity);
        return prev.map((i) => (i.stockItemId === row.stockItemId ? { ...i, quantity: newQty } : i));
      }

      return [
        ...prev,
        {
          stockItemId: row.stockItemId,
          name: row.name,
          smallImage: row.smallImage,
          setName: row.setName,
          languageCode: row.languageCode,
          conditionCode: row.conditionCode,
          availableQuantity: row.quantity,
          unitPrice: row.price,
          quantity: 1,
        },
      ];
    });

    setIsCartOpen(true);
  };

  const handleChangeManualQty = (stockItemId: number, value: string) => {
    const parsed = Number(value || '0');
    setManualItems((prev) =>
      prev.map((item) => {
        if (item.stockItemId !== stockItemId) return item;
        if (Number.isNaN(parsed) || parsed <= 0) return { ...item, quantity: 1 };
        const maxQty = item.availableQuantity;
        return { ...item, quantity: Math.min(parsed, maxQty) };
      }),
    );
  };

  const handleRemoveManualItem = (stockItemId: number) => {
    setManualItems((prev) => prev.filter((i) => i.stockItemId !== stockItemId));
  };

  // Totales + descuento
  const manualSubtotal = useMemo(
    () => manualItems.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0),
    [manualItems],
  );

  const parsedDiscountValue = useMemo(() => {
    const n = Number(discountValue || '0');
    return Number.isFinite(n) ? n : 0;
  }, [discountValue]);

  const manualDiscount = useMemo(() => {
    if (manualSubtotal <= 0) return 0;

    if (discountMode === 'percent') {
      const pct = Math.max(0, Math.min(100, Math.floor(parsedDiscountValue)));
      return Math.round((manualSubtotal * pct) / 100);
    }

    const amt = Math.max(0, Math.floor(parsedDiscountValue));
    return Math.min(amt, manualSubtotal);
  }, [discountMode, parsedDiscountValue, manualSubtotal]);

  const manualTotal = useMemo(() => Math.max(0, manualSubtotal - manualDiscount), [manualSubtotal, manualDiscount]);

  const handleSubmitManualSale = async () => {
    if (manualItems.length === 0) {
      setSaleError('No tienes cartas en el carrito de venta manual.');
      return;
    }

    setIsSubmittingSale(true);
    setSaleError(null);
    setSaleSuccess(null);

    try {
      const body = {
        storeSlug: 'single-planet',
        channel: 'store' as const,
        note: 'Venta manual desde catálogo admin',
        discount:
          manualDiscount > 0
            ? {
                type: discountMode,
                value:
                  discountMode === 'percent'
                    ? Math.max(0, Math.min(100, Math.floor(Number(discountValue || '0'))))
                    : Math.max(0, Math.floor(Number(discountValue || '0'))),
                reason: discountReason?.trim() || undefined,
              }
            : undefined,
        items: manualItems.map((i) => ({
          stockItemId: i.stockItemId,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
      };

      const res = await fetch('/api/admin/orders/manual-sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        let msg = 'Error al registrar la venta manual.';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson?.error) msg = errJson.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      // ✅ Actualizar la vista localmente sin recargar
      const itemsSold = [...manualItems];

      const newRows: FlatRow[] = rows.map((r) => {
        const soldItem = itemsSold.find((i) => i.stockItemId === r.stockItemId);
        if (!soldItem) return r;

        const newQuantity = Math.max(0, r.quantity - soldItem.quantity);
        const newSold = (r.sold || 0) + soldItem.quantity;

        return { ...r, quantity: newQuantity, sold: newSold };
      });

      setRows(newRows);
      recomputeTotals(newRows);

      setSaleSuccess('Venta manual registrada correctamente.');
      setManualItems([]);
      setIsCartOpen(false);

      // reset descuento
      setDiscountMode('percent');
      setDiscountValue('0');
      setDiscountReason('');

      console.log('Venta manual OK');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al registrar la venta manual.';
      setSaleError(msg);
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const cartBadgeCount = manualItems.length;

  // -----------------------------
  // Render
  // -----------------------------
  return (
    <div className="container-fluid">
      {/* HEADER */}
      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <div className="admin-catalog-chip">
            <span className="me-1">📦</span> Catálogo de tu tienda
          </div>
          <h1 className="h4 mb-1 text-light">Catálogo</h1>
          <p className="text-secondary mb-0 admin-catalog-header-text">
            Revisa y filtra todo tu stock registrado en Single Planet por carta, idioma y condición. Desde aquí también
            puedes generar ventas manuales en tienda.
          </p>
        </div>

        <div className="d-flex gap-3">
          <div className="admin-catalog-stat-card">
            <div className="admin-catalog-stat-label">Cartas distintas</div>
            <div className="admin-catalog-stat-value">{totalCards.toLocaleString('es-CL')}</div>
          </div>

          <div className="admin-catalog-stat-card admin-catalog-stat-card--green">
            <div className="admin-catalog-stat-label">Unidades totales</div>
            <div className="admin-catalog-stat-value">{totalUnits.toLocaleString('es-CL')}</div>
          </div>
        </div>
      </div>

      {/* FILTROS PRO */}
      <div className="card border-0 mb-4 shadow-sm admin-catalog-filters-card">
        <div className="card-body">
          {/* Buscador principal */}
          <div className="mb-3">
            <label className="form-label text-light mb-1" style={{ fontSize: '0.85rem' }}>
              Buscar carta o set
            </label>
            <div className="input-group input-group-lg">
              <span className="input-group-text admin-catalog-search-addon">🔍</span>
              <input
                type="text"
                className="form-control admin-catalog-search-input"
                placeholder="Ej: Charizard, Mega Kangaskhan, Temporal Forces..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>
          </div>

          {/* Fila de filtros avanzados */}
          <div className="row g-3 align-items-end">
            <div className="col-md-3">
              <label className="form-label text-light admin-catalog-filters-label">Idioma</label>
              <select
                className="form-select form-select-sm admin-catalog-filter-select"
                value={filterLang}
                onChange={(e) => setFilterLang(e.target.value as 'all' | 'es' | 'en' | 'pt' | 'jp')}
              >
                <option value="all">Todos</option>
                <option value="es">Español</option>
                <option value="en">Inglés</option>
                <option value="pt">Portugués</option>
                <option value="jp">Japonés</option>
              </select>
            </div>

            <div className="col-md-3">
              <label className="form-label text-light admin-catalog-filters-label">Condición</label>
              <select
                className="form-select form-select-sm admin-catalog-filter-select"
                value={filterCond}
                onChange={(e) => setFilterCond(e.target.value as 'all' | 'NM' | 'LP' | 'MP' | 'HP' | 'D')}
              >
                <option value="all">Todas</option>
                <option value="NM">Near Mint (NM)</option>
                <option value="LP">Lightly Played (LP)</option>
                <option value="MP">Moderately Played (MP)</option>
                <option value="HP">Heavily Played (HP)</option>
                <option value="D">Damaged (D)</option>
              </select>
            </div>

            <div className="col-md-3">
              <label className="form-label text-light admin-catalog-filters-label">Precio mínimo (CLP)</label>
              <input
                type="number"
                className="form-control form-control-sm admin-catalog-filter-input"
                value={minPrice}
                placeholder="0"
                min={0}
                onChange={handleChangeNumber(setMinPrice)}
              />
            </div>

            <div className="col-md-3">
              <label className="form-label text-light admin-catalog-filters-label">Precio máximo (CLP)</label>
              <input
                type="number"
                className="form-control form-control-sm admin-catalog-filter-input"
                value={maxPrice}
                placeholder="Sin tope"
                min={0}
                onChange={handleChangeNumber(setMaxPrice)}
              />
            </div>

            <div className="col-md-4 mt-3">
              <label className="form-label text-light admin-catalog-filters-label">Ordenar por</label>
              <select
                className="form-select form-select-sm admin-catalog-filter-select"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
              >
                <option value="name">Nombre (A-Z)</option>
                <option value="priceAsc">Precio (menor a mayor)</option>
                <option value="priceDesc">Precio (mayor a menor)</option>
                <option value="soldDesc">Más vendidos primero</option>
              </select>
            </div>

            <div className="col-md-4 mt-4 d-flex align-items-center">
              <div className="admin-catalog-results-pill">
                Mostrando{' '}
                <span style={{ color: '#22c55e', fontWeight: 600 }}>{showingCount.toLocaleString('es-CL')}</span>{' '}
                resultados
              </div>
            </div>

            <div className="col-md-4 mt-4 text-md-end">
              <button type="button" className="btn btn-sm btn-outline-light" onClick={handleResetFilters}>
                Limpiar filtros
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mensajes */}
      {errorMsg && (
        <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: '0.85rem' }}>
          {errorMsg}
        </div>
      )}

      {isLoading && (
        <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
          Cargando catálogo…
        </p>
      )}

      {/* TABLA */}
      <div className="mb-5">
        <h2 className="h5 text-light mb-3">Stock de tu tienda</h2>

        {filteredRows.length === 0 && !isLoading ? (
          <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
            No hay resultados para los filtros actuales.
          </p>
        ) : (
          <div className="table-responsive admin-catalog-table-wrapper">
            <table className="table table-dark table-sm align-middle admin-catalog-table">
              <thead>
                <tr>
                  <th className="admin-catalog-col-card">Carta</th>
                  <th>Nombre</th>
                  <th>Set</th>
                  <th>Idioma</th>
                  <th>Condición</th>
                  <th className="text-center">Dest.</th>
                  <th className="text-end">Cant.</th>
                  <th className="text-end">Vendidos</th>
                  <th className="text-end">Precio</th>
                  <th className="text-end admin-catalog-col-actions">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.stockItemId}>
                    <td>
                      {row.smallImage && <img src={row.smallImage} alt={row.name} className="admin-catalog-card-image" />}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{row.name}</td>
                    <td>{row.setName}</td>
                    <td>
                      <span className="badge rounded-pill admin-catalog-badge-lang">{row.languageCode.toUpperCase()}</span>
                    </td>
                    <td>
                      <span className="badge rounded-pill admin-catalog-badge-cond">{row.conditionCode}</span>
                    </td>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={!!row.isFeatured}
                        disabled={togglingFeaturedId === row.stockItemId}
                        onChange={(e) => void handleToggleFeatured(row, e.target.checked)}
                        title={row.isFeatured ? 'Quitar de destacados' : 'Marcar como destacado'}
                      />
                    </td>
                    <td className="text-end">{row.quantity}</td>
                    <td className="text-end">
                      {row.sold > 0 ? (
                        <span className="badge rounded-pill admin-catalog-badge-sold">
                          {Number(row.sold).toLocaleString('es-CL')}
                        </span>
                      ) : (
                        <span style={{ opacity: 0.5 }}>0</span>
                      )}
                    </td>
                    <td className="text-end">${row.price.toLocaleString('es-CL')}</td>
                    <td className="text-end">
                      <div className="d-flex justify-content-end gap-2">
                        <button type="button" className="btn btn-sm admin-catalog-edit-btn" onClick={() => openEditModal(row)}>
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-success admin-catalog-add-to-cart-btn"
                          style={{
                            fontSize: '0.8rem',
                            paddingInline: '0.65rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                          }}
                          onClick={() => addToManualSale(row)}
                          title={row.quantity > 0 ? 'Agregar al carrito de venta manual' : 'Sin stock disponible'}
                          disabled={row.quantity <= 0}
                        >
                          <span aria-hidden="true">🛒</span>
                          <span className="d-none d-md-inline">Venta</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* BOTÓN FLOTANTE Y PANEL DE VENTA MANUAL */}
      {manualItems.length > 0 && (
        <div className="admin-catalog-cart-wrapper">
          <button
            type="button"
            className="admin-catalog-cart-button"
            onClick={() => setIsCartOpen((open) => !open)}
            title="Ver carrito de venta manual"
          >
            🛒
            <span className="admin-catalog-cart-badge">{cartBadgeCount}</span>
          </button>

          {isCartOpen && (
            <div className="card shadow-lg admin-catalog-modal" style={{ maxWidth: '420px' }}>
              <div className="card-header d-flex justify-content-between align-items-center border-secondary">
                <div>
                  <div style={{ fontSize: '0.75rem', color: '#9ca3af', textTransform: 'uppercase' }}>Venta manual</div>
                  <div style={{ fontSize: '0.9rem', color: '#e5e7eb' }}>Carrito en tienda</div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light"
                  style={{ fontSize: '0.75rem' }}
                  onClick={() => {
                    setManualItems([]);
                    setSaleError(null);
                    setSaleSuccess(null);
                    setIsCartOpen(false);
                    setDiscountMode('percent');
                    setDiscountValue('0');
                    setDiscountReason('');
                  }}
                >
                  Vaciar
                </button>
              </div>

              <div className="card-body" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                {manualItems.map((item) => (
                  <div key={item.stockItemId} className="d-flex align-items-center mb-3" style={{ gap: '0.75rem' }}>
                    {item.smallImage && (
                      <img
                        src={item.smallImage}
                        alt={item.name}
                        style={{ width: '44px', height: '62px', objectFit: 'cover', borderRadius: '6px' }}
                      />
                    )}

                    <div className="flex-grow-1">
                      <div style={{ fontSize: '0.8rem', color: '#e5e7eb', fontWeight: 500 }}>{item.name}</div>
                      <div style={{ fontSize: '0.75rem', color: '#9ca3af' }}>
                        {item.setName} · {item.languageCode.toUpperCase()} · {item.conditionCode}
                      </div>

                      <div className="d-flex align-items-center mt-1" style={{ gap: '0.5rem' }}>
                        <input
                          type="number"
                          min={1}
                          max={item.availableQuantity}
                          value={item.quantity}
                          onChange={(e) => handleChangeManualQty(item.stockItemId, e.target.value)}
                          className="form-control form-control-sm admin-catalog-modal-input"
                          style={{ width: '70px', fontSize: '0.8rem' }}
                        />
                        <div style={{ fontSize: '0.8rem', color: '#9ca3af' }}>de {item.availableQuantity}</div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.8rem', color: '#e5e7eb', fontWeight: 500 }}>
                        ${(item.unitPrice * item.quantity).toLocaleString('es-CL')}
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger mt-1"
                        style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem' }}
                        onClick={() => handleRemoveManualItem(item.stockItemId)}
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="card-footer border-secondary">
                {saleError && <div className="alert alert-danger py-1 px-2 mb-2 admin-catalog-test-sale-alert">{saleError}</div>}
                {saleSuccess && (
                  <div className="alert alert-success py-1 px-2 mb-2 admin-catalog-test-sale-alert">{saleSuccess}</div>
                )}

                {/* Descuento */}
                <div className="mb-2">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div style={{ fontSize: '0.85rem', color: '#e5e7eb', fontWeight: 500 }}>Descuento</div>

                    <div className="d-flex align-items-center" style={{ gap: '0.5rem' }}>
                      <select
                        className="form-select form-select-sm admin-catalog-modal-select"
                        style={{ width: '110px', fontSize: '0.8rem' }}
                        value={discountMode}
                        onChange={(e) => setDiscountMode(e.target.value as 'percent' | 'amount')}
                      >
                        <option value="percent">%</option>
                        <option value="amount">$</option>
                      </select>

                      <input
                        type="number"
                        min={0}
                        className="form-control form-control-sm admin-catalog-modal-input"
                        style={{ width: '110px', fontSize: '0.8rem' }}
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder={discountMode === 'percent' ? '10' : '5000'}
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    className="form-control form-control-sm admin-catalog-modal-input"
                    style={{ fontSize: '0.8rem' }}
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    placeholder="Motivo (opcional): promo, cliente frecuente, etc."
                  />
                </div>

                {/* Resumen */}
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <div style={{ fontSize: '0.85rem', color: '#9ca3af' }}>Subtotal</div>
                  <div style={{ fontSize: '0.9rem', color: '#e5e7eb' }}>${manualSubtotal.toLocaleString('es-CL')}</div>
                </div>

                <div className="d-flex justify-content-between align-items-center mb-2">
                  <div style={{ fontSize: '0.85rem', color: '#9ca3af' }}>Descuento</div>
                  <div style={{ fontSize: '0.9rem', color: manualDiscount > 0 ? '#fca5a5' : '#e5e7eb' }}>
                    -${manualDiscount.toLocaleString('es-CL')}
                  </div>
                </div>

                <div className="d-flex justify-content-between align-items-center mb-2">
                  <div style={{ fontSize: '0.85rem', color: '#e5e7eb', fontWeight: 600 }}>Total venta</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#22c55e' }}>
                    ${manualTotal.toLocaleString('es-CL')}
                  </div>
                </div>

                <button type="button" className="btn btn-success w-100" disabled={isSubmittingSale} onClick={handleSubmitManualSale}>
                  {isSubmittingSale ? 'Registrando venta…' : 'Finalizar venta manual'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL EDICIÓN */}
      {editingRow && (
        <>
          <div className="modal-backdrop fade show" style={{ zIndex: 1040, background: 'rgba(15,23,42,0.75)' }}></div>

          <div className="modal fade show d-block" tabIndex={-1} style={{ zIndex: 1050 }}>
            <div className="modal-dialog modal-dialog-centered">
              <div className="modal-content admin-catalog-modal">
                <div className="modal-header border-secondary">
                  <h5 className="modal-title text-light">Editar stock</h5>
                  <button type="button" className="btn-close btn-close-white" onClick={closeEditModal}></button>
                </div>

                <div className="modal-body">
                  <div className="d-flex gap-3 mb-3">
                    {editingRow.smallImage && (
                      <img
                        src={editingRow.smallImage}
                        alt={editingRow.name}
                        style={{ width: '80px', height: '112px', borderRadius: '8px', objectFit: 'cover' }}
                      />
                    )}

                    <div>
                      <h6 className="text-light mb-1">{editingRow.name}</h6>
                      <p className="text-secondary mb-1">{editingRow.setName}</p>
                    </div>
                  </div>

                  {editError && (
                    <div className="alert alert-danger py-1 px-2 mb-3 admin-catalog-test-sale-alert" style={{ fontSize: '0.8rem' }}>
                      {editError}
                    </div>
                  )}

                  <div className="row g-3">
                    <div className="col-6">
                      <label className="form-label text-light">Cantidad</label>
                      <input
                        type="number"
                        className="form-control admin-catalog-modal-input"
                        min={1}
                        value={editQuantity}
                        onChange={(e) => setEditQuantity(e.target.value)}
                      />
                    </div>

                    <div className="col-6">
                      <label className="form-label text-light">Precio (CLP)</label>
                      <input
                        type="number"
                        className="form-control admin-catalog-modal-input"
                        min={0}
                        step={10}
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                      />
                    </div>

                    <div className="col-6">
                      <label className="form-label text-light">Idioma</label>
                      <select
                        className="form-select admin-catalog-modal-select"
                        value={editLanguage}
                        onChange={(e) => setEditLanguage(e.target.value as 'es' | 'en' | 'pt' | 'jp')}
                      >
                        <option value="es">Español</option>
                        <option value="en">Inglés</option>
                        <option value="pt">Portugués</option>
                        <option value="jp">Japonés</option>
                      </select>
                    </div>

                    <div className="col-6">
                      <label className="form-label text-light">Condición</label>
                      <select
                        className="form-select admin-catalog-modal-select"
                        value={editCondition}
                        onChange={(e) => setEditCondition(e.target.value as 'NM' | 'LP' | 'MP' | 'HP' | 'D')}
                      >
                        <option value="NM">Near Mint (NM)</option>
                        <option value="LP">Lightly Played (LP)</option>
                        <option value="MP">Moderately Played (MP)</option>
                        <option value="HP">Heavily Played (HP)</option>
                        <option value="D">Damaged (D)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="modal-footer border-secondary">
                  <button className="btn btn-outline-secondary btn-sm" onClick={closeEditModal}>
                    Cancelar
                  </button>

                  <button className="btn btn-sm btn-success" onClick={handleSaveEdit} disabled={isSavingEdit}>
                    {isSavingEdit ? 'Guardando…' : 'Guardar cambios'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}