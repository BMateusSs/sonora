import { cookies } from "next/headers";
import NumberOnesPage from "@/features/charts/NumberOnesPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <NumberOnesPage initialTheme={initialTheme} />;
}
