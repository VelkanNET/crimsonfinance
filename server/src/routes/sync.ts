import { asc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { categories, expenses, incomes, paidInvoices, users } from '../db/schema.js';
import { invoiceMonthFor } from '../domain/dates.js';
import { conflict, HttpError } from '../lib/errors.js';
import { getUser, secured, touch, zCents, zDate, zMethod, zMonth } from '../lib/common.js';

/**
 * Sincronização por "foto" (snapshot): o formato é o MESMO do backup JSON do app,
 * então o arquivo baixado daqui também serve de backup local.
 *
 * Controle de conflito otimista: o cliente manda a versão que viu por último (baseVersion).
 * Se outro dispositivo alterou os dados nesse meio-tempo, a API responde 409 em vez de
 * sobrescrever em silêncio — o usuário decide se baixa ou força o envio.
 */
const zBackup = z.object({
  app: z.literal('crimsonfinance'),
  version: z.number().int().min(1).max(1),
  data: z.object({
    categories: z.array(z.object({ id: z.number().int(), name: z.string().trim().min(1).max(40) })).max(200),
    incomes: z.array(z.object({ description: z.string().trim().min(1).max(120), amountCents: zCents, date: zDate })).max(50_000),
    expenses: z
      .array(
        z.object({
          description: z.string().trim().min(1).max(120),
          amountCents: zCents,
          date: zDate,
          method: zMethod,
          categoryId: z.number().int(),
          invoiceMonth: zMonth.optional(),
          installmentGroup: z.string().max(80).optional(),
          installment: z.number().int().min(1).max(24).optional(),
          installments: z.number().int().min(1).max(24).optional(),
        }),
      )
      .max(50_000),
    paidInvoices: z.array(z.object({ month: zMonth, amountCents: zCents, paidAt: zDate })).max(1_000),
    settings: z.array(z.object({ key: z.string(), value: z.union([z.number(), z.string()]) })).max(50),
  }),
});

export const syncRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  const tags = ['sincronização'];

  app.get('/', { schema: { tags, summary: 'Baixar todos os dados (formato de backup do app)', ...secured } }, async (req) => {
    const userId = req.user.sub;
    const user = await getUser(db, userId);
    const [cats, incs, exps, paid] = await Promise.all([
      db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
      db.select().from(incomes).where(eq(incomes.userId, userId)).orderBy(asc(incomes.date), asc(incomes.createdAt)),
      db.select().from(expenses).where(eq(expenses.userId, userId)).orderBy(asc(expenses.date), asc(expenses.createdAt)),
      db.select().from(paidInvoices).where(eq(paidInvoices.userId, userId)).orderBy(asc(paidInvoices.month)),
    ]);

    // IDs do servidor (UUID) viram IDs numéricos do IndexedDB do app.
    const catNum = new Map(cats.map((c, i) => [c.id, i + 1]));
    const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)) as T;

    return {
      serverVersion: user.dataVersion,
      app: 'crimsonfinance',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        categories: cats.map((c) => ({ id: catNum.get(c.id)!, name: c.name })),
        incomes: incs.map((r, i) => ({ id: i + 1, description: r.description, amountCents: r.amountCents, date: r.date })),
        expenses: exps.map((r, i) =>
          clean({
            id: i + 1,
            description: r.description,
            amountCents: r.amountCents,
            date: r.date,
            method: r.method,
            categoryId: catNum.get(r.categoryId)!,
            invoiceMonth: r.invoiceMonth,
            installmentGroup: r.installmentGroup,
            installment: r.installment,
            installments: r.installments,
          }),
        ),
        paidInvoices: paid.map((p) => ({ month: p.month, amountCents: p.amountCents, paidAt: p.paidAt })),
        settings: [{ key: 'closingDay', value: user.closingDay }],
      },
    };
  });

  app.put(
    '/',
    {
      schema: {
        tags,
        summary: 'Enviar todos os dados (substitui os da nuvem)',
        ...secured,
        body: z.object({ baseVersion: z.number().int().min(0), force: z.boolean().default(false), backup: zBackup }),
      },
    },
    async (req) => {
      const userId = req.user.sub;
      const { baseVersion, force, backup } = req.body;
      const d = backup.data;

      const closingSetting = d.settings.find((s) => s.key === 'closingDay')?.value;
      const closingDay = Number(closingSetting ?? 25);
      if (!Number.isInteger(closingDay) || closingDay < 1 || closingDay > 28) throw new HttpError(400, 'Dia de fechamento inválido no backup.');

      const names = new Set<string>();
      for (const c of d.categories) {
        const key = c.name.toLowerCase();
        if (names.has(key)) throw new HttpError(400, `Categoria duplicada no backup: "${c.name}".`);
        names.add(key);
      }
      const catIds = new Set(d.categories.map((c) => c.id));
      const orphan = d.expenses.find((e) => !catIds.has(e.categoryId));
      if (orphan) throw new HttpError(400, `O gasto "${orphan.description}" aponta para uma categoria que não existe no backup.`);

      return db.transaction(async (tx) => {
        // FOR UPDATE: trava a linha do usuário — dois envios simultâneos não se atropelam.
        const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
        if (!force && user.dataVersion !== baseVersion) {
          throw conflict('Os dados na nuvem mudaram desde a sua última sincronização (outro dispositivo?).', { serverVersion: user.dataVersion });
        }

        await tx.delete(expenses).where(eq(expenses.userId, userId));
        await tx.delete(incomes).where(eq(incomes.userId, userId));
        await tx.delete(paidInvoices).where(eq(paidInvoices.userId, userId));
        await tx.delete(categories).where(eq(categories.userId, userId));

        const catMap = new Map<number, string>();
        if (d.categories.length) {
          const inserted = await tx.insert(categories).values(d.categories.map((c) => ({ userId, name: c.name }))).returning({ id: categories.id });
          d.categories.forEach((c, i) => catMap.set(c.id, inserted[i].id));
        }
        if (d.incomes.length) await tx.insert(incomes).values(d.incomes.map((r) => ({ ...r, userId })));
        if (d.expenses.length) {
          await tx.insert(expenses).values(
            d.expenses.map((e) => ({
              userId,
              categoryId: catMap.get(e.categoryId)!,
              description: e.description,
              amountCents: e.amountCents,
              date: e.date,
              method: e.method,
              invoiceMonth: e.method === 'credito' ? (e.invoiceMonth ?? invoiceMonthFor(e.date, closingDay)) : null,
              installmentGroup: e.installmentGroup ?? null,
              installment: e.installment ?? null,
              installments: e.installments ?? null,
            })),
          );
        }
        if (d.paidInvoices.length) await tx.insert(paidInvoices).values(d.paidInvoices.map((p) => ({ ...p, userId })));
        await tx.update(users).set({ closingDay }).where(eq(users.id, userId));

        const serverVersion = await touch(tx, userId);
        return {
          serverVersion,
          counts: { categories: d.categories.length, incomes: d.incomes.length, expenses: d.expenses.length, paidInvoices: d.paidInvoices.length },
        };
      });
    },
  );
};
