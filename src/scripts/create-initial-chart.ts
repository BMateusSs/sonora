import "dotenv/config";
import { createInitialChart } from "@/infrastructure/database/create-initial-chart";

async function main() {
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) throw new Error("Defina SONORA_LASTFM_USERNAME no arquivo .env.");

  const summary = await createInitialChart(username);
  const start = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeZone: "America/Sao_Paulo",
  }).format(summary.firstPeriodStart);
  const action = summary.created ? "Criado" : "Já existia";
  console.log(`${action}: ${summary.weekCount} semanas a partir de ${start}, com ${summary.entryCount} entradas de chart.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
