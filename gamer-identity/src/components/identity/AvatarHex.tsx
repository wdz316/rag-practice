import { initials } from '@/domain/format';

type Props = {
  name: string;
  avatarUrl: string | null;
  level: number | null;
};

/**
 * Steam avatar in a hex frame. When the avatar is missing we show a monogram —
 * never a generated portrait pretending to be the player.
 */
export function AvatarHex({ name, avatarUrl, level }: Props) {
  return (
    <div className="gi-avatar">
      <div className="gi-avatar-frame">
        <div className="gi-avatar-inner">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt={`${name} avatar`} width={132} height={148} />
          ) : (
            <span className="gi-avatar-initials" aria-label={`${name} avatar unavailable, showing initials`}>
              {initials(name)}
            </span>
          )}
          <span className="gi-avatar-scan" aria-hidden="true" />
        </div>
      </div>
      {level != null && (
        <div className="gi-level">
          <small>LVL</small>
          <b>{level}</b>
        </div>
      )}
    </div>
  );
}
