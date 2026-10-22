import { openDatabase } from '@chaosmos/db';
import { loadConfig } from './config';
import { seedDemo } from './seed';
import { buildServer } from './server';
import { EventBus } from './services/bus';
import { OutboxDispatcher } from './services/outbox';

const config = loadConfig();
const handle = await openDatabase({ databaseUrl: config.databaseUrl, dataDir: config.dataDir });
const bus = new EventBus();
const outbox = new OutboxDispatcher(handle.db, bus);
const { app, engine, approvalService, jobService, ingestOpts } = buildServer({
  config,
  db: handle.db,
  driver: handle.driver,
  bus,
  outbox,
  logger: { level: config.logLevel },
});

if (config.demoMode) {
  const seeded = await seedDemo(handle.db, engine, ingestOpts);
  if (seeded.seeded) app.log.info(`[seed] SIMULATED demo data created (${seeded.runs} runs)`);
  const resumed = await engine.resumeAll();
  if (resumed) app.log.info(`[sim] resumed ${resumed} simulated run(s)`);
}
outbox.start();
const ttl = setInterval(() => {
  void approvalService.expireDue().catch((e) => app.log.error(e));
  void jobService.sweepExpiredLeases().catch((e) => app.log.error(e));
}, 15_000);
ttl.unref();

await app.listen({ host: config.listenHost, port: config.port });
app.log.info(
  `Chaosmos control plane on http://${config.listenHost}:${config.port} · db=${handle.driver} (${handle.location}) · demo=${config.demoMode} · realExecution=${config.realExecutionEnabled}`,
);

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received — shutting down`);
  engine.shutdown();
  outbox.stop();
  clearInterval(ttl);
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
