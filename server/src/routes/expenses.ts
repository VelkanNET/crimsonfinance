import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { categories, expenses, paidInvoices } from '../db/schema.js';
import { buildExpenseRows } from '../domain/installments.js';
import { invoiceMonthFor } from '../domain/dates.js';
import { conflict, HttpError, notFound } from '../lib/errors.js';
import { getUser, secured, touch, zCents, zDate, zId, zMethod, zMonth, zText, type Tx, inMonth } from '../lib/common.js';

const cols = {
  id: expenses.id,
  description: expenses.description,
  amountCents: expenses.amountCents,
  date: expenses.date,
  method: expenses.method,
  categoryId: expenses.categoryId,
  invoiceMonth: expenses.invoiceMonth,
  installmentGroup: expenses.installmentGroup,
  installment: expenses.installment,
  installments: expenses.installments,
};

async function assertCategory(tx: Tx, userId: string, categoryId: string) {
  const [c] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  if (!c) throw notFound('Categoria');
}

async function assertNotPaid(tx: Tx, userId: string, months: (string | null)[], msg: (m: string) => string) {
  const list = months.filter((m): m is string => !!m);
  if (!list.length) return;
  const [paid] = await tx
    .select({ month: paidInvoices.month })
    .from(paidInvoices)
    .where(and(eq(paidInvoices.userId, userId), inArray(paidInvoices.month, list)))
    .orderBy(asc(paidInvoices.month))
    .limit(1);
  if (paid) throw conflict(msg(paid.month), { invoiceMonth: paid.month });
}

export const expenseRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const tags = ['gastos'];

  app.get(
    '/',
    { schema: { tags, summary: 'Listar gastos (filtros opcionais: mês e método)', ...secured, querystring: z.object({ month: zMonth.optional(), method: zMethod.optional() }) } },
    async (req) =>
      db
        .select(cols)
        .from(expenses)
        .where(
          and(
            eq(expenses.userId, req.user.sub),
            req.query.month ? inMonth(expenses.date, req.query.month!) : undefined,
            req.query.method ? eq(expenses.method, req.query.method) : undefined,
          ),
        )
        .orderBy(desc(expenses.date)),
  );

  app.post(
    '/',
    {
      schema: {
        tags,
        summary: 'Registrar gasto (crédito aceita parcelas de 1 a 24)',
        ...secured,
        body: z
          .object({ description: zText(), amountCents: zCents, date: zDate, method: zMethod, categoryId: z.uuid(), installments: z.number().int().min(1).max(24).default(1) })
          .refine((b) => b.method === 'credito' || b.installments === 1, { message: 'Só compras no crédito podem ser parceladas.', path: ['installments'] })
          .refine((b) => b.amountCents >= b.installments, { message: 'Valor pequeno demais para tantas parcelas.', path: ['amountCents'] }),
      },
    },
    async (req, reply) => {
      const userId = req.user.sub;
      const rows = await db.transaction(async (tx) => {
        await assertCategory(tx, userId, req.body.categoryId);
        const user = await getUser(tx, userId);
        const built = buildExpenseRows({ ...req.body, closingDay: user.closingDay });
        await assertNotPaid(tx, userId, built.map((r) => r.invoiceMonth), (m) => `A fatura de ${m} já foi paga. Ajuste a data ou desfaça o pagamento.`);
        const inserted = await tx.insert(expenses).values(built.map((r) => ({ ...r, userId }))).returning(cols);
        await touch(tx, userId);
        return inserted;
      });
      return reply.status(201).send(rows);
    },
  );

  app.patch(
    '/:id',
    {
      schema: {
        tags,
        summary: 'Editar gasto (em compras parceladas, só descrição e categoria, aplicadas a todas as parcelas)',
        ...secured,
        params: zId,
        body: z.object({ description: zText(), amountCents: zCents, date: zDate, method: zMethod, categoryId: z.uuid() }).partial(),
      },
    },
    async (req) => {
      const userId = req.user.sub;
      return db.transaction(async (tx) => {
        const [cur] = await tx.select().from(expenses).where(and(eq(expenses.id, req.params.id), eq(expenses.userId, userId)));
        if (!cur) throw notFound('Gasto');
        if (req.body.categoryId) await assertCategory(tx, userId, req.body.categoryId);

        if (cur.installmentGroup) {
          const { description, categoryId, ...rest } = req.body;
          if (Object.keys(rest).length) throw new HttpError(400, 'Em compra parcelada só dá para editar descrição e categoria. Exclua e lance de novo para mudar o resto.');
          const rows = await tx
            .update(expenses)
            .set({ description, categoryId })
            .where(and(eq(expenses.installmentGroup, cur.installmentGroup), eq(expenses.userId, userId)))
            .returning(cols);
          await touch(tx, userId);
          return rows;
        }

        const next = { ...cur, ...req.body };
        const moneyChanged = next.amountCents !== cur.amountCents || next.date !== cur.date || next.method !== cur.method;
        if (moneyChanged) await assertNotPaid(tx, userId, [cur.invoiceMonth], (m) => `Este gasto está na fatura de ${m}, que já foi paga.`);

        const user = await getUser(tx, userId);
        const invoiceMonth = next.method === 'credito' ? invoiceMonthFor(next.date, user.closingDay) : null;
        if (invoiceMonth !== cur.invoiceMonth) await assertNotPaid(tx, userId, [invoiceMonth], (m) => `A fatura de ${m} já foi paga.`);

        const rows = await tx
          .update(expenses)
          .set({ description: next.description, amountCents: next.amountCents, date: next.date, method: next.method, categoryId: next.categoryId, invoiceMonth })
          .where(eq(expenses.id, cur.id))
          .returning(cols);
        await touch(tx, userId);
        return rows;
      });
    },
  );

  app.delete('/:id', { schema: { tags, summary: 'Excluir gasto (compra parcelada: todas as parcelas)', ...secured, params: zId } }, async (req) => {
    const userId = req.user.sub;
    return db.transaction(async (tx) => {
      const [cur] = await tx.select().from(expenses).where(and(eq(expenses.id, req.params.id), eq(expenses.userId, userId)));
      if (!cur) throw notFound('Gasto');
      const where = cur.installmentGroup
        ? and(eq(expenses.installmentGroup, cur.installmentGroup), eq(expenses.userId, userId))
        : eq(expenses.id, cur.id);
      const group = await tx.select({ invoiceMonth: expenses.invoiceMonth }).from(expenses).where(where);
      await assertNotPaid(tx, userId, group.map((g) => g.invoiceMonth), (m) => `Há valor na fatura de ${m}, que já foi paga. Desfaça o pagamento antes.`);
      const deleted = await tx.delete(expenses).where(where).returning({ id: expenses.id });
      await touch(tx, userId);
      return { deleted: deleted.length };
    });
  });
};
