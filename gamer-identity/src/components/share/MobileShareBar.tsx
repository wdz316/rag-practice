import { ShareLauncher } from './ShareLauncher';
import type { Theme } from '@/types/player';

type Props = {
  name: string;
  titleName: string;
  sourceLabel: string;
  importedOn: string | null;
  cardUrls: Record<'wide' | 'square' | 'story', string> | null;
  isLive: boolean;
  stats: string;
  copy: Theme['copy'];
};

/**
 * Mobile keeps the share action permanently reachable instead of hiding it in
 * the hero — the phone layout is its own composition, not a shrink of desktop.
 */
export function MobileShareBar({
  name,
  titleName,
  sourceLabel,
  importedOn,
  cardUrls,
  isLive,
  stats,
  copy,
}: Props) {
  return (
    <div className="gi-mobilebar">
      <div className="gi-mobilebar-id">
        <div className="gi-mobilebar-name">{name}</div>
        <div className="gi-mobilebar-type">{titleName}</div>
      </div>
      <ShareLauncher
        variant="bar"
        name={name}
        titleName={titleName}
        sourceLabel={sourceLabel}
        importedOn={importedOn}
        cardUrls={cardUrls}
        isLive={isLive}
        stats={stats}
        copy={copy}
      />
    </div>
  );
}
