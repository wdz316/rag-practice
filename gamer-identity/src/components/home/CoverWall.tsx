'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  HOME_DEMO_DEFAULT_INDEX,
  HOME_DEMO_GAMES,
  HOME_EMPTY_SLOT,
  homeDemoCoverUrl,
  homeDemoGameName,
  homeDemoPercent,
  type HomeDemoGame,
} from './homeDemoData';
import type { Locale } from '@/types/player';

export interface CoverWallLabels {
  slotTitle: string;
  slotSub: string;
  slotAria: string;
  spotTop: string;
  spotOnWall: string;
  achWord: string;
  noAch: string;
  /** 模板：含 {pct} 占位符，渲染时用 fill 替换。 */
  ofTotal: string;
  hoursUnit: string;
  hoursWord: string;
}

const ROWS = 12;
const PER = 10;
const HOME_POS = { x: 812, y: 150 };
const DEFAULT_GAME = HOME_DEMO_GAMES[HOME_DEMO_DEFAULT_INDEX];
/**
 * 中间断点（769–1279px）默认展框等比缩到 0.64 并让出标题/空槽/文案卡，
 * 避免 768–1100 默认展框压住空槽或 h1；1440 桌面与 ≤768 移动端不变。
 */
function frameScaleFor(width: number) {
  return width >= 769 && width <= 1279 ? 0.64 : 1;
}

function clamp(value: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, value));
}

/** 排漂移基位：与 M7 设计稿一致的逐排错位（%2 与 %3 组合）。 */
function rowBase(row: number) {
  return (row % 2 ? -78 : 0) + (row % 3 === 1 ? 34 : 0);
}

function fillTemplate(template: string, pct: number) {
  return template.replace('{pct}', String(pct));
}

/**
 * 预加载 + decode 目标封面：resolve(true) 仅当图片真正可绘制；404/解码失败
 * resolve(false)。结果 Image 保存在 decoded 里，换图时同 URL 走内存缓存不闪空。
 */
function loadAndDecodeCover(url: string, decoded: Map<string, HTMLImageElement>): Promise<boolean> {
  const cached = decoded.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const img = new window.Image();
    img.decoding = 'async';
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (ok) decoded.set(url, img);
      else decoded.delete(url);
      resolve(ok);
    };
    const handleLoad = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true), () => finish(false));
      } else {
        finish(true);
      }
    };
    img.onload = handleLoad;
    img.onerror = () => finish(false);
    img.src = url;
    if (img.complete) {
      if (img.naturalWidth > 0) handleLoad();
      else finish(false);
    }
  });
}

/**
 * 单张封面：未加载完成（尚未 complete）或 onError 时都显示同底色渐变占位 +
 * 游戏名首字；图片就绪后才淡入，任何情况下不留纯黑空洞或裂图图标。
 */
function CoverTile({
  game,
  locale,
  hoursWord,
  hot,
  onEnter,
  onLeave,
  onFocus,
  onBlur,
  onClick,
}: {
  game: HomeDemoGame;
  locale: Locale;
  hoursWord: string;
  hot: boolean;
  onEnter: (el: HTMLButtonElement) => void;
  onLeave: () => void;
  onFocus: (el: HTMLButtonElement) => void;
  onBlur: () => void;
  onClick: (el: HTMLButtonElement) => void;
}) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const name = homeDemoGameName(game, locale);

  useEffect(() => {
    const img = imgRef.current;
    if (!img || status !== 'loading') return;
    if (img.complete) {
      if (img.naturalWidth > 0) setStatus('loaded');
      else setStatus('failed');
    }
  }, [status]);

  return (
    <button
      type="button"
      className={`gi-m7-tile${hot ? ' is-hot' : ''}`}
      data-gi={HOME_DEMO_GAMES.indexOf(game)}
      data-ready={status === 'loaded' ? 'true' : 'false'}
      aria-label={`${name} · ${game.hours} ${hoursWord}`}
      onMouseEnter={(event) => onEnter(event.currentTarget)}
      onMouseLeave={onLeave}
      onFocus={(event) => onFocus(event.currentTarget)}
      onBlur={onBlur}
      onClick={(event) => onClick(event.currentTarget)}
    >
      <span className="gi-m7-tile-fallback" aria-hidden="true">
        {name.slice(0, 1)}
      </span>
      {status !== 'failed' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={homeDemoCoverUrl(game)}
          alt={name}
          width={616}
          height={353}
          loading="lazy"
          draggable={false}
          className={status === 'loaded' ? 'is-loaded' : undefined}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('failed')}
        />
      ) : null}
    </button>
  );
}

/**
 * 移动端空槽卡：窄屏下墙内空槽会飞出视口，改为在文案块内（副文案之下、
 * CTA 之上）渲染同款虚线卡。桌面端由 CSS 隐藏；保留呼吸动画、聚焦高亮
 * 与 aria-label（「你的位置，还没有档案」），同样可 Tab/点按。
 */
export function EmptySlotCard({
  title,
  sub,
  ariaLabel,
}: {
  title: string;
  sub: string;
  ariaLabel: string;
}) {
  const [hot, setHot] = useState(false);
  return (
    <button
      type="button"
      className={`gi-m7-empty gi-m7-empty-card${hot ? ' is-hot' : ''}`}
      aria-label={ariaLabel}
      onMouseEnter={() => setHot(true)}
      onMouseLeave={() => setHot(false)}
      onFocus={() => setHot(true)}
      onBlur={() => setHot(false)}
      onClick={() => setHot(true)}
    >
      <span className="gi-m7-empty-title">{title}</span>
      <span className="gi-m7-empty-sub">{sub}</span>
    </button>
  );
}

/**
 * 第一屏：3D 透视封面墙（12 排 × 10 列）+ 会走的展框。
 *
 * 层序从下往上：墙（stage）→ 鼠标聚光 → 顶部光带 → 暗化遮罩 → 颗粒 → 暗角
 * → 展框 → 顶栏/左下文案（children，服务端渲染，CTA 保持可点）。
 * 装饰层全部 pointer-events:none，只有封面、空槽和 CTA 可交互。
 *
 * 交互（与 M7 设计稿逐条对应）：悬停/聚焦/点按任意封面时展框 translate3d
 * 滑到该封面附近并放大展示名、时间、成就、占总时长百分比与大字小时数，
 * 整墙压暗（.focus），左下文案淡到 22%；移开 180ms 后归位到默认游戏
 * 「艾尔登法环」。换图先淡出（110ms）再换 src。空槽（第 7 排第 6 列）
 * 是可聚焦元素，聚焦时同样高亮但不搬展框。
 */
export function CoverWall({
  locale,
  labels,
  children,
}: {
  locale: Locale;
  labels: CoverWallLabels;
  children: ReactNode;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const wallRef = useRef<HTMLDivElement | null>(null);
  const spotRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const glossRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  const [frameGame, setFrameGame] = useState<HomeDemoGame>(DEFAULT_GAME);
  const [imgOut, setImgOut] = useState(false);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameFailed, setFrameFailed] = useState(false);
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const currentRef = useRef(HOME_DEMO_DEFAULT_INDEX);
  const hoverRef = useRef<string | null>(null);
  const focusRef = useRef<string | null>(null);
  const stickyRef = useRef(false);
  const homeTimer = useRef<number | null>(null);
  const fillTimer = useRef<number | null>(null);
  const fillSeq = useRef(0);
  const decodedRef = useRef(new Map<string, HTMLImageElement>());
  const frameImgRef = useRef<HTMLImageElement | null>(null);
  const mouseRef = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const reducedRef = useRef(false);

  const placeFrame = useCallback((x: number, y: number) => {
    const frame = frameRef.current;
    if (!frame) return;
    const width = sectionRef.current?.clientWidth ?? 1440;
    const scale = frameScaleFor(width);
    frame.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)${scale !== 1 ? ` scale(${scale})` : ''}`;
  }, []);

  const frameBounds = useCallback(() => {
    const section = sectionRef.current;
    const frame = frameRef.current;
    const width = section?.clientWidth ?? 1440;
    const height = section?.clientHeight ?? 900;
    const scale = frameScaleFor(width);
    const rawW = frame?.offsetWidth || 468;
    const rawH = frame?.offsetHeight || 366;
    const frameW = rawW * scale;
    const frameH = rawH * scale;
    const narrow = width < 760;
    return {
      width,
      height,
      frameW,
      frameH,
      scale,
      loX: narrow ? 16 : 24,
      // y 下限保证缩到 0.64 时上方 SPOTLIGHT 标签（34×scale）仍在 78px 顶栏之下；全尺寸桌面保持 120。
      loY: narrow ? 104 : scale < 1 ? 102 : 120,
      hiY: narrow ? Math.max(70, height - frameH - 150) : 430,
    };
  }, []);

  const placeHome = useCallback(() => {
    const b = frameBounds();
    if (b.scale < 1) {
      // 769–1279：缩到 0.64 后停在左上角（x=24, y=102，底边 336），
      // 横向让开空槽（≥584），纵向让开 eyebrow/h1（≥379/415）与文案卡。
      placeFrame(b.loX, b.loY);
      return;
    }
    placeFrame(clamp(HOME_POS.x, b.loX, Math.max(b.loX, b.width - b.frameW - b.loX)), clamp(HOME_POS.y, b.loY, b.hiY));
  }, [frameBounds, placeFrame]);

  /**
   * 换图节奏：先预加载并 decode 目标图，完成前保持上一张不动；decode 完成后
   * 才淡出 110ms 再切换。目标图 404/解码失败时切到该游戏并显示首字占位，
   * 全程都有占位兜底，不闪白、不留空洞框。
   */
  const fill = useCallback((index: number) => {
    const game = HOME_DEMO_GAMES[index];
    if (!game) return;
    if (fillTimer.current) window.clearTimeout(fillTimer.current);
    const seq = ++fillSeq.current;
    loadAndDecodeCover(homeDemoCoverUrl(game), decodedRef.current).then((ok) => {
      if (seq !== fillSeq.current) return;
      setImgOut(true);
      fillTimer.current = window.setTimeout(() => {
        if (seq !== fillSeq.current) return;
        setFrameGame(game);
        if (ok) {
          setFrameFailed(false);
          setFrameLoaded(true);
        } else {
          setFrameFailed(true);
          setFrameLoaded(false);
        }
        setImgOut(false);
      }, 110);
    });
  }, []);

  const goHome = useCallback(() => {
    if (homeTimer.current) window.clearTimeout(homeTimer.current);
    setHotKey(null);
    setPreviewing(false);
    stickyRef.current = false;
    placeHome();
    if (currentRef.current !== HOME_DEMO_DEFAULT_INDEX) {
      currentRef.current = HOME_DEMO_DEFAULT_INDEX;
      fill(HOME_DEMO_DEFAULT_INDEX);
    }
  }, [fill, placeHome]);

  const scheduleHome = useCallback(() => {
    if (stickyRef.current) return;
    if (homeTimer.current) window.clearTimeout(homeTimer.current);
    homeTimer.current = window.setTimeout(() => {
      if (!hoverRef.current && !focusRef.current && !stickyRef.current) goHome();
    }, 180);
  }, [goHome]);

  const previewTile = useCallback(
    (index: number, key: string, el: HTMLElement) => {
      if (homeTimer.current) window.clearTimeout(homeTimer.current);
      const section = sectionRef.current;
      if (!section) return;
      const sRect = section.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const b = frameBounds();
      const x = clamp(r.left - sRect.left + r.width / 2 - b.frameW / 2, b.loX, Math.max(b.loX, b.width - b.frameW - b.loX));
      const y = clamp(r.top - sRect.top + r.height / 2 - 120, b.loY, b.hiY);
      placeFrame(x, y);
      setHotKey(key);
      setPreviewing(true);
      if (currentRef.current !== index) {
        currentRef.current = index;
        fill(index);
      }
    },
    [fill, frameBounds, placeFrame],
  );

  const previewSlot = useCallback((key: string) => {
    if (homeTimer.current) window.clearTimeout(homeTimer.current);
    setHotKey(key);
    setPreviewing(true);
  }, []);

  const isTouch = useCallback(
    () => window.matchMedia('(hover: none)').matches,
    [],
  );

  // 初始归位 + 排入场（逐排延时清零透明度）+ 尺寸变化时归位。
  useEffect(() => {
    reducedRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    placeHome();
    const timers: number[] = [];
    rowRefs.current.forEach((row, i) => {
      if (!row) return;
      if (reducedRef.current) {
        row.style.opacity = '';
        return;
      }
      timers.push(window.setTimeout(() => { row.style.opacity = ''; }, 80 + i * 55));
    });
    const onResize = () => { if (!stickyRef.current && !hoverRef.current && !focusRef.current) placeHome(); };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [placeHome]);

  // 卸载时清掉换图/归位定时器并让在途 decode 失效。
  useEffect(() => () => {
    fillSeq.current += 1;
    if (homeTimer.current) window.clearTimeout(homeTimer.current);
    if (fillTimer.current) window.clearTimeout(fillTimer.current);
  }, []);

  // 排漂移 + 鼠标视差 + 展框 gloss 跟随：单条 rAF；reduced-motion 时整段跳过（静止）。
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const m = mouseRef.current;
      m.tx += (m.x - m.tx) * 0.06;
      m.ty += (m.y - m.ty) * 0.06;
      const wall = wallRef.current;
      if (wall) {
        // 短视口（高 < 890）时整墙随透视上移 110px，避免空槽与下移后的 h1 相交（与 CSS reduced 回退同一规则）。
        const section = sectionRef.current;
        const wallShiftY = section && window.innerWidth >= 769 && section.clientHeight < 890 ? -110 : 0;
        wall.style.transform = `rotateX(${(9 - m.ty * 2.2).toFixed(3)}deg) rotateY(${(-4 + m.tx * 2.6).toFixed(3)}deg) scale(1.04) translate3d(${(m.tx * 14).toFixed(2)}px, ${(wallShiftY + m.ty * 9).toFixed(2)}px, 0)`;
      }
      if (glossRef.current) {
        glossRef.current.style.setProperty('--gx', `${(m.tx * 90).toFixed(1)}px`);
      }
      const t = (now - t0) / 1000;
      rowRefs.current.forEach((row, i) => {
        if (!row) return;
        const d = i / ROWS;
        const shift = rowBase(i) + Math.sin(t * 0.26 + i * 0.7) * 6 * (0.3 + d) + m.tx * 22 * (0.25 + d);
        row.style.transform = `translate3d(${shift.toFixed(2)}px, 0, 0)`;
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const onSectionMouseMove = (event: React.MouseEvent<HTMLElement>) => {
    if (reducedRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    mouseRef.current.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    mouseRef.current.y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    spotRef.current?.style.setProperty('--mx', `${(event.clientX - rect.left).toFixed(1)}px`);
    spotRef.current?.style.setProperty('--my', `${(event.clientY - rect.top).toFixed(1)}px`);
  };

  const gameName = homeDemoGameName(frameGame, locale);
  const isTop = frameGame.appId === DEFAULT_GAME.appId;
  const metaText = `${frameGame.from}—${frameGame.to} · ${
    frameGame.achievementsTotal > 0
      ? `${frameGame.achievements}/${frameGame.achievementsTotal} ${labels.achWord}`
      : labels.noAch
  } · ${fillTemplate(labels.ofTotal, homeDemoPercent(frameGame))}`;

  return (
    <section
      ref={sectionRef}
      className="gi-m7-s1"
      data-previewing={previewing ? 'true' : 'false'}
      aria-label={locale === 'zh' ? '玩家身份档案首页' : 'Player archive home'}
      onMouseMove={onSectionMouseMove}
      onMouseLeave={() => goHome()}
    >
      <div className="gi-m7-stage" aria-hidden="true">
        <div ref={wallRef} className={`gi-m7-wall${previewing ? ' is-focus' : ''}`}>
          {Array.from({ length: ROWS }, (_, r) => (
            <div
              key={r}
              ref={(el) => { rowRefs.current[r] = el; }}
              className={`gi-m7-row${r < 3 ? ' is-far' : r < 6 ? ' is-mid' : ''}`}
              style={{ top: `calc(${r} * var(--m7-row-pitch) - 64px)`, opacity: 0 } as CSSProperties}
            >
              {Array.from({ length: PER }, (_, c) => {
                const key = `${r}-${c}`;
                if (r === HOME_EMPTY_SLOT.row && c === HOME_EMPTY_SLOT.col) {
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`gi-m7-empty${hotKey === key ? ' is-hot' : ''}`}
                      aria-label={labels.slotAria}
                      onMouseEnter={() => { hoverRef.current = key; previewSlot(key); }}
                      onMouseLeave={() => { hoverRef.current = null; scheduleHome(); }}
                      onFocus={() => { focusRef.current = key; previewSlot(key); }}
                      onBlur={() => { focusRef.current = null; scheduleHome(); }}
                      onClick={() => { if (isTouch()) { stickyRef.current = true; previewSlot(key); } }}
                    >
                      <span className="gi-m7-empty-title">{labels.slotTitle}</span>
                      <span className="gi-m7-empty-sub">{labels.slotSub}</span>
                    </button>
                  );
                }
                const gi = (r * 5 + c * 3 + r * c) % HOME_DEMO_GAMES.length;
                const game = HOME_DEMO_GAMES[gi];
                return (
                  <CoverTile
                    key={key}
                    game={game}
                    locale={locale}
                    hoursWord={labels.hoursWord}
                    hot={hotKey === key}
                    onEnter={(el) => { hoverRef.current = key; previewTile(gi, key, el); }}
                    onLeave={() => { hoverRef.current = null; scheduleHome(); }}
                    onFocus={(el) => { focusRef.current = key; previewTile(gi, key, el); }}
                    onBlur={() => { focusRef.current = null; scheduleHome(); }}
                    onClick={(el) => {
                      if (isTouch()) {
                        if (stickyRef.current && currentRef.current === gi) goHome();
                        else { stickyRef.current = true; previewTile(gi, key, el); }
                      } else {
                        previewTile(gi, key, el);
                      }
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div ref={spotRef} className="gi-m7-spot" aria-hidden="true" />
      <div className="gi-m7-lightbar" aria-hidden="true" />
      <div className="gi-m7-scrim" aria-hidden="true" />
      <div className="gi-m7-grain" aria-hidden="true" />
      <div className="gi-m7-vig" aria-hidden="true" />

      <div
        ref={frameRef}
        className={`gi-m7-frame${previewing ? '' : ' is-home'}`}
        style={{ transform: `translate3d(${HOME_POS.x}px, ${HOME_POS.y}px, 0)` }}
      >
        <div className="gi-m7-frame-slot" aria-hidden="true">
          <span className="gi-m7-frame-slot-line" />
          <span>
            SPOTLIGHT · <b>{isTop ? labels.spotTop : labels.spotOnWall}</b>
          </span>
        </div>
        <div className="gi-m7-frame-box">
          <div className="gi-m7-frame-art">
            <span className="gi-m7-tile-fallback gi-m7-frame-fallback" aria-hidden="true">
              {gameName.slice(0, 1)}
            </span>
            {!frameFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={frameImgRef}
                src={homeDemoCoverUrl(frameGame)}
                alt={gameName}
                width={616}
                height={353}
                loading="eager"
                draggable={false}
                className={imgOut || !frameLoaded ? 'is-out' : undefined}
                onLoad={() => {
                  setFrameLoaded(true);
                  setFrameFailed(false);
                }}
                onError={() => {
                  setFrameFailed(true);
                  setFrameLoaded(false);
                }}
              />
            ) : null}
            <div ref={glossRef} className="gi-m7-gloss" aria-hidden="true" />
          </div>
        </div>
        <div className="gi-m7-plaque">
          <div className="gi-m7-plaque-l">
            <div className="gi-m7-plaque-name">
              {gameName}
              {isTop ? <span className="gi-m7-badge">{labels.spotTop}</span> : null}
            </div>
            <div className="gi-m7-plaque-meta">{metaText}</div>
          </div>
          <div className="gi-m7-plaque-r">
            <b>{frameGame.hours}</b>
            <span>{labels.hoursUnit}</span>
          </div>
        </div>
      </div>

      {children}
    </section>
  );
}
