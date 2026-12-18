import { Suspense } from 'react';
import { PricingLoyaltyWorkspace } from '@/components/pricing/PricingLoyaltyWorkspace';

export default function PricingLoyaltyPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <PricingLoyaltyWorkspace />
    </Suspense>
  );
}
