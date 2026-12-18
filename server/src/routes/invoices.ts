import { and, asc, desc, eq, isNotNull, notInArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { expenses, paidInvoices } from '../db/schema.js';
import { todayISO } from '../domain/dates.js';
import { conflict, notFound } from '../lib/errors.js';
import { getUser, secured, touch, zMonth, type Tx } from '../lib/common.js';

async function pendingItems(tx: Tx, userId: string, month?: string) {
  const paid = tx.select({ m: paidInvoices.month }).from(paidInvoices).where(eq(paidInvoices.userId, userId));
  return tx
    .select({
      id: expenses.id,
      description: expenses.description,
      amountCents: expenses.amountCents,
      date: expenses.date,
      categoryId: expenses.categoryId,
      invoiceMonth: expenses.invoiceMonth,
      installment: expenses.installment,
      installments: expenses.installments,
    })
    .from(expenses)
    .where(
      and(
        eq(expenses.userId, userId),
        isNotNull(expenses.invoiceMonth),
        notInArray(expenses.invoiceMonth, paid),
        month ? eq(expenses.invoiceMonth, month) : undefined,
      ),
    )
    .orderBy(asc(expenses.invoiceMonth), asc(expenses.date));
}

export const invoiceRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const tags = ['faturas'];
  const zParams = z.object({ month: zMonth });

  app.get('/', { schema: { tags, summary: 'Faturas em aberto (com compras) e faturas pagas', ...secured } }, async (req) => {
    const userId = req.user.sub;
    const [user, items, paid] = await Promise.all([
      getUser(db, userId),
      pendingItems(db, userId),
      db.select({ month: paidInvoices.month, amountCents: paidInvoices.amountCents, paidAt: paidInvoices.paidAt }).from(paidInvoices).where(eq(paidInvoices.userId, userId)).orderBy(desc(paidInvoices.month)),
    ]);
    const open = new Map<string, { month: string; totalCents: number; items: typeof items }>();
    for (const it of items) {
      const inv = open.get(it.invoiceMonth!) ?? { month: it.invoiceMonth!, totalCents: 0, items: [] };
      inv.totalCents += it.amountCents;
      inv.items.push(it);
      open.set(inv.month, inv);
    }
    return { closingDay: user.closingDay, open: [...open.values()], paid };
  });

  app.post('/:month/pay', { schema: { tags, summary: 'Marcar fatura como paga', ...secured, params: zParams } }, async (req, reply) => {
    const userId = req.user.sub;
    const row = await db.transaction(async (tx) => {
      const [already] = await tx.select().from(paidInvoices).where(and(eq(paidInvoices.userId, userId), eq(paidInvoices.month, req.params.month)));
      if (already) throw conflict(`A fatura de ${req.params.month} já está paga.`);
      const [{ total }] = await tx
        .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)`.mapWith(Number) })
        .from(expenses)
        .where(and(eq(expenses.userId, userId), eq(expenses.invoiceMonth, req.params.month)));
      if (total === 0) throw notFound('Fatura em aberto');
      const [p] = await tx.insert(paidInvoices).values({ userId, month: req.params.month, amountCents: total, paidAt: todayISO() }).returning({
        month: paidInvoices.month,
        amountCents: paidInvoices.amountCents,
        paidAt: paidInvoices.paidAt,
      });
      await touch(tx, userId);
      return p;
    });
    return reply.status(201).send(row);
  });

  app.delete('/:month/pay', { schema: { tags, summary: 'Desfazer pagamento da fatura', ...secured, params: zParams } }, async (req, reply) => {
    await db.transaction(async (tx) => {
      const del = await tx
        .delete(paidInvoices)
        .where(and(eq(paidInvoices.userId, req.user.sub), eq(paidInvoices.month, req.params.month)))
        .returning({ month: paidInvoices.month });
      if (!del.length) throw notFound('Pagamento de fatura');
      await touch(tx, req.user.sub);
    });
    return reply.status(204).send();
  });
};
