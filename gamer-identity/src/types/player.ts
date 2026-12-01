/**
 * Shape of the data the UI consumes.
 *
 * The domain layer (src/domain/*.js) is plain JS so that `node verify/run.cjs`
 * can import and test it without a build step. These interfaces are the typed
 * contract the components render against.
 */

export type DimensionId =
  | 'EXPLORATION'
  | 'IMMERSION'
  | 'COMPETITION'
  | 'ACHIEVEMENT'
  | 'STRATEGY'
  | 'SOCIAL';

export interface EvidenceItem {
  appId: number;
  name: string;
  hours: number;
  weight: number;
  tag: string | null;
}

export interface StructuralSignal {
  key: string;
  value: number;
  detail: string;
}

export interface DimensionScore {
  id: DimensionId;
  label: string;
  question: string;
  score: number | null;
  sufficient: boolean;
  confidence: number;
  share: number;
  attributedHours: number;
  contributingGames: number;
  evidence: EvidenceItem[];
  structural: StructuralSignal | null;
  rationale: string;
}

export interface PlayerType {
  baseName: string;
  meaning: string;
}

export interface Profile {
  playerTypeId: string | null;
  playerType: PlayerType | null;
  topDimensions: DimensionId[];
  scores: Record<DimensionId, DimensionScore>;
  rankedDimensions: DimensionId[];
  overallConfidence: number;
  confidenceLabel: 'high' | 'medium' | 'low' | 'insufficient';
  dataGaps: string[];
  basis: {
    gamesAnalyzed: number;
    totalHours: number;
    achievements: { unlocked: number; total: number; games: number };
    multiplayerHours: number;
    distinctTags: number;
  };
  summarySentence: string;
  fingerprint: string;
}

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

export interface AchievementRecord {
  appId: number;
  gameName: string;
  title: string;
  unlockedAt: string;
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

export interface PlayerTypeCopy {
  name: string;
  tagline: string;
}

export type ResolvedType = PlayerTypeCopy & { id: string };

export interface Theme {
  id: string;
  name: string;
  status: 'ready' | 'planned';
  tokens: Record<string, string>;
  typography: {
    displayWeight: number;
    bodyWeight: number;
    numerals: string;
    uppercaseTitles: boolean;
  };
  charts: {
    radar: string;
    strokeWidth: number;
    showAxisLabels: boolean;
    fillOpacity: number;
  };
  motion: { duration: string; easing: string; intensity: string };
  copy: {
    brand: string;
    brandSub: string;
    identityKicker: string;
    statsKicker: string;
    dnaKicker: string;
    dnaTitle: string;
    evidenceTitle: string;
    featuredKicker: string;
    featuredTitle: string;
    chronicleKicker: string;
    chronicleTitle: string;
    shareCta: string;
    shareHint: string;
    confidence: Record<'high' | 'medium' | 'low' | 'insufficient', string>;
    insufficientValue: string;
    insufficientBody: string;
    insufficientProfile: string;
    mockBadge: string;
    mockNote: string;
    liveBadge: string;
    liveNote: string;
    emptyAchievementTitles: string;
    privateLibrary: string;
    dataGapsTitle: string;
    evidenceNote: string;
    emptyGames: string;
    emptyAchievements: string;
    emptyChronicle: string;
    statLabels: { playtime: string; games: string; achievements: string };
  };
  playerTypes: Record<string, PlayerTypeCopy>;
}
