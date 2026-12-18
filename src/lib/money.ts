const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatBRL(cents: number): string {
  return brl.format(cents / 100);
}

/**
 * Converte texto digitado em centavos. Aceita "12", "12,5", "1.234,56", "1234.56", "R$ 10".
 * Retorna null se inválido ou <= 0.
 */
export function parseBRL(input: string): number | null {
  const s = input.trim().replace(/R\$|\s/g, '');
  if (!s) return null;

  let normalized: string;
  if (s.includes(',')) {
    normalized = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, ''); // "1.234" = mil duzentos e trinta e quatro
  } else {
    normalized = s;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(parseFloat(normalized) * 100);
  return cents > 0 ? cents : null;
}
