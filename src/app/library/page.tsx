import { cookies } from "next/headers";
import LibraryPage from "@/features/library/LibraryPage";

export default async function LibraryRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <LibraryPage initialTheme={initialTheme} />;
}
