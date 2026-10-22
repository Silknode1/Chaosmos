import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RunsTable } from '@/components/runs/RunsTable';

export const metadata: Metadata = { title: 'Runs' };

export default function RunsPage() {
  return (
    <Suspense>
      <RunsTable />
    </Suspense>
  );
}
