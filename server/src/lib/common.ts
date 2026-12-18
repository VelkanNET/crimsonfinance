import { and, eq, gte, lt, sql, type Column } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { users } from '../db/schema.js';
import { addMonthsToMonth, isValidDate } from '../domain/dates.js';

/** Transação ou banco: os dois aceitam as mesmas consultas. */
export type Tx = Pick<DB, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export const zDate = z.string().refine(isValidDate, 'Data inválida (use AAAA-MM-DD).');
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');
export const zCents = z.number().int().positive().max(2_000_000_000);
export const zId = z.object({ id: z.uuid() });
export const zText = (max = 120) => z.string().trim().min(1).max(max);
export const zMethod = z.enum(['debito', 'credito', 'dinheiro', 'pix']);
export const secured = { security: [{ bearerAuth: [] }] };

/** Marca que os dados do usuário mudaram (usado pela sincronização para detectar conflito). */
export async function touch(tx: Tx, userId: string): Promise<number> {
  const [row] = await tx
    .update(users)
    .set({ dataVersion: sql`${users.dataVersion} + 1` })
    .where(eq(users.id, userId))
    .returning({ v: users.dataVersion });
  return row.v;
}

export async function getUser(tx: Tx, userId: string) {
  const [u] = await tx.select().from(users).where(eq(users.id, userId));
  return u;
}

/** Filtro "data dentro do mês": intervalo [dia 1, dia 1 do mês seguinte) — aproveita o índice (user_id, date). */
export function inMonth(col: Column, month: string) {
  return and(gte(col, `${month}-01`), lt(col, `${addMonthsToMonth(month, 1)}-01`));
}
