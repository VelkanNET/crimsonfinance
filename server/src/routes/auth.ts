import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { categories, refreshTokens, users } from '../db/schema.js';
import { DEFAULT_CATEGORIES } from '../domain/defaults.js';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.js';
import { ACCESS_TOKEN_TTL, hashToken, newRefreshToken } from '../auth/tokens.js';
import { HttpError } from '../lib/errors.js';
import type { Tx } from '../lib/common.js';

const zEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));
const zPassword = z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres.').max(128);
const limited = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const rl = app.deps.rateLimit === false ? {} : undefined;

  async function issueTokens(tx: Tx, user: { id: string; name: string; email: string }) {
    const accessToken = app.jwt.sign({ sub: user.id }, { expiresIn: ACCESS_TOKEN_TTL });
    const refresh = newRefreshToken();
    await tx.insert(refreshTokens).values({ userId: user.id, tokenHash: refresh.hash, expiresAt: refresh.expiresAt });
    return { user: { id: user.id, name: user.name, email: user.email }, accessToken, refreshToken: refresh.token };
  }

  app.post(
    '/register',
    {
      config: rl ?? limited(5),
      schema: { tags: ['auth'], summary: 'Criar conta', body: z.object({ name: z.string().trim().min(1).max(80), email: zEmail, password: zPassword }) },
    },
    async (req, reply) => {
      const { name, email, password } = req.body;
      const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (exists) throw new HttpError(409, 'Este e-mail já está cadastrado.');

      const passwordHash = await hashPassword(password, app.deps.passwordParams);
      const result = await db.transaction(async (tx) => {
        const [user] = await tx.insert(users).values({ name, email, passwordHash }).returning();
        await tx.insert(categories).values(DEFAULT_CATEGORIES.map((n) => ({ userId: user.id, name: n })));
        return issueTokens(tx, user);
      });
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/login',
    {
      config: rl ?? limited(10),
      schema: { tags: ['auth'], summary: 'Entrar', body: z.object({ email: zEmail, password: z.string().max(128) }) },
    },
    async (req) => {
      const [user] = await db.select().from(users).where(eq(users.email, req.body.email));
      // Mesmo sem usuário, calcula um hash: o tempo de resposta não revela se o e-mail existe.
      const ok = await verifyPassword(req.body.password, user?.passwordHash ?? (await getDummyHash(app.deps.passwordParams)));
      if (!user || !ok) throw new HttpError(401, 'E-mail ou senha incorretos.');
      return issueTokens(db, user);
    },
  );

  app.post(
    '/refresh',
    {
      config: rl ?? limited(30),
      schema: { tags: ['auth'], summary: 'Renovar sessão (refresh token rotativo)', body: z.object({ refreshToken: z.string().min(10).max(200) }) },
    },
    async (req) => {
      const hash = hashToken(req.body.refreshToken);
      const [row] = await db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, hash));
      if (!row) throw new HttpError(401, 'Sessão inválida. Entre novamente.');

      if (row.revokedAt) {
        // Token já usado sendo reapresentado = possível roubo: derruba todas as sessões do usuário.
        // (Fora de transação de propósito: o erro abaixo não pode desfazer esta revogação.)
        await db.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, row.userId), isNull(refreshTokens.revokedAt)));
        throw new HttpError(401, 'Sessão inválida. Entre novamente.');
      }
      if (row.expiresAt < new Date()) throw new HttpError(401, 'Sessão expirada. Entre novamente.');

      return db.transaction(async (tx) => {
        // A condição "revoked_at is null" no UPDATE impede que duas renovações simultâneas usem o mesmo token.
        const claimed = await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt)))
          .returning({ id: refreshTokens.id });
        if (!claimed.length) throw new HttpError(401, 'Sessão inválida. Entre novamente.');
        const [user] = await tx.select().from(users).where(eq(users.id, row.userId));
        return issueTokens(tx, user);
      });
    },
  );

  app.post(
    '/logout',
    { schema: { tags: ['auth'], summary: 'Sair (revoga o refresh token)', body: z.object({ refreshToken: z.string().max(200) }) } },
    async (req, reply) => {
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.tokenHash, hashToken(req.body.refreshToken)), isNull(refreshTokens.revokedAt)));
      return reply.status(204).send();
    },
  );
};
