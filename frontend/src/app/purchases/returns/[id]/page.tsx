import { Suspense } from 'react';
import { PurchaseReturnDetailView } from '@/components/purchase-returns/PurchaseReturnDetailView';

export default async function PurchaseReturnDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PurchaseReturnDetailView returnId={id} />
    </Suspense>
  );
}
