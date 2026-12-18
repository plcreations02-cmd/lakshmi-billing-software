import { Suspense } from 'react';
import { AccountingWorkspace } from '@/components/accounting/AccountingWorkspace';

export default function AccountingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <AccountingWorkspace />
    </Suspense>
  );
}
