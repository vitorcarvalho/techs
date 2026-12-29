import Fastify, { type FastifyInstance } from 'fastify';
import { ApiError } from './errors';
import { mount, openApiDocument, type AnyRoute, type Deps } from './route';
import { adminRoutes } from './routes/admin';
import { assetRoutes, mountCardRoute } from './routes/assets';
import { authRoutes } from './routes/auth';
import { mountInternalRoutes } from './routes/internal';
import { orgRoutes } from './routes/orgs';
import { transferRoutes } from './routes/transfers';

export function allRoutes(deps: Deps): AnyRoute[] {
  return [
    ...authRoutes(deps),
    ...orgRoutes(deps),
    ...assetRoutes(deps),
    ...transferRoutes(deps),
    ...adminRoutes(deps),
  ];
}

export function buildServer(deps: Deps, opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send(err.body());
    const status = err.statusCode ?? 500;
    if (status < 500) {
      return reply.code(status).send({ error: { code: 'bad_request', message: err.message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'internal', message: 'Erro interno' } });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Rota não encontrada' } }));

  const routes = allRoutes(deps);
  mount(app, deps, routes);
  mountCardRoute(app, deps);
  mountInternalRoutes(app, deps);

  app.get('/api/v1/health', async () => {
    await deps.sql`select 1`;
    return { ok: true, version: process.env.APP_VERSION ?? 'dev' };
  });
  const doc = openApiDocument(routes);
  app.get('/api/v1/openapi.json', async () => doc);

  return app;
}
