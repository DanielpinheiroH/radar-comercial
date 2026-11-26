import { buildApp } from './app.js';
import { env } from './config.js';
const app = buildApp(undefined,{startScheduler:true});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({event:'shutdown_started',signal},'Encerrando servidor e tarefas');
    const timeout = setTimeout(() => process.exit(1), 45000).unref();
    app.close().then(() => { clearTimeout(timeout); }, () => { process.exitCode = 1; });
  });
}
try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch {
  app.log.fatal({ event: 'startup_failed' }, 'Não foi possível iniciar a API');
  await app.close();
  process.exitCode = 1;
}
