import type { Expense, PaymentMethod } from '../db';
import { addMonths, addMonthsToMonth, invoiceMonthFor } from './dates';

/** Divide o total em N parcelas inteiras; os centavos que sobram vão para a 1ª parcela. */
export function splitCents(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i === 0 ? rest : 0));
}

function newGroupId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface Input {
  description: string;
  amountCents: number;
  date: string;
  method: PaymentMethod;
  categoryId: number;
  installments: number;
  closingDay: number;
}

/** Monta as linhas a gravar: 1 linha para compra à vista, N linhas para parcelada (uma por fatura). */
export function buildExpenseRows(input: Input): Expense[] {
  const { description, amountCents, date, method, categoryId, closingDay } = input;
  if (method !== 'credito') return [{ description, amountCents, date, method, categoryId }];

  const firstInvoice = invoiceMonthFor(date, closingDay);
  const n = Math.max(1, input.installments);
  if (n === 1) return [{ description, amountCents, date, method, categoryId, invoiceMonth: firstInvoice }];

  const group = newGroupId();
  return splitCents(amountCents, n).map((cents, i) => ({
    description,
    amountCents: cents,
    date: addMonths(date, i),
    method,
    categoryId,
    invoiceMonth: addMonthsToMonth(firstInvoice, i),
    installmentGroup: group,
    installment: i + 1,
    installments: n,
  }));
}

export function installmentLabel(e: Pick<Expense, 'installment' | 'installments'>): string {
  return e.installments ? ` (${e.installment}/${e.installments})` : '';
}
