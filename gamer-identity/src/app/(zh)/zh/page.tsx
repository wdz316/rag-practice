import { ProfileView } from '@/components/ProfileView';

type SearchParams = Promise<{ player?: string }>;

/** Chinese route. A separate root layout gives it <html lang="zh-CN">. */
export const dynamic = 'force-dynamic';

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="zh" searchParams={searchParams} />;
}
