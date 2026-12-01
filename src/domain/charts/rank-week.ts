import type { ChartEntry, WeeklyPlayTotal } from "./types";
import type { RankingTieBreaker } from "./settings";

/**
 * Ordena um conjunto de totais semanais pelas regras do Sonora:
 * mais plays, timestamp de conclusão menor e, por fim, id estável.
 */
export function rankWeek(
  items: readonly WeeklyPlayTotal[],
  maxPositions: number,
  tieBreaker: RankingTieBreaker = "oldest-scrobble",
): ChartEntry[] {
  if (!Number.isInteger(maxPositions) || maxPositions < 1) {
    throw new Error("maxPositions precisa ser um inteiro maior que zero.");
  }

  const ranked = [...items]
    .filter((item) => item.plays > 0)
    .sort((left, right) => {
      if (left.plays !== right.plays) return right.plays - left.plays;
      const timeDifference = left.lastPlayedAt.getTime() - right.lastPlayedAt.getTime();
      if (timeDifference !== 0) return tieBreaker === "newest-scrobble" ? -timeDifference : timeDifference;
      return left.itemId.localeCompare(right.itemId);
    })
    .slice(0, maxPositions);

  return ranked.map((item, index) => ({ ...item, position: index + 1 }));
}
