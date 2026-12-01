import { cookies } from "next/headers";
import LibraryPage from "@/features/library/LibraryPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function LibraryRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <LibraryPage initialTheme={initialTheme} />;
}
