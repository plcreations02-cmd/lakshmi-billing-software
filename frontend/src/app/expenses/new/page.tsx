import { Suspense } from 'react';
import { ExpenseFormWorkspace } from '@/components/expenses/ExpenseFormWorkspace';

export default function NewExpensePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <ExpenseFormWorkspace />
    </Suspense>
  );
}
