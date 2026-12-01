import { cookies } from "next/headers";
import TagsSettingsPage from "@/features/settings/TagsSettingsPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function TagsSettingsRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <TagsSettingsPage initialTheme={initialTheme} />;
}
