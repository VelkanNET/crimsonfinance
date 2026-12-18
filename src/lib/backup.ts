import { db } from '../db';

const APP_ID = 'crimsonfinance';
const BACKUP_VERSION = 1;
const TABLES = ['categories', 'incomes', 'expenses', 'paidInvoices', 'settings'] as const;

export interface BackupFile {
  app: typeof APP_ID;
  version: number;
  exportedAt?: string;
  data: Record<(typeof TABLES)[number], object[]>;
}

/** Foto de todos os dados locais — mesmo formato do arquivo de backup e da sincronização com a nuvem. */
export async function buildSnapshot(): Promise<BackupFile> {
  return {
    app: APP_ID,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      categories: await db.categories.toArray(),
      incomes: await db.incomes.toArray(),
      expenses: await db.expenses.toArray(),
      paidInvoices: await db.paidInvoices.toArray(),
      settings: await db.settings.toArray(),
    },
  };
}

export function validateBackup(parsed: unknown): BackupFile {
  const p = parsed as Partial<BackupFile>;
  if (p?.app !== APP_ID || !p.data) throw new Error('Este arquivo não é um backup do CrimsonFinance.');
  if ((p.version ?? 0) > BACKUP_VERSION) throw new Error('Backup de uma versão mais nova do app.');
  for (const t of TABLES) {
    if (!Array.isArray(p.data[t])) throw new Error(`Backup incompleto: tabela "${t}" ausente.`);
  }
  return p as BackupFile;
}

/** Substitui TODOS os dados locais numa única transação: ou entra tudo, ou nada muda. */
export async function replaceAllData(backup: BackupFile): Promise<void> {
  const valid = validateBackup(backup);
  await db.transaction('rw', db.tables, async () => {
    for (const t of TABLES) {
      const table = db.table(t);
      await table.clear();
      await table.bulkAdd(valid.data[t]);
    }
  });
}

export async function exportBackup(): Promise<void> {
  const payload = await buildSnapshot();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crimsonfinance-backup-${payload.exportedAt!.slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importBackup(file: File): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('Arquivo não é um JSON válido.');
  }
  await replaceAllData(validateBackup(parsed));
}

export async function resetFinancialData(): Promise<void> {
  await db.transaction('rw', db.incomes, db.expenses, db.paidInvoices, async () => {
    await db.incomes.clear();
    await db.expenses.clear();
    await db.paidInvoices.clear();
  });
}
