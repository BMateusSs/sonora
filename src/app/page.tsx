import { cookies } from "next/headers";
import HomePage from "@/features/home/HomePage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <HomePage initialTheme={initialTheme} />;
}
