import type { ChartKind } from "@/domain/charts/types";

export interface CatalogHistoryPoint {
  weekNumber: number;
  startsAt: string;
  endsAt: string;
  timezone: string;
  position: number;
  plays: number;
  points: number;
  sales: number;
}

export interface YearEndHistoryPoint {
  year: number;
  position: number;
  plays: number;
}

export interface CatalogItemView {
  id: number;
  artistId: number | null;
  kind: ChartKind;
  name: string;
  artistName: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  imageHref: string | null;
  imageCredit: string | null;
  plays: number;
  points: number;
  sales: number;
  peak: number | null;
  weeksOnChart: number;
  currentPosition: number | null;
  overallRank: number;
  history: CatalogHistoryPoint[];
  playsOnParent?: number;
}

export interface CatalogPageView {
  kind: ChartKind;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  items: CatalogItemView[];
}

export interface ItemDetailView {
  item: CatalogItemView;
  yearEndHistory: YearEndHistoryPoint[];
  related: {
    albums?: CatalogItemView[];
    tracks?: CatalogItemView[];
  };
}
