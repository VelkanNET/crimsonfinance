import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { ScryptOptions } from 'node:crypto';
import type { DB } from './db/client.js';
import { HttpError } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { categoryRoutes } from './routes/categories.js';
import { incomeRoutes } from './routes/incomes.js';
import { expenseRoutes } from './routes/expenses.js';
import { invoiceRoutes } from './routes/invoices.js';
import { summaryRoutes } from './routes/summary.js';
import { syncRoutes } from './routes/sync.js';

export interface AppDeps {
  db: DB;
  jwtSecret: string;
  corsOrigins?: string[];
  rateLimit?: boolean;
  logger?: boolean;
  /** Atrás de proxy (Render, Railway...): usa o IP real do cliente no limite de tentativas. */
  trustProxy?: boolean;
  /** Permite custo menor de hash nos testes. */
  passwordParams?: ScryptOptions;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
    authenticate: (req: FastifyRequest) => Promise<void>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

export async function buildApp(deps: AppDeps) {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 5 * 1024 * 1024, trustProxy: deps.trustProxy ?? false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('deps', deps);

  const origins = deps.corsOrigins ?? ['*'];
  await app.register(cors, {
    origin: origins.includes('*') ? true : origins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(rateLimit, { global: false });
  await app.register(jwt, { secret: deps.jwtSecret });

  app.decorate('authenticate', async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw new HttpError(401, 'Sessão inválida ou expirada.');
    }
  });

  await app.register(swagger, {
    openapi: {
      info: { title: 'CrimsonFinance API', version: '1.0.0', description: 'API REST do CrimsonFinance — Wagner Marques · Crimson Genesis Studio' },
      components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown; code?: string; cause?: { code?: string } }, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: err.message, ...err.details });
    }
    if (err.validation) {
      return reply.status(400).send({ error: 'Dados inválidos.', details: err.validation });
    }
    const pgCode = err.code ?? err.cause?.code;
    if (pgCode === '23505') return reply.status(409).send({ error: 'Registro duplicado.' });
    if (pgCode === '23514') return reply.status(400).send({ error: 'Dados inconsistentes.' });
    if (pgCode === '23503') return reply.status(409).send({ error: 'Registro em uso por outros dados.' });
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: err.message });
    }
    req.log.error(err);
    return reply.status(500).send({ error: 'Erro interno do servidor.' });
  });

  app.get('/health', { schema: { hide: true } }, async () => ({ ok: true }));

  await app.register(authRoutes, { prefix: '/auth' });

  // Tudo abaixo exige token válido.
  await app.register(async (secured) => {
    secured.addHook('onRequest', app.authenticate);
    await secured.register(meRoutes, { prefix: '/me' });
    await secured.register(categoryRoutes, { prefix: '/categories' });
    await secured.register(incomeRoutes, { prefix: '/incomes' });
    await secured.register(expenseRoutes, { prefix: '/expenses' });
    await secured.register(invoiceRoutes, { prefix: '/invoices' });
    await secured.register(summaryRoutes, { prefix: '/summary' });
    await secured.register(syncRoutes, { prefix: '/sync' });
  });

  return app;
}
