'use client';

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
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
 * Player-card cursor spotlight: tracks --mx/--my on the card while the
 * pointer moves over it; the glow itself is pure CSS and only paints on
 * hover-capable devices (see .gi-home-card in aurora.css). Touch never
 * fires pointermove at the card, so phones simply never see it.
 */
export function CardSpotlight({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  return (
    <article
      ref={ref}
      className={className}
      onPointerMove={(event) => {
        const el = ref.current;
        if (!el || event.pointerType !== 'mouse') return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${(((event.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(((event.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
      }}
    >
      {children}
    </article>
  );
}

/**
 * Orthographic projection of the demo regions onto the baked night-Earth
 * disc, in percentages of the sphere container (never pixels), so the dots
 * track the globe through every resize:
 *
 *   x = R·cos(lat)·sin(lon−lon0)
 *   y = −R·(cos(lat0)·sin(lat) − sin(lat0)·cos(lat)·cos(lon−lon0))
 *
 * The constants are fitted to the baked `earth-night-americas.webp` itself,
 * landmark by landmark (US/Mexico/South-America lights). That file is a
 * counter-rotated derivative (see README), so the projected point is also
 * rolled around the disc centre by GLOBE_ROLL_DEG to match its baked tilt.
 * R is smaller than the disc radius (49.4%) so all five dots stay inside
 * the first-screen band of the bleeding disc; the fit therefore places the
 * two front-facing regions (North/South America) on their landmasses at a
 * slightly compressed scale. Europe sits on the limb and Asia/Oceania are
 * on the far side of an Americas-centred disc (angular distances ≈138° /
 * ≈143° from the disc centre) — no orthographic centre can show all five
 * regions at once, so those two dots necessarily land inside the disc
 * rather than on their home continents. Region coordinates are approximate
 * continental anchors, deliberately not named cities.
 */
export const GLOBE_LAT0 = 10.5;
export const GLOBE_LON0 = -81.5;
export const GLOBE_ROLL_DEG = -23;
export const GLOBE_RADIUS_PCT = 40;

const REGION_GEO: Record<string, { lat: number; lon: number }> = {
  'north-america': { lat: 39, lon: -98 },
  europe: { lat: 50, lon: 10 },
  asia: { lat: 31, lon: 105 },
  'south-america': { lat: -15, lon: -60 },
  oceania: { lat: -25, lon: 134 },
};

export function projectRegion(lat: number, lon: number): { x: number; y: number } {
  const toRad = Math.PI / 180;
  const phi = lat * toRad;
  const phi0 = GLOBE_LAT0 * toRad;
  const dLon = (lon - GLOBE_LON0) * toRad;
  const x = Math.cos(phi) * Math.sin(dLon);
  const y = -(Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(dLon));
  const roll = GLOBE_ROLL_DEG * toRad;
  const xr = x * Math.cos(roll) - y * Math.sin(roll);
  const yr = x * Math.sin(roll) + y * Math.cos(roll);
  return {
    x: 50 + GLOBE_RADIUS_PCT * xr,
    y: 50 + GLOBE_RADIUS_PCT * yr,
  };
}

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
        const geo = REGION_GEO[region.id];
        const spot = geo ? projectRegion(geo.lat, geo.lon) : { x: 50, y: 50 };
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
