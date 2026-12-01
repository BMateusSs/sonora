import { cookies } from "next/headers";
import ItemDetailPage from "@/features/items/ItemDetailPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function ItemRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = resolveAppTheme(savedTheme);
  return <ItemDetailPage initialTheme={initialTheme} />;
}
