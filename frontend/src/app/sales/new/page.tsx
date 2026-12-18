import { Suspense } from 'react';
import { NewSaleWorkspace } from '@/components/sales/NewSaleWorkspace';

export default function NewSalePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <NewSaleWorkspace />
    </Suspense>
  );
}
