// app/api/admin/stock/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

type Body = {
  storeSlug: string;
  card: {
    apiCardId: string;
    name: string;
    supertype?: string | null;
    rarity?: string | null;
    numberInSet?: string | null;
    hp?: string | null;
    types?: string[] | null;
    smallImageUrl?: string | null;
    largeImageUrl?: string | null;
    tcgplayerUrl?: string | null;
    flavorText?: string | null;
    set: {
      apiSetId: string;
      name: string;
      series?: string | null;
      ptcgoCode?: string | null;
      releaseDate?: string | null; // "YYYY-MM-DD"
      printedTotal?: number | null;
      total?: number | null;
      symbolImage?: string | null;
      logoImage?: string | null;
    };
  };
  stock: {
    quantity: number;
    price: number; // CLP entero -> price_cents
    languageCode: string;
    conditionCode: string;
    isFoil: boolean;
    isReverseHolo: boolean;
    notes?: string;
  };
};

type StoreRow = { id: number };
type IdRow = { id: number };
type GameRow = { id: number };

const GAME_CODE = 'pokemon';

export async function POST(req: NextRequest) {
  const pool = getDbPool();

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }

  if (!body?.storeSlug?.trim()) {
    return NextResponse.json({ error: 'storeSlug requerido.' }, { status: 400 });
  }
  if (!body?.card?.apiCardId?.trim()) {
    return NextResponse.json({ error: 'card.apiCardId requerido.' }, { status: 400 });
  }
  if (!body?.card?.set?.apiSetId?.trim()) {
    return NextResponse.json({ error: 'card.set.apiSetId requerido.' }, { status: 400 });
  }

  const stock = body.stock;

  if (!Number.isInteger(stock?.quantity) || stock.quantity <= 0) {
    return NextResponse.json({ error: 'quantity inválido.' }, { status: 400 });
  }
  if (!Number.isInteger(stock?.price) || stock.price <= 0) {
    return NextResponse.json({ error: 'price inválido.' }, { status: 400 });
  }
  if (!stock?.languageCode || !stock?.conditionCode) {
    return NextResponse.json(
      { error: 'languageCode/conditionCode requeridos.' },
      { status: 400 },
    );
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 0) game_id (HOY solo Pokémon)
    const [gameRaw] = await conn.query('SELECT id FROM games WHERE code = ? LIMIT 1', [
      GAME_CODE,
    ]);
    const gameId = (gameRaw as GameRow[])[0]?.id;
    if (!gameId) {
      await conn.rollback();
      return NextResponse.json(
        { error: `Game "${GAME_CODE}" no existe en tabla games.` },
        { status: 400 },
      );
    }

    // 1) store
    const [storeRaw] = await conn.query('SELECT id FROM stores WHERE slug = ? LIMIT 1', [
      body.storeSlug.trim(),
    ]);
    const store = (storeRaw as StoreRow[])[0];
    if (!store) {
      await conn.rollback();
      return NextResponse.json(
        { error: `Store "${body.storeSlug}" no existe.` },
        { status: 400 },
      );
    }

    // 2) upsert tcg_sets con game_id
    await conn.query(
      `
      INSERT INTO tcg_sets
        (game_id, api_set_id, name, series, ptcgo_code, release_date, printed_total, total, symbol_image, logo_image)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        series = VALUES(series),
        ptcgo_code = VALUES(ptcgo_code),
        release_date = VALUES(release_date),
        printed_total = VALUES(printed_total),
        total = VALUES(total),
        symbol_image = VALUES(symbol_image),
        logo_image = VALUES(logo_image)
      `,
      [
        gameId,
        body.card.set.apiSetId,
        body.card.set.name,
        body.card.set.series ?? null,
        body.card.set.ptcgoCode ?? null,
        body.card.set.releaseDate ?? null,
        body.card.set.printedTotal ?? null,
        body.card.set.total ?? null,
        body.card.set.symbolImage ?? null,
        body.card.set.logoImage ?? null,
      ],
    );

    // 3) resolver set_id desde tcg_sets (por game_id + api_set_id)
    const [setIdRaw] = await conn.query(
      'SELECT id FROM tcg_sets WHERE game_id = ? AND api_set_id = ? LIMIT 1',
      [gameId, body.card.set.apiSetId],
    );
    const setId = (setIdRaw as IdRow[])[0]?.id;
    if (!setId) throw new Error('No se pudo resolver set_id (tcg_sets).');

    // 4) upsert tcg_cards con game_id
    const typesValue =
      body.card.types && Array.isArray(body.card.types) && body.card.types.length > 0
        ? body.card.types.join(',')
        : null;

    await conn.query(
      `
      INSERT INTO tcg_cards (
        game_id,
        api_card_id,
        set_id,
        name,
        supertype,
        rarity,
        number_in_set,
        hp,
        types,
        small_image_url,
        large_image_url,
        tcgplayer_url,
        flavor_text
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        set_id = VALUES(set_id),
        name = VALUES(name),
        supertype = VALUES(supertype),
        rarity = VALUES(rarity),
        number_in_set = VALUES(number_in_set),
        hp = VALUES(hp),
        types = VALUES(types),
        small_image_url = VALUES(small_image_url),
        large_image_url = VALUES(large_image_url),
        tcgplayer_url = VALUES(tcgplayer_url),
        flavor_text = VALUES(flavor_text)
      `,
      [
        gameId,
        body.card.apiCardId,
        setId,
        body.card.name,
        body.card.supertype ?? null,
        body.card.rarity ?? null,
        body.card.numberInSet ?? null,
        body.card.hp ?? null,
        typesValue,
        body.card.smallImageUrl ?? null,
        body.card.largeImageUrl ?? null,
        body.card.tcgplayerUrl ?? null,
        body.card.flavorText ?? null,
      ],
    );

    // 5) resolver card_id desde tcg_cards (por game_id + api_card_id)
    const [cardIdRaw] = await conn.query(
      'SELECT id FROM tcg_cards WHERE game_id = ? AND api_card_id = ? LIMIT 1',
      [gameId, body.card.apiCardId],
    );
    const cardId = (cardIdRaw as IdRow[])[0]?.id;
    if (!cardId) throw new Error('No se pudo resolver card_id (tcg_cards).');

    // 6) upsert stock_items
    await conn.query(
      `
      INSERT INTO stock_items (
        store_id,
        card_id,
        quantity,
        price_cents,
        language_code,
        condition_code,
        is_foil,
        is_reverse_holo,
        notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        quantity = quantity + VALUES(quantity),
        price_cents = VALUES(price_cents),
        notes = VALUES(notes)
      `,
      [
        store.id,
        cardId,
        stock.quantity,
        stock.price,
        stock.languageCode,
        stock.conditionCode,
        stock.isFoil ? 1 : 0,
        stock.isReverseHolo ? 1 : 0,
        stock.notes ?? null,
      ],
    );

    await conn.commit();
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    await conn.rollback();
    console.error('POST /api/admin/stock error:', err);
    const msg = err instanceof Error ? err.message : 'Error guardando stock.';
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    conn.release();
  }
}