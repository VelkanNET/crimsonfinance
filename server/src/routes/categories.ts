import { and, asc, count, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { categories, expenses } from '../db/schema.js';
import { conflict, notFound } from '../lib/errors.js';
import { secured, touch, zId, zText } from '../lib/common.js';

export const categoryRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const tags = ['categorias'];

  app.get('/', { schema: { tags, summary: 'Listar categorias', ...secured } }, async (req) =>
    db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.userId, req.user.sub)).orderBy(asc(categories.name)),
  );

  app.post('/', { schema: { tags, summary: 'Criar categoria', ...secured, body: z.object({ name: zText(40) }) } }, async (req, reply) => {
    const row = await db.transaction(async (tx) => {
      const [c] = await tx.insert(categories).values({ userId: req.user.sub, name: req.body.name }).returning({ id: categories.id, name: categories.name });
      await touch(tx, req.user.sub);
      return c;
    });
    return reply.status(201).send(row);
  });

  app.patch('/:id', { schema: { tags, summary: 'Renomear categoria', ...secured, params: zId, body: z.object({ name: zText(40) }) } }, async (req) =>
    db.transaction(async (tx) => {
      const [c] = await tx
        .update(categories)
        .set({ name: req.body.name })
        .where(and(eq(categories.id, req.params.id), eq(categories.userId, req.user.sub)))
        .returning({ id: categories.id, name: categories.name });
      if (!c) throw notFound('Categoria');
      await touch(tx, req.user.sub);
      return c;
    }),
  );

  app.delete('/:id', { schema: { tags, summary: 'Remover categoria (bloqueado se estiver em uso)', ...secured, params: zId } }, async (req, reply) => {
    await db.transaction(async (tx) => {
      const [{ used }] = await tx.select({ used: count() }).from(expenses).where(and(eq(expenses.categoryId, req.params.id), eq(expenses.userId, req.user.sub)));
      if (used > 0) throw conflict(`Categoria usada em ${used} gasto(s). Altere ou exclua esses gastos antes.`, { used });
      const del = await tx.delete(categories).where(and(eq(categories.id, req.params.id), eq(categories.userId, req.user.sub))).returning({ id: categories.id });
      if (!del.length) throw notFound('Categoria');
      await touch(tx, req.user.sub);
    });
    return reply.status(204).send();
  });
};
