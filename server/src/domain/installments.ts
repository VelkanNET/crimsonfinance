import { randomUUID } from 'node:crypto';
import { addMonths, addMonthsToMonth, invoiceMonthFor } from './dates.js';

export type Method = 'debito' | 'credito' | 'dinheiro' | 'pix';

export function splitCents(totalCents: number, n: number): number[] {
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i === 0 ? rest : 0));
}

export interface ExpenseRowInput {
  description: string;
  amountCents: number;
  date: string;
  method: Method;
  categoryId: string;
  installments: number;
  closingDay: number;
}

export function buildExpenseRows(input: ExpenseRowInput) {
  const { description, amountCents, date, method, categoryId, closingDay } = input;
  const base = { description, date, method, categoryId };
  if (method !== 'credito') return [{ ...base, amountCents, invoiceMonth: null, installmentGroup: null, installment: null, installments: null }];

  const firstInvoice = invoiceMonthFor(date, closingDay);
  const n = Math.max(1, input.installments);
  if (n === 1) return [{ ...base, amountCents, invoiceMonth: firstInvoice, installmentGroup: null, installment: null, installments: null }];

  const group = randomUUID();
  return splitCents(amountCents, n).map((cents, i) => ({
    ...base,
    amountCents: cents,
    date: addMonths(date, i),
    invoiceMonth: addMonthsToMonth(firstInvoice, i),
    installmentGroup: group,
    installment: i + 1,
    installments: n,
  }));
}
