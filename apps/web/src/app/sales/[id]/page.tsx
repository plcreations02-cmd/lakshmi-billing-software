import { Suspense } from 'react';
import { InvoiceDetailView } from '@/components/sales/InvoiceDetailView';

export default async function SalesInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <InvoiceDetailView invoiceId={id} />
    </Suspense>
  );
}
