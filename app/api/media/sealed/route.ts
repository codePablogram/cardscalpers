import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3 = new S3Client({
  region: process.env.AWS_REGION!,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') || '';

  // Seguridad mínima: solo permitimos sealed/*
  if (!key.startsWith('sealed/') || key.includes('..')) {
    return NextResponse.json({ ok: false, error: 'key inválida' }, { status: 400 });
  }

  try {
    const cmd = new GetObjectCommand({
      Bucket: process.env.S3_BUCKET!,
      Key: key,
    });

    const signed = await getSignedUrl(s3, cmd, { expiresIn: 60 }); // 60s
    return NextResponse.redirect(signed, { status: 302 });
  } catch (err) {
    console.error('signed GET error:', err);
    return NextResponse.json({ ok: false, error: 'No se pudo firmar la imagen' }, { status: 500 });
  }
}