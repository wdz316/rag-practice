/**
 * Decorative city silhouette. Pure SVG/CSS decoration: it carries no text, no
 * numbers and no player data, so it can never disagree with the content.
 */
export function CityBackdrop() {
  return (
    <svg
      className="gi-skyline"
      viewBox="0 0 1440 420"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="bldg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0d1630" />
          <stop offset="100%" stopColor="#05070f" />
        </linearGradient>
        <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#22e0ff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#22e0ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="beacon" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff3d9a" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#ff3d9a" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* far layer */}
      <g opacity="0.55" fill="url(#bldg)">
        <rect x="20" y="250" width="70" height="170" />
        <rect x="104" y="212" width="54" height="208" />
        <rect x="172" y="268" width="92" height="152" />
        <rect x="286" y="196" width="46" height="224" />
        <rect x="356" y="252" width="76" height="168" />
        <rect x="880" y="236" width="64" height="184" />
        <rect x="960" y="200" width="42" height="220" />
        <rect x="1016" y="262" width="88" height="158" />
        <rect x="1122" y="226" width="52" height="194" />
        <rect x="1192" y="272" width="96" height="148" />
        <rect x="1308" y="238" width="58" height="182" />
        <rect x="1382" y="264" width="44" height="156" />
      </g>

      {/* near layer with rim light */}
      <g fill="url(#bldg)" stroke="url(#rim)" strokeWidth="1">
        <path d="M214 420V300h58v-46h40v166z" />
        <path d="M418 420V286h22v-58h58v192z" />
        <path d="M760 420V310h48v-64h34v174z" />
        <path d="M1078 420V296h44v-40h56v164z" />
        <path d="M1268 420V318h40v-52h30v154z" />
      </g>

      {/* antenna beacons */}
      <g stroke="url(#beacon)" strokeWidth="1.2">
        <line x1="451" y1="228" x2="451" y2="150" />
        <line x1="842" y1="246" x2="842" y2="176" />
        <line x1="312" y1="196" x2="312" y2="132" />
      </g>
      <g fill="#ff3d9a" opacity="0.85">
        <circle cx="451" cy="150" r="2.4" />
        <circle cx="842" cy="176" r="2.4" />
        <circle cx="312" cy="132" r="2" />
      </g>

      {/* window grid */}
      <g fill="#22e0ff" opacity="0.16">
        {Array.from({ length: 34 }).map((_, i) => (
          <rect key={i} x={24 + ((i * 37) % 1380)} y={300 + ((i * 23) % 96)} width="4" height="7" />
        ))}
      </g>

      {/* horizon glow */}
      <rect x="0" y="412" width="1440" height="8" fill="#22e0ff" opacity="0.12" />
    </svg>
  );
}
