// Cuentas de un negocio: puro cálculo, sin base de datos. Los reportes son acumulados desde que empezó.
export type Item = { name: string; amount: number };
export type Report = { as_of: string; invested: number; income: number; expenses: Item[] };
const r2 = (n: number) => Math.round(n * 100) / 100;

export const spent = (r: Report) => r2(r.expenses.reduce((t, x) => t + x.amount, 0));

export function businessCalc(reports: Report[]) {
  const s = [...reports].sort((a, b) => b.as_of.localeCompare(a.as_of)), last = s[0];
  if (!last) return null;
  const expense = spent(last), net = r2(last.income - expense), prev = s[1];
  return {
    invested: last.invested, income: last.income, expense, net, expenses: [...last.expenses].sort((a, b) => b.amount - a.amount),
    // Parte de lo invertido que ya volvió con el resultado. Sin inversión cargada no hay porcentaje.
    recovered: last.invested > 0 ? net / last.invested : null, missing: Math.max(0, r2(last.invested - net)),
    // Lo generado entre los dos últimos reportes.
    change: prev ? { since: prev.as_of, income: r2(last.income - prev.income), expense: r2(expense - spent(prev)), net: r2(net - (prev.income - spent(prev))) } : null,
    history: [...s].reverse().map((r) => ({ d: r.as_of, net: r2(r.income - spent(r)) })),
  };
}
