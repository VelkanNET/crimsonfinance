import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_CLOSING_DAY } from '../db';

/** Lê todas as tabelas de forma reativa: qualquer escrita no IndexedDB re-renderiza a UI. */
export function useFinance() {
  return useLiveQuery(async () => {
    const [incomes, expenses, paidInvoices, categories, closing] = await Promise.all([
      db.incomes.toArray(),
      db.expenses.toArray(),
      db.paidInvoices.toArray(),
      db.categories.orderBy('name').toArray(),
      db.settings.get('closingDay'),
    ]);
    return {
      incomes,
      expenses,
      paidInvoices,
      categories,
      closingDay: Number(closing?.value ?? DEFAULT_CLOSING_DAY),
    };
  }, []);
}

export type FinanceData = NonNullable<ReturnType<typeof useFinance>>;
