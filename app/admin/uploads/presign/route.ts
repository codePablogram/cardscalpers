import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const REGION = process.env.AWS_REGION!;
const BUCKET = process.env.S3_BUCKET!;

// Requiere estas env vars en tu .env:
// AWS_REGION=us-east-1 (o la tuya)
// S3_BUCKET=tu-bucket
// AWS_ACCESS_KEY_ID=...
// AWS_SECRET_ACCESS_KEY=...

function sanitizeFilename(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '');
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      filename: string;
      contentType: string; // image/jpeg, image/png, image/webp
    };

    const filename = (body?.filename || '').trim();
    const contentType = (body?.contentType || '').trim();

    if (!filename) {
      return NextResponse.json({ ok: false, error: 'filename requerido' }, { status: 400 });
    }
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ ok: false, error: 'contentType inválido' }, { status: 400 });
    }

    const safeName = sanitizeFilename(filename);
    const ext = safeName.includes('.') ? safeName.split('.').pop() : 'img';

    // key final en tu bucket
    const key = `sealed/${Date.now()}-${Math.random().toString(16).slice(2)}.${ext}`;

    const s3 = new S3Client({ region: REGION });

    const putCmd = new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      ContentType: contentType,
      // Opcional: si el bucket es público o usas CloudFront, esto te sirve:
      // ACL: 'public-read',
    });

    const putUrl = await getSignedUrl(s3, putCmd, { expiresIn: 60 }); // 60s

    return NextResponse.json({ ok: true, key, putUrl });
  } catch (err: unknown) {
    console.error('Error presign upload:', err);
    return NextResponse.json({ ok: false, error: 'Error interno presign' }, { status: 500 });
  }
}