import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootShell } from '@/components/RootShell';
import '../globals.css';
import '../aurora.css';

export const metadata: Metadata = {
  title: 'Gamer Identity — Player Poster',
  description:
    'A game identity poster built from public Steam records: game arcs, representative games and a shareable card. Not a personality test.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <RootShell locale="en">{children}</RootShell>;
}
