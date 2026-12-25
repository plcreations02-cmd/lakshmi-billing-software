import { Suspense } from 'react';
import { NotificationsWorkspace } from '@/components/notifications/NotificationsWorkspace';

export default function NotificationsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <NotificationsWorkspace />
    </Suspense>
  );
}
