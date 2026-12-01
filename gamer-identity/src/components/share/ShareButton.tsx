'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Props = {
  label: string;
  hint?: string;
  shareTitle: string;
  copied: string;
  failed: string;
};

/**
 * Phase 1 shares the profile URL only. Image cards (1:1 / 9:16) arrive in Phase 4,
 * so the button must not promise a card it cannot produce yet.
 */
export function ShareButton({ label, hint, shareTitle, copied, failed }: Props) {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const onShare = useCallback(async () => {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, url });
        return;
      } catch {
        /* user cancelled or share unavailable — fall back to clipboard */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast(copied);
    } catch {
      showToast(failed);
    }
  }, [copied, failed, shareTitle, showToast]);

  return (
    <>
      <button type="button" className="gi-btn" onClick={onShare}>
        <svg className="gi-btn-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none">
          <path d="M6 9.5 10.5 6M6 6.5l4.5-3M4 8v4.5h8V8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        {label}
      </button>
      {hint ? <span className="gi-hint">{hint}</span> : null}
      <div className={`gi-toast${toast ? ' is-on' : ''}`} role="status" aria-live="polite">
        {toast}
      </div>
    </>
  );
}
