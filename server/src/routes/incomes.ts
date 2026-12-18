import { and, desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { incomes } from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { secured, touch, zCents, zDate, zId, zMonth, zText, inMonth } from '../lib/common.js';

const body = z.object({ description: zText(), amountCents: zCents, date: zDate });
const cols = { id: incomes.id, description: incomes.description, amountCents: incomes.amountCents, date: incomes.date };

export const incomeRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const tags = ['rendas'];

  app.get('/', { schema: { tags, summary: 'Listar rendas (filtro opcional por mês)', ...secured, querystring: z.object({ month: zMonth.optional() }) } }, async (req) =>
    db
      .select(cols)
      .from(incomes)
      .where(and(eq(incomes.userId, req.user.sub), req.query.month ? inMonth(incomes.date, req.query.month!) : undefined))
      .orderBy(desc(incomes.date)),
  );

  app.post('/', { schema: { tags, summary: 'Adicionar renda', ...secured, body } }, async (req, reply) => {
    const row = await db.transaction(async (tx) => {
      const [r] = await tx.insert(incomes).values({ ...req.body, userId: req.user.sub }).returning(cols);
      await touch(tx, req.user.sub);
      return r;
    });
    return reply.status(201).send(row);
  });

  app.patch('/:id', { schema: { tags, summary: 'Editar renda', ...secured, params: zId, body: body.partial() } }, async (req) =>
    db.transaction(async (tx) => {
      const [r] = await tx.update(incomes).set(req.body).where(and(eq(incomes.id, req.params.id), eq(incomes.userId, req.user.sub))).returning(cols);
      if (!r) throw notFound('Renda');
      await touch(tx, req.user.sub);
      return r;
    }),
  );

  app.delete('/:id', { schema: { tags, summary: 'Excluir renda', ...secured, params: zId } }, async (req, reply) => {
    await db.transaction(async (tx) => {
      const del = await tx.delete(incomes).where(and(eq(incomes.id, req.params.id), eq(incomes.userId, req.user.sub))).returning({ id: incomes.id });
      if (!del.length) throw notFound('Renda');
      await touch(tx, req.user.sub);
    });
    return reply.status(204).send();
  });
};
