import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ApprovalCenter } from '@/components/approvals/ApprovalCenter';

export const metadata: Metadata = { title: 'Approvals' };

export default function ApprovalsPage() {
  return (
    <Suspense>
      <ApprovalCenter />
    </Suspense>
  );
}
