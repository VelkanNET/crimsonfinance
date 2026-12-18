import { describe, expect, it } from 'vitest';
import { formatBRL, parseBRL } from '../money';
import { addMonths, addMonthsToMonth, invoiceMonthFor } from '../dates';
import { buildExpenseRows, splitCents } from '../installments';

describe('parseBRL', () => {
  it.each([
    ['12', 1200], ['12,5', 1250], ['1.234,56', 123456], ['1234.56', 123456],
    ['1.234', 123400], ['R$ 10,00', 1000], [' 0,01 ', 1],
  ])('"%s" → %i centavos', (input, cents) => expect(parseBRL(input)).toBe(cents));

  it.each(['', '0', 'abc', '1,234', '-5', '1,2,3', '10,999'])('recusa "%s"', (input) => expect(parseBRL(input)).toBeNull());
});

describe('formatBRL', () => {
  it('formata centavos em reais', () => expect(formatBRL(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56'));
});

describe('datas', () => {
  it('compra até o fechamento fica na fatura do mês; depois, vai para o próximo', () => {
    expect(invoiceMonthFor('2026-12-25', 25)).toBe('2026-12');
    expect(invoiceMonthFor('2026-12-26', 25)).toBe('2027-01');
  });
  it('ajusta fim de mês (31/01 + 1 mês = 28/02 ou 29/02)', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonthsToMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('parcelas', () => {
  it('soma das parcelas é sempre igual ao total', () => {
    for (const [total, n] of [[100000, 3], [999, 7], [1, 1], [2400, 24]]) {
      const parts = splitCents(total, n);
      expect(parts).toHaveLength(n);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(n);
    }
  });

  it('gera uma linha por fatura, ligadas pelo mesmo grupo', () => {
    const rows = buildExpenseRows({ description: 'TV', amountCents: 100000, date: '2026-12-26', method: 'credito', categoryId: 1, installments: 3, closingDay: 25 });
    expect(rows.map((r) => r.invoiceMonth)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(new Set(rows.map((r) => r.installmentGroup)).size).toBe(1);
    expect(rows.map((r) => `${r.installment}/${r.installments}`)).toEqual(['1/3', '2/3', '3/3']);
  });

  it('pagamento à vista não tem fatura', () => {
    const [row] = buildExpenseRows({ description: 'Pão', amountCents: 800, date: '2026-12-26', method: 'pix', categoryId: 1, installments: 1, closingDay: 25 });
    expect(row.invoiceMonth).toBeUndefined();
  });
});
