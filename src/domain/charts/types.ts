export type ChartKind = "artist" | "album" | "track";
export type CatalogSort = "weeks" | "peak" | "plays" | "points" | "sales";

export function sortCatalogItems<T extends {
  id: number;
  name: string;
  weeksOnChart: number;
  peak: number | null;
  plays: number;
  points: number;
  sales: number;
}>(items: T[], sort: CatalogSort): T[] {
  return [...items].sort((left, right) => {
    let order = 0;
    if (sort === "peak") {
      if (left.peak === null) order = right.peak === null ? 0 : 1;
      else if (right.peak === null) order = -1;
      else order = left.peak - right.peak;
    } else {
      const metric = sort === "weeks" ? "weeksOnChart" : sort;
      order = right[metric] - left[metric];
    }

    return order
      || right.points - left.points
      || right.sales - left.sales
      || right.plays - left.plays
      || left.name.localeCompare(right.name)
      || left.id - right.id;
  });
}

export interface WeeklyPlayTotal {
  itemId: string;
  name: string;
  plays: number;
  /** Timestamp do último play da semana, usado como primeiro critério de desempate. */
  lastPlayedAt: Date;
}

export interface ChartEntry extends WeeklyPlayTotal {
  position: number;
}
