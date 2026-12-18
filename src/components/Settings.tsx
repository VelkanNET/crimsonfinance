import { useRef, useState, type FormEvent } from 'react';
import { db } from '../db';
import type { FinanceData } from '../lib/useFinance';
import { exportBackup, importBackup, resetFinancialData } from '../lib/backup';
import { ask } from './Dialog';
import CloudSync from './CloudSync';
import { Card, Field, inputCls, btnPrimary, btnGhost, btnDanger } from './ui';

export default function Settings({ data }: { data: FinanceData }) {
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const flash = (text: string, ok = true) => setMsg({ text, ok });

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (data.categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return flash(`A categoria "${n}" já existe.`, false);
    await db.categories.add({ name: n });
    setName('');
    flash(`Categoria "${n}" criada.`);
  }

  async function removeCategory(id: number, catName: string) {
    const used = await db.expenses.where('categoryId').equals(id).count();
    if (used > 0) return flash(`"${catName}" está em ${used} gasto(s). Exclua ou altere esses gastos antes de remover a categoria.`, false);
    if (!(await ask({ title: `Remover a categoria "${catName}"?`, confirmText: 'Remover', danger: true }))) return;
    await db.categories.delete(id);
    flash(`Categoria "${catName}" removida.`);
  }

  async function saveClosingDay(value: string) {
    const day = Number(value);
    if (!Number.isInteger(day) || day < 1 || day > 28) return flash('O dia de fechamento deve ser entre 1 e 28.', false);
    await db.settings.put({ key: 'closingDay', value: day });
    flash(`Fechamento da fatura: dia ${day}. Vale para novas compras.`);
  }

  async function onImport(file?: File) {
    if (!file) return;
    const ok = await ask({
      title: 'Restaurar backup?',
      message: `"${file.name}" vai SUBSTITUIR todos os dados atuais. Exporte um backup antes, se quiser guardar o que tem agora.`,
      confirmText: 'Substituir dados',
      danger: true,
    });
    if (!ok) {
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    try {
      await importBackup(file);
      flash('Backup restaurado com sucesso.');
    } catch (err) {
      flash((err as Error).message, false);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function reset() {
    const ok = await ask({
      title: 'Resetar dados financeiros?',
      message: 'Apaga TODAS as rendas, gastos e faturas. Categorias e configurações são mantidas.\nIsso não pode ser desfeito.',
      confirmText: 'Apagar tudo',
      danger: true,
      requireText: 'RESETAR',
    });
    if (!ok) return;
    await resetFinancialData();
    flash('Dados financeiros apagados.');
  }

  return (
    <div className="space-y-4">
      {msg && <p className={`rounded-lg p-3 text-sm ${msg.ok ? 'bg-emerald-950/50 text-emerald-300' : 'bg-rose-950/50 text-rose-300'}`}>{msg.text}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Categorias">
          <form onSubmit={addCategory} className="mb-4 flex gap-2">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova categoria" maxLength={40} />
            <button className={btnPrimary}>Criar</button>
          </form>
          <ul className="flex flex-wrap gap-2">
            {data.categories.map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border border-zinc-700 py-1 pl-3 pr-1 text-sm text-zinc-300">
                {c.name}
                <button onClick={() => removeCategory(c.id!, c.name)} className="rounded-full px-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400" aria-label={`Remover ${c.name}`}>✕</button>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-4">
          <CloudSync flash={flash} />
          <Card title="Cartão de crédito">
            <Field label="Dia de fechamento da fatura (1–28)">
              <input type="number" min={1} max={28} defaultValue={data.closingDay} key={data.closingDay} className={inputCls} onBlur={(e) => saveClosingDay(e.target.value)} />
            </Field>
            <p className="mt-2 text-xs text-zinc-500">Compras feitas depois desse dia entram na fatura do mês seguinte.</p>
          </Card>
          <Card title="Backup">
            <p className="mb-3 text-xs text-zinc-500">Os dados ficam só neste navegador. Limpar o cache apaga tudo — exporte backups com frequência.</p>
            <div className="flex flex-wrap gap-2">
              <button className={btnGhost} onClick={() => exportBackup().then(() => flash('Backup exportado.'))}>Exportar JSON</button>
              <button className={btnGhost} onClick={() => fileRef.current?.click()}>Importar JSON</button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
            </div>
          </Card>
          <Card title="Zona de perigo">
            <button className={btnDanger} onClick={reset}>Resetar rendas, gastos e faturas</button>
          </Card>
        </div>
      </div>
    </div>
  );
}
