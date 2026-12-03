import { fill, initials } from '@/domain/format';
import type { Theme } from '@/types/player';

type Props = {
  name: string;
  avatarUrl: string | null;
  level: number | null;
  theme: Theme;
  size?: 'lg' | 'md' | 'sm';
  online?: boolean;
};

/**
 * Round Steam avatar with a violet ring and a level badge. When the source has
 * no avatar we show a monogram — never a generated portrait pretending to be
 * the player.
 */
export function PlayerAvatar({ name, avatarUrl, level, theme, size = 'md', online }: Props) {
  const { copy } = theme;

  return (
    <div className={`gi-orb gi-orb--${size}`}>
      <div className="gi-orb-ring">
        <div className="gi-orb-inner">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt={fill(copy.avatarAlt, { name })} width={192} height={192} />
          ) : (
            <span
              className="gi-orb-initials"
              aria-label={fill(copy.avatarMissingAlt, { name })}
            >
              {initials(name)}
            </span>
          )}
        </div>
      </div>
      {online ? <i className="gi-orb-online" aria-hidden="true" /> : null}
      {level != null ? (
        <span className="gi-orb-level" aria-label={`${copy.levelLabel} ${level}`}>
          <small>{copy.levelLabel}</small>
          <b>{level}</b>
        </span>
      ) : null}
    </div>
  );
}
