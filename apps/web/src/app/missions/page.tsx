import { redirect } from 'next/navigation';

export default function MissionsIndex() {
  redirect('/missions/new');
}
