import { Suspense } from 'react';
import { PosQuickBillingWorkspace } from '@/components/sales/pos/PosQuickBillingWorkspace';

export default function PosQuickBillingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PosQuickBillingWorkspace />
    </Suspense>
  );
}
