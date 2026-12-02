import { fill, formatDate, formatNumber } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

function TrophyGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 4h10v4a5 5 0 0 1-10 0V4Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 13v4M8.5 20h7M9.5 20c0-1.7 1.1-3 2.5-3s2.5 1.3 2.5 3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The trophy vault. Every number here already exists in the library record or
 * in the dated unlocks the importer wrote down; a missing name is shown as a
 * missing name, never replaced with a guess.
 */
export function TrophyVault({ signature, theme }: Props) {
  const { copy } = theme;
  const { trophies } = signature;
  if (!trophies.available || trophies.unlocked <= 0 || signature.arcs.length === 0) return null;

  const perfect = trophies.perfect[0] ?? null;
  const locale = theme.locale;

  return (
    <section className="gi-section gi-vault" aria-labelledby="gi-vault-title">
      <div className="gi-section-head">
        <div>
          <p className="gi-section-eyebrow">{copy.vaultKicker}</p>
          <h2 className="gi-section-title" id="gi-vault-title">
            {copy.vaultTitle}
          </h2>
        </div>
        <p className="gi-section-lede">
          {fill(copy.vaultLede, { games: formatNumber(trophies.games, locale) })}
        </p>
      </div>

      <div className="gi-vault-stats">
        <div className="gi-vault-stat gi-vault-stat--hero">
          <b>{formatNumber(trophies.unlocked, locale)}</b>
          <span>{copy.vaultUnlocked}</span>
          <small>
            {fill(copy.vaultOfTotal, { total: formatNumber(trophies.total, locale) })}
          </small>
        </div>
        <div className="gi-vault-stat">
          <b>{trophies.percent ?? 0}%</b>
          <span>{copy.vaultPercent}</span>
        </div>
        <div className="gi-vault-stat">
          <b>{formatNumber(trophies.games, locale)}</b>
          <span>{copy.vaultGames}</span>
        </div>
        <div className={`gi-vault-stat${trophies.perfect.length > 0 ? ' is-gold' : ''}`}>
          <b>{formatNumber(trophies.perfect.length, locale)}</b>
          <span>{copy.vaultPerfect}</span>
        </div>
      </div>

      {perfect ? (
        <div className="gi-vault-perfect">
          <div className="gi-vault-perfect-cover">
            {perfect.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={perfect.coverUrl}
                alt={fill(copy.coverAlt, { name: perfect.name })}
                width={460}
                height={215}
                loading="lazy"
              />
            ) : (
              <span>{perfect.name}</span>
            )}
          </div>
          <div className="gi-vault-perfect-copy">
            <span className="gi-vault-perfect-badge">{copy.vaultPerfectBadge}</span>
            <h3>{perfect.name}</h3>
            <p>
              {fill(copy.vaultPerfectLine, { count: perfect.count })} ·{' '}
              {fill(copy.arcHours, { hours: formatNumber(perfect.hours, locale) })}
            </p>
          </div>
          <span className="gi-vault-perfect-mark" aria-hidden="true">
            100%
          </span>
        </div>
      ) : null}

      {trophies.latest.length > 0 ? (
        <div className="gi-vault-recent">
          <h3>{copy.vaultLatest}</h3>
          <ul className="gi-vault-list">
            {trophies.latest.map((entry) => {
              const date = formatDate(entry.unlockedAt, locale);
              return (
                <li key={`${entry.appId}-${entry.title}`}>
                  <span className="gi-vault-icon" aria-hidden="true">
                    {entry.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={entry.icon} alt="" width={56} height={56} loading="lazy" />
                    ) : (
                      <TrophyGlyph />
                    )}
                  </span>
                  <span className="gi-vault-entry">
                    <b>{entry.title}</b>
                    <span>
                      {entry.gameName}
                      {date ? ` · ${date}` : ''}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="gi-vault-note">{copy.vaultNamesNote}</p>
        </div>
      ) : (
        <p className="gi-vault-note">{copy.vaultNamesMissing}</p>
      )}
    </section>
  );
}
