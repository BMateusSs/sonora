import { cookies } from "next/headers";
import HomePage from "@/features/home/HomePage";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  const initialTheme = savedTheme === "dark" ? "dark" : "light";
  return <HomePage initialTheme={initialTheme} />;
}
