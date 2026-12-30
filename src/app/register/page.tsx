import AuthForm from '@/components/AuthForm';
import { configuredProviders } from '@/lib/oauth';

export const dynamic = 'force-dynamic';
export default function Page() {
  return <AuthForm mode="register" oauth={configuredProviders()} />;
}
