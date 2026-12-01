import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootShell } from '@/components/RootShell';
import '../globals.css';

export const metadata: Metadata = {
  title: 'Gamer Identity — Player Profile',
  description:
    'A Steam player profile prototype: six-dimension play DNA, featured games and a shareable identity. Phase 1 uses mock data.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <RootShell locale="en">{children}</RootShell>;
}
