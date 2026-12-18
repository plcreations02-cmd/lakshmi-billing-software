import { Suspense } from 'react';
import { NewPurchaseReturnWorkspace } from '@/components/purchase-returns/NewPurchaseReturnWorkspace';

export default function NewPurchaseReturnPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <NewPurchaseReturnWorkspace />
    </Suspense>
  );
}
