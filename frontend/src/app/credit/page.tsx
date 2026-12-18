import { Suspense } from 'react';
import { CreditAgingWorkspace } from '@/components/credit/CreditAgingWorkspace';

export default function CreditAgingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <CreditAgingWorkspace />
    </Suspense>
  );
}
