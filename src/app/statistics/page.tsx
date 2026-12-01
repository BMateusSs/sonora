import { cookies } from "next/headers";
import StatisticsPage from "@/features/statistics/StatisticsPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <StatisticsPage initialTheme={initialTheme} />;
}
