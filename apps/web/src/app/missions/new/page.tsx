import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MissionComposer } from '@/components/runs/MissionComposer';

export const metadata: Metadata = { title: 'New mission' };

export default function NewMissionPage() {
  return (
    <Suspense>
      <MissionComposer />
    </Suspense>
  );
}
