import { Icon } from './ui/Icon';
import { fill, formatDate, formatNumber } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

function TrophyGlyph() {
  return <Icon name="trophy" size={26} />;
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
    <section className="gi-section gi-vault" id="vault" aria-labelledby="gi-vault-title">
      <div className="gi-section-head">
        <div className="gi-section-heading">
          <span className="gi-section-eyebrow">
            <Icon name="trophy" size={14} />
            {copy.vaultKicker}
          </span>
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
          <small>{fill(copy.vaultOfTotal, { total: formatNumber(trophies.total, locale) })}</small>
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

      <div className={`gi-vault-grid${perfect ? '' : ' gi-vault-grid--solo'}`}>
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
              <span className="gi-vault-perfect-badge">
                <Icon name="spark" size={13} />
                {copy.vaultPerfectBadge}
              </span>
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

        <div className="gi-vault-recent">
          <h3>{copy.vaultLatest}</h3>
          {trophies.latest.length > 0 ? (
            <>
              <ul className="gi-vault-list">
                {trophies.latest.map((entry) => {
                  const date = formatDate(entry.unlockedAt, locale);
                  return (
                    <li key={`${entry.appId}-${entry.title}`}>
                      <span className="gi-vault-icon" aria-hidden="true">
                        {entry.icon ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={entry.icon} alt="" width={64} height={64} loading="lazy" />
                        ) : (
                          <TrophyGlyph />
                        )}
                      </span>
                      <span className="gi-vault-entry">
                        <b>{entry.title}</b>
                        <span>{entry.gameName}</span>
                        {date ? <small>{date}</small> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="gi-vault-note">{copy.vaultNamesNote}</p>
            </>
          ) : (
            <p className="gi-vault-note">{copy.vaultNamesMissing}</p>
          )}
        </div>
      </div>
    </section>
  );
}
