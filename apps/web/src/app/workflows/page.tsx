import type { Metadata } from 'next';
import { WorkflowStudio } from '@/components/runs/WorkflowStudio';

export const metadata: Metadata = { title: 'Workflow Studio' };

export default function WorkflowsPage() {
  return <WorkflowStudio />;
}
