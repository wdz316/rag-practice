'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

export type HeatGame = { name: string; share: number; coverUrl: string | null };
export type HeatRegion = { id: string; name: string; nameAlt: string; share: number; games: HeatGame[] };
export type HeatLabels = {
  demo: string;
  global: string;
  shareLabel: string;
  hourUnit: string;
  hottest: string;
  topRegion: string;
  regionsLine: string;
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
 * moves only with free drag (plus its inertia glide), keyboard steps and
 * the click-to-region animation — it never drifts back on its own, so any
 * orientation the user leaves the globe at is where it stays. The default
 * centre (105°, 20°) faces Asia. Region coordinates stay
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
  // Graphite grade: lift the night side, gentle contrast, slight
  // desaturation, and only a faint cold limb — ambient light, never neon.
  vec3 lifted = col * 1.28;
  float hi = smoothstep(0.45, 0.95, lum);
  col = mix(lifted, col * 1.22, hi * 0.85);
  float grey = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(grey), col, 0.72);
  col = (col - 0.5) * 1.08 + 0.5;
  col.b *= 0.72;
  vec3 n = vec3(sx, sy, sz);
  vec3 sunDir = normalize(vec3(0.75, 0.38, 0.45));
  float ndl = dot(n, sunDir);
  float term = exp(-abs(ndl) * 5.0);
  col += vec3(0.55, 0.28, 0.08) * term * 0.05 * (1.0 - hi);
  col += vec3(0.20, 0.30, 0.40) * smoothstep(0.1, 0.9, ndl) * 0.04;
  col *= 0.78 + 0.22 * sz;
  float fres = pow(1.0 - sz, 2.2);
  col += vec3(0.45, 0.60, 0.75) * fres * 0.08;
  // One pixel of alpha antialiasing at the limb; still exactly 0 outside.
  float aa = 1.0 - smoothstep(0.99, 1.0, rim);
  gl_FragColor = vec4(col, aa);
}
`;

function wrapLon(lon: number) {
  return ((((lon + 540) % 360) + 360) % 360) - 180;
}

/** Vertical travel stops 5° short of the poles so the disc never flips. */
function clampLat(lat: number) {
  return Math.max(-85, Math.min(85, lat));
}

type GlobeMode = 'pending' | 'live' | 'fallback';

export function HeatHotspots({
  regions,
  hint = '拖动旋转 · 点城市查看数据',
}: {
  regions: HeatRegion[];
  hint?: string;
}) {
  const selection = useHeatSelection();
  const [mode, setMode] = useState<GlobeMode>('pending');
  const artRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotRefs = useRef(new Map<string, HTMLButtonElement>());
  const orientation = useRef({ lon: GLOBE_LON0, lat: GLOBE_LAT0 });
  const animation = useRef<{ fromLon: number; fromLat: number; toLon: number; toLat: number; start: number } | null>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    startLon: number;
    startLat: number;
    moved: boolean;
    samples: { t: number; lon: number; lat: number }[];
  } | null>(null);
  // Inertia glide after a flick release, in degrees per second. Zero at
  // rest; the globe holds whatever orientation it was left at.
  const velocity = useRef({ lon: 0, lat: 0 });
  // Set by the WebGL effect: schedules one RAF frame on demand. Null in
  // fallback mode, where the globe is a static disc.
  const wakeRef = useRef<(() => void) | null>(null);
  const prevSelection = useRef(selection);
  const reducedMotion = useRef(false);

  const positionDots = () => {
    const { lon, lat } = orientation.current;
    const artEl = artRef.current;
    if (artEl) {
      artEl.dataset.lon = lon.toFixed(2);
      artEl.dataset.lat = lat.toFixed(2);
    }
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

  const startAnimation = (target: { lon: number; lat: number }) => {
    velocity.current = { lon: 0, lat: 0 };
    if (reducedMotion.current) {
      orientation.current = { lon: wrapLon(target.lon), lat: clampLat(target.lat) };
      animation.current = null;
      positionDots();
      wakeRef.current?.();
      return;
    }
    animation.current = {
      fromLon: orientation.current.lon,
      fromLat: orientation.current.lat,
      toLon: target.lon,
      toLat: target.lat,
      start: performance.now(),
    };
    wakeRef.current?.();
  };

  useEffect(() => {
    if (selection === prevSelection.current) return;
    prevSelection.current = selection;
    const target =
      selection === GLOBAL
        ? { lon: GLOBE_LON0, lat: GLOBE_LAT0 }
        : REGION_GEO[selection];
    if (!target) return;
    // Turning to a region animates once, then unlocks: the user can drag
    // away freely afterwards and the panel keeps the selection.
    startAnimation(target);
    // startAnimation reads only refs; the selection change is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

    // The RAF loop runs only while something is moving — a drag, an
    // inertia glide or a click-to-region animation. At rest the last
    // drawn frame simply stays on screen; nothing pulls the view centre
    // back toward a resting orientation. wake() (published on wakeRef)
    // schedules a single frame on demand for steps and jumps.
    const isMoving = () =>
      animation.current !== null ||
      drag.current !== null ||
      velocity.current.lon !== 0 ||
      velocity.current.lat !== 0;

    const frame = (now: number) => {
      rafId = null;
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
        !drag.current &&
        !reducedMotion.current &&
        (velocity.current.lon !== 0 || velocity.current.lat !== 0)
      ) {
        const dtSec = dt / 1000;
        orientation.current.lon = wrapLon(orientation.current.lon + velocity.current.lon * dtSec);
        const nextLat = orientation.current.lat + velocity.current.lat * dtSec;
        const clampedLat = clampLat(nextLat);
        orientation.current.lat = clampedLat;
        if (clampedLat !== nextLat) velocity.current.lat = 0;
        velocity.current.lon *= 0.94;
        velocity.current.lat *= 0.94;
        if (Math.abs(velocity.current.lon) < 2) velocity.current.lon = 0;
        if (Math.abs(velocity.current.lat) < 2) velocity.current.lat = 0;
      }
      if (texReady) draw();
      positionDots();
      if (isMoving() && !document.hidden && inView) {
        rafId = requestAnimationFrame(frame);
      }
    };

    const wake = () => {
      if (rafId === null && texReady && !document.hidden && inView) {
        lastTime = 0;
        rafId = requestAnimationFrame(frame);
      }
    };
    wakeRef.current = wake;
    const stop = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      lastTime = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : wake());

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
      wake();
    };
    resize();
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
        if (inView) wake();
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
      wake();
    };
    img.onerror = () => setMode('fallback');
    img.src = '/earth-night-equirect.webp';

    return () => {
      stop();
      if (wakeRef.current === wake) wakeRef.current = null;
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
    // A press that starts on a region dot belongs to the dot's own click
    // logic, never to a globe drag.
    if ((event.target as HTMLElement).closest('.gi-home-heat-dot')) return;
    animation.current = null;
    velocity.current = { lon: 0, lat: 0 };
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startLon: orientation.current.lon,
      startLat: orientation.current.lat,
      moved: false,
      samples: [
        { t: performance.now(), lon: orientation.current.lon, lat: orientation.current.lat },
      ],
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    // Under 4px of travel this is a click, not a drag: the view does not
    // move and no inertia is earned.
    if (!current.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      current.moved = true;
      event.currentTarget.classList.add('is-dragging');
    }
    // One disc diameter of travel turns the view ~180°, linear — the
    // surface stays glued to the pointer with no easing curve.
    const rect = event.currentTarget.getBoundingClientRect();
    const degPerPx = 180 / (rect.width * 0.92);
    const lon = wrapLon(current.startLon - dx * degPerPx);
    const lat = clampLat(current.startLat + dy * degPerPx);
    orientation.current = { lon, lat };
    const now = performance.now();
    current.samples.push({ t: now, lon, lat });
    while (current.samples.length > 2 && now - current.samples[0].t > 100) {
      current.samples.shift();
    }
    wakeRef.current?.();
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>, applyInertia: boolean) => {
    const current = drag.current;
    event.currentTarget.classList.remove('is-dragging');
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    velocity.current = { lon: 0, lat: 0 };
    if (!applyInertia || !current.moved || reducedMotion.current) return;
    // Glide on from the average angular velocity over the last 100ms.
    // A pointer held still before release (last sample long past) earns
    // no glide, so the globe stops exactly where it was let go.
    const now = performance.now();
    const samples = current.samples.filter((sample) => now - sample.t <= 100);
    if (samples.length < 2) return;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dtSec = (last.t - first.t) / 1000;
    if (dtSec < 0.03 || now - last.t > 80) return;
    const clampVelocity = (value: number) => Math.max(-900, Math.min(900, value));
    velocity.current = {
      lon: clampVelocity(wrapLon(last.lon - first.lon) / dtSec),
      lat: clampVelocity((last.lat - first.lat) / dtSec),
    };
    wakeRef.current?.();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (mode !== 'live') return;
    const step = event.shiftKey ? 15 : 5;
    let lon = orientation.current.lon;
    let lat = orientation.current.lat;
    switch (event.key) {
      case 'ArrowRight':
        lon -= step;
        break;
      case 'ArrowLeft':
        lon += step;
        break;
      case 'ArrowDown':
        lat = clampLat(lat + step);
        break;
      case 'ArrowUp':
        lat = clampLat(lat - step);
        break;
      case 'Home':
        event.preventDefault();
        startAnimation({ lon: GLOBE_LON0, lat: GLOBE_LAT0 });
        return;
      default:
        return;
    }
    event.preventDefault();
    animation.current = null;
    velocity.current = { lon: 0, lat: 0 };
    orientation.current = { lon: wrapLon(lon), lat };
    positionDots();
    wakeRef.current?.();
  };

  positionDots();

  return (
    <>
      <div
        ref={artRef}
        className={`gi-home-art${mode === 'live' ? ' is-live' : ''}`}
        tabIndex={mode === 'live' ? 0 : -1}
        aria-label={hint}
        title={mode === 'live' ? hint : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => endDrag(event, true)}
        onPointerCancel={(event) => endDrag(event, false)}
        onKeyDown={onKeyDown}
      >
        <svg className="gi-home-arcs" viewBox="0 0 900 900" fill="none" aria-hidden="true">
          <ellipse cx="450" cy="450" rx="392" ry="150" stroke="rgba(150,205,240,.16)" strokeDasharray="2 7" transform="rotate(-18 450 450)" />
          <ellipse cx="450" cy="450" rx="360" ry="120" stroke="rgba(150,205,240,.10)" strokeDasharray="1 9" transform="rotate(24 450 450)" />
          <ellipse cx="450" cy="450" rx="410" ry="310" stroke="rgba(150,205,240,.07)" />
        </svg>
        <div className="gi-home-globe">
          <div className="gi-home-globe-atmo" />
          <div className="gi-home-globe-sphere" />
          <canvas ref={canvasRef} className="gi-home-globe-canvas" aria-hidden="true" />
          <div className="gi-home-globe-shade" />
          <div className="gi-home-globe-rim" />
        </div>
        <span className="gi-home-hint" aria-hidden="true">
          {hint}
        </span>

      </div>

      <div className={`gi-home-hotspots${mode === 'fallback' ? ' is-fallback' : ''}`}>
        {regions.map((region) => {
          const geo = REGION_GEO[region.id];
          const spot = geo ? projectRegion(geo.lat, geo.lon) : { x: 50, y: 50, visible: false };
          const isOn = selection === region.id;
          const isAnchor = region.id === (selection === GLOBAL ? 'asia' : selection);
          return (
            <button
              key={region.id}
              ref={(el) => {
                if (el) dotRefs.current.set(region.id, el);
                else dotRefs.current.delete(region.id);
              }}
              type="button"
              data-region={region.id}
              className={`gi-home-heat-dot${isOn ? ' is-on' : ''}${isAnchor ? ' is-anchor' : ''}${spot.visible ? '' : ' is-far'}`}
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
    </>
  );
}

/**
 * Floating HUD card pinned beside the disc centre: the selected region's
 * demo figures, or the global summary before any selection. Shares are
 * demo data and stay pill-labelled on the card; the hours figure is the
 * region share of this player's real total, shown under that same label.
 * The card only reads the shared selection — it never moves on its own
 * when the globe is dragged away from a selected region.
 */
export function HeatHud({
  regions,
  labels,
  totalHours,
}: {
  regions: HeatRegion[];
  labels: HeatLabels;
  totalHours: number;
}) {
  const selection = useHeatSelection();
  const region =
    selection === GLOBAL ? null : regions.find((entry) => entry.id === selection) ?? null;
  const topRegion = [...regions].sort((a, b) => b.share - a.share)[0];
  const topGame = region
    ? [...region.games].sort((a, b) => b.share - a.share)[0]
    : null;

  const sparkValues = region ? region.games.map((entry) => entry.share) : regions.map((entry) => entry.share);
  const sparkMax = Math.max(...sparkValues, 1);
  const sparkPoints = sparkValues
    .map((value, index) => {
      const x = sparkValues.length > 1 ? (index * 214) / (sparkValues.length - 1) : 107;
      const y = 30 - (value / sparkMax) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const hours = Math.round(region ? (totalHours * region.share) / 100 : totalHours);

  return (
    <aside className="gi-home-hud" aria-live="polite">
      <span className="gi-home-demo-pill">{labels.demo}</span>
      <div className="gi-home-hud-head">
        <span className="gi-home-hud-name">
          <i className="gi-home-hud-dot" aria-hidden="true" />
          <b>{region ? region.name : labels.global}</b>
          <span aria-hidden="true">· {region ? region.nameAlt : 'GLOBAL'}</span>
        </span>
        <span className="gi-home-hud-head-right">
          {region ? (
            <span className="gi-home-hud-share">{region.share}%</span>
          ) : (
            <span className="gi-home-hud-share">{labels.regionsLine}</span>
          )}
          {region ? (
            <button
              type="button"
              className="gi-home-hud-reset"
              aria-label={labels.global}
              onClick={() => setSelected(GLOBAL)}
            >
              ×
            </button>
          ) : null}
        </span>
      </div>
      <span className="gi-home-sr">
        {region ? `${region.share}% ${labels.shareLabel}` : labels.regionsLine}
      </span>
      <p className="gi-home-hud-big">
        {hours.toLocaleString('en-US')}
        <small>{labels.hourUnit}</small>
      </p>
      <p className="gi-home-hud-row">
        <span>{region ? labels.hottest : labels.topRegion}</span>
        <b>{region ? topGame?.name : `${topRegion.name} ${topRegion.share}%`}</b>
      </p>
      <svg
        className="gi-home-hud-spark"
        viewBox="0 0 214 34"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline
          points={sparkPoints}
          fill="none"
          stroke="rgba(143,211,255,.75)"
          strokeWidth="1.4"
        />
        <polygon
          points={`${sparkPoints} 214,34 0,34`}
          fill="rgba(143,211,255,.10)"
          stroke="none"
        />
      </svg>
    </aside>
  );
}
