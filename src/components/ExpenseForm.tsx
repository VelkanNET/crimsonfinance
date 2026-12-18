import { useState, type FormEvent } from 'react';
import { db, METHOD_LABEL, type PaymentMethod } from '../db';
import { formatBRL, parseBRL } from '../lib/money';
import { invoiceMonthFor, monthLabel, todayISO } from '../lib/dates';
import { buildExpenseRows, splitCents } from '../lib/installments';
import type { FinanceData } from '../lib/useFinance';
import { Card, Field, inputCls, btnPrimary } from './ui';

const MAX_INSTALLMENTS = 24;

export default function ExpenseForm({ data }: { data: FinanceData }) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>('debito');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [installments, setInstallments] = useState(1);
  const [error, setError] = useState('');

  const isCredit = method === 'credito';
  const cents = parseBRL(amount);
  const firstInvoice = isCredit && date ? invoiceMonthFor(date, data.closingDay) : null;
  const parts = isCredit && cents && installments > 1 ? splitCents(cents, installments) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!description.trim()) return setError('Informe uma descrição.');
    if (cents === null) return setError('Valor inválido. Ex.: 89,90');
    if (categoryId === '') return setError('Escolha uma categoria.');
    if (isCredit && cents < installments) return setError('Valor pequeno demais para tantas parcelas.');

    const rows = buildExpenseRows({
      description: description.trim(),
      amountCents: cents,
      date,
      method,
      categoryId,
      installments: isCredit ? installments : 1,
      closingDay: data.closingDay,
    });

    const paid = new Set(data.paidInvoices.map((p) => p.month));
    const blocked = rows.find((r) => r.invoiceMonth && paid.has(r.invoiceMonth));
    if (blocked) {
      return setError(`A fatura de ${monthLabel(blocked.invoiceMonth!)} já foi paga. Ajuste a data ou desfaça o pagamento na aba Crédito.`);
    }

    await db.expenses.bulkAdd(rows);
    setDescription('');
    setAmount('');
    setInstallments(1);
    setError('');
  }

  return (
    <Card title="Registrar gasto">
      <form onSubmit={submit} className="grid gap-3">
        <Field label="Descrição">
          <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mercado, gasolina, Netflix..." />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={installments > 1 && isCredit ? 'Valor total (R$)' : 'Valor (R$)'}>
            <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </Field>
          <Field label="Data da compra">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <div className="flex flex-col gap-1">
          <span id="method-label" className="text-xs text-zinc-400">Método de pagamento</span>
          <div role="group" aria-labelledby="method-label" className="grid grid-cols-4 gap-2">
            {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
              <button
                type="button"
                key={m}
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={`rounded-lg border px-2 py-2 text-xs font-medium transition ${
                  method === m ? 'border-rose-500 bg-rose-500/15 text-rose-300' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                }`}
              >
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
        <div className={`grid gap-3 ${isCredit ? 'grid-cols-[1fr_7rem]' : ''}`}>
          <Field label="Categoria">
            <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Selecione...</option>
              {data.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
          {isCredit && (
            <Field label="Parcelas">
              <select className={inputCls} value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n === 1 ? 'À vista' : `${n}x`}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {firstInvoice && (
          <p className="text-xs text-amber-400">
            {parts
              ? `${installments}x de ${formatBRL(parts[1])}${parts[0] !== parts[1] ? ` (1ª: ${formatBRL(parts[0])})` : ''} · faturas de ${monthLabel(firstInvoice)} em diante`
              : `Vai para a fatura de ${monthLabel(firstInvoice)}`}{' '}
            (fechamento dia {data.closingDay}).
          </p>
        )}
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <button className={btnPrimary}>Registrar gasto</button>
      </form>
    </Card>
  );
}
