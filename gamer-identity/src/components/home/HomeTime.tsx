'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { fill, formatDemoMonth, formatNumber } from '@/domain/format';

export type HomeTimeMode = 'all' | 'year' | 'quarter' | 'month';

export interface HomeTimeTopGame {
  appId: number;
  nameZh: string;
  nameEn: string;
  hours: number;
}

export interface HomeTimeBucket {
  key: string;
  year?: number | null;
  month?: number;
  quarter?: number;
  start: string;
  end: string;
  monthCount: number;
  hours: number;
  gameCount: number;
  top: HomeTimeTopGame | null;
}

export type HomeTimeData = Record<HomeTimeMode, HomeTimeBucket[]>;

export interface HomeTimeLabels {
  granularityAria: string;
  modes: Record<HomeTimeMode, string>;
  peak: Record<HomeTimeMode, string>;
  tooltip: string;
  tooltipEmpty: string;
  yearLabel: string;
  quarterLabel: string;
  allRange: string;
  hoverHint: string;
  scrollHint: string;
}

const MODES: HomeTimeMode[] = ['all', 'year', 'quarter', 'month'];
const DEFAULT_MODE: HomeTimeMode = 'year';

/**
 * 时间屏可切粒度时间轴：默认「年」，可切全部 / 年 / 季 / 月。
 * 每根柱是真实 <button>，支持鼠标 hover / 键盘 focus / 触摸点按 / Esc；
 * 触摸下再点同一根或点空白处关闭浮层；月与季在窄屏内部横向滚动，
 * 由 ResizeObserver 检测溢出后显示可见滚动提示，页面本身不横向溢出。
 */
export function HomeTime({
  locale,
  data,
  labels,
}: {
  locale: 'en' | 'zh';
  data: HomeTimeData;
  labels: HomeTimeLabels;
}) {
  const [mode, setMode] = useState<HomeTimeMode>(DEFAULT_MODE);
  const [active, setActive] = useState<number | null>(null);
  const [canScroll, setCanScroll] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastPointerTypeRef = useRef('');
  const buckets = data[mode] ?? [];
  const maxHours = Math.max(0, ...buckets.map((bucket) => bucket.hours));
  const peakIndex = buckets.reduce(
    (best, bucket, index) => (bucket.hours > buckets[best].hours ? index : best),
    0,
  );

  useEffect(() => {
    setActive(null);
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  }, [mode]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return undefined;
    const update = () => setCanScroll(element.scrollWidth > element.clientWidth + 1);
    update();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    observer?.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [mode]);

  useEffect(() => {
    if (active === null) return undefined;
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.gi-m7-time-bar, .gi-m7-time-tip')) return;
      setActive(null);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, [active]);

  const bucketLabel = (bucket: HomeTimeBucket) => {
    if (mode === 'all') {
      return fill(labels.allRange, {
        start: formatDemoMonth(bucket.start, locale),
        end: formatDemoMonth(bucket.end, locale),
      });
    }
    if (mode === 'year') {
      return fill(labels.yearLabel, { year: String(bucket.year ?? '') });
    }
    if (mode === 'quarter') {
      return fill(labels.quarterLabel, {
        year: String(bucket.year ?? ''),
        quarter: formatNumber(bucket.quarter ?? 0, locale),
      });
    }
    return formatDemoMonth(bucket.key, locale);
  };

  const tooltipFor = (bucket: HomeTimeBucket) => {
    const label = bucketLabel(bucket);
    if (!bucket.top) return fill(labels.tooltipEmpty, { label });
    return fill(labels.tooltip, {
      label,
      hours: formatNumber(Math.round(bucket.hours), locale),
      games: formatNumber(bucket.gameCount, locale),
      top: locale === 'zh' ? bucket.top.nameZh : bucket.top.nameEn,
      topHours: formatNumber(Math.round(bucket.top.hours), locale),
    });
  };

  const axisLabel = (bucket: HomeTimeBucket) => {
    if (mode === 'all') {
      return fill(labels.allRange, {
        start: formatDemoMonth(bucket.start, locale),
        end: formatDemoMonth(bucket.end, locale),
      });
    }
    if (mode === 'year') return String(bucket.year ?? '');
    if (mode === 'quarter') {
      return bucket.quarter === 1 ? String(bucket.year ?? '') : '';
    }
    return bucket.month === 1 ? String(bucket.year ?? '') : '';
  };

  const rangeText = fill(labels.allRange, {
    start: formatDemoMonth(data.year[0]?.start ?? '', locale),
    end: formatDemoMonth(data.year[data.year.length - 1]?.end ?? '', locale),
  });

  return (
    <div className="gi-m7-time-chart">
      <div className="gi-m7-time-toolbar">
        <div className="gi-m7-time-rangeblock">
          <p className="gi-m7-time-range">{rangeText}</p>
          <p className="gi-m7-time-hoverhint">{labels.hoverHint}</p>
        </div>
        <div className="gi-m7-time-modes">
          <div className="gi-m7-time-toggle" role="group" aria-label={labels.granularityAria}>
            {MODES.map((item) => (
              <button
                key={item}
                type="button"
                className={mode === item ? 'is-on' : undefined}
                aria-pressed={mode === item}
                onClick={() => setMode(item)}
              >
                {labels.modes[item]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        className="gi-m7-time-stage"
        onKeyDown={(event) => {
          if (event.key === 'Escape') setActive(null);
        }}
      >
        {active !== null && buckets[active] ? (
          <div className="gi-m7-time-tip" id="gi-m7-time-tip" role="tooltip">
            {tooltipFor(buckets[active])}
          </div>
        ) : null}

        <div className="gi-m7-time-scroll" ref={scrollRef}>
          <div
            className="gi-m7-time-canvas"
            style={{ minWidth: `${buckets.length * 5 + Math.max(0, buckets.length - 1) * 4}px` }}
          >
            <div className={`gi-m7-time-plot gi-m7-time-plot--${mode}`}>
              {buckets.map((bucket, index) => {
                const height = maxHours > 0
                  ? Math.max(bucket.hours > 0 ? 2 : 1, (bucket.hours / maxHours) * 100)
                  : 1;
                const isPeak = index === peakIndex;
                return (
                  <button
                    key={bucket.key}
                    type="button"
                    className={`gi-m7-time-bar${isPeak ? ' is-peak' : ''}${active === index ? ' is-active' : ''}`}
                    style={{ '--h': `${height}%` } as CSSProperties}
                    data-bucket={bucket.key}
                    data-mode={mode}
                    aria-label={tooltipFor(bucket)}
                    onPointerDown={(event) => {
                      lastPointerTypeRef.current = event.pointerType;
                    }}
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse') setActive(index);
                    }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === 'mouse') {
                        setActive((current) => (current === index ? null : current));
                      }
                    }}
                    onClick={(event) => {
                      if (event.detail === 0) return;
                      if (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen') {
                        setActive((current) => (current === index ? null : index));
                      }
                    }}
                    onFocus={(event) => {
                      if (event.currentTarget.matches(':focus-visible')) setActive(index);
                    }}
                    onBlur={() => setActive((current) => (current === index ? null : current))}
                  >
                    {isPeak ? <span className="gi-m7-time-peak">{labels.peak[mode]}</span> : null}
                    <i className="gi-m7-time-col" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className={`gi-m7-time-axis gi-m7-time-axis--${mode}`} aria-hidden="true">
              {buckets.map((bucket, index) => (
                <span
                  key={bucket.key}
                  className={mode === 'year' && index % 2 === 1 ? 'is-axis-muted' : undefined}
                >
                  {axisLabel(bucket)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {canScroll ? (
        <p className="gi-m7-time-scrollhint">
          {fill(labels.scrollHint, { count: formatNumber(buckets.length, locale) })}
        </p>
      ) : null}
    </div>
  );
}
