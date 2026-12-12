type IconName =
  | 'home'
  | 'compass'
  | 'gamepad'
  | 'trophy'
  | 'share'
  | 'archive'
  | 'clock'
  | 'target'
  | 'layers'
  | 'globe'
  | 'book'
  | 'users'
  | 'spark'
  | 'rocket'
  | 'gem'
  | 'crown'
  | 'chevron';

const PATHS: Record<IconName, string> = {
  home: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1v-9.5Z',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M15.5 8.5l-2 5-5 2 2-5 5-2Z',
  gamepad: 'M7 8h10a5 5 0 0 1 4.9 6l-.7 2.4a2.4 2.4 0 0 1-4 1.1L15 15H9l-2.2 2.5a2.4 2.4 0 0 1-4-1.1L2.1 14A5 5 0 0 1 7 8Z M7 11v3M5.5 12.5h3M15.5 11.5h.01M17.5 13.5h.01',
  trophy: 'M7 4h10v4a5 5 0 0 1-10 0V4Z M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 13v4M8.5 20h7M9.5 20c0-1.7 1.1-3 2.5-3s2.5 1.3 2.5 3',
  share: 'M12 15V4m0 0L8 8m4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6',
  archive: 'M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8Z M3 4h18v4H3V4Z M10 12h4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  layers: 'M12 3 3 8l9 5 9-5-9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M3 12h18 M12 3c2.4 2.6 3.6 5.6 3.6 9S14.4 18.4 12 21c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3Z',
  book: 'M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 3V4Z M5 20a2 2 0 0 1 2-2h10 M17 7h2v13',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5 M16 4.5a3.5 3.5 0 0 1 0 7 M17.5 14.8c2.4.5 4 2.3 4 5.2',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8',
  rocket: 'M12 2.8c2.7 1.7 4.4 4.8 4.4 8.2V15h-8.8v-4c0-3.4 1.7-6.5 4.4-8.2Z M7.6 11l-3 2.2v3.2l3-1.4M16.4 11l3 2.2v3.2l-3-1.4 M12 6.6v3.6 M9.6 17.5 8.2 21M14.4 17.5 15.8 21',
  gem: 'M6 3.2h12l3.2 5.2L12 21 2.8 8.4 6 3.2Z M2.8 8.4h18.4 M7.4 3.2 12 21M16.6 3.2 12 21',
  crown: 'M3.5 8.5 7.8 11 12 4.8 16.2 11 20.5 8.5 19 16.8H5L3.5 8.5Z M5.5 20h13',
  chevron: 'm9 6 6 6-6 6',
};

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
    >
      <path
        d={PATHS[name]}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const ARC_ICONS: Record<string, IconName> = {
  ARENAS: 'target',
  SYSTEMS: 'layers',
  WORLDS: 'globe',
  STORIES: 'book',
  COOP: 'users',
};
