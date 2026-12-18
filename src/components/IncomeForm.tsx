import { useState, type FormEvent } from 'react';
import { db } from '../db';
import { parseBRL } from '../lib/money';
import { todayISO } from '../lib/dates';
import { Card, Field, inputCls, btnPrimary } from './ui';

export default function IncomeForm() {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseBRL(amount);
    if (!description.trim()) return setError('Informe uma descrição.');
    if (cents === null) return setError('Valor inválido. Ex.: 1.500,00');
    await db.incomes.add({ description: description.trim(), amountCents: cents, date });
    setDescription('');
    setAmount('');
    setError('');
  }

  return (
    <Card title="Adicionar renda">
      <form onSubmit={submit} className="grid gap-3">
        <Field label="Descrição">
          <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Salário, freela, venda..." />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor (R$)">
            <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </Field>
          <Field label="Data">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <button className={btnPrimary}>Adicionar renda</button>
      </form>
    </Card>
  );
}
