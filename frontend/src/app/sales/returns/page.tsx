import { Suspense } from 'react';
import { SalesReturnsWorkspace } from '@/components/sales-returns/SalesReturnsWorkspace';

export default function SalesReturnsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <SalesReturnsWorkspace />
    </Suspense>
  );
}
