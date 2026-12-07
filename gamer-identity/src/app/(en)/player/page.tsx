import { ProfileView } from '@/components/ProfileView';
import { buildMetadata } from '@/lib/metadata';

type SearchParams = Promise<{ player?: string }>;

/** The full player profile now lives at /player; the landing page is the portal. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return buildMetadata('en', params?.player);
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="en" searchParams={searchParams} />;
}
