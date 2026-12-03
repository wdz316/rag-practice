import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootShell } from '@/components/RootShell';
import '../globals.css';
import '../aurora.css';

export const metadata: Metadata = {
  title: 'Gamer Identity — 玩家身份海报',
  description:
    '由公开 Steam 记录生成的玩家身份海报：游戏轨迹、代表作和可分享的分享卡。不是心理测评。',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <RootShell locale="zh">{children}</RootShell>;
}
