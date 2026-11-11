import SiteHeader from "@/features/shared/SiteHeader";

export default function ChartsLandingPage() {
  return (
    <main className="sonora-shell">
      <SiteHeader active="charts" />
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
