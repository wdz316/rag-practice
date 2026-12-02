'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fill } from '@/domain/format';
import type { Theme } from '@/types/player';

type CardSize = 'wide' | 'square' | 'story';
type Props = {
  variant: 'primary' | 'bar';
  name: string;
  titleName: string;
  sourceLabel: string;
  importedOn: string | null;
  cardUrls: Record<CardSize, string> | null;
  isLive: boolean;
  /** One line of numbers already shown on the page: hours, games, achievements. */
  stats: string;
  copy: Theme['copy'];
};

const SIZES: CardSize[] = ['wide', 'square', 'story'];

/**
 * One share flow with three honest fallbacks:
 *   1. native share with the card file, when the browser supports sharing files
 *   2. native share with the link only
 *   3. copy the link, with an explicit "copied / failed" status
 *
 * The download button is a plain link to the PNG, so it never depends on JS
 * beyond the click. No state is ever reported as "shared" unless the browser
 * actually resolved the share call.
 */
export function ShareLauncher({
  variant,
  name,
  titleName,
  sourceLabel,
  importedOn,
  cardUrls,
  isLive,
  stats,
  copy,
}: Props) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState<CardSize>('wide');
  const [status, setStatus] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const bodyId = useId();

  const close = useCallback(() => {
    setOpen(false);
    setStatus(null);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, close]);

  const shareText = fill(isLive ? copy.shareText : copy.shareTextMock, {
    name,
    title: titleName,
    stats,
  });
  const cardNote = isLive ? copy.shareCardNote : copy.cardNoteMock;

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setStatus(copy.shareCopied);
    } catch {
      setStatus(copy.shareCopyFailed);
    }
  }, [copy.shareCopied, copy.shareCopyFailed]);

  const copyCaption = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(`${shareText}\n${window.location.href}`);
      setStatus(copy.shareCaptionCopied);
    } catch {
      setStatus(copy.shareCopyFailed);
    }
  }, [copy.shareCaptionCopied, copy.shareCopyFailed, shareText]);

  const share = useCallback(async () => {
    setStatus(null);
    const url = window.location.href;
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await copyLink();
      return;
    }

    try {
      if (cardUrls && typeof navigator.canShare === 'function') {
        const response = await fetch(cardUrls[size]).catch(() => null);
        const blob = response?.ok ? await response.blob() : null;
        if (blob) {
          const file = new File([blob], `gamer-identity-${size}.png`, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: copy.shareTitle, text: shareText });
            return;
          }
        }
      }
      await navigator.share({ title: copy.shareTitle, text: shareText, url });
    } catch (error) {
      // A cancelled share is not an error and must not claim success.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setStatus(copy.shareUnavailable);
    }
  }, [cardUrls, copy.shareTitle, copy.shareUnavailable, copyLink, shareText, size]);

  const label = variant === 'bar' ? copy.shareBarCta : copy.shareCta;

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className={variant === 'bar' ? 'gi-share-trigger gi-share-trigger--bar' : 'gi-share-trigger'}
        onClick={() => setOpen(true)}
        data-share-open=""
      >
        <span className="gi-share-icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none">
            <path
              d="M6 9.5 10.5 6M6 6.5l4.5-3M4 8v4.5h8V8"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
        {label}
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div className="gi-share-overlay" onClick={close} role="presentation">
              <div
                className="gi-share-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={bodyId}
                onClick={(event) => event.stopPropagation()}
              >
            <div className="gi-share-head">
              <h2 id={titleId}>{copy.shareStudioTitle}</h2>
              <button
                type="button"
                className="gi-share-close"
                ref={closeRef}
                onClick={close}
                aria-label={copy.shareClose}
              >
                ×
              </button>
            </div>
            <p id={bodyId} className="gi-share-body">
              {copy.shareStudioBody}
            </p>

            {cardUrls ? (
              <>
                <div className="gi-share-sizes" role="group" aria-label={copy.shareStudioTitle}>
                  {SIZES.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={option === size ? 'is-on' : undefined}
                      aria-pressed={option === size}
                      onClick={() => setSize(option)}
                    >
                      {copy.cardSizes[option]}
                    </button>
                  ))}
                </div>

                <div className={`gi-share-preview gi-share-preview--${size}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cardUrls[size]}
                    alt={fill(copy.sharePreviewAlt, { size: copy.cardSizes[size] })}
                    width={size === 'wide' ? 1200 : 1080}
                    height={size === 'story' ? 1920 : size === 'square' ? 1080 : 630}
                  />
                </div>
              </>
            ) : (
              <p className="gi-share-nocard">{copy.shareNoCard}</p>
            )}

            <div className="gi-share-actions">
              <button type="button" className="gi-btn gi-btn--primary" onClick={share}>
                {copy.shareNative}
              </button>
              {cardUrls ? (
                <a
                  className="gi-btn"
                  href={cardUrls[size]}
                  download={`gamer-identity-${size}.png`}
                >
                  {copy.shareDownload}
                </a>
              ) : null}
              <button type="button" className="gi-btn gi-btn--ghost" onClick={copyLink}>
                {copy.shareCopy}
              </button>
              <button type="button" className="gi-btn gi-btn--ghost" onClick={copyCaption}>
                {copy.shareCopyCaption}
              </button>
            </div>

            <p className="gi-share-meta">
              {sourceLabel}
              {importedOn ? ` · ${fill(copy.importedOn, { date: importedOn })}` : ''} · {cardNote}
            </p>
            <div className="gi-toast" role="status" aria-live="polite">
              {status}
            </div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </>
  );
}
