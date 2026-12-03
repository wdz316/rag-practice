export function BrandMark() {
  return (
    <svg className="gi-brand-mark" viewBox="0 0 34 38" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="gi-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent)" />
          <stop offset="62%" stopColor="var(--accent-2)" />
          <stop offset="100%" stopColor="var(--ink)" />
        </linearGradient>
      </defs>
      <path
        d="M17 1.4 32.4 10v18L17 36.6 1.6 28V10z"
        fill="none"
        stroke="url(#gi-mark)"
        strokeWidth="1.6"
      />
      <path d="M11 13.5h9.5v3.2h-6v4.6h5v3.2h-5v4.6h6v3.2H11z" fill="url(#gi-mark)" opacity="0.9" />
    </svg>
  );
}
