import { Suspense } from 'react';
import { PaymentFormWorkspace } from '@/components/payments/PaymentFormWorkspace';

export default function ReceivePaymentPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PaymentFormWorkspace mode="RECEIPT" />
    </Suspense>
  );
}
