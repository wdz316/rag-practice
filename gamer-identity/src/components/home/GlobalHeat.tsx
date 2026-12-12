'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/Icon';

export type HeatGame = { name: string; share: number; coverUrl: string | null };
export type HeatRegion = { id: string; name: string; share: number; games: HeatGame[] };
export type HeatLabels = {
  title: string;
  demo: string;
  note: string;
  global: string;
  shareLabel: string;
  topGames: string;
};

/**
 * Tiny module-level store shared by the globe hotspots (in the hero) and the
 * heat panel (below the panels): one selection, two renderers. Both stay
 * mounted across switches, so keyboard focus is never lost when the panel
 * content changes underneath it.
 */
const GLOBAL = 'global';
let selected: string = GLOBAL;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setSelected(id: string) {
  if (selected !== id) {
    selected = id;
    emit();
  }
}

function toggleSelected(id: string) {
  setSelected(selected === id ? GLOBAL : id);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function useHeatSelection() {
  return useSyncExternalStore(subscribe, () => selected, () => GLOBAL);
}

/**
 * Hotspot positions are percentages of the hero box, tuned to where the
 * bleeding planet's disc sits at reference width; the baked disc is a demo
 * globe, so the markers track the visible limb rather than exact geography.
 */
const SPOTS: Record<string, { x: number; y: number }> = {
  'north-america': { x: 59, y: 66 },
  europe: { x: 87, y: 39 },
  asia: { x: 47, y: 47 },
  'south-america': { x: 75, y: 80 },
  oceania: { x: 94, y: 74 },
};

export function HeatHotspots({ regions }: { regions: HeatRegion[] }) {
  const selection = useHeatSelection();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(GLOBAL);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="gi-home-hotspots">
      {regions.map((region) => {
        const spot = SPOTS[region.id] ?? { x: 50, y: 50 };
        const isOn = selection === region.id;
        return (
          <button
            key={region.id}
            type="button"
            className={`gi-home-heat-dot${isOn ? ' is-on' : ''}`}
            style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
            aria-label={region.name}
            aria-pressed={isOn}
            onClick={() => toggleSelected(region.id)}
          >
            <span className="gi-home-heat-dot-core" aria-hidden="true" />
            <span className="gi-home-heat-dot-label" aria-hidden="true">
              {region.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function HeatPanel({
  regions,
  labels,
}: {
  regions: HeatRegion[];
  labels: HeatLabels;
}) {
  const selection = useHeatSelection();
  const region =
    selection === GLOBAL ? null : regions.find((entry) => entry.id === selection) ?? null;

  return (
    <section className="gi-home-heat-panel" aria-labelledby="gi-home-heat-title">
      <header className="gi-home-heat-head">
        <span className="gi-home-panel-icon gi-home-panel-icon--cyan">
          <Icon name="globe" size={16} />
        </span>
        <h2 id="gi-home-heat-title">{labels.title}</h2>
        <span className="gi-home-heat-demo">{labels.demo}</span>
      </header>

      <div className="gi-home-heat-body" aria-live="polite">
        {region ? (
          <div className="gi-home-heat-region">
            <div className="gi-home-heat-region-head">
              <h3>{region.name}</h3>
              <p className="gi-home-heat-share">
                <b>{region.share}%</b>
                <span>{labels.shareLabel}</span>
              </p>
              <button
                type="button"
                className="gi-home-heat-global"
                onClick={() => setSelected(GLOBAL)}
              >
                {labels.global}
              </button>
            </div>
            <h4 className="gi-home-heat-top">{labels.topGames}</h4>
            <ol className="gi-home-heat-games">
              {region.games.map((entry, index) => (
                <li key={`${entry.name}-${index}`}>
                  <span className="gi-home-heat-rank">{index + 1}</span>
                  <span className="gi-home-heat-cover">
                    {entry.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={entry.coverUrl} alt="" width={92} height={43} loading="lazy" />
                    ) : (
                      <span aria-hidden="true">{entry.name.charAt(0)}</span>
                    )}
                  </span>
                  <span className="gi-home-heat-game-name">{entry.name}</span>
                  <b>{entry.share}%</b>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <ul className="gi-home-heat-regions">
            {regions.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="gi-home-heat-region-row"
                  aria-pressed={false}
                  onClick={() => setSelected(entry.id)}
                >
                  <span className="gi-home-heat-region-name">{entry.name}</span>
                  <span className="gi-home-heat-bar" aria-hidden="true">
                    <i style={{ width: `${entry.share}%` }} />
                  </span>
                  <b>{entry.share}%</b>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="gi-home-heat-note">{labels.note}</p>
    </section>
  );
}
