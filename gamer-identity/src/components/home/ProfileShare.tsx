'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fill, formatNumber } from '@/domain/format';

export interface ProfileShareLabels {
  shareOpen: string;
  dialogTitle: string;
  dialogNote: string;
  close: string;
  previewLabel: string;
  copyLink: string;
  copy: string;
  copied: string;
  copyFailed: string;
  wechat: string;
  weibo: string;
  soon: string;
  cardDemo: string;
  top3: string;
  statHours: string;
  statGames: string;
  statAchievements: string;
  name: string;
  signature: string;
  avatarLabel: string;
  coverAlt: string;
}

export interface ProfileShareGame {
  appId: number;
  name: string;
  hours: number;
  coverUrl: string;
}

type CopyStatus = 'copied' | 'failed' | null;

/**
 * 首屏底部「分享这份档案」入口与弹层：
 * - 左：竖版分享卡预览（头像、昵称、三项数字、Top3 封面小图、域名 + 昵称）；
 * - 右：复制档案链接真实调用 navigator.clipboard，成功显示「已复制」；
 *   微信/朋友圈、微博上线前明确标注「即将开放」并 aria-disabled，不做假按钮；
 * - 弹层支持 Esc、遮罩点击关闭、Tab 焦点锁定，关闭后焦点回到触发按钮。
 */
export function ProfileShare({
  labels,
  locale,
  sharePath,
  totalHours,
  gameCount,
  achievements,
  topGames,
}: {
  labels: ProfileShareLabels;
  locale: 'en' | 'zh';
  sharePath: string;
  totalHours: number;
  gameCount: number;
  achievements: number;
  topGames: ProfileShareGame[];
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CopyStatus>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [host, setHost] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const noteId = useId();

  const resolveShareUrl = useCallback(() => {
    if (typeof window === 'undefined') return sharePath;
    return new URL(sharePath, window.location.origin).toString();
  }, [sharePath]);

  const openDialog = useCallback(() => {
    const url = resolveShareUrl();
    setShareUrl(url);
    try {
      setHost(new URL(url).host);
    } catch {
      setHost('');
    }
    setStatus(null);
    setOpen(true);
  }, [resolveShareUrl]);

  const closeDialog = useCallback(() => {
    setOpen(false);
    setStatus(null);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  const fallbackCopy = useCallback((text: string) => {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }, []);

  const copyLink = useCallback(async () => {
    const url = resolveShareUrl();
    setShareUrl(url);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setStatus('copied');
        return;
      }
      setStatus(fallbackCopy(url) ? 'copied' : 'failed');
    } catch {
      setStatus(fallbackCopy(url) ? 'copied' : 'failed');
    }
  }, [fallbackCopy, resolveShareUrl]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getAttribute('aria-hidden') !== 'true');
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, closeDialog]);

  const statusText = status === 'copied' ? labels.copied : status === 'failed' ? labels.copyFailed : '';

  return (
    <div className="gi-m7-pf-share">
      <button
        type="button"
        ref={triggerRef}
        className="gi-m7-pf-share-open"
        onClick={openDialog}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {labels.shareOpen}
      </button>
      <div className="gi-m7-pf-share-channels" role="group" aria-label={labels.shareOpen}>
        <button
          type="button"
          className="gi-m7-pf-channel is-disabled"
          aria-disabled="true"
          title={labels.soon}
          onClick={(event) => event.preventDefault()}
        >
          <i aria-hidden="true" />
          <span>{labels.wechat}</span>
          <em>{labels.soon}</em>
        </button>
        <button
          type="button"
          className="gi-m7-pf-channel is-disabled"
          aria-disabled="true"
          title={labels.soon}
          onClick={(event) => event.preventDefault()}
        >
          <i aria-hidden="true" />
          <span>{labels.weibo}</span>
          <em>{labels.soon}</em>
        </button>
        <button type="button" className="gi-m7-pf-channel" onClick={copyLink}>
          <i aria-hidden="true" />
          <span>{status === 'copied' ? labels.copied : labels.copy}</span>
        </button>
      </div>
      <span className={`gi-m7-pf-share-status${status === 'copied' ? ' is-on' : ''}${status === 'failed' ? ' is-error' : ''}`} role="status" aria-live="polite">
        {statusText}
      </span>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="gi-m7-share-overlay"
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget) closeDialog();
              }}
            >
              <div
                ref={dialogRef}
                className="gi-m7-share-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={noteId}
              >
                <button
                  type="button"
                  ref={closeRef}
                  className="gi-m7-share-close"
                  onClick={closeDialog}
                  aria-label={labels.close}
                >
                  ×
                </button>
                <div className="gi-m7-share-head">
                  <h2 id={titleId}>{labels.dialogTitle}</h2>
                  <p id={noteId}>{labels.dialogNote}</p>
                </div>

                <div className="gi-m7-share-body">
                  <div className="gi-m7-share-preview-wrap">
                    <p className="gi-m7-share-preview-label">{labels.previewLabel}</p>
                    <div className="gi-m7-share-card">
                      <span className="gi-m7-share-card-demo">{labels.cardDemo}</span>
                      <div className="gi-m7-share-card-top">
                        <span className="gi-m7-pf-avatar gi-m7-share-card-avatar" role="img" aria-label={labels.avatarLabel} />
                        <p className="gi-m7-share-card-name">{labels.name}</p>
                        <p className="gi-m7-share-card-sign">{labels.signature}</p>
                      </div>
                      <div className="gi-m7-share-card-stats">
                        <div>
                          <b>{formatNumber(totalHours, locale)}</b>
                          <small>h</small>
                          <span>{labels.statHours}</span>
                        </div>
                        <div>
                          <b>{formatNumber(gameCount, locale)}</b>
                          <span>{labels.statGames}</span>
                        </div>
                        <div>
                          <b>{formatNumber(achievements, locale)}</b>
                          <span>{labels.statAchievements}</span>
                        </div>
                      </div>
                      <p className="gi-m7-share-card-top3-label">{labels.top3}</p>
                      <ul className="gi-m7-share-card-games">
                        {topGames.map((game) => (
                          <li key={game.appId}>
                            <span className="gi-m7-share-card-thumb">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={game.coverUrl}
                                alt={fill(labels.coverAlt, { name: game.name })}
                                width={616}
                                height={353}
                              />
                            </span>
                            <span className="gi-m7-share-card-gamename">{game.name}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="gi-m7-share-card-foot">
                        <span>{host}</span>
                        <b>{labels.name}</b>
                      </div>
                    </div>
                  </div>

                  <div className="gi-m7-share-channels">
                    <p className="gi-m7-share-channels-title">{labels.shareOpen}</p>
                    <button type="button" className="gi-m7-share-channel" onClick={copyLink}>
                      <span className="gi-m7-share-channel-icon" aria-hidden="true">
                        <svg viewBox="0 0 20 20" fill="none">
                          <path d="M8 12.5 12.5 8M7 8.5l-2.2 2.2a3 3 0 0 0 4.2 4.2L11.2 13M13 11.5l2.2-2.2a3 3 0 0 0-4.2-4.2L8.8 7.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                        </svg>
                      </span>
                      <span className="gi-m7-share-channel-text">
                        <b>{labels.copyLink}</b>
                        <small>{shareUrl}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gi-m7-share-channel is-disabled"
                      aria-disabled="true"
                      title={labels.soon}
                      onClick={(event) => event.preventDefault()}
                    >
                      <span className="gi-m7-share-channel-icon" aria-hidden="true">
                        <svg viewBox="0 0 20 20" fill="none">
                          <path d="M4 6.5h12v8H8l-3 2v-2H4v-8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                        </svg>
                      </span>
                      <span className="gi-m7-share-channel-text">
                        <b>{labels.wechat}</b>
                        <em>{labels.soon}</em>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gi-m7-share-channel is-disabled"
                      aria-disabled="true"
                      title={labels.soon}
                      onClick={(event) => event.preventDefault()}
                    >
                      <span className="gi-m7-share-channel-icon" aria-hidden="true">
                        <svg viewBox="0 0 20 20" fill="none">
                          <circle cx="10" cy="10" r="6" stroke="currentColor" strokeWidth="1.4" />
                          <path d="M7 10h6M10 7v6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                        </svg>
                      </span>
                      <span className="gi-m7-share-channel-text">
                        <b>{labels.weibo}</b>
                        <em>{labels.soon}</em>
                      </span>
                    </button>
                    <p
                      className={`gi-m7-share-status${status === 'copied' ? ' is-on' : ''}${status === 'failed' ? ' is-error' : ''}`}
                      role="status"
                      aria-live="polite"
                    >
                      {statusText}
                    </p>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
