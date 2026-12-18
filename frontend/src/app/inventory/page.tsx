import { Suspense } from 'react';
import { InventoryWorkspace } from '@/components/inventory/InventoryWorkspace';

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <InventoryWorkspace />
    </Suspense>
  );
}
