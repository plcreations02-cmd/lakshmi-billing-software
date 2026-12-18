import { Suspense } from 'react';
import { PurchasesHistoryWorkspace } from '@/components/purchases/PurchasesHistoryWorkspace';

export default function PurchasesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PurchasesHistoryWorkspace />
    </Suspense>
  );
}
