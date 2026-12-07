import { ProfileView } from '@/components/ProfileView';
import { buildMetadata } from '@/lib/metadata';

type SearchParams = Promise<{ player?: string }>;

/** The full player profile now lives at /zh/player; /zh is the portal. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return buildMetadata('zh', params?.player);
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="zh" searchParams={searchParams} />;
}
