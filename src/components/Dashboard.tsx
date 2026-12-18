import type { FinanceData } from '../lib/useFinance';
import { computeBalance, monthSlice, totalPendingCredit } from '../lib/summary';
import { formatBRL } from '../lib/money';
import { monthLabel } from '../lib/dates';
import { Stat } from './ui';
import IncomeForm from './IncomeForm';
import ExpenseForm from './ExpenseForm';
import Charts from './Charts';

export default function Dashboard({ data, month }: { data: FinanceData; month: string }) {
  const balance = computeBalance(data);
  const pending = totalPendingCredit(data);
  const slice = monthSlice(data, month);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Saldo disponível" value={formatBRL(balance)} tone={balance >= 0 ? 'good' : 'bad'} hint="Rendas − à vista − faturas pagas" />
        <Stat label="Crédito pendente" value={formatBRL(pending)} tone={pending > 0 ? 'warn' : 'default'} hint={`Inclui parcelas futuras · saldo após quitar: ${formatBRL(balance - pending)}`} />
        <Stat label={`Rendas · ${monthLabel(month)}`} value={formatBRL(slice.incomeTotal)} />
        <Stat label={`Gastos · ${monthLabel(month)}`} value={formatBRL(slice.expenseTotal)} tone="bad" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <IncomeForm />
        <ExpenseForm data={data} />
      </div>
      <Charts data={data} expenses={slice.expenses} />
    </div>
  );
}
