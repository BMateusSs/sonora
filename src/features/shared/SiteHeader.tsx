import type { AppTheme } from "./theme";

type ActiveSection = "home" | "charts" | "library" | "certifications" | "statistics" | "settings";

const navigation = [
  { label: "Início", href: "/", section: "home" as const },
  { label: "Charts", href: "/charts", section: "charts" as const },
  { label: "Biblioteca", href: "/library", section: "library" as const },
  { label: "Certificações", href: "/certifications", section: "certifications" as const },
  { label: "Estatísticas", href: "/statistics", section: "statistics" as const },
  { label: "Configurações", href: "/settings/tags", section: "settings" as const },
];

export default function SiteHeader({
  active,
  theme,
  onThemeChange,
}: {
  active: ActiveSection;
  theme?: AppTheme;
  onThemeChange?: (theme: AppTheme) => void;
}) {
  return (
    <header className="topbar">
      <a className="brand" href="/">Sonora</a>
      <nav className="main-nav" aria-label="Navegação principal">
        {navigation.map((item) => item.href ? (
          <a
            className={`nav-link ${item.section === active ? "active" : ""}`}
            href={item.href}
            key={item.label}
            aria-current={item.section === active ? "page" : undefined}
          >
            {item.label}
          </a>
        ) : (
          <span className="nav-link upcoming" key={item.label} aria-disabled="true">{item.label}</span>
        ))}
      </nav>
      {theme && onThemeChange ? (
        <div className="theme-picker" role="group" aria-label="Tema">
          <button
            type="button"
            className={theme === "light" ? "selected" : ""}
            aria-pressed={theme === "light"}
            onClick={() => onThemeChange("light")}
          >
            Claro
          </button>
          <button
            type="button"
            className={theme === "dark" ? "selected" : ""}
            aria-pressed={theme === "dark"}
            onClick={() => onThemeChange("dark")}
          >
            Escuro
          </button>
          <button
            type="button"
            className={theme === "blue" ? "selected" : ""}
            aria-pressed={theme === "blue"}
            onClick={() => onThemeChange("blue")}
          >
            Azul
          </button>
        </div>
      ) : null}
    </header>
  );
}
