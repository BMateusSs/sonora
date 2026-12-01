import type { ChartKind } from "./types";
import { DEFAULT_CHART_RULES, type SalesWeights } from "./settings";

/** Default weights used when a profile has not stored custom chart rules yet. */
export const SALES_WEIGHTS: SalesWeights = DEFAULT_CHART_RULES.salesWeights;

export function pointsForPosition(position: number): number {
  return Math.max(0, 100 - 2 * (position - 1));
}

export function weeklySales(
  kind: Exclude<ChartKind, "artist">,
  position: number,
  plays: number,
  salesWeights: SalesWeights = SALES_WEIGHTS,
): number {
  const weights = salesWeights[kind];
  return weights.plays * plays + weights.points * pointsForPosition(position);
}
