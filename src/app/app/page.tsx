import { redirect } from 'next/navigation';
import Workspace from '@/components/Workspace';
import { currentUser } from '@/lib/server';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect('/login');
  return <Workspace user={user} />;
}
