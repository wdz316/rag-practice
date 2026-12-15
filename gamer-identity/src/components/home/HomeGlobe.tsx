'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface GlobeCityGame {
  name: string;
  share: number;
}

export interface GlobeCity {
  id: string;
  name: string;
  share: number;
  lat: number;
  lon: number;
  players: number;
  games: GlobeCityGame[];
}

export interface HomeGlobeLabels {
  note: string;
  demo: string;
  panelTitle: string;
  aria: string;
  global: string;
  share: string;
  cityPlayers: string;
  totalHoursLabel: string;
  topGames: string;
  topCities: string;
  peopleUnit: string;
  threshold: string;
  hint: string;
  pick: string;
  summary: string;
  hoursUnit: string;
  titlesUnit: string;
}

/**
 * 第二屏地球主视觉（M7 定稿方向）。
 *
 * - 底图 NASA Black Marble 夜光，城市灯光保留暖色；大气外发光改成苔绿
 *   (#8FC79B → #D9F2DE)，不再偏蓝。
 * - 12 座城市点位是真实 <button>（≥44px、键盘可达），点开演示面板看城市
 *   占比、示例玩家数与 Top 3 游戏；达到 HOME_CITY_MIN_PLAYERS 的城市才会
 *   被传入渲染；百分点位转到球背面时隐藏（is-far），点城市自动转到正面。
 *   面板数据来自 homeDemoData（示例数据，仅首页引用，不得进入档案页），
 *   常驻「演示数据 · 上线后接真实数据」标注与城市级样本门槛说明。
 * - 性能与降级：
 *   1) 首屏不初始化 WebGL：IntersectionObserver 在读者滚动后、第二屏距视口
 *      ≤300px 才挂载 canvas；首屏 1440×900 下 canvas 不存在。文字、点位和
 *      2D 静态球体照常 SSR 可访问。
 *   2) prefers-reduced-motion: reduce：不惯性滑行，只画静态帧，无循环 rAF。
 *   3) 页面隐藏或地球滚出视口时停止 rAF；DPI 上限 2。
 *   4) WebGL 不可用：降级为 2D 球体（静态夜光贴图 + 苔绿渐变光晕），
 *      同样按经纬度投影 12 座城市按钮。
 */
const GLOBE_LAT0 = 20;
const GLOBE_LON0 = 105;
const DISC_RADIUS_PCT = 50;

export function projectGlobePoint(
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
    x: 50 + DISC_RADIUS_PCT * x,
    y: 50 - DISC_RADIUS_PCT * yUp,
    z,
    visible: z > 0,
  };
}

function wrapLon(lon: number) {
  return ((((lon + 540) % 360) + 360) % 360) - 180;
}

function clampLat(lat: number) {
  return Math.max(-85, Math.min(85, lat));
}

export const GLOBE_VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vPos;
void main() {
  vPos = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/**
 * 苔绿 D 调色：夜光纹理保留暖色城市灯光，冷色洗染全部换成苔绿
 * (0.56, 0.78, 0.61) ≈ #8FC79B, 边缘菲涅尔更亮一档接近 #D9F2DE。
 */
export const GLOBE_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vPos;
uniform sampler2D uTex;
uniform float uLon0;
uniform float uLat0;
void main() {
  vec2 p = vPos;
  float r2 = dot(p, p);
  float rim = sqrt(r2);
  if (r2 > 1.0) {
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
  // Lift the night side a touch, keep warm city lights warm.
  vec3 lifted = col * 1.28;
  float hi = smoothstep(0.45, 0.95, lum);
  col = mix(lifted, col * 1.22, hi * 0.85);
  float grey = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(grey), col, 0.8);
  col = (col - 0.5) * 1.08 + 0.5;
  col.b *= 0.72;
  vec3 n = vec3(sx, sy, sz);
  vec3 sunDir = normalize(vec3(0.75, 0.38, 0.45));
  float ndl = dot(n, sunDir);
  float term = exp(-abs(ndl) * 5.0);
  // Warm terminator keeps city-lights character.
  col += vec3(0.55, 0.28, 0.08) * term * 0.05 * (1.0 - hi);
  // Cool ambient wash replaced by moss (D palette), no blue cast.
  col += vec3(0.56, 0.78, 0.61) * smoothstep(0.1, 0.9, ndl) * 0.05;
  col *= 0.78 + 0.22 * sz;
  float fres = pow(1.0 - sz, 2.2);
  col += vec3(0.71, 0.86, 0.75) * fres * 0.18;
  float aa = 1.0 - smoothstep(0.985, 1.0, rim);
  gl_FragColor = vec4(col, aa);
}
`;

type GlobeMode = 'pending' | 'live' | 'fallback';

export function HomeGlobe({
  cities,
  totalHours,
  labels,
}: {
  cities: GlobeCity[];
  totalHours: number;
  labels: HomeGlobeLabels;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const artRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotRefs = useRef(new Map<string, HTMLButtonElement>());
  const wakeRef = useRef<(() => void) | null>(null);
  const reducedRef = useRef(false);

  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<GlobeMode>('pending');
  const [selected, setSelected] = useState<string | null>(null);

  const orientation = useRef({ lon: GLOBE_LON0, lat: GLOBE_LAT0 });
  const animation = useRef<{ fromLon: number; fromLat: number; toLon: number; toLat: number; start: number } | null>(null);
  const velocity = useRef({ lon: 0, lat: 0 });
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    startLon: number;
    startLat: number;
    moved: boolean;
    samples: { t: number; lon: number; lat: number }[];
  } | null>(null);
  const prevSelected = useRef<string | null>(null);

  const positionDots = useCallback(() => {
    const { lon, lat } = orientation.current;
    const art = artRef.current;
    if (art) {
      // 暴露当前视角，便于验证“点击城市后转到正面的角度误差”。
      art.dataset.lon = lon.toFixed(2);
      art.dataset.lat = lat.toFixed(2);
    }
    for (const city of cities) {
      const el = dotRefs.current.get(city.id);
      if (!el) continue;
      const spot = projectGlobePoint(city.lat, city.lon, lat, lon);
      el.style.left = `${spot.x.toFixed(2)}%`;
      el.style.top = `${spot.y.toFixed(2)}%`;
      el.classList.toggle('is-far', !spot.visible);
      el.classList.toggle('is-label-left', spot.x > 66);
      el.dataset.z = spot.z.toFixed(3);
    }
  }, [cities]);

  const startAnimation = useCallback(
    (target: { lon: number; lat: number }) => {
      velocity.current = { lon: 0, lat: 0 };
      if (reducedRef.current) {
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
    },
    [positionDots],
  );

  // Reduced-motion preference.
  useEffect(() => {
    reducedRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  // Lazy mount: keep the first screen free of WebGL/canvas. Only arm the
  // observer after the reader has scrolled, then initialise when screen two is
  // within 300px of the viewport.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let io: IntersectionObserver | null = null;
    const arm = () => {
      if (io) return;
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setMounted(true);
            io?.disconnect();
            io = null;
          }
        },
        { rootMargin: '300px 0px' },
      );
      io.observe(el);
    };
    const onScroll = () => {
      if (window.scrollY > 120) {
        arm();
        window.removeEventListener('scroll', onScroll);
      }
    };
    if (window.scrollY > 120) arm();
    else window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      io?.disconnect();
    };
  }, []);

  // Turning toward a selected city (and back to the default view on clear).
  useEffect(() => {
    if (selected === prevSelected.current) return;
    prevSelected.current = selected;
    const target =
      selected === null
        ? { lon: GLOBE_LON0, lat: GLOBE_LAT0 }
        : cities.find((city) => city.id === selected);
    if (!target) return;
    startAnimation({ lon: target.lon, lat: target.lat });
  }, [selected, cities, startAnimation]);

  // WebGL globe: mounts only once `mounted` is true.
  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    const art = artRef.current;
    if (!canvas || !art) return;
    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    try {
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
        !reducedRef.current &&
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
      const cssSize = Math.max(1, art.clientWidth || 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssSize * dpr);
      const h = Math.round((art.clientHeight || cssSize) * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.viewport(0, 0, canvas.width, canvas.height);
      // Redraw immediately once the texture is ready (single static frame is
      // enough under reduced motion; wake draws exactly one frame at rest).
      if (texReady) draw();
      wake();
    };
    resize();
    document.addEventListener('visibilitychange', onVisibility);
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
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
      ctx.uniform1i(uTex, 0);
      texReady = true;
      setMode('live');
      // One frame at rest; no loop is scheduled unless the reader interacts.
      draw();
      if (reducedRef.current) positionDots();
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
    // Cities read only the stable prop; positionDots is ref-driven.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  // Keep dots aligned if cities re-render (locale switch).
  useEffect(() => {
    positionDots();
  }, [positionDots]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'live' || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.gi-m7-globe-dot')) return;
    animation.current = null;
    velocity.current = { lon: 0, lat: 0 };
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startLon: orientation.current.lon,
      startLat: orientation.current.lat,
      moved: false,
      samples: [{ t: performance.now(), lon: orientation.current.lon, lat: orientation.current.lat }],
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      current.moved = true;
      event.currentTarget.classList.add('is-dragging');
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const degPerPx = 180 / rect.width;
    const lon = wrapLon(current.startLon - dx * degPerPx);
    const lat = clampLat(current.startLat + dy * degPerPx);
    orientation.current = { lon, lat };
    const now = performance.now();
    current.samples.push({ t: now, lon, lat });
    while (current.samples.length > 2 && now - current.samples[0].t > 100) {
      current.samples.shift();
    }
    positionDots();
    wakeRef.current?.();
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>, applyInertia: boolean) => {
    const current = drag.current;
    event.currentTarget.classList.remove('is-dragging');
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    velocity.current = { lon: 0, lat: 0 };
    if (!applyInertia || !current.moved || reducedRef.current) return;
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
        setSelected(null);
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

  const activeCity = selected ? cities.find((city) => city.id === selected) ?? null : null;
  const topCities = [...cities]
    .sort((a, b) => b.share - a.share || a.id.localeCompare(b.id))
    .slice(0, 8);
  const formatNum = (value: number) => value.toLocaleString('en-US');

  return (
    <div
      ref={rootRef}
      className={`gi-m7-globe-col${mode === 'live' ? ' is-live' : ''}${mode === 'fallback' ? ' is-fallback' : ''}`}
      data-globe-mode={mounted ? mode : 'pending'}
    >
      <div
        ref={artRef}
        className="gi-m7-globe-art"
        tabIndex={mode === 'live' ? 0 : -1}
        role="img"
        aria-label={labels.aria}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => endDrag(event, true)}
        onPointerCancel={(event) => endDrag(event, false)}
        onKeyDown={onKeyDown}
      >
        <div className="gi-m7-globe-atmo" aria-hidden="true" />
        <div className="gi-m7-globe-sphere" aria-hidden="true" />
        {mounted ? <canvas ref={canvasRef} className="gi-m7-globe-canvas" aria-hidden="true" /> : null}
        <div className="gi-m7-globe-shade" aria-hidden="true" />
        <div className="gi-m7-globe-rim" aria-hidden="true" />

        {cities.map((city) => {
          const spot = projectGlobePoint(city.lat, city.lon);
          const isOn = selected === city.id;
          return (
            <button
              key={city.id}
              ref={(el) => {
                if (el) dotRefs.current.set(city.id, el);
                else dotRefs.current.delete(city.id);
              }}
              type="button"
              data-city={city.id}
              className={`gi-m7-globe-dot${isOn ? ' is-on' : ''}${spot.visible ? '' : ' is-far'}${spot.x > 66 ? ' is-label-left' : ''}`}
              style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
              aria-label={`${city.name} · ${city.share}% ${labels.share} · ${formatNum(city.players)} ${labels.peopleUnit}`}
              aria-pressed={isOn}
              onClick={(event) => {
                event.stopPropagation();
                setSelected(isOn ? null : city.id);
              }}
            >
              <span className="gi-m7-globe-dot-core" aria-hidden="true" />
              <span className="gi-m7-globe-dot-label" aria-hidden="true">
                {city.name}
              </span>
            </button>
          );
        })}
        <span className="gi-m7-globe-hint" aria-hidden="true">
          {labels.hint}
        </span>
      </div>

      <p className="gi-m7-globe-note">
        <i aria-hidden="true" />
        {labels.note}
      </p>

      <aside className="gi-m7-heat-panel" aria-live="polite">
        <div className="gi-m7-heat-panel-head">
          <span className="gi-m7-heat-panel-title">{labels.panelTitle}</span>
          <span className="gi-m7-heat-panel-demo">{labels.demo}</span>
        </div>
        {activeCity ? (
          <>
            <div className="gi-m7-heat-panel-city">
              <b>{activeCity.name}</b>
              <span>{labels.share} {activeCity.share}%</span>
            </div>
            <div className="gi-m7-heat-panel-fig">
              <span>{formatNum(activeCity.players)}</span>
              <small>{labels.cityPlayers}</small>
            </div>
            <p className="gi-m7-heat-panel-sub">{labels.topGames}</p>
            <ul className="gi-m7-heat-panel-list">
              {activeCity.games.map((game) => (
                <li key={game.name}>
                  <span className="gi-m7-heat-panel-game">{game.name}</span>
                  <span className="gi-m7-heat-panel-bar" aria-hidden="true">
                    <i style={{ width: `${game.share}%` }} />
                  </span>
                  <b>{game.share}%</b>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <div className="gi-m7-heat-panel-fig">
              <span>{formatNum(totalHours)}</span>
              <small>h · {labels.totalHoursLabel}</small>
            </div>
            <p className="gi-m7-heat-panel-sub">{labels.summary}</p>
          </>
        )}
        {/* 城市 Top 8 始终可点（密集簇的可靠入口）；当前选中行 is-active + aria-pressed。 */}
        <p className="gi-m7-heat-panel-sub gi-m7-heat-panel-sub--cities">{labels.topCities}</p>
        <ul className="gi-m7-heat-panel-cities">
          {topCities.map((city) => {
            const isActive = selected === city.id;
            return (
              <li key={city.id}>
                <button
                  type="button"
                  className={`gi-m7-heat-panel-city-row${isActive ? ' is-active' : ''}`}
                  aria-pressed={isActive}
                  aria-label={`${city.name} · ${city.share}% ${labels.share} · ${formatNum(city.players)} ${labels.peopleUnit}`}
                  onClick={() => setSelected(isActive ? null : city.id)}
                >
                  <span title={city.name}>{city.name}</span>
                  <b>{city.share}%</b>
                  <em>{formatNum(city.players)} {labels.peopleUnit}</em>
                </button>
              </li>
            );
          })}
        </ul>
        {activeCity ? null : <p className="gi-m7-heat-panel-pick">{labels.pick}</p>}
        <p className="gi-m7-heat-panel-threshold">{labels.threshold}</p>
        <p className="gi-m7-heat-panel-note">{labels.note}</p>
      </aside>
    </div>
  );
}
