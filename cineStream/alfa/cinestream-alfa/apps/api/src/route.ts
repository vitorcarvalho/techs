import type { Pool } from '@cs/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { assertSameOrigin, resolveAuth, type RequestAuth } from './auth';
import type { Config } from './config';
import { ApiError, fromZod } from './errors';

export type Deps = { sql: Pool; config: Config };

export type Ctx<B, Q, P> = {
  req: FastifyRequest;
  reply: FastifyReply;
  body: B;
  query: Q;
  params: P;
  auth: RequestAuth;
};

/** `user`: precisa de sessão. `root`: só o utilizador raiz. */
export type Access = 'public' | 'user' | 'root';

export type RouteSpec<B = unknown, Q = unknown, P = unknown, R = unknown> = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: string;
  summary: string;
  access: Access;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  params?: z.ZodType<P>;
  response?: z.ZodType<R>;
  status?: number;
  handler: (ctx: Ctx<B, Q, P>) => Promise<R | void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRoute = RouteSpec<any, any, any, any>;

/** Ajuda a inferir os tipos de cada rota a partir dos esquemas. */
export function route<B = undefined, Q = undefined, P = undefined, R = undefined>(spec: RouteSpec<B, Q, P, R>): AnyRoute {
  return spec as AnyRoute;
}

function parse<T>(schema: z.ZodType<T> | undefined, value: unknown, prefix: string): T {
  if (!schema) return undefined as T;
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw fromZod(r.error, prefix);
  return r.data;
}

export function mount(app: FastifyInstance, deps: Deps, routes: AnyRoute[]): void {
  for (const spec of routes) {
    app.route({
      method: spec.method,
      url: spec.url,
      handler: async (req, reply) => {
        const auth = await resolveAuth(deps.sql, req.headers);
        if (spec.access !== 'public' && !auth.user) throw new ApiError(401, 'unauthenticated', 'Sessão necessária');
        if (spec.access === 'root' && !auth.user?.isRoot) throw new ApiError(403, 'forbidden', 'Só para o utilizador raiz');
        if (spec.method !== 'GET' && auth.transport === 'cookie') assertSameOrigin(req.headers);

        const ctx: Ctx<unknown, unknown, unknown> = {
          req,
          reply,
          auth,
          body: parse(spec.body, req.body, 'body'),
          query: parse(spec.query, req.query, 'query'),
          params: parse(spec.params, req.params, 'params'),
        };
        const result = await spec.handler(ctx);
        if (reply.sent) return reply;
        if (result === undefined) return reply.code(spec.status ?? 204).send();
        const out = spec.response ? spec.response.parse(result) : result;
        return reply.code(spec.status ?? 200).send(out);
      },
    });
  }
}

/** OpenAPI mínimo gerado a partir dos mesmos esquemas zod usados para validar. */
export function openApiDocument(routes: AnyRoute[]): Record<string, unknown> {
  const schema = (s: z.ZodType | undefined, io: 'input' | 'output') => {
    if (!s) return undefined;
    try {
      return z.toJSONSchema(s, { io, unrepresentable: 'any' });
    } catch {
      return {};
    }
  };
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const path = r.url.replace(/:([A-Za-z]+)/g, '{$1}');
    const op: Record<string, unknown> = {
      summary: r.summary,
      security: r.access === 'public' ? [] : [{ cookie: [] }, { bearer: [] }],
      responses: {
        [String(r.status ?? (r.response ? 200 : 204))]: r.response
          ? { description: 'OK', content: { 'application/json': { schema: schema(r.response, 'output') } } }
          : { description: 'Sem conteúdo' },
        default: { description: 'Erro: { error: { code, message, fields? } }' },
      },
    };
    if (r.body) op.requestBody = { content: { 'application/json': { schema: schema(r.body, 'input') } } };
    if (r.query) op['x-query'] = schema(r.query, 'input');
    (paths[path] ??= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.1.0',
    info: { title: 'API da alfa', version: 'v1' },
    components: {
      securitySchemes: {
        cookie: { type: 'apiKey', in: 'cookie', name: 'cs_session' },
        bearer: { type: 'http', scheme: 'bearer' },
      },
    },
    paths,
  };
}
