import { cookies } from "next/headers";
import NumberOnesPage from "@/features/charts/NumberOnesPage";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <NumberOnesPage initialTheme={initialTheme} />;
}
