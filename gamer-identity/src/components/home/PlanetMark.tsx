/** Small planet glyph used by the GI portal brand. Decorative only. */
export function PlanetMark() {
  return (
    <svg className="gi-home-mark" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="gi-planet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent-3)" />
          <stop offset="55%" stopColor="var(--accent)" />
          <stop offset="100%" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="11" fill="url(#gi-planet)" opacity="0.9" />
      <circle cx="20" cy="20" r="11" fill="none" stroke="var(--ink)" strokeOpacity="0.35" />
      <ellipse
        cx="20"
        cy="20"
        rx="17"
        ry="6"
        fill="none"
        stroke="var(--accent-3)"
        strokeOpacity="0.85"
        strokeWidth="1.4"
        transform="rotate(-22 20 20)"
      />
    </svg>
  );
}
