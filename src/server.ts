import { createTriageApp } from "./app.ts";

const PORT = Number(process.env.PORT ?? 3000);

const app = await createTriageApp();
app.server.listen(PORT, () => {
  console.log(`triage listening on http://localhost:${PORT}`);
  console.log(
    `model ${app.classifier.name} · ${app.tickets.length} tickets · CV accuracy ${(app.report.accuracy * 100).toFixed(1)}% · gate ${app.gate}`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => app.server.close(() => process.exit(0)));
}
