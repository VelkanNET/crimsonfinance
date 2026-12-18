import { db } from '../db';
import type { FinanceData } from '../lib/useFinance';
import { pendingCreditByInvoice, sum } from '../lib/summary';
import { formatBRL } from '../lib/money';
import { formatDate, monthLabel, todayISO } from '../lib/dates';
import { installmentLabel } from '../lib/installments';
import { ask } from './Dialog';
import { Card, Empty, btnPrimary, btnGhost } from './ui';

export default function CreditPanel({ data }: { data: FinanceData }) {
  const pending = pendingCreditByInvoice(data);
  const names = new Map(data.categories.map((c) => [c.id, c.name]));
  const paid = [...data.paidInvoices].sort((a, b) => b.month.localeCompare(a.month));

  async function pay(month: string, amountCents: number) {
    const ok = await ask({
      title: `Pagar fatura de ${monthLabel(month)}?`,
      message: `${formatBRL(amountCents)} serão descontados do saldo.`,
      confirmText: 'Marcar como paga',
    });
    if (!ok) return;
    await db.paidInvoices.put({ month, amountCents, paidAt: todayISO() });
  }

  async function undo(month: string) {
    const ok = await ask({
      title: `Desfazer pagamento de ${monthLabel(month)}?`,
      message: 'O valor volta para "pendente" e retorna ao saldo.',
      confirmText: 'Desfazer',
      danger: true,
    });
    if (!ok) return;
    await db.paidInvoices.delete(month);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card title="Faturas em aberto">
        {pending.size === 0 ? (
          <Empty>Nenhum gasto pendente no crédito. 🎉</Empty>
        ) : (
          <div className="space-y-4">
            {[...pending.entries()].map(([month, items]) => {
              const total = sum(items);
              return (
                <div key={month} className="rounded-xl border border-zinc-800 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-zinc-100">Fatura {monthLabel(month)}</p>
                      <p className="text-xs text-zinc-500">{items.length} compra(s) · fechamento dia {data.closingDay}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-lg font-bold tabular-nums text-amber-400">{formatBRL(total)}</span>
                      <button className={btnPrimary} onClick={() => pay(month, total)}>Marcar como paga</button>
                    </div>
                  </div>
                  <ul className="space-y-1 text-sm">
                    {items.sort((a, b) => a.date.localeCompare(b.date)).map((e) => (
                      <li key={e.id} className="flex justify-between gap-2 text-zinc-400">
                        <span className="truncate">{formatDate(e.date)} · {e.description}{installmentLabel(e)} <span className="text-zinc-600">({names.get(e.categoryId) ?? 'Removida'})</span></span>
                        <span className="tabular-nums">{formatBRL(e.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card title="Faturas pagas">
        {paid.length === 0 ? (
          <Empty>Nenhuma fatura paga ainda.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {paid.map((p) => (
              <li key={p.month} className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-sm text-zinc-200">{monthLabel(p.month)}</p>
                  <p className="text-xs text-zinc-500">paga em {formatDate(p.paidAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm tabular-nums text-zinc-300">{formatBRL(p.amountCents)}</span>
                  <button className={btnGhost} onClick={() => undo(p.month)}>Desfazer</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
