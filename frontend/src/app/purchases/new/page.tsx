import { Suspense } from 'react';
import { NewPurchaseWorkspace } from '@/components/purchases/NewPurchaseWorkspace';

export default function NewPurchasePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <NewPurchaseWorkspace />
    </Suspense>
  );
}
