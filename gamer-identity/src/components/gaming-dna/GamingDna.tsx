import { RadarChart } from './RadarChart';
import { DIMENSIONS } from '@/domain/dimensions';
import { formatNumber } from '@/domain/format';
import type { DimensionId, Profile, Theme } from '@/types/player';

type Props = { profile: Profile; theme: Theme };

const SEGMENTS = 10;

function gapLabel(code: string): string {
  if (code === 'library_private') return 'library private';
  if (code === 'achievements_unavailable') return 'no achievement data';
  if (code === 'avatar_missing') return 'no avatar';
  if (code === 'steam_level_unavailable') return 'no steam level';
  if (code.startsWith('dimensions_insufficient:')) {
    const list = code.split(':')[1]?.split(',') ?? [];
    return `${list.length} of 6 dimensions unscored`;
  }
  return code;
}

export function GamingDna({ profile, theme }: Props) {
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
          <div className="gi-section-eyebrow">{theme.copy.dnaKicker}</div>
          <h2 className="gi-section-title" id="gi-dna-title">
            {theme.copy.dnaTitle}
          </h2>
        </div>
        <div className="gi-section-meta">
          <span className="gi-chip">
            <i className="gi-chip-dot" aria-hidden="true" />
            {scoredCount}/6 dimensions scored
          </span>
          <span className="gi-chip">
            <i className="gi-chip-dot" aria-hidden="true" />
            {profile.basis.totalHours > 0
              ? `${formatNumber(profile.basis.totalHours)} h signal`
              : 'no signal'}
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
            />
            <p className="gi-dna-chart-caption">
              {scoredCount === 0
                ? 'No dimension has enough signal to be scored'
                : scoredCount < DIMENSIONS.length
                  ? `dashed vertex = ${theme.copy.confidence.insufficient.toLowerCase()}`
                  : 'all six dimensions scored'}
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
                        {entry.label}
                      </div>
                      {entry.sufficient ? (
                        <div className="gi-dim-score">
                          {entry.score}
                          <small>/100</small>
                        </div>
                      ) : (
                        <div className="gi-dim-score gi-dim-score--empty">
                          {theme.copy.insufficientValue}
                        </div>
                      )}
                    </div>

                    <div className="gi-dim-track" aria-hidden="true">
                      {entry.sufficient && <i style={{ width: `${entry.score}%` }} />}
                      {!entry.sufficient && <u style={{ left: '0%' }} />}
                    </div>

                    <details className="gi-evidence">
                      <summary>
                        {theme.copy.evidenceTitle}
                        {entry.sufficient ? ` · ${entry.contributingGames} titles` : ''}
                      </summary>
                      <div className="gi-evidence-body">
                        <p>{entry.rationale}</p>
                        {entry.evidence.length > 0 ? (
                          <ul className="gi-evidence-list">
                            {entry.evidence.map((item) => (
                              <li key={`${dim}-${item.appId}`}>
                                <span>
                                  {item.name}
                                  {item.tag ? <em> · {item.tag}</em> : null}
                                </span>
                                <b>{item.hours} h</b>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="gi-evidence-empty">No contributing titles.</p>
                        )}
                        {entry.structural ? <p>{entry.structural.detail}</p> : null}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>

            <div className="gi-confidence">
              <span className="gi-confidence-label">Confidence</span>
              <span className="gi-meter" aria-hidden="true">
                {Array.from({ length: SEGMENTS }).map((_, i) => (
                  <i key={i} className={i < filled ? 'is-on' : ''} />
                ))}
              </span>
              <span className="gi-confidence-value">
                {(profile.overallConfidence * 100).toFixed(0)}% ·{' '}
                {theme.copy.confidence[profile.confidenceLabel] ?? theme.copy.confidence.low}
              </span>
            </div>

            {profile.dataGaps.length > 0 && (
              <div className="gi-gaps" aria-label={theme.copy.dataGapsTitle}>
                {profile.dataGaps.map((code) => (
                  <span className="gi-gap" key={code}>
                    {gapLabel(code)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <p className="gi-note">{theme.copy.evidenceNote}</p>
      </div>
    </section>
  );
}
