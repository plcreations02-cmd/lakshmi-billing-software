import { Suspense } from 'react';
import { SalesReturnDetailView } from '@/components/sales-returns/SalesReturnDetailView';

export default async function SalesReturnDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <SalesReturnDetailView returnId={id} />
    </Suspense>
  );
}
