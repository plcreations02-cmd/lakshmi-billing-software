import { Suspense } from 'react';
import { PurchaseReturnsWorkspace } from '@/components/purchase-returns/PurchaseReturnsWorkspace';

export default function PurchaseReturnsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PurchaseReturnsWorkspace />
    </Suspense>
  );
}
