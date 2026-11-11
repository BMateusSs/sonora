import { cookies } from "next/headers";
import TagsSettingsPage from "@/features/settings/TagsSettingsPage";

export default async function TagsSettingsRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <TagsSettingsPage initialTheme={initialTheme} />;
}
