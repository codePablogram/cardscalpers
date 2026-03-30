export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';

// ---------- S3 CLIENT ----------
const s3 = new S3Client({
  region: process.env.AWS_REGION!,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

// ---------- GET (DEBUG) ----------
export async function GET() {
  return NextResponse.json({
    ok: true,
    route: 'api/admin/uploads/sealed',
    runtime: 'nodejs',
  });
}

// ---------- POST (UPLOAD) ----------
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll('files') as File[];

    if (!files || files.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'No se recibieron archivos' },
        { status: 400 },
      );
    }

    const uploadedKeys: string[] = [];

    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        return NextResponse.json(
          { ok: false, error: 'Archivo no es una imagen' },
          { status: 400 },
        );
      }

      // límite 5MB
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { ok: false, error: 'Imagen supera 5MB' },
          { status: 400 },
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const ext = file.name.split('.').pop() || 'jpg';
      const key = `sealed/${crypto.randomUUID()}.${ext}`;

      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.S3_BUCKET!,
          Key: key,
          Body: buffer,
          ContentType: file.type,
        }),
      );

      uploadedKeys.push(key);
    }

    return NextResponse.json({
      ok: true,
      keys: uploadedKeys,
    });
  } catch (err) {
    console.error('Upload sealed error:', err);
    return NextResponse.json(
      { ok: false, error: 'Error subiendo imagen' },
      { status: 500 },
    );
  }
}