import { Suspense } from 'react';
import { ExpensesWorkspace } from '@/components/expenses/ExpensesWorkspace';

export default function ExpensesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <ExpensesWorkspace />
    </Suspense>
  );
}
