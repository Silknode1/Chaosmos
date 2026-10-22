import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OverviewView } from '@/components/overview/OverviewView';

export const metadata: Metadata = { title: 'Mission Control' };

export default function OverviewPage() {
  return (
    <Suspense>
      <OverviewView />
    </Suspense>
  );
}
