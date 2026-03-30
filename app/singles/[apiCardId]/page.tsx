// app/singles/[apiCardId]/page.tsx
import SingleDetailClient from './SingleDetailClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function SingleDetailPage({ params }: { params: { apiCardId: string } }) {
  return <SingleDetailClient apiCardId={params.apiCardId} />;
}