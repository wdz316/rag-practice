import { ShareButton } from '@/components/share/ShareButton';
import type { ResolvedType, Theme } from '@/types/player';

type Props = { name: string; type: ResolvedType | null; theme: Theme };

/**
 * Mobile keeps the share action permanently reachable instead of hiding it in
 * the hero — the phone layout is its own composition, not a shrink of desktop.
 */
export function MobileShareBar({ name, type, theme }: Props) {
  return (
    <div className="gi-mobilebar">
      <div className="gi-mobilebar-id">
        <div className="gi-mobilebar-name">{name}</div>
        <div className="gi-mobilebar-type">{type?.name ?? theme.copy.insufficientValue}</div>
      </div>
      <ShareButton
        label={theme.copy.shareCta}
        shareTitle={theme.copy.shareTitle}
        copied={theme.copy.shareCopied}
        failed={theme.copy.shareCopyFailed}
      />
    </div>
  );
}
