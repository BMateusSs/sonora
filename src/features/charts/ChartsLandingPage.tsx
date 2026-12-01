"use client";

import { useLayoutEffect, useState } from "react";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

export default function ChartsLandingPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [theme, setTheme] = useState<AppTheme>(initialTheme);

  useLayoutEffect(() => {
    if (document.cookie.includes("sonora-theme=")) return;
    const savedTheme = window.localStorage.getItem("sonora-home-theme");
    if (isAppTheme(savedTheme)) {
      setTheme(savedTheme);
      document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <main className={`sonora-shell home-theme-${theme}`}>
      <SiteHeader active="charts" theme={theme} onThemeChange={changeTheme} />
      <section className="charts-hub">
        <span className="eyebrow">Explore seus rankings</span>
        <h1 className="charts-hub-title">Charts</h1>
        <div className="charts-banner-grid">
          <a className="charts-banner weekly-banner" href="/charts/weekly">
            <span className="charts-banner-kicker">Toda semana</span>
            <strong>Charts semanais</strong>
            <span>Veja artistas, álbuns e músicas que marcaram cada semana.</span>
            <span className="charts-banner-arrow" aria-hidden="true">→</span>
          </a>
          <a className="charts-banner yearly-banner" href="/charts/year-end">
            <span className="charts-banner-kicker">Uma retrospectiva</span>
            <strong>Year-End Charts</strong>
            <span>Reviva os destaques de cada ano, com até 100 posições por categoria.</span>
            <span className="charts-banner-arrow" aria-hidden="true">→</span>
          </a>
        </div>
      </section>
    </main>
  );
}
