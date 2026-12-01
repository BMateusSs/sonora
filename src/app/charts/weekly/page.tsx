import { cookies } from "next/headers";
import ChartsPage from "@/features/charts/ChartsPage";
import { resolveAppTheme } from "@/features/shared/theme";
import type { ChartKind } from "@/domain/charts/types";

const chartKinds = new Set<ChartKind>(["artist", "album", "track"]);

export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string; week?: string }> }) {
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const kind = chartKinds.has(params.kind as ChartKind) ? params.kind as ChartKind : "track";
  const requestedWeek = params.week && /^\d+$/.test(params.week) && Number(params.week) > 0 ? Number(params.week) : null;
  const savedTheme = cookieStore.get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <ChartsPage initialKind={kind} initialWeek={requestedWeek} initialTheme={initialTheme} />;
}
