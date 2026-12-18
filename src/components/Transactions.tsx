import { useState } from 'react';
import { db, METHOD_LABEL, type Expense, type Income, type PaymentMethod } from '../db';
import type { FinanceData } from '../lib/useFinance';
import { monthSlice, sum } from '../lib/summary';
import { formatBRL } from '../lib/money';
import { formatDate, monthLabel } from '../lib/dates';
import { installmentLabel } from '../lib/installments';
import { ask } from './Dialog';
import EditModal, { type EditTarget } from './EditModal';
import { Card, Empty, inputCls } from './ui';

type Row = { key: string; target: EditTarget };

export default function Transactions({ data, month }: { data: FinanceData; month: string }) {
  const [filter, setFilter] = useState<'todos' | 'renda' | PaymentMethod>('todos');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const names = new Map(data.categories.map((c) => [c.id, c.name]));
  const paid = new Set(data.paidInvoices.map((p) => p.month));
  const { incomes, expenses } = monthSlice(data, month);

  const allRows: Row[] = [
    ...incomes.map((item: Income) => ({ key: `i${item.id}`, target: { kind: 'renda' as const, item } })),
    ...expenses.map((item: Expense) => ({ key: `e${item.id}`, target: { kind: 'gasto' as const, item } })),
  ];
  const rows = allRows
    .filter(({ target: t }) => filter === 'todos' || (filter === 'renda' ? t.kind === 'renda' : t.kind === 'gasto' && t.item.method === filter))
    .sort((a, b) => b.target.item.date.localeCompare(a.target.item.date) || b.target.item.id! - a.target.item.id!);

  async function remove(t: EditTarget) {
    setError('');
    const item = t.item;
    if (t.kind === 'renda') {
      if (await ask({ title: 'Excluir renda?', message: `"${item.description}" · ${formatBRL(item.amountCents)}`, confirmText: 'Excluir', danger: true })) {
        await db.incomes.delete(item.id!);
      }
      return;
    }

    const e = t.item;
    const group = e.installmentGroup ? await db.expenses.where('installmentGroup').equals(e.installmentGroup).toArray() : [e];
    const inPaid = group.find((g) => g.invoiceMonth && paid.has(g.invoiceMonth));
    if (inPaid) {
      return setError(
        `"${e.description}" tem valor na fatura de ${monthLabel(inPaid.invoiceMonth!)}, que já foi paga. Desfaça o pagamento na aba Crédito antes de excluir.`,
      );
    }
    const ok = await ask({
      title: e.installmentGroup ? 'Excluir compra parcelada?' : 'Excluir gasto?',
      message: e.installmentGroup
        ? `"${e.description}" em ${e.installments}x. Todas as ${group.length} parcelas (${formatBRL(sum(group))}) serão excluídas.`
        : `"${e.description}" · ${formatBRL(e.amountCents)}`,
      confirmText: 'Excluir',
      danger: true,
    });
    if (ok) await db.expenses.bulkDelete(group.map((g) => g.id!));
  }

  return (
    <>
      <Card
        title={`Lançamentos · ${monthLabel(month)}`}
        action={
          <select className={`${inputCls} w-auto`} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filtrar lançamentos">
            <option value="todos">Todos</option>
            <option value="renda">Rendas</option>
            {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        }
      >
        {error && <p className="mb-3 rounded-lg bg-rose-950/50 p-3 text-sm text-rose-300">{error}</p>}
        {rows.length === 0 ? (
          <Empty>Nenhum lançamento neste mês.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {rows.map(({ key, target: t }) => {
              const e = t.kind === 'gasto' ? t.item : null;
              return (
                <li key={key} className="flex items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-100">
                      {t.item.description}
                      {e && <span className="text-zinc-500">{installmentLabel(e)}</span>}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {formatDate(t.item.date)}
                      {e && ` · ${names.get(e.categoryId) ?? 'Removida'} · ${METHOD_LABEL[e.method]}`}
                      {e?.invoiceMonth && ` · fatura ${monthLabel(e.invoiceMonth)}${paid.has(e.invoiceMonth) ? ' (paga)' : ''}`}
                    </p>
                  </div>
                  <span className={`tabular-nums text-sm font-semibold ${t.kind === 'renda' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {t.kind === 'renda' ? '+' : '−'} {formatBRL(t.item.amountCents)}
                  </span>
                  <button onClick={() => setEditing(t)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200" aria-label={`Editar ${t.item.description}`} title="Editar">
                    ✎
                  </button>
                  <button onClick={() => remove(t)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400" aria-label={`Excluir ${t.item.description}`} title="Excluir">
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {editing && <EditModal key={editing.item.id} target={editing} data={data} onClose={() => setEditing(null)} />}
    </>
  );
}
