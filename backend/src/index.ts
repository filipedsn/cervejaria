import './lib/load-env.js';
import { buildApp, setupSocketIO } from './app.js';
import { startKibanaAlertPoller, stopKibanaAlertPoller } from './lib/kibana-alert-poller.js';
import { prisma } from './lib/prisma.js';
import { registerProcessErrorHandlers } from './lib/process-handlers.js';
import { getReleaseContext } from './lib/release-context.js';
import { initializeTechnicalTelemetry, shutdownTechnicalTelemetry } from './lib/technical-telemetry-logger.js';
import { renewAgendaWindows } from './lib/operacao/agenda.js';
import { INTERVALO_LIMPEZA_IDEMPOTENCIA_MS, limparChavesIdempotenciaAntigas } from './lib/operacao/limpeza-idempotencia.js';
import { writeFreezeStatus } from './lib/write-freeze.js';

registerProcessErrorHandlers();

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const HOST = process.env.HOST ?? '0.0.0.0';
let agendaRenewalTimer: ReturnType<typeof setInterval> | null = null;
let idempotencyCleanupTimer: ReturnType<typeof setInterval> | null = null;

async function main() {
  initializeTechnicalTelemetry();
  const app = await buildApp();
  setupSocketIO(app, app.server);

  await app.listen({ port: PORT, host: HOST });

  app.log.info({ ...getReleaseContext() }, `API rodando em http://${HOST}:${PORT}`);
  startKibanaAlertPoller(app.log, 'api');
  const renew = () => void renewAgendaWindows(prisma).then((result) => { app.log.info(result, 'Janela finita de recorrências da agenda renovada'); for (const failure of result.falhas) app.log.warn(failure, 'Regra da agenda não foi renovada por conflito ou falha'); }).catch((error) => app.log.error({ err: error }, 'Falha ao renovar recorrências da agenda'));
  renew();
  agendaRenewalTimer = setInterval(renew, 6 * 60 * 60 * 1000);
  // TAP-221: chaves de idempotência com mais de 30 dias saem uma vez por dia, em lotes.
  const cleanIdempotency = () => {
    if (writeFreezeStatus().blocked) return app.log.info('Limpeza das chaves de idempotência adiada: escritas bloqueadas para manutenção');
    void limparChavesIdempotenciaAntigas(prisma)
      .then((result) => { if (result.apagadas > 0 || result.restamAntigas) app.log.info(result, 'Chaves de idempotência antigas removidas'); })
      .catch((error) => app.log.error({ err: error }, 'Falha ao limpar chaves de idempotência antigas'));
  };
  cleanIdempotency();
  idempotencyCleanupTimer = setInterval(cleanIdempotency, INTERVALO_LIMPEZA_IDEMPOTENCIA_MS);
}

main().catch(async (err) => {
  console.error(err);
  await shutdownTechnicalTelemetry();
  await prisma.$disconnect();
  process.exit(1);
});

process.on('SIGINT', async () => {
  if (agendaRenewalTimer) clearInterval(agendaRenewalTimer);
  if (idempotencyCleanupTimer) clearInterval(idempotencyCleanupTimer);
  stopKibanaAlertPoller();
  await shutdownTechnicalTelemetry();
  await prisma.$disconnect();
  process.exit(0);
});
