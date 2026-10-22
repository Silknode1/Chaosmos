import type { Metadata } from 'next';
import { SettingsView } from '@/components/runs/SettingsView';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return <SettingsView />;
}
