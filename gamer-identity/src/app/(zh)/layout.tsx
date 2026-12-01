import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootShell } from '@/components/RootShell';
import '../globals.css';

export const metadata: Metadata = {
  title: 'Gamer Identity — 玩家画像',
  description:
    '一个 Steam 玩家画像原型：六维游戏 DNA、代表性游戏和可分享的身份页。第一阶段使用模拟数据。',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <RootShell locale="zh">{children}</RootShell>;
}
