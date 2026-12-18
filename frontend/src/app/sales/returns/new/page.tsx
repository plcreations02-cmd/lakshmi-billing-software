import { Suspense } from 'react';
import { NewSalesReturnWorkspace } from '@/components/sales-returns/NewSalesReturnWorkspace';

export default function NewSalesReturnPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <NewSalesReturnWorkspace />
    </Suspense>
  );
}
