'use client';

import { FormEvent, useMemo, useState } from 'react';

// ----------------------
// Tipos de la API externa / interna unificada
// ----------------------
type TcgImage = {
  small: string;
  large?: string;
};

type TcgSet = {
  id: string;
  name: string;
  series?: string;
  ptcgoCode?: string;
  releaseDate?: string;
  printedTotal?: number;
  total?: number;
  images?: {
    symbol?: string;
    logo?: string;
  };
};

type TcgCard = {
  id: string;
  name: string;
  images: TcgImage;
  set: TcgSet;
  rarity?: string;
  supertype?: string;
  hp?: string;
  number?: string;
  types?: string[];
  tcgplayer?: {
    url?: string;
  };
  flavorText?: string;
};

type ApiResponse = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  data: TcgCard[];
};

// Fila que mostramos en la tabla de stock local
type StockRow = {
  id: string;
  name: string;
  setName: string;
  rarity?: string;
  imageSmall: string;
  quantity: number;
  price: number;
  condition: string;
  language: string;
};

// Info de stock existente para pintar mensaje bajo el precio
type ExistingStockInfo = {
  price: number;
  languageCode: string;
  conditionCode: string;
};

// Resultado del check
type StockCheckNotExists = { exists: false };
type StockCheckExists = {
  exists: true;
  quantity: number;
  price: number;
  languageCode: string;
  conditionCode: string;
  isFoil: boolean;
  isReverseHolo: boolean;
};
type StockCheckResult = StockCheckNotExists | StockCheckExists;

// ----------------------
// Endpoints internos
// ----------------------
const INTERNAL_API_URL = '/api/admin/cards/search'; // BD propia
const EXTERNAL_API_URL = '/api/tcg/cards'; // catálogo global (API externa)

// ----------------------
// Helper: guardar en BD real
// ----------------------
async function saveStockForCard(
  apiCard: TcgCard,
  stockForm: {
    quantity: number;
    price: number; // entero CLP (ej: 12000)
    languageCode: string;
    conditionCode: string;
    isFoil: boolean;
    isReverseHolo: boolean;
    notes: string;
  },
) {
  const payload = {
    storeSlug: 'single-planet',

    card: {
      apiCardId: apiCard.id,
      name: apiCard.name,
      supertype: apiCard.supertype ?? null,
      rarity: apiCard.rarity ?? null,
      numberInSet: apiCard.number ?? null,
      hp: apiCard.hp ?? null,
      types: apiCard.types ?? null,
      smallImageUrl: apiCard.images.small ?? null,
      largeImageUrl: apiCard.images.large ?? null,
      tcgplayerUrl: apiCard.tcgplayer?.url ?? null,
      flavorText: apiCard.flavorText ?? null,

      set: {
        apiSetId: apiCard.set.id,
        name: apiCard.set.name,
        series: apiCard.set.series ?? null,
        ptcgoCode: apiCard.set.ptcgoCode ?? null,
        releaseDate: apiCard.set.releaseDate ?? null,
        printedTotal: apiCard.set.printedTotal ?? null,
        total: apiCard.set.total ?? null,
        symbolImage: apiCard.set.images?.symbol ?? null,
        logoImage: apiCard.set.images?.logo ?? null,
      },
    },

    stock: {
      quantity: stockForm.quantity,
      // OJO: lo guardamos como entero CLP, sin *100
      price: stockForm.price,
      languageCode: stockForm.languageCode,
      conditionCode: stockForm.conditionCode,
      isFoil: stockForm.isFoil,
      isReverseHolo: stockForm.isReverseHolo,
      notes: stockForm.notes,
    },
  };

  const res = await fetch('/api/admin/stock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let message = 'Error guardando stock';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json();
}

// ----------------------
// Helper: revisar si ya existe stock en BD
// ----------------------
async function checkExistingStock(params: {
  apiCardId: string;
  languageCode: string;
  conditionCode: string;
  isFoil: boolean;
  isReverseHolo: boolean;
}): Promise<StockCheckResult> {
  const query = new URLSearchParams({
    storeSlug: 'single-planet',
    apiCardId: params.apiCardId,
    languageCode: params.languageCode,
    conditionCode: params.conditionCode,
    isFoil: String(params.isFoil),
    isReverseHolo: String(params.isReverseHolo),
  });

  const res = await fetch(`/api/admin/stock/check?${query.toString()}`);

  if (!res.ok) {
    console.error('Error consultando /stock/check', await res.text());
    return { exists: false };
  }

  const data = (await res.json()) as {
    exists: boolean;
    quantity?: number;
    price?: number;
    languageCode?: string;
    conditionCode?: string;
    isFoil?: boolean;
    isReverseHolo?: boolean;
  };

  if (!data.exists) {
    return { exists: false };
  }

  return {
    exists: true,
    quantity: data.quantity ?? 0,
    price: data.price ?? 0,
    languageCode: data.languageCode ?? params.languageCode,
    conditionCode: data.conditionCode ?? params.conditionCode,
    isFoil: data.isFoil ?? false,
    isReverseHolo: data.isReverseHolo ?? false,
  };
}

// ----------------------
// Página
// ----------------------
export default function AdminProductsPage() {
  const [query, setQuery] = useState('');
  const [cards, setCards] = useState<TcgCard[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [hasExtendedSearch, setHasExtendedSearch] = useState(false);

  // Vista de resultados
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Modal
  const [showModal, setShowModal] = useState(false);
  const [selectedCard, setSelectedCard] = useState<TcgCard | null>(null);

  // Campos del modal
  const [quantity, setQuantity] = useState<number>(1);
  const [price, setPrice] = useState<string>(''); // string para controlar el input
  const [condition, setCondition] = useState<string>('NM');
  const [language, setLanguage] = useState<string>('es');

  // Guardando
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [existingInfo, setExistingInfo] = useState<ExistingStockInfo | null>(
    null,
  );

  // STOCK LOCAL (solo tabla demo)
  const [stock, setStock] = useState<StockRow[]>([]);

  // -----------------------------
  // Helper interno: cargar info de stock para idioma+condición actual
  // -----------------------------
  // Estadísticas para UI
  const stats = useMemo(() => {
    const totalResults = cards.length;
    const inDb = hasSearched && !hasExtendedSearch ? cards.length : null;
    const addedThisSession = stock.length;
    return { totalResults, inDb, addedThisSession };
  }, [cards.length, hasSearched, hasExtendedSearch, stock.length]);
  const loadExistingInfoForSelection = async (
    card: TcgCard,
    langCode: string,
    condCode: string,
  ) => {
    const check = await checkExistingStock({
      apiCardId: card.id,
      languageCode: langCode,
      conditionCode: condCode,
      isFoil: false,
      isReverseHolo: false,
    });

    if (!check.exists) {
      setExistingInfo(null);
      setPrice('');
      return;
    }

    setPrice(String(check.price));
    setExistingInfo({
      price: check.price,
      languageCode: check.languageCode,
      conditionCode: check.conditionCode,
    });
  };

  // -----------------------------
  // BUSCAR CARTAS EN BD
  // -----------------------------
  const handleSearch = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setHasSearched(true);
    setHasExtendedSearch(false);

    if (!query.trim()) {
      setErrorMsg('Ingresa un nombre para buscar.');
      return;
    }

    setIsLoading(true);
    setCards([]);

    try {
      const url = `${INTERNAL_API_URL}?storeSlug=single-planet&name=${encodeURIComponent(
        query.trim(),
      )}`;
      const res = await fetch(url);

      if (!res.ok) {
        throw new Error('Error consultando servidor interno (BD).');
      }

      const data = (await res.json()) as ApiResponse | { data?: TcgCard[] };
      const cardsFromDb =
        'data' in data && Array.isArray(data.data) ? data.data : [];

      setCards(cardsFromDb);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Error al buscar cartas en BD.';
      setErrorMsg(message);
    } finally {
      setIsLoading(false);
    }
  };

  // -----------------------------
  // EXTENDER BÚSQUEDA A API EXTERNA
  // -----------------------------
  const extendSearchWithExternal = async () => {
    if (!query.trim()) return;

    setIsExtending(true);
    setErrorMsg(null);

    try {
      const url = `${EXTERNAL_API_URL}?name=${encodeURIComponent(
        query.trim(),
      )}`;
      const res = await fetch(url);

      if (!res.ok) {
        throw new Error('Error consultando catálogo global.');
      }

      const data = (await res.json()) as ApiResponse;
      const externalCards = data.data || [];

      // Evitar duplicados por id
      const existingIds = new Set(cards.map((c) => c.id));
      const merged = [
        ...cards,
        ...externalCards.filter((c) => !existingIds.has(c.id)),
      ];

      setCards(merged);
      setHasExtendedSearch(true);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Error al consultar catálogo global.';
      setErrorMsg(message);
    } finally {
      setIsExtending(false);
    }
  };

  // -----------------------------
  // ABRIR MODAL
  // -----------------------------
  const openModalForCard = async (card: TcgCard) => {
    setSelectedCard(card);
    setSaving(false);
    setSaveError(null);
    setExistingInfo(null);

    // SIEMPRE comenzamos con cantidad 1
    const initialQuantity = 1;
    const initialCondition = 'NM';
    const initialLanguage = 'es';

    setQuantity(initialQuantity);
    setCondition(initialCondition);
    setLanguage(initialLanguage);
    setPrice('');

    // revisamos si ya existe stock para ES / NM
    await loadExistingInfoForSelection(card, initialLanguage, initialCondition);

    setShowModal(true);
  };

  // -----------------------------
  // CERRAR MODAL
  // -----------------------------
  const closeModal = () => {
    setShowModal(false);
    setSelectedCard(null);
    setExistingInfo(null);
  };

  // -----------------------------
  // GUARDAR EN STOCK REAL
  // -----------------------------
  const handleSaveStock = async () => {
    if (!selectedCard) return;

    // Validaciones básicas antes de guardar
    const numericPrice = Number(price);
    if (!price || Number.isNaN(numericPrice) || numericPrice <= 0) {
      setSaveError('Debes ingresar un precio mayor a 0.');
      return;
    }

    if (!quantity || quantity <= 0) {
      setSaveError('Debes ingresar una cantidad mayor a 0.');
      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      await saveStockForCard(selectedCard, {
        quantity,
        price: numericPrice,        // ya validado arriba
        languageCode: language,
        conditionCode: condition,
        isFoil: false,
        isReverseHolo: false,
        notes: '',
      });

      // Agregar a tabla local (solo visual)
      setStock((prev) => [
        ...prev,
        {
          id: selectedCard.id,
          name: selectedCard.name,
          setName: selectedCard.set.name,
          rarity: selectedCard.rarity,
          imageSmall: selectedCard.images.small,
          quantity,
          price: numericPrice,
          condition,
          language,
        },
      ]);

      closeModal();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Error guardando stock';
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  // -----------------------------
  // RENDER
  // -----------------------------
  return (
    <div className="container-fluid">
      {/* Header */}
      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="h4 text-light mb-1">Productos</h1>
          <p className="text-secondary mb-0" style={{ fontSize: '0.9rem' }}>
            Primero buscamos en tu propio stock. Si quieres, puedes ampliar la búsqueda al catálogo global.
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="d-flex gap-3 mb-3 flex-wrap">
        <div className="admin-catalog-stat-card">
          <div className="admin-catalog-stat-label">Resultados</div>
          <div className="admin-catalog-stat-value">{stats.totalResults.toLocaleString('es-CL')}</div>
        </div>
        <div className="admin-catalog-stat-card admin-catalog-stat-card--green">
          <div className="admin-catalog-stat-label">Agregados (sesión)</div>
          <div className="admin-catalog-stat-value">{stats.addedThisSession.toLocaleString('es-CL')}</div>
        </div>
        <div className="admin-catalog-stat-card">
          <div className="admin-catalog-stat-label">Fuente</div>
          <div className="admin-catalog-stat-value" style={{ fontSize: '1rem' }}>
            {hasExtendedSearch ? 'Stock + global' : hasSearched ? 'Solo stock' : '—'}
          </div>
        </div>
      </div>

      {/* Buscador */}
      <div className="card border-0 mb-4" style={{ background: '#020617' }}>
        <div className="card-body">
          <form className="row g-3 align-items-end" onSubmit={handleSearch}>
            <div className="col-12 col-md-7">
              <label className="form-label text-light mb-1" style={{ fontSize: '0.85rem' }}>
                Nombre de la carta
              </label>
              <div className="input-group">
                <span className="input-group-text" style={{ background: '#0f172a', border: '1px solid #1e293b', color: '#94a3b8' }}>
                  🔎
                </span>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Ej: Charizard..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  style={{ background: '#0b1220', border: '1px solid #1e293b', color: '#e5e7eb' }}
                />
              </div>
            </div>

            <div className="col-12 col-md-3">
              <button
                type="submit"
                className="btn w-100"
                disabled={isLoading}
                style={{ background: '#1e90ff', color: '#fff', fontWeight: 700 }}
              >
                {isLoading ? 'Buscando…' : 'Buscar en mi stock'}
              </button>
            </div>

            <div className="col-12 col-md-2">
              <button
                type="button"
                className="btn w-100"
                disabled={!hasSearched || isExtending}
                onClick={extendSearchWithExternal}
                style={{
                  background: '#0f172a',
                  color: '#e5e7eb',
                  border: '1px solid #1e293b',
                  fontWeight: 600,
                }}
                title="Amplía la búsqueda al catálogo global"
              >
                {isExtending ? 'Cargando…' : hasExtendedSearch ? 'Global ✓' : 'Global'}
              </button>
            </div>
          </form>

          {errorMsg && (
            <div className="alert alert-danger mt-3 mb-0 py-2 px-3" style={{ fontSize: '0.85rem' }}>
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      {/* Resultados */}
      <div className="mb-4">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h2 className="h5 text-light mb-0">Resultados</h2>

          <div className="btn-group btn-group-sm" role="group" aria-label="Vista de resultados">
            <button
              type="button"
              className={'btn ' + (viewMode === 'grid' ? 'btn-light' : 'btn-outline-light')}
              onClick={() => setViewMode('grid')}
              title="Vista en cuadrícula"
            >
              Cuadrícula
            </button>
            <button
              type="button"
              className={'btn ' + (viewMode === 'list' ? 'btn-light' : 'btn-outline-light')}
              onClick={() => setViewMode('list')}
              title="Vista en lista"
            >
              Lista
            </button>
          </div>
        </div>

        {!isLoading && hasSearched && cards.length === 0 && !errorMsg && (
          <p className="text-secondary" style={{ fontSize: '0.9rem' }}>
            No se encontraron cartas en tu stock para “{query}”.
          </p>
        )}

        {isLoading && <p className="text-secondary">Cargando…</p>}

        {!isLoading && cards.length > 0 && (
          <>
            {viewMode === 'grid' ? (
              <div className="row g-3">
                {cards.map((card) => (
                  <div key={card.id} className="col-6 col-md-4 col-lg-3">
                    <div className="card h-100 border-0" style={{ background: '#020617' }}>
                      <div className="d-flex align-items-center justify-content-center" style={{ padding: '0.75rem' }}>
                        {card.images?.small ? (
                          <img
                            src={card.images.small}
                            alt={card.name}
                            style={{
                              width: '100%',
                              height: 220,
                              objectFit: 'contain',
                              borderRadius: 8,
                              background: '#0b1220',
                              border: '1px solid #1e293b',
                            }}
                          />
                        ) : null}
                      </div>

                      <div className="card-body d-flex flex-column" style={{ paddingTop: 0 }}>
                        <div className="text-light" style={{ fontWeight: 700, lineHeight: 1.15 }}>
                          {card.name}
                        </div>
                        <div className="text-secondary" style={{ fontSize: '0.85rem' }}>
                          {card.set?.name}
                        </div>

                        <div className="d-flex align-items-center justify-content-between mt-2">
                          {card.rarity ? (
                            <span
                              className="badge rounded-pill"
                              style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                            >
                              {card.rarity}
                            </span>
                          ) : (
                            <span style={{ opacity: 0.6, fontSize: '0.85rem' }}>—</span>
                          )}

                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ background: '#22c55e', color: '#fff', fontWeight: 800 }}
                            onClick={() => void openModalForCard(card)}
                          >
                            Agregar
                          </button>
                        </div>

                        <div className="text-secondary mt-2" style={{ fontSize: '0.75rem' }}>
                          {card.id}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-dark table-sm align-middle admin-catalog-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}></th>
                      <th>Carta</th>
                      <th>Set</th>
                      <th>Rareza</th>
                      <th className="text-end">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cards.map((card) => (
                      <tr key={card.id}>
                        <td>
                          {card.images?.small ? (
                            <img
                              src={card.images.small}
                              alt={card.name}
                              style={{
                                width: 44,
                                height: 62,
                                objectFit: 'contain',
                                borderRadius: 6,
                                background: '#0b1220',
                                border: '1px solid #1e293b',
                              }}
                            />
                          ) : null}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div className="text-light" style={{ fontWeight: 600 }}>
                            {card.name}
                          </div>
                          <div className="text-secondary" style={{ fontSize: '0.8rem' }}>
                            {card.id}
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{card.set?.name}</td>
                        <td>
                          {card.rarity ? (
                            <span
                              className="badge rounded-pill"
                              style={{ background: '#0f172a', border: '1px solid #1e293b' }}
                            >
                              {card.rarity}
                            </span>
                          ) : (
                            <span style={{ opacity: 0.6 }}>—</span>
                          )}
                        </td>
                        <td className="text-end">
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ background: '#22c55e', color: '#fff', fontWeight: 700 }}
                            onClick={() => void openModalForCard(card)}
                          >
                            Agregar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* STOCK LOCAL SOLO DISPLAY */}
      <div className="mb-5">
        <h2 className="h5 text-light mb-3">Stock agregado (vista local)</h2>

        {stock.length === 0 ? (
          <p className="text-secondary">Aún no agregas stock en esta sesión.</p>
        ) : (
          <div className="table-responsive">
            <table className="table table-dark table-sm align-middle admin-catalog-table">
              <thead>
                <tr>
                  <th>Carta</th>
                  <th>Set</th>
                  <th>Rareza</th>
                  <th>Cant.</th>
                  <th>Precio</th>
                  <th>Condición</th>
                  <th>Idioma</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((item, idx) => (
                  <tr key={idx}>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <img
                          src={item.imageSmall}
                          alt={item.name}
                          style={{ width: '40px', height: '56px' }}
                        />
                        <span>{item.name}</span>
                      </div>
                    </td>
                    <td>{item.setName}</td>
                    <td>{item.rarity}</td>
                    <td>{item.quantity}</td>
                    <td>${item.price.toLocaleString('es-CL')}</td>
                    <td>{item.condition}</td>
                    <td>{item.language}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL */}
      {showModal && selectedCard && (
        <>
          <div
            className="modal-backdrop fade show"
            style={{ zIndex: 1040, background: 'rgba(15,23,42,0.75)' }}
          />

          <div
            className="modal fade show d-block"
            tabIndex={-1}
            style={{ zIndex: 1050 }}
          >
            <div className="modal-dialog modal-dialog-centered">
              <div className="modal-content admin-catalog-modal">
                <div className="modal-header border-secondary">
                  <h5 className="modal-title text-light">
                    Agregar al stock
                  </h5>
                  <button
                    type="button"
                    className="btn-close btn-close-white"
                    onClick={closeModal}
                  ></button>
                </div>

                <div className="modal-body">
                  <div className="d-flex gap-3 mb-3">
                    <img
                      src={selectedCard.images.small}
                      alt={selectedCard.name}
                      style={{ width: '80px', height: '112px' }}
                    />

                    <div>
                      <h6 className="text-light mb-1">
                        {selectedCard.name}
                      </h6>
                      <p className="text-secondary mb-1">
                        {selectedCard.set.name}
                      </p>
                      {selectedCard.rarity && (
                        <p
                          style={{ fontSize: '0.8rem', color: '#38bdf8' }}
                          className="mb-0"
                        >
                          {selectedCard.rarity}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* FORM */}
                  <div className="row g-3">
                    {/* Cantidad */}
                    <div className="col-6">
                      <label className="form-label text-light">Cantidad</label>
                      <input
                        type="number"
                        className="form-control admin-catalog-modal-input"
                        value={quantity}
                        min={1}
                        step={1}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setQuantity(Number(e.target.value) || 1)}
                      />
                    </div>

                    {/* Idioma */}
                    <div className="col-6">
                      <label className="form-label text-light">Idioma</label>
                      <select
                        className="form-select admin-catalog-modal-input"
                        value={language}
                        onChange={async (e) => {
                          const newLanguage = e.target.value;
                          setLanguage(newLanguage);
                          if (selectedCard) {
                            await loadExistingInfoForSelection(selectedCard, newLanguage, condition);
                          }
                        }}
                      >
                        <option value="es">Español</option>
                        <option value="en">Inglés</option>
                        <option value="pt">Portugués</option>
                        <option value="jp">Japonés</option>
                      </select>
                    </div>

                    {/* Condición */}
                    <div className="col-6">
                      <label className="form-label text-light">Condición</label>
                      <select
                        className="form-select admin-catalog-modal-input"
                        value={condition}
                        onChange={async (e) => {
                          const newCondition = e.target.value;
                          setCondition(newCondition);
                          if (selectedCard) {
                            await loadExistingInfoForSelection(selectedCard, language, newCondition);
                          }
                        }}
                      >
                        <option value="NM">Near Mint</option>
                        <option value="LP">Lightly Played</option>
                        <option value="MP">Moderately Played</option>
                        <option value="HP">Heavily Played</option>
                        <option value="D">Damaged</option>
                      </select>
                    </div>

                    {/* Precio */}
                    <div className="col-6">
                      <label className="form-label text-light">Precio</label>
                      <input
                        type="number"
                        className="form-control admin-catalog-modal-input"
                        value={price}
                        min={0}
                        step={10}
                        onChange={(e) => setPrice(e.target.value)}
                      />
                      {existingInfo && (
                        <p
                          className="mt-1"
                          style={{
                            fontSize: '0.75rem',
                            color: '#38bdf8',
                          }}
                        >
                          Precio actual para esta carta ({existingInfo.languageCode.toUpperCase()} / {existingInfo.conditionCode}):{' '}
                          <strong>${existingInfo.price.toLocaleString('es-CL')}</strong>. Si lo cambias, se actualizará para todas las copias
                          con ese mismo idioma y condición.
                        </p>
                      )}
                    </div>

                    {saveError && (
                      <div className="alert alert-danger py-2 px-3" style={{ fontSize: '0.75rem' }}>
                        {saveError}
                      </div>
                    )}
                  </div>
                </div>

                <div className="modal-footer border-secondary">
                  <button
                    className="btn btn-outline-secondary btn-sm"
                    onClick={closeModal}
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    style={{ fontWeight: 700 }}
                    disabled={saving}
                    onClick={handleSaveStock}
                  >
                    {saving ? 'Guardando…' : 'Guardar en stock'}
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