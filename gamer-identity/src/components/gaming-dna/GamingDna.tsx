import { RadarChart } from './RadarChart';
import { DIMENSIONS } from '@/domain/dimensions';
import { fill, formatNumber } from '@/domain/format';
import type {
  DimensionId,
  Profile,
  RationaleFacts,
  StructuralSignal,
  Theme,
} from '@/types/player';

type Props = { profile: Profile; theme: Theme };

const SEGMENTS = 10;

function gapLabel(code: string, copy: Theme['copy']): string {
  if (code === 'library_private') return copy.gapLabels.libraryPrivate;
  if (code === 'achievements_unavailable') return copy.gapLabels.achievementsUnavailable;
  if (code === 'avatar_missing') return copy.gapLabels.avatarMissing;
  if (code === 'steam_level_unavailable') return copy.gapLabels.steamLevelUnavailable;
  if (code.startsWith('dimensions_insufficient:')) {
    const list = code.split(':')[1]?.split(',') ?? [];
    return fill(copy.gapLabels.dimensionsUnscored, { n: list.length });
  }
  return code;
}

function rationaleText(facts: RationaleFacts, copy: Theme['copy'], locale: Theme['locale']): string {
  if (facts.kind === 'private') return copy.rationalePrivate;
  const numbers = { n: facts.games, hours: formatNumber(facts.hours, locale) };
  return facts.kind === 'insufficient'
    ? fill(copy.rationaleInsufficient, numbers)
    : fill(copy.rationaleScored, { ...numbers, share: facts.sharePercent });
}

function structuralText(signal: StructuralSignal, copy: Theme['copy']): string {
  const template = {
    achievement_completion: copy.structuralAchievement,
    library_breadth: copy.structuralBreadth,
    recent_competitive_share: copy.structuralRecentCompetitive,
    multiplayer_share: copy.structuralMultiplayer,
  }[signal.key];
  return template ? fill(template, signal.facts) : '';
}

export function GamingDna({ profile, theme }: Props) {
  const { copy } = theme;
  const filled = Math.round(profile.overallConfidence * SEGMENTS);
  const ordered = [...DIMENSIONS].sort((a, b) => {
    const sa = profile.scores[a].score;
    const sb = profile.scores[b].score;
    if (sa == null && sb == null) return DIMENSIONS.indexOf(a) - DIMENSIONS.indexOf(b);
    if (sa == null) return 1;
    if (sb == null) return -1;
    return sb - sa;
  });

  const scoredCount = DIMENSIONS.filter((d) => profile.scores[d].sufficient).length;

  return (
    <section className="gi-section" aria-labelledby="gi-dna-title">
      <div className="gi-section-head">
        <div>
          <div className="gi-section-eyebrow">{copy.dnaKicker}</div>
          <h2 className="gi-section-title" id="gi-dna-title">
            {copy.dnaTitle}
          </h2>
        </div>
        <div className="gi-section-meta">
          <span className="gi-chip">
            <i className="gi-chip-dot" aria-hidden="true" />
            {fill(copy.dimensionScoredChip, { scored: scoredCount })}
          </span>
          <span className="gi-chip">
            <i className="gi-chip-dot" aria-hidden="true" />
            {profile.basis.totalHours > 0
              ? fill(copy.signalChip, {
                  hours: formatNumber(profile.basis.totalHours, theme.locale),
                })
              : copy.noSignalChip}
          </span>
        </div>
      </div>

      <div className="gi-dna">
        <div className="gi-dna-grid">
          <div className="gi-dna-chart">
            <RadarChart
              scores={profile.scores}
              order={DIMENSIONS as DimensionId[]}
              size={470}
              strokeWidth={theme.charts.strokeWidth}
              fillOpacity={theme.charts.fillOpacity}
              idPrefix="dna"
              labels={theme.dimensionLabels}
              copy={copy.radar}
            />
            <p className="gi-dna-chart-caption">
              {scoredCount === 0
                ? copy.dnaCaptionNone
                : scoredCount < DIMENSIONS.length
                  ? copy.dnaCaptionPartial
                  : copy.dnaCaptionAll}
            </p>
          </div>

          <div>
            <div className="gi-dims">
              {ordered.map((dim, index) => {
                const entry = profile.scores[dim];
                return (
                  <div className="gi-dim" key={dim}>
                    <div className="gi-dim-head">
                      <div className="gi-dim-name">
                        <span className="gi-dim-rank">{String(index + 1).padStart(2, '0')}</span>
                        {theme.dimensionLabels[dim]}
                      </div>
                      {entry.sufficient ? (
                        <div className="gi-dim-score">
                          {entry.score}
                          <small>/100</small>
                        </div>
                      ) : (
                        <div className="gi-dim-score gi-dim-score--empty">
                          {copy.insufficientValue}
                        </div>
                      )}
                    </div>

                    <div className="gi-dim-track" aria-hidden="true">
                      {entry.sufficient && <i style={{ width: `${entry.score}%` }} />}
                      {!entry.sufficient && <u style={{ left: '0%' }} />}
                    </div>

                    <details className="gi-evidence">
                      <summary>
                        {entry.sufficient
                          ? fill(copy.evidenceSummaryScored, {
                              n: entry.contributingGames,
                            })
                          : copy.evidenceSummaryEmpty}
                      </summary>
                      <div className="gi-evidence-body">
                        <p>{rationaleText(entry.rationale, copy, theme.locale)}</p>
                        {entry.evidence.length > 0 ? (
                          <ul className="gi-evidence-list">
                            {entry.evidence.map((item) => (
                              <li key={`${dim}-${item.appId}`}>
                                <span>
                                  {item.name}
                                  {item.tag ? <em> · {item.tag}</em> : null}
                                </span>
                                <b>
                                  {fill(copy.evidenceHours, {
                                    hours: formatNumber(item.hours, theme.locale),
                                  })}
                                </b>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="gi-evidence-empty">{copy.noContributingTitles}</p>
                        )}
                        {entry.structural ? (
                          <p>{structuralText(entry.structural, copy)}</p>
                        ) : null}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>

            <div className="gi-confidence">
              <span className="gi-confidence-label">{copy.confidenceLabel}</span>
              <span className="gi-meter" aria-hidden="true">
                {Array.from({ length: SEGMENTS }).map((_, i) => (
                  <i key={i} className={i < filled ? 'is-on' : ''} />
                ))}
              </span>
              <span className="gi-confidence-value">
                {(profile.overallConfidence * 100).toFixed(0)}% ·{' '}
                {copy.confidence[profile.confidenceLabel] ?? copy.confidence.low}
              </span>
            </div>

            {profile.dataGaps.length > 0 && (
              <div className="gi-gaps" aria-label={copy.dataGapsTitle}>
                {profile.dataGaps.map((code) => (
                  <span className="gi-gap" key={code}>
                    {gapLabel(code, copy)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <p className="gi-note">{copy.evidenceNote}</p>
      </div>
    </section>
  );
}
