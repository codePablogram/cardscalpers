import { NextRequest, NextResponse } from 'next/server';

const EXTERNAL_API_URL = 'https://apitcg.com/api/pokemon/cards';
const MAX_LIMIT_PER_PAGE = 100; // máximo permitido por la API externa
const MAX_PAGES_SAFE = 20;      // seguridad: no más de 20 páginas (hasta 2000 cartas)
// Tipo mínimo para la carta externa (lo que nos interesa)
type ExternalTcgCard = {
  id: string;
  name: string;
  images?: {
    small?: string;
    large?: string;
  };
  set?: {
    id: string;
    name: string;
  };
  rarity?: string;
  code?: string;
  [key: string]: unknown;
};
export async function GET(req: NextRequest) {
  const apiKey = process.env.TCG_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: 'TCG_API_KEY no está configurada en el servidor.' },
      { status: 500 },
    );
  }

  const { searchParams } = new URL(req.url);
  const name = searchParams.get('name') ?? '';

  if (!name.trim()) {
    return NextResponse.json(
      { error: 'Falta el parámetro de búsqueda "name".' },
      { status: 400 },
    );
  }

  try {
    let page = 1;
    const limit = MAX_LIMIT_PER_PAGE;

    let allData: ExternalTcgCard[] = [];
    let total = 0;
    let totalPages = 1;
    let firstResponseMetaSet = false;

    while (page <= totalPages && page <= MAX_PAGES_SAFE) {
      const url = `${EXTERNAL_API_URL}?name=${encodeURIComponent(
        name.trim(),
      )}&limit=${limit}&page=${page}`;

      const res = await fetch(url, {
        headers: {
          'x-api-key': apiKey,
        },
        cache: 'no-store',
      });

      if (!res.ok) {
        const text = await res.text();
        console.error('Error API TCG (page', page, '):', res.status, text);
        return NextResponse.json(
          { error: 'Error al consultar la API TCG.', status: res.status },
          { status: 502 },
        );
      }

      const json = await res.json();

      // Estructura típica: { page, limit, total, totalPages, data: [...] }
      const pageData = Array.isArray(json.data) ? json.data : [];

      if (!firstResponseMetaSet) {
        total = typeof json.total === 'number' ? json.total : pageData.length;
        totalPages =
          typeof json.totalPages === 'number' ? json.totalPages : 1;
        firstResponseMetaSet = true;
      }

      allData = allData.concat(pageData);

      // Si ya no devolvió nada (o menos que el límite), paramos
      if (pageData.length < limit) break;

      page += 1;
    }

    // Normalizamos para que el front reciba TODO en una sola "página"
    const responsePayload = {
      page: 1,
      limit: allData.length,
      total,
      totalPages: 1, // ahora lo mostramos como una sola página
      data: allData,
    };

    return NextResponse.json(responsePayload);
  } catch (err) {
    console.error('Fallo al llamar a API TCG (paginado):', err);
    return NextResponse.json(
      { error: 'No se pudo conectar con la API TCG.' },
      { status: 500 },
    );
  }
}