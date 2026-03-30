// app/singles/page.tsx
import SinglesClient from './SinglesClient';
import { getDbPool } from '../api/_db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function toStr(v: unknown) {
  return typeof v === 'string' ? v : '';
}

function toInt(v: unknown, fallback: number) {
  const raw = typeof v === 'string' ? v : '';
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

type GameOpt = { id: number; name: string };

export default async function SinglesPage({
  searchParams,
}: {
  searchParams?: { q?: string; page?: string; view?: string; gameId?: string };
}) {
  const q = toStr(searchParams?.q).trim();
  const page = Math.max(1, toInt(searchParams?.page, 1));
  const view = searchParams?.view === 'list' ? 'list' : 'grid';

  // Games (para filtro de juego; si hay 1, queda fijo)
  const db = getDbPool();
  const [gameRows] = await db.query(
    `
    SELECT id, name
    FROM games
    ORDER BY name ASC
    `,
  );

  const games: GameOpt[] = (gameRows as any[]).map((g) => ({
    id: Number(g.id),
    name: String(g.name),
  }));

  const onlyOneGame = games.length === 1;

  const urlGameId = Math.max(0, toInt(searchParams?.gameId, 0));
  const resolvedGameId =
    onlyOneGame ? games[0].id : urlGameId > 0 ? urlGameId : games[0]?.id ?? 0;

  const lockGame = onlyOneGame;

  return (
    <SinglesClient
      initialQ={q}
      initialPage={page}
      initialView={view}
      initialGameId={resolvedGameId}
      lockGame={lockGame}
      games={games}
    />
  );
}