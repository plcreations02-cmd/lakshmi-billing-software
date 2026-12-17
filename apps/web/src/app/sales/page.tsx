import { Suspense } from 'react';
import { SalesHistoryWorkspace } from '@/components/sales/SalesHistoryWorkspace';

export default function SalesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <SalesHistoryWorkspace />
    </Suspense>
  );
}
