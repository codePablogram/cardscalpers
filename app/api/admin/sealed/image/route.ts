import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client({
  region: process.env.AWS_REGION!,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

function guessContentType(key: string) {
  const k = key.toLowerCase();
  if (k.endsWith('.png')) return 'image/png';
  if (k.endsWith('.webp')) return 'image/webp';
  if (k.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

export async function GET(req: NextRequest) {
  try {
    const key = req.nextUrl.searchParams.get('key');
    if (!key) {
      return NextResponse.json({ ok: false, error: 'Missing key' }, { status: 400 });
    }

    // (opcional) harden: permitir solo sealed/
    if (!key.startsWith('sealed/')) {
      return NextResponse.json({ ok: false, error: 'Invalid key' }, { status: 400 });
    }

    const out = await s3.send(
      new GetObjectCommand({
        Bucket: process.env.S3_BUCKET!,
        Key: key,
      }),
    );

    if (!out.Body) {
      return NextResponse.json({ ok: false, error: 'Empty object' }, { status: 404 });
    }

    // Body puede ser ReadableStream
    const bytes = await new Response(out.Body as any).arrayBuffer();

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': out.ContentType || guessContentType(key),
        // cachea en el navegador/CDN, cambia si quieres
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (err) {
    console.error('sealed image GET error:', err);
    return NextResponse.json({ ok: false, error: 'Error leyendo imagen' }, { status: 500 });
  }
}