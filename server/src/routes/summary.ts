import { and, eq, isNotNull, ne, notInArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { categories, expenses, incomes, paidInvoices } from '../db/schema.js';
import { secured, zMonth, inMonth } from '../lib/common.js';

const total = (col: typeof expenses.amountCents | typeof incomes.amountCents | typeof paidInvoices.amountCents) =>
  sql<number>`coalesce(sum(${col}), 0)`.mapWith(Number);

export const summaryRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.get(
    '/',
    { schema: { tags: ['resumo'], summary: 'Saldo, crédito pendente e totais do mês (agregados no banco)', ...secured, querystring: z.object({ month: zMonth }) } },
    async (req) => {
      const userId = req.user.sub;
      const { month } = req.query;
      const paidMonths = db.select({ m: paidInvoices.month }).from(paidInvoices).where(eq(paidInvoices.userId, userId));

      const [[inc], [cash], [paid], [pending], [monthInc], byCategory, byMethod] = await Promise.all([
        db.select({ v: total(incomes.amountCents) }).from(incomes).where(eq(incomes.userId, userId)),
        db.select({ v: total(expenses.amountCents) }).from(expenses).where(and(eq(expenses.userId, userId), ne(expenses.method, 'credito'))),
        db.select({ v: total(paidInvoices.amountCents) }).from(paidInvoices).where(eq(paidInvoices.userId, userId)),
        db
          .select({ v: total(expenses.amountCents) })
          .from(expenses)
          .where(and(eq(expenses.userId, userId), isNotNull(expenses.invoiceMonth), notInArray(expenses.invoiceMonth, paidMonths))),
        db.select({ v: total(incomes.amountCents) }).from(incomes).where(and(eq(incomes.userId, userId), inMonth(incomes.date, month))),
        db
          .select({ categoryId: categories.id, name: categories.name, totalCents: total(expenses.amountCents) })
          .from(expenses)
          .innerJoin(categories, eq(categories.id, expenses.categoryId))
          .where(and(eq(expenses.userId, userId), inMonth(expenses.date, month)))
          .groupBy(categories.id, categories.name)
          .orderBy(sql`3 desc`),
        db
          .select({ method: expenses.method, totalCents: total(expenses.amountCents) })
          .from(expenses)
          .where(and(eq(expenses.userId, userId), inMonth(expenses.date, month)))
          .groupBy(expenses.method),
      ]);

      const balanceCents = inc.v - cash.v - paid.v;
      return {
        balanceCents,
        pendingCreditCents: pending.v,
        balanceAfterCreditCents: balanceCents - pending.v,
        month: {
          month,
          incomeCents: monthInc.v,
          expenseCents: byMethod.reduce((t, m) => t + m.totalCents, 0),
          byCategory,
          byMethod: Object.fromEntries(['debito', 'credito', 'dinheiro', 'pix'].map((m) => [m, byMethod.find((x) => x.method === m)?.totalCents ?? 0])),
        },
      };
    },
  );
};
