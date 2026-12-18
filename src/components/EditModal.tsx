import { useState, type FormEvent } from 'react';
import { db, METHOD_LABEL, type Expense, type Income, type PaymentMethod } from '../db';
import { formatBRL, parseBRL } from '../lib/money';
import { invoiceMonthFor, monthLabel } from '../lib/dates';
import type { FinanceData } from '../lib/useFinance';
import { Modal } from './Dialog';
import { Field, inputCls, btnPrimary, btnGhost } from './ui';

export type EditTarget = { kind: 'renda'; item: Income } | { kind: 'gasto'; item: Expense };

const toInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export default function EditModal({ target, data, onClose }: { target: EditTarget; data: FinanceData; onClose: () => void }) {
  const item = target.item;
  const expense = target.kind === 'gasto' ? target.item : null;
  const isInstallment = !!expense?.installmentGroup;

  const [description, setDescription] = useState(item.description);
  const [amount, setAmount] = useState(toInput(item.amountCents));
  const [date, setDate] = useState(item.date);
  const [method, setMethod] = useState<PaymentMethod>(expense?.method ?? 'debito');
  const [categoryId, setCategoryId] = useState<number>(expense?.categoryId ?? 0);
  const [error, setError] = useState('');

  const paid = new Set(data.paidInvoices.map((p) => p.month));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!description.trim()) return setError('Informe uma descrição.');

    // Parcelada: só descrição e categoria, aplicadas a todas as parcelas.
    if (isInstallment) {
      await db.expenses.where('installmentGroup').equals(expense!.installmentGroup!).modify({ description: description.trim(), categoryId });
      return onClose();
    }

    const cents = parseBRL(amount);
    if (cents === null) return setError('Valor inválido.');

    if (target.kind === 'renda') {
      await db.incomes.update(item.id!, { description: description.trim(), amountCents: cents, date });
      return onClose();
    }

    const oldInvoice = expense!.invoiceMonth;
    const newInvoice = method === 'credito' ? invoiceMonthFor(date, data.closingDay) : undefined;
    const moneyChanged = cents !== item.amountCents || date !== item.date || method !== expense!.method;
    if (moneyChanged && oldInvoice && paid.has(oldInvoice)) {
      return setError(`Este gasto está na fatura de ${monthLabel(oldInvoice)}, que já foi paga. Só dá para mudar descrição e categoria.`);
    }
    if (newInvoice && newInvoice !== oldInvoice && paid.has(newInvoice)) {
      return setError(`A fatura de ${monthLabel(newInvoice)} já foi paga. Escolha outra data.`);
    }

    // Dexie remove a propriedade quando o valor é undefined.
    await db.expenses.update(item.id!, { description: description.trim(), amountCents: cents, date, method, categoryId, invoiceMonth: newInvoice });
    onClose();
  }

  return (
    <Modal title={target.kind === 'renda' ? 'Editar renda' : 'Editar gasto'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <Field label="Descrição">
          <input autoFocus className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>

        {isInstallment ? (
          <p className="rounded-lg bg-zinc-800/70 p-3 text-xs text-zinc-400">
            Compra parcelada em {expense!.installments}x ({formatBRL(item.amountCents)} nesta parcela). As alterações valem para todas as parcelas.
            Para mudar valor, data ou número de parcelas, exclua a compra e lance de novo.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Valor (R$)">
                <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Data">
                <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} required />
              </Field>
            </div>
            {expense && (
              <Field label="Método de pagamento">
                <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                </select>
              </Field>
            )}
          </>
        )}

        {expense && (
          <Field label="Categoria">
            <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(Number(e.target.value))}>
              {!data.categories.some((c) => c.id === categoryId) && <option value={categoryId}>Removida</option>}
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}

        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button className={btnPrimary}>Salvar</button>
        </div>
      </form>
    </Modal>
  );
}
