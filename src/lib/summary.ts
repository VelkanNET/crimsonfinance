import type { Expense } from '../db';
import type { FinanceData } from './useFinance';

const sum = (arr: { amountCents: number }[]) => arr.reduce((t, x) => t + x.amountCents, 0);

/**
 * Saldo = rendas − gastos à vista (débito, dinheiro, Pix) − faturas pagas.
 * Gasto no crédito só sai do saldo quando a fatura é paga — igual à vida real.
 */
export function computeBalance(d: FinanceData): number {
  const cashOut = d.expenses.filter((e) => e.method !== 'credito');
  return sum(d.incomes) - sum(cashOut) - sum(d.paidInvoices);
}

export function pendingCreditByInvoice(d: FinanceData): Map<string, Expense[]> {
  const paid = new Set(d.paidInvoices.map((p) => p.month));
  const map = new Map<string, Expense[]>();
  for (const e of d.expenses) {
    if (e.method !== 'credito' || !e.invoiceMonth || paid.has(e.invoiceMonth)) continue;
    const list = map.get(e.invoiceMonth) ?? [];
    list.push(e);
    map.set(e.invoiceMonth, list);
  }
  return new Map([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function totalPendingCredit(d: FinanceData): number {
  let total = 0;
  for (const list of pendingCreditByInvoice(d).values()) total += sum(list);
  return total;
}

export function monthSlice(d: FinanceData, month: string) {
  const incomes = d.incomes.filter((i) => i.date.startsWith(month));
  const expenses = d.expenses.filter((e) => e.date.startsWith(month));
  return { incomes, expenses, incomeTotal: sum(incomes), expenseTotal: sum(expenses) };
}

export { sum };
