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
  /** Numbers behind the sentence; the sentence itself is theme copy. */
  facts: Record<string, number>;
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
  /** Facts behind the score. The sentence around them belongs to the theme. */
  rationale: RationaleFacts;
}

export interface RationaleFacts {
  kind: 'scored' | 'insufficient' | 'private';
  games: number;
  hours: number;
  sharePercent: number;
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

export type Locale = 'en' | 'zh';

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
  charts: {
    radar: string;
    strokeWidth: number;
    showAxisLabels: boolean;
    fillOpacity: number;
  };
  motion: { duration: string; easing: string; intensity: string };
  /** Dimension wording, so the domain can stay language-free. */
  dimensionLabels: Record<DimensionId, string>;
  copy: {
    brand: string;
    brandSub: string;
    homeLabel: string;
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
    shareTitle: string;
    shareCopied: string;
    shareCopyFailed: string;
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
    languageLabel: string;
    langEnglish: string;
    langChinese: string;
    dimensionScoredChip: string;
    signalChip: string;
    noSignalChip: string;
    dnaCaptionNone: string;
    dnaCaptionPartial: string;
    dnaCaptionAll: string;
    confidenceLabel: string;
    evidenceSummaryScored: string;
    evidenceSummaryEmpty: string;
    evidenceHours: string;
    noContributingTitles: string;
    rationaleScored: string;
    rationaleInsufficient: string;
    rationalePrivate: string;
    structuralAchievement: string;
    structuralBreadth: string;
    structuralRecentCompetitive: string;
    structuralMultiplayer: string;
    gapLabels: {
      libraryPrivate: string;
      achievementsUnavailable: string;
      avatarMissing: string;
      steamLevelUnavailable: string;
      dimensionsUnscored: string;
    };
    statHoursUnit: string;
    statOwnedUnit: string;
    statUnlockedUnit: string;
    statInsufficientValue: string;
    statAcrossTitles: string;
    statAcrossOneTitle: string;
    statNoPlaytime: string;
    statPrivateSub: string;
    statPlayedSub: string;
    statAchievementsSub: string;
    statAchievementsOneTitle: string;
    statNoAchievementsSub: string;
    statsFoot: string;
    statsFootNoAchievements: string;
    statsFootNoPlaytime: string;
    statsFootNothing: string;
    statsAria: string;
    noPublicPlaytimeAria: string;
    featuredTop: string;
    noGamesTitle: string;
    coverUnavailable: string;
    coverAppId: string;
    noAchievementData: string;
    coverAlt: string;
    achievementsColumn: string;
    activityColumn: string;
    noAchievementTitles: string;
    noAchievementsTitle: string;
    noActivity: string;
    playtimeTotal: string;
    playtimeRecent: string;
    playtimeNoRecent: string;
    heroAnalyzed: string;
    heroNoData: string;
    signatureTitle: string;
    signatureProfile: string;
    signatureNA: string;
    signatureAria: string;
    avatarAlt: string;
    avatarMissingAlt: string;
    levelLabel: string;
    badgeLevel: string;
    footerImported: string;
    footerDisclaimer: string;
    footerMockTail: string;
    footerMark: string;
    radar: { scoredFull: string; scoredPartial: string; missing: string; missingJoin: string; listJoin: string; none: string; na: string };
  };
  playerTypes: Record<string, PlayerTypeCopy>;
}
