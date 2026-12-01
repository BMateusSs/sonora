import { cookies } from "next/headers";
import CertificationsPage from "@/features/certifications/CertificationsPage";
import { resolveAppTheme } from "@/features/shared/theme";

export default async function Page() {
  const savedTheme = (await cookies()).get("sonora-theme")?.value;
  return <CertificationsPage initialTheme={resolveAppTheme(savedTheme)} />;
}
