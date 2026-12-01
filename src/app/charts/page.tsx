import { cookies } from "next/headers";
import ChartsLandingPage from "@/features/charts/ChartsLandingPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  return <ChartsLandingPage initialTheme={resolveAppTheme(savedTheme)} />;
}
