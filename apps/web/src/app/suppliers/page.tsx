import { Suspense } from 'react';
import { PartiesWorkspace } from '@/components/parties/PartiesWorkspace';

export default function SuppliersPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PartiesWorkspace mode="SUPPLIER" />
    </Suspense>
  );
}
