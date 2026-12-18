import { Suspense } from 'react';
import { PurchaseDetailView } from '@/components/purchases/PurchaseDetailView';

export default async function PurchaseBillDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PurchaseDetailView billId={id} />
    </Suspense>
  );
}
