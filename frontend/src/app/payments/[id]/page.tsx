import { Suspense } from 'react';
import { PaymentDetailView } from '@/components/payments/PaymentDetailView';

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PaymentDetailView paymentId={id} />
    </Suspense>
  );
}
