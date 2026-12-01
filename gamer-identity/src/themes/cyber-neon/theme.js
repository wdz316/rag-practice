/**
 * Cyber Neon theme — Phase 1's only fully built theme.
 *
 * A theme may change colour, type, chart shape, wording and decoration.
 * It may NOT change a score, a player type id, a game, or a number.
 */

export const cyberNeon = {
  id: 'cyber-neon',
  name: 'Cyber Neon',
  status: 'ready',
  /** CSS custom properties consumed by globals.css. */
  tokens: {
    '--bg': '#04060f',
    '--bg-deep': '#02030a',
    '--bg-glow-a': 'rgba(34, 224, 255, 0.16)',
    '--bg-glow-b': 'rgba(139, 92, 246, 0.22)',
    '--bg-glow-c': 'rgba(255, 61, 154, 0.12)',
    '--grid-line': 'rgba(120, 180, 255, 0.07)',
    '--panel': 'rgba(10, 14, 30, 0.72)',
    '--panel-solid': '#080b18',
    '--panel-raise': 'rgba(20, 27, 52, 0.78)',
    '--ink': '#e9edff',
    '--ink-dim': '#98a2c9',
    '--ink-faint': '#5c668d',
    '--line': 'rgba(122, 178, 255, 0.16)',
    '--line-strong': 'rgba(122, 178, 255, 0.34)',
    '--accent': '#22e0ff',
    '--accent-2': '#8b5cf6',
    '--accent-3': '#ff3d9a',
    '--accent-ink': '#04121a',
    '--good': '#3dffc0',
    '--warn': '#ffcc4d',
    '--glow': '0 0 0 1px rgba(34, 224, 255, 0.22), 0 0 34px -6px rgba(34, 224, 255, 0.45)',
    '--glow-soft': '0 18px 60px -30px rgba(34, 224, 255, 0.55)',
    '--radius': '2px',
    '--skew': '-14deg',
    '--font-display': "'Chakra Petch', 'Space Grotesk', 'Segoe UI', system-ui, sans-serif",
    '--font-body': "'Space Grotesk', 'Inter', 'Segoe UI', system-ui, sans-serif",
    '--font-mono': "'JetBrains Mono', ui-monospace, 'Cascadia Mono', monospace",
    '--tracking-display': '0.02em',
    '--section-gap': 'clamp(56px, 7vw, 104px)',
    '--content-width': '1240px',
  },
  typography: {
    displayWeight: 700,
    bodyWeight: 400,
    numerals: 'mono',
    uppercaseTitles: true,
  },
  charts: {
    radar: 'radar',
    strokeWidth: 1.5,
    showAxisLabels: true,
    fillOpacity: 0.22,
  },
  motion: {
    duration: '220ms',
    easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
    intensity: 'fast',
  },
  copy: {
    brand: 'GAMER IDENTITY',
    brandSub: 'PROFILE NODE / 01',
    identityKicker: 'IDENTITY CLASS',
    statsKicker: 'KEY SIGNAL',
    dnaKicker: 'GAMING DNA',
    dnaTitle: 'Behavioural Profile',
    evidenceTitle: 'Signal Trace',
    featuredKicker: 'FEATURED RUNS',
    featuredTitle: 'Where the hours went',
    chronicleKicker: 'CHRONICLE',
    chronicleTitle: 'Logged events',
    shareCta: 'Share identity',
    shareHint: 'Copies profile link',
    confidence: {
      high: 'High confidence',
      medium: 'Medium confidence',
      low: 'Low confidence',
      insufficient: 'Insufficient data',
    },
    insufficientValue: 'INSUFFICIENT DATA',
    insufficientBody:
      'Not enough public signal to score this dimension. It stays empty rather than guessed.',
    insufficientProfile:
      'Not enough public playtime to read a profile yet. Nothing is guessed to fill the gap.',
    mockBadge: 'MOCK DATA',
    mockNote:
      'Prototype dataset. No figure on this page comes from a real Steam account.',
    liveBadge: 'LIVE STEAM DATA',
    liveNote:
      'Imported from a public Steam library. Scores are computed locally from tag-weighted playtime; nothing is sent to a server.',
    emptyAchievementTitles:
      'Achievement titles were not exported. Only unlock counts are available for this account.',
    privateLibrary: 'Library is private. Only aggregate stats can be shown.',
    dataGapsTitle: 'Known gaps',
    evidenceNote:
      'Scores are derived from tag-weighted playtime, not from psychology. They describe play patterns, not people.',
    emptyGames: 'No public playtime recorded yet.',
    emptyAchievements: 'No achievements available for this library.',
    emptyChronicle: 'No dated activity available.',
    statLabels: {
      playtime: 'Total playtime',
      games: 'Games owned',
      achievements: 'Achievements',
    },
  },
  /** Theme display name per player type id. Meaning must not drift. */
  playerTypes: {
    STRATEGIC_EXPLORER: {
      name: 'Strategic Explorer',
      tagline: 'You map the system before you break it.',
    },
    WORLD_WANDERER: {
      name: 'Grid Wanderer',
      tagline: 'You play for the skyline, not the checklist.',
    },
    SYSTEMS_ARCHITECT: {
      name: 'Systems Architect',
      tagline: 'You optimise the machine before you finish the story.',
    },
    DEEP_STRATEGIST: {
      name: 'Deep Strategist',
      tagline: 'You stay for the depth: rules, plans, slow mastery.',
    },
    TACTICAL_OPERATOR: {
      name: 'Tactical Operator',
      tagline: 'Your plan only counts once it survives a live opponent.',
    },
    GUILD_MASTER: {
      name: 'Netrunner Lead',
      tagline: 'You organise other players as naturally as you plan.',
    },
    CARTOGRAPHER: {
      name: 'Cartographer',
      tagline: 'You finish worlds by mapping every corner of them.',
    },
    CURIOUS_DRIFTER: {
      name: 'Signal Drifter',
      tagline: 'You follow whatever looks interesting next.',
    },
    LORE_ARCHIVIST: {
      name: 'Lore Archivist',
      tagline: 'You collect the world’s details and its rules at once.',
    },
    STORYWEAVER: {
      name: 'Storyweaver',
      tagline: 'You are here for the narrative pull, start to finish.',
    },
    COMPETITIVE_ACHIEVER: {
      name: 'Ladder Hunter',
      tagline: 'A scoreboard is only interesting when it can be beaten.',
    },
    COMPLETIONIST: {
      name: 'Completionist',
      tagline: 'Leaving a game unfinished is the only real loss condition.',
    },
    SQUAD_LEADER: {
      name: 'Squad Leader',
      tagline: 'The win matters, but the people you win with matter more.',
    },
    LADDER_CLIMBER: {
      name: 'Ladder Climber',
      tagline: 'You measure a session by whether you moved up.',
    },
    COMMUNITY_BUILDER: {
      name: 'Community Builder',
      tagline: 'Games are a place to meet people, not to hide from them.',
    },
    BROAD_SPECTRUM: {
      name: 'Broad Spectrum',
      tagline: 'No single drive leads. Every dimension sits within a few points of the rest.',
    },
  },
};
