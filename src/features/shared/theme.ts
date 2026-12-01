export type AppTheme = "light" | "dark" | "blue";

export function isAppTheme(value: string | null | undefined): value is AppTheme {
  return value === "light" || value === "dark" || value === "blue";
}

export function resolveAppTheme(value: string | undefined): AppTheme {
  return isAppTheme(value) ? value : "light";
}
