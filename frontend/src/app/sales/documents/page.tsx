import { Suspense } from 'react';
import { SalesDocumentsWorkspace } from '@/components/sales/documents/SalesDocumentsWorkspace';

export default function SalesDocumentsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
          Loading Quotations, Proforma Invoices &amp; Delivery Challans...
        </div>
      }
    >
      <SalesDocumentsWorkspace />
    </Suspense>
  );
}
