import { Suspense } from 'react';
import { ExpenseDetailView } from '@/components/expenses/ExpenseDetailView';

export default async function ExpenseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <ExpenseDetailView expenseId={id} />
    </Suspense>
  );
}
