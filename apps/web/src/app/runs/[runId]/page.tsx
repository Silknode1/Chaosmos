import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RunDetailView } from '@/components/runs/RunDetailView';

export async function generateMetadata({ params }: { params: Promise<{ runId: string }> }): Promise<Metadata> {
  const { runId } = await params;
  return { title: `Run ${runId}` };
}

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return (
    <Suspense>
      <RunDetailView runId={runId} />
    </Suspense>
  );
}
