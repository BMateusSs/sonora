import { cookies } from "next/headers";
import ItemDetailPage from "@/features/items/ItemDetailPage";

export default async function ItemRoute() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <ItemDetailPage initialTheme={initialTheme} />;
}
