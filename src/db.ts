import Dexie, { type EntityTable } from 'dexie';

export type PaymentMethod = 'debito' | 'credito' | 'dinheiro' | 'pix';

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  debito: 'Débito',
  credito: 'Crédito',
  dinheiro: 'Dinheiro',
  pix: 'Pix',
};

export interface Category {
  id?: number;
  name: string;
}

/** Valores monetários são sempre inteiros em centavos (evita erro de ponto flutuante). */
export interface Income {
  id?: number;
  description: string;
  amountCents: number;
  date: string; // YYYY-MM-DD
}

export interface Expense {
  id?: number;
  description: string;
  amountCents: number;
  date: string; // YYYY-MM-DD
  method: PaymentMethod;
  categoryId: number;
  /** Só para crédito: mês da fatura (YYYY-MM), calculado pelo dia de fechamento. */
  invoiceMonth?: string;
  /** Compra parcelada: todas as parcelas compartilham o mesmo grupo. */
  installmentGroup?: string;
  installment?: number; // número desta parcela (1..N)
  installments?: number; // total de parcelas (N)
}

/** Registro de fatura paga — o valor é um snapshot do momento do pagamento. */
export interface PaidInvoice {
  month: string; // YYYY-MM
  amountCents: number;
  paidAt: string; // YYYY-MM-DD
}

export interface Setting {
  key: string;
  value: number | string;
}

export const DEFAULT_CATEGORIES = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Lazer',
  'Educação',
  'Assinaturas',
  'Outros',
];

export const DEFAULT_CLOSING_DAY = 25;

class CrimsonDB extends Dexie {
  categories!: EntityTable<Category, 'id'>;
  incomes!: EntityTable<Income, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  paidInvoices!: EntityTable<PaidInvoice, 'month'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor() {
    super('crimsonfinance');
    this.version(1).stores({
      categories: '++id, &name',
      incomes: '++id, date',
      expenses: '++id, date, method, categoryId, invoiceMonth',
      paidInvoices: 'month',
      settings: 'key',
    });

    // v2: compras parceladas (índice para achar todas as parcelas de uma compra)
    this.version(2).stores({
      expenses: '++id, date, method, categoryId, invoiceMonth, installmentGroup',
    });

    this.on('populate', (tx) => {
      tx.table('categories').bulkAdd(DEFAULT_CATEGORIES.map((name) => ({ name })));
      tx.table('settings').add({ key: 'closingDay', value: DEFAULT_CLOSING_DAY });
    });
  }
}

export const db = new CrimsonDB();
