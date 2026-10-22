import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RunsTable } from '@/components/runs/RunsTable';

export const metadata: Metadata = { title: 'History' };

export default function HistoryPage() {
  return (
    <Suspense>
      <RunsTable title="History & replay" sub="Finished runs with their persisted event ledgers. Replay rehydrates the DAG from ordered events; cloning opens the composer — nothing re-executes automatically." historyMode />
    </Suspense>
  );
}
