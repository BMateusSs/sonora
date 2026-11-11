import type { ChartKind } from "./types";

/** Experimental weights used for this sales preview; they are not persisted. */
export const SALES_WEIGHTS = {
  album: { plays: 1_000, points: 800 },
  track: { plays: 10_000, points: 1_500 },
} as const;

export function pointsForPosition(position: number): number {
  return Math.max(0, 100 - 2 * (position - 1));
}

export function weeklySales(kind: Exclude<ChartKind, "artist">, position: number, plays: number): number {
  const weights = SALES_WEIGHTS[kind];
  return weights.plays * plays + weights.points * pointsForPosition(position);
}
