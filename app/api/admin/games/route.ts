import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '../../_db';

type GameRow = {
  id: number;
  code: string;
  name: string;
};

export async function GET(_req: NextRequest) {
  try {
    const pool = getDbPool();

    const [rows] = await pool.query(
      `
      SELECT id, code, name
      FROM games
      ORDER BY name ASC
      `,
    );

    return NextResponse.json({
      ok: true,
      data: rows as GameRow[],
    });
  } catch (err: unknown) {
    console.error('Error cargando games admin:', err);
    return NextResponse.json(
      { ok: false, error: 'Error interno cargando games' },
      { status: 500 },
    );
  }
}