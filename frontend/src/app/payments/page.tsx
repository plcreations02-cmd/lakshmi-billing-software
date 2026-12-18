import { Suspense } from 'react';
import { PaymentsWorkspace } from '@/components/payments/PaymentsWorkspace';

export default function PaymentsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PaymentsWorkspace />
    </Suspense>
  );
}
