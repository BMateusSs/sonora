import { cookies } from "next/headers";
import ChartRulesSettingsPage from "@/features/settings/ChartRulesSettingsPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function ChartRulesSettingsRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <ChartRulesSettingsPage initialTheme={initialTheme} />;
}
