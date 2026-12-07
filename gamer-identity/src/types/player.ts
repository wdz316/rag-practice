/**
 * Shape of the data the UI consumes.
 *
 * The domain layer (src/domain/*.js) is plain JS so that `node verify/run.cjs`
 * can import and test it without a build step. These interfaces are the typed
 * contract the components render against.
 *
 * There are no personality dimensions here on purpose: an arc is a theme of
 * recorded play, not a trait, an ability or a score.
 */

export type ArcId = 'ARENAS' | 'SYSTEMS' | 'WORLDS' | 'STORIES' | 'COOP';

export interface GameRecord {
  appId: number;
  name: string;
  coverUrl: string | null;
  playtimeMinutes: number;
  playtimeTwoWeeksMinutes: number;
  /** False when the source simply did not provide recent playtime (browser export). */
  playtimeTwoWeeksKnown?: boolean;
  tags: string[];
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
  lastPlayedAt: string | null;
  availability: 'public' | 'private' | 'unavailable';
}

export interface ArcGame {
  appId: number;
  name: string;
  coverUrl: string | null;
  hours: number;
  tag: string;
  weight: number;
}

export interface Arc {
  id: ArcId;
  hours: number;
  share: number;
  games: ArcGame[];
  contributingGames: number;
  topGames: ArcGame[];
  sufficient: boolean;
}

export interface ArcAnalysis {
  totalHours: number;
  analysedGames: number;
  classifiedHours: number;
  classifiedShare: number;
  unclassifiedHours: number;
}

export type IdentityKind = 'pair' | 'single' | 'cross' | 'none';

export interface Identity {
  titleId: string;
  kind: IdentityKind;
  arcIds: ArcId[];
  facts: Record<string, number>;
}

export interface SignatureGameArc {
  id: ArcId;
  hours: number;
  share: number;
  tag: string;
}

export interface SignatureGame {
  appId: number;
  name: string;
  coverUrl: string | null;
  playtimeMinutes: number;
  arcs: SignatureGameArc[];
}

export interface RecentActivityEntry {
  appId: number;
  name: string;
  coverUrl: string | null;
  lastPlayedAt: string;
  playtimeMinutes: number;
  playtimeTwoWeeksMinutes: number;
  playtimeTwoWeeksKnown: boolean;
  arcId: ArcId | null;
}

export interface RecentActivity {
  /** False when the library has no public last-played dates at all. */
  available: boolean;
  /** The date the windows are counted back from, ISO, or null. */
  referenceAt: string | null;
  last30: RecentActivityEntry[];
  lastYear: RecentActivityEntry[];
}

export interface AchievementYearSeries {
  id: ArcId;
  /** One count per year in `years`, oldest first. */
  counts: number[];
}

export interface AchievementTimeline {
  /** False when the dated unlocks cannot support a trend. */
  available: boolean;
  years: string[];
  series: AchievementYearSeries[];
  /** Largest single-year count across the drawn series. */
  max: number;
  total: number;
  startYear: number | null;
  endYear: number | null;
}

export interface CompletionRecord {
  available: boolean;
  unlocked?: number;
  total?: number;
  games?: number;
  percent?: number;
}

export type DataGapCode =
  | 'library_private'
  | 'achievements_unavailable'
  | 'avatar_missing'
  | 'steam_level_unavailable'
  | 'arcs_insufficient'
  | 'recent_playtime_unavailable';

export interface Signature {
  arcs: Arc[];
  arcById: Record<string, Arc>;
  analysis: ArcAnalysis;
  identity: Identity;
  signatureGames: SignatureGame[];
  recentActivity: RecentActivity;
  achievementTimeline: AchievementTimeline;
  completion: CompletionRecord;
  trophies: TrophyRecord;
  dataGaps: DataGapCode[];
  stats: {
    totalHours: number;
    playedGames: number;
    publicGames: number;
    ownedGames: number;
    gamesAnalysed: number;
  };
}

export interface AchievementRecord {
  appId: number;
  gameName: string;
  title: string;
  unlockedAt: string;
  description?: string;
  icon?: string | null;
}

export interface PerfectGame {
  appId: number;
  name: string;
  coverUrl: string | null;
  hours: number;
  count: number;
}

export interface TrophyRecord {
  available: boolean;
  unlocked: number;
  total: number;
  games: number;
  percent: number | null;
  perfect: PerfectGame[];
  latest: AchievementRecord[];
}

export interface BadgeRecord {
  id: string;
  name: string;
  level: number;
  note?: string;
}

export interface Player {
  source: 'mock' | 'steam';
  steamId: string;
  personaName: string;
  avatarUrl: string | null;
  steamLevel: number | null;
  countryCode: string | null;
  accountCreatedAt: string | null;
  libraryVisibility: 'public' | 'private';
  stats: { gamesOwned: number };
  games: GameRecord[];
  achievements: AchievementRecord[];
  badges: BadgeRecord[];
}

export interface DerivedStats {
  totalPlaytimeMinutes: number;
  gamesOwned: number;
  gamesPublic: number;
  gamesPlayed: number;
  achievements: {
    unlocked: number;
    total: number;
    games: number;
    completionPercent: number | null;
    available: boolean;
  };
}

export type Locale = 'en' | 'zh';

export interface ArcCopy {
  name: string;
  description: string;
}

export interface TitleCopy {
  name: string;
  tagline: string;
}

export interface Theme {
  id: string;
  name: string;
  status: 'ready' | 'planned';
  /** Locale this copy pack writes in. Resolved by the registry, never by the domain. */
  locale: Locale;
  tokens: Record<string, string>;
  typography: {
    displayWeight: number;
    bodyWeight: number;
    numerals: string;
    uppercaseTitles: boolean;
  };
  motion: { duration: string; easing: string; intensity: string };
  /** One colour per arc, used by bands, bars and the share card. */
  arcColors: Record<ArcId, string>;
  /** Localised names for the five arcs. The ids come from the domain. */
  arcs: Record<ArcId, ArcCopy>;
  /** Localised identity title names + one-line explanations. */
  titles: Record<string, TitleCopy>;
  copy: Record<string, string> & {
    statLabels: Record<string, string>;
    gapLabels: Record<string, string>;
    cardSizes: Record<'wide' | 'square' | 'story', string>;
    share: Record<string, string>;
    library: Record<string, string>;
  };
}
