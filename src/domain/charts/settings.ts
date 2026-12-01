export type RankingTieBreaker = "oldest-scrobble" | "newest-scrobble";

export interface SalesWeights {
  album: { plays: number; points: number };
  track: { plays: number; points: number };
}

export type ChartPositionLimits = Record<"artist" | "album" | "track", number>;

export interface CertificationThresholds {
  gold: number;
  platinum: number;
  diamond: number;
}

export type CertificationThresholdsByKind = Record<"album" | "track", CertificationThresholds>;

export const DEFAULT_CHART_RULES = {
  timezone: "America/Sao_Paulo",
  weekStartsOn: 5,
  positionLimits: { artist: 50, album: 50, track: 50 },
  rankingTieBreaker: "oldest-scrobble",
  salesWeights: {
    album: { plays: 1_000, points: 800 },
    track: { plays: 10_000, points: 1_500 },
  },
  certificationThresholds: {
    album: { gold: 500_000, platinum: 1_000_000, diamond: 10_000_000 },
    track: { gold: 500_000, platinum: 1_000_000, diamond: 10_000_000 },
  },
} satisfies {
  timezone: string;
  weekStartsOn: number;
  positionLimits: ChartPositionLimits;
  rankingTieBreaker: RankingTieBreaker;
  salesWeights: SalesWeights;
  certificationThresholds: CertificationThresholdsByKind;
};
