import { ProfileView } from '@/components/ProfileView';
import { buildMetadata } from '@/lib/metadata';

type SearchParams = Promise<{ player?: string }>;

/** Reads the gitignored live file per request; mock fixtures need no build. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return buildMetadata('en', params?.player);
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="en" searchParams={searchParams} />;
}
