import { ProfileView } from '@/components/ProfileView';
import { buildMetadata } from '@/lib/metadata';

type SearchParams = Promise<{ player?: string }>;

/** Chinese route. A separate root layout gives it <html lang="zh-CN">. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return buildMetadata('zh', params?.player);
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <ProfileView locale="zh" searchParams={searchParams} />;
}
