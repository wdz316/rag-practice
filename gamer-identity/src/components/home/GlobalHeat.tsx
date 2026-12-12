'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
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
 * True orthographic globe (WebGL, hand-written shader — no three.js).
 *
 * The texture is a full equirectangular night map, so one model serves
 * every orientation: the fragment shader inverts the same orthographic
 * projection the hotspot buttons use, and a point is on screen only when
 * the centre-facing test passes:
 *
 *   x = cos(lat)·sin(lon−lon0)
 *   y = cos(lat0)·sin(lat) − sin(lat0)·cos(lat)·cos(lon−lon0)
 *   z = sin(lat0)·sin(lat) + cos(lat0)·cos(lat)·cos(lon−lon0)   (visible ⇔ z > 0)
 *
 * Screen percentages use the disc radius inside the art box (the WebGL
 * disc is 92% of the art box, so 46%). Outside the disc the shader outputs
 * alpha 0 — the canvas surround is fully transparent, never a black
 * square; the atmosphere glow is CSS (rim + masked atmo layer).
 * `lon0/lat0` is the view centre and
 * moves with drag, auto-rotation and the click-to-region animation; the
 * default centre (105°, 20°) faces Asia. Region coordinates stay
 * approximate continental anchors on land, deliberately not named cities.
 */
export const GLOBE_LAT0 = 20;
export const GLOBE_LON0 = 105;
export const GLOBE_DISC_RADIUS_PCT = 46;

const REGION_GEO: Record<string, { lat: number; lon: number }> = {
  'north-america': { lat: 39, lon: -98 },
  europe: { lat: 50, lon: 10 },
  asia: { lat: 31, lon: 105 },
  'south-america': { lat: -15, lon: -60 },
  oceania: { lat: -25, lon: 134 },
};

export function projectRegion(
  lat: number,
  lon: number,
  lat0 = GLOBE_LAT0,
  lon0 = GLOBE_LON0,
): { x: number; y: number; z: number; visible: boolean } {
  const toRad = Math.PI / 180;
  const phi = lat * toRad;
  const phi0 = lat0 * toRad;
  const dLon = (lon - lon0) * toRad;
  const x = Math.cos(phi) * Math.sin(dLon);
  const yUp = Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(dLon);
  const z = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(dLon);
  return {
    x: 50 + GLOBE_DISC_RADIUS_PCT * x,
    y: 50 - GLOBE_DISC_RADIUS_PCT * yUp,
    z,
    visible: z > 0,
  };
}

const GLOBE_VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vPos;
void main() {
  vPos = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const GLOBE_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vPos;
uniform sampler2D uTex;
uniform float uLon0;
uniform float uLat0;
void main() {
  vec2 p = vPos / 0.92;
  float r2 = dot(p, p);
  float rim = sqrt(r2);
  if (r2 > 1.0) {
    // Outside the disc the canvas is fully transparent — no square halo.
    // The atmosphere lives in the CSS rim/atmo layers, clipped circularly.
    gl_FragColor = vec4(0.0);
    return;
  }
  float sx = p.x;
  float sy = p.y;
  float sz = sqrt(1.0 - r2);
  float sinPhi = cos(uLat0) * sy + sin(uLat0) * sz;
  float cosPhiCosDLon = -sin(uLat0) * sy + cos(uLat0) * sz;
  float phi = asin(clamp(sinPhi, -1.0, 1.0));
  float lon = uLon0 + atan(sx, cosPhiCosDLon);
  lon = mod(lon + 3.14159265, 6.2831853) - 3.14159265;
  vec2 uv = vec2((lon + 3.14159265) / 6.2831853, (phi + 1.5707963) / 3.14159265);
  vec3 col = texture2D(uTex, uv).rgb;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 lifted = col * 1.35 + vec3(0.012, 0.020, 0.045);
  float hi = smoothstep(0.45, 0.95, lum);
  col = mix(lifted, col * 1.18 + vec3(0.030, 0.015, 0.0), hi * 0.85);
  vec3 n = vec3(sx, sy, sz);
  vec3 sunDir = normalize(vec3(0.75, 0.38, 0.45));
  float ndl = dot(n, sunDir);
  float term = exp(-abs(ndl) * 5.0);
  col += vec3(0.55, 0.28, 0.08) * term * 0.10 * (1.0 - hi);
  col += vec3(0.10, 0.22, 0.38) * smoothstep(0.1, 0.9, ndl) * 0.10;
  col *= 0.72 + 0.28 * sz;
  float fres = pow(1.0 - sz, 2.2);
  col += vec3(0.30, 0.68, 1.0) * fres * 0.38;
  // One pixel of alpha antialiasing at the limb; still exactly 0 outside.
  float aa = 1.0 - smoothstep(0.99, 1.0, rim);
  gl_FragColor = vec4(col, aa);
}
`;

function wrapLon(lon: number) {
  return ((((lon + 540) % 360) + 360) % 360) - 180;
}

type GlobeMode = 'pending' | 'live' | 'fallback';

export function HeatHotspots({ regions }: { regions: HeatRegion[] }) {
  const selection = useHeatSelection();
  const [mode, setMode] = useState<GlobeMode>('pending');
  const artRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotRefs = useRef(new Map<string, HTMLButtonElement>());
  const orientation = useRef({ lon: GLOBE_LON0, lat: GLOBE_LAT0 });
  const animation = useRef<{ fromLon: number; fromLat: number; toLon: number; toLat: number; start: number } | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; lon: number; lat: number } | null>(null);
  const hoverRef = useRef(false);
  const selectionRef = useRef(selection);
  const prevSelection = useRef(selection);
  const reducedMotion = useRef(false);
  // Auto-rotation starts after a drag ends (and pauses on hover/focus or
  // while a region is selected). Before any drag the globe rests facing
  // Asia, so the hotspots are stable click targets from first paint.
  const spinning = useRef(false);

  const positionDots = () => {
    const { lon, lat } = orientation.current;
    for (const region of regions) {
      const el = dotRefs.current.get(region.id);
      const geo = REGION_GEO[region.id];
      if (!el || !geo) continue;
      const spot = projectRegion(geo.lat, geo.lon, lat, lon);
      el.style.left = `${spot.x}%`;
      el.style.top = `${spot.y}%`;
      el.classList.toggle('is-far', !spot.visible);
    }
  };

  useEffect(() => {
    selectionRef.current = selection;
    if (selection === prevSelection.current) return;
    prevSelection.current = selection;
    const target =
      selection === GLOBAL
        ? { lon: GLOBE_LON0, lat: GLOBE_LAT0 }
        : REGION_GEO[selection];
    if (!target) return;
    if (reducedMotion.current) {
      orientation.current = { lon: target.lon, lat: target.lat };
      animation.current = null;
      return;
    }
    animation.current = {
      fromLon: orientation.current.lon,
      fromLat: orientation.current.lat,
      toLon: target.lon,
      toLat: target.lat,
      start: performance.now(),
    };
  }, [selection]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(GLOBAL);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const art = artRef.current;
    if (!canvas || !art) return;
    reducedMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    try {
      // alpha + unpremultiplied: the drawing buffer composites as-is, so
      // the transparent surround stays transparent instead of painting a
      // black square around the disc.
      gl =
        (canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: true }) as WebGL2RenderingContext | null) ??
        (canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true }) as WebGLRenderingContext | null) ??
        (canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: false, antialias: true }) as WebGLRenderingContext | null);
    } catch {
      gl = null;
    }
    if (!gl) {
      setMode('fallback');
      return;
    }
    const ctx: WebGLRenderingContext = gl as WebGLRenderingContext;

    const compile = (type: number, source: string) => {
      const shader = ctx.createShader(type);
      if (!shader) return null;
      ctx.shaderSource(shader, source);
      ctx.compileShader(shader);
      return ctx.getShaderParameter(shader, ctx.COMPILE_STATUS) ? shader : null;
    };
    const vertex = compile(ctx.VERTEX_SHADER, GLOBE_VERTEX_SHADER);
    const fragment = compile(ctx.FRAGMENT_SHADER, GLOBE_FRAGMENT_SHADER);
    const program = ctx.createProgram();
    if (!vertex || !fragment || !program) {
      setMode('fallback');
      return;
    }
    ctx.attachShader(program, vertex);
    ctx.attachShader(program, fragment);
    ctx.linkProgram(program);
    if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) {
      setMode('fallback');
      return;
    }
    ctx.useProgram(program);
    const buffer = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);
    const aPos = ctx.getAttribLocation(program, 'aPos');
    ctx.enableVertexAttribArray(aPos);
    ctx.vertexAttribPointer(aPos, 2, ctx.FLOAT, false, 0, 0);
    const uTex = ctx.getUniformLocation(program, 'uTex');
    const uLon0 = ctx.getUniformLocation(program, 'uLon0');
    const uLat0 = ctx.getUniformLocation(program, 'uLat0');
    ctx.enable(ctx.BLEND);
    ctx.blendFunc(ctx.SRC_ALPHA, ctx.ONE_MINUS_SRC_ALPHA);

    const resize = () => {
      const cssSize = Math.min(900, canvas.clientWidth || 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssSize * dpr);
      const h = Math.round((Math.min(900, canvas.clientHeight || cssSize) * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();

    let rafId: number | null = null;
    let lastTime = 0;
    let inView = true;
    let texReady = false;

    const draw = () => {
      ctx.clearColor(0, 0, 0, 0);
      ctx.clear(ctx.COLOR_BUFFER_BIT);
      const toRad = Math.PI / 180;
      ctx.uniform1f(uLon0, orientation.current.lon * toRad);
      ctx.uniform1f(uLat0, orientation.current.lat * toRad);
      ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4);
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = lastTime ? Math.min(now - lastTime, 100) : 16;
      lastTime = now;
      const anim = animation.current;
      if (anim) {
        const t = Math.min((now - anim.start) / 550, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        const dLon = wrapLon(anim.toLon - anim.fromLon);
        orientation.current = {
          lon: wrapLon(anim.fromLon + dLon * eased),
          lat: anim.fromLat + (anim.toLat - anim.fromLat) * eased,
        };
        if (t >= 1) animation.current = null;
      } else if (
        spinning.current &&
        !drag.current &&
        !hoverRef.current &&
        selectionRef.current === GLOBAL &&
        !reducedMotion.current
      ) {
        orientation.current.lon = wrapLon(orientation.current.lon + (dt / 1000) * 2.2);
      }
      if (texReady) draw();
      positionDots();
    };

    const start = () => {
      if (rafId === null && !document.hidden && inView) {
        lastTime = 0;
        rafId = requestAnimationFrame(frame);
      }
    };
    const stop = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    // A lost WebGL context (GPU reset, too many live contexts) would leave
    // a cleared, empty disc. Degrade to the static fallback instead:
    // stop drawing and let the baked sphere + chip row take over.
    const onContextLost = (event: Event) => {
      event.preventDefault();
      stop();
      setMode('fallback');
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        if (inView) start();
        else stop();
      },
      { threshold: 0 },
    );
    observer.observe(art);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    const img = new Image();
    img.onload = () => {
      const texture = ctx.createTexture();
      if (!texture) {
        setMode('fallback');
        return;
      }
      ctx.activeTexture(ctx.TEXTURE0);
      ctx.bindTexture(ctx.TEXTURE_2D, texture);
      ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, 1);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, img);
      const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      if (isWebGL2) {
        ctx.generateMipmap(ctx.TEXTURE_2D);
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.REPEAT);
      } else {
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      }
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
      ctx.uniform1i(uTex, 0);
      texReady = true;
      setMode('live');
      start();
    };
    img.onerror = () => setMode('fallback');
    img.src = '/earth-night-equirect.webp';

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      observer.disconnect();
      resizeObserver.disconnect();
    };
    // regions and positionDots read only refs plus the stable server prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'live' || event.button !== 0) return;
    animation.current = null;
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lon: orientation.current.lon,
      lat: orientation.current.lat,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.add('is-dragging');
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const degPerPx = 180 / (rect.width * 0.92);
    const lat = Math.max(-70, Math.min(70, current.lat + (event.clientY - current.y) * degPerPx));
    orientation.current = {
      lon: wrapLon(current.lon - (event.clientX - current.x) * degPerPx),
      lat,
    };
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) {
      drag.current = null;
      spinning.current = true;
    }
    event.currentTarget.classList.remove('is-dragging');
  };

  positionDots();

  return (
    <>
      <div
        ref={artRef}
        className={`gi-home-art${mode === 'live' ? ' is-live' : ''}`}
        aria-hidden="true"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerEnter={() => {
          hoverRef.current = true;
        }}
        onPointerLeave={() => {
          hoverRef.current = false;
        }}
      >
        <div className="gi-home-globe">
          <div className="gi-home-globe-atmo" />
          <div className="gi-home-globe-sphere" />
          <canvas ref={canvasRef} className="gi-home-globe-canvas" />
          <div className="gi-home-globe-shade" />
          <div className="gi-home-globe-rim" />
        </div>
        <span className="gi-home-orbit gi-home-orbit--a" />
        <span className="gi-home-orbit gi-home-orbit--b" />
      </div>

      <div className={`gi-home-hotspots${mode === 'fallback' ? ' is-fallback' : ''}`}>
        {regions.map((region) => {
          const geo = REGION_GEO[region.id];
          const spot = geo ? projectRegion(geo.lat, geo.lon) : { x: 50, y: 50, visible: false };
          const isOn = selection === region.id;
          return (
            <button
              key={region.id}
              ref={(el) => {
                if (el) dotRefs.current.set(region.id, el);
                else dotRefs.current.delete(region.id);
              }}
              type="button"
              data-region={region.id}
              className={`gi-home-heat-dot${isOn ? ' is-on' : ''}${spot.visible ? '' : ' is-far'}`}
              style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
              aria-label={region.name}
              aria-pressed={isOn}
              onClick={() => toggleSelected(region.id)}
              onPointerEnter={() => {
                hoverRef.current = true;
              }}
              onPointerLeave={() => {
                hoverRef.current = false;
              }}
              onFocus={() => {
                hoverRef.current = true;
              }}
              onBlur={() => {
                hoverRef.current = false;
              }}
            >
              <span className="gi-home-heat-dot-core" aria-hidden="true" />
              <span className="gi-home-heat-dot-label" aria-hidden="true">
                {region.name}
              </span>
            </button>
          );
        })}
      </div>
    </>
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
