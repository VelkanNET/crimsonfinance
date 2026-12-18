import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { METHOD_LABEL, type Expense, type PaymentMethod } from '../db';
import { formatBRL } from '../lib/money';
import type { FinanceData } from '../lib/useFinance';
import { Card, Empty } from './ui';

const PALETTE = ['#e11d48', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#6366f1', '#a855f7', '#ec4899', '#94a3b8', '#14b8a6'];
const METHOD_COLOR: Record<PaymentMethod, string> = { debito: '#06b6d4', credito: '#e11d48', dinheiro: '#22c55e', pix: '#a855f7' };

const tooltipStyle = { background: '#18181b', border: '1px solid #3f3f46', borderRadius: 8, color: '#f4f4f5' };
const money = (v: unknown) => formatBRL(Number(v));

export default function Charts({ data, expenses }: { data: FinanceData; expenses: Expense[] }) {
  const names = new Map(data.categories.map((c) => [c.id, c.name]));

  const byCategory = [...expenses.reduce((m, e) => {
    const name = names.get(e.categoryId) ?? 'Removida';
    m.set(name, (m.get(name) ?? 0) + e.amountCents);
    return m;
  }, new Map<string, number>())]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  const byMethod = (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => ({
    key: m,
    name: METHOD_LABEL[m],
    value: expenses.filter((e) => e.method === m).reduce((t, e) => t + e.amountCents, 0),
  }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Gasto por categoria">
        {byCategory.length === 0 ? (
          <Empty>Nenhum gasto neste mês.</Empty>
        ) : (
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="h-56 w-full sm:w-1/2">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={byCategory} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="90%" paddingAngle={2} stroke="none">
                    {byCategory.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                  </Pie>
                  <Tooltip formatter={money} contentStyle={tooltipStyle} itemStyle={{ color: '#f4f4f5' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="w-full space-y-1.5 text-sm sm:w-1/2">
              {byCategory.map((c, i) => (
                <li key={c.name} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-zinc-300">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                    {c.name}
                  </span>
                  <span className="tabular-nums text-zinc-400">{formatBRL(c.value)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card title="Gasto por método de pagamento">
        {expenses.length === 0 ? (
          <Empty>Nenhum gasto neste mês.</Empty>
        ) : (
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={byMethod} margin={{ left: 8 }}>
                <XAxis dataKey="name" stroke="#71717a" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis stroke="#71717a" tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `R$${Math.round(v / 100)}`} />
                <Tooltip formatter={money} contentStyle={tooltipStyle} cursor={{ fill: '#27272a' }} />
                <Bar dataKey="value" name="Total" radius={[6, 6, 0, 0]}>
                  {byMethod.map((m) => <Cell key={m.key} fill={METHOD_COLOR[m.key]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </div>
  );
}
