import { ProfileView } from '@/components/ProfileView';

type SearchParams = Promise<{ player?: string }>;

/** Reads the gitignored live file per request; mock fixtures need no build. */
export const dynamic = 'force-dynamic';

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="en" searchParams={searchParams} />;
}
