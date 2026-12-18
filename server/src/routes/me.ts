import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { users } from '../db/schema.js';
import { verifyPassword } from '../auth/password.js';
import { HttpError } from '../lib/errors.js';
import { getUser, secured, touch } from '../lib/common.js';

export const meRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.get('/', { schema: { tags: ['conta'], summary: 'Dados da conta', ...secured } }, async (req) => {
    const u = await getUser(db, req.user.sub);
    if (!u) throw new HttpError(401, 'Conta não encontrada.');
    return { id: u.id, name: u.name, email: u.email, closingDay: u.closingDay, dataVersion: u.dataVersion, createdAt: u.createdAt };
  });

  app.patch(
    '/settings',
    { schema: { tags: ['conta'], summary: 'Alterar dia de fechamento da fatura', ...secured, body: z.object({ closingDay: z.number().int().min(1).max(28) }) } },
    async (req) => {
      await db.transaction(async (tx) => {
        await tx.update(users).set({ closingDay: req.body.closingDay }).where(eq(users.id, req.user.sub));
        await touch(tx, req.user.sub);
      });
      return { closingDay: req.body.closingDay };
    },
  );

  // LGPD: o titular pode apagar a conta e todos os dados (cascata no banco).
  app.delete(
    '/',
    { schema: { tags: ['conta'], summary: 'Excluir conta e todos os dados', ...secured, body: z.object({ password: z.string().max(128) }) } },
    async (req, reply) => {
      const u = await getUser(db, req.user.sub);
      if (!u || !(await verifyPassword(req.body.password, u.passwordHash))) throw new HttpError(401, 'Senha incorreta.');
      await db.delete(users).where(eq(users.id, u.id));
      return reply.status(204).send();
    },
  );
};
