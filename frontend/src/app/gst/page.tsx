import { Suspense } from 'react';
import { GstWorkspace } from '@/components/gst/GstWorkspace';

export default function GstPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <GstWorkspace />
    </Suspense>
  );
}
