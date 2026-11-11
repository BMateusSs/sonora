import { cookies } from "next/headers";
import StatisticsPage from "@/features/statistics/StatisticsPage";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <StatisticsPage initialTheme={initialTheme} />;
}
