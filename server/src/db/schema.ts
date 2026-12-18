import { sql } from 'drizzle-orm';
import {
  char, check, date, index, integer, pgEnum, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

export const paymentMethod = pgEnum('payment_method', ['debito', 'credito', 'dinheiro', 'pix']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    closingDay: smallint('closing_day').notNull().default(25),
    /** Incrementa a cada alteração de dados: base do controle de conflito na sincronização. */
    dataVersion: integer('data_version').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    check('users_closing_day_ck', sql`${t.closingDay} between 1 and 28`),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** Só o hash SHA-256 é guardado: um vazamento do banco não expõe tokens válidos. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash), index('refresh_tokens_user_idx').on(t.userId)],
);

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('categories_user_name_uq').on(t.userId, t.name)],
);

export const incomes = pgTable(
  'incomes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    amountCents: integer('amount_cents').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('incomes_user_date_idx').on(t.userId, t.date), check('incomes_amount_ck', sql`${t.amountCents} > 0`)],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull().references(() => categories.id, { onDelete: 'restrict' }),
    description: text('description').notNull(),
    amountCents: integer('amount_cents').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    method: paymentMethod('method').notNull(),
    invoiceMonth: char('invoice_month', { length: 7 }),
    installmentGroup: text('installment_group'),
    installment: smallint('installment'),
    installments: smallint('installments'),
    createdAt: createdAt(),
  },
  (t) => [
    index('expenses_user_date_idx').on(t.userId, t.date),
    index('expenses_user_invoice_idx').on(t.userId, t.invoiceMonth),
    index('expenses_group_idx').on(t.installmentGroup),
    check('expenses_amount_ck', sql`${t.amountCents} > 0`),
    check('expenses_credit_invoice_ck', sql`(${t.method} = 'credito') = (${t.invoiceMonth} is not null)`),
  ],
);

export const paidInvoices = pgTable(
  'paid_invoices',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    month: char('month', { length: 7 }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    paidAt: date('paid_at', { mode: 'string' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);
