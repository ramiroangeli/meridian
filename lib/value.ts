// Valor de una cuenta de ETF o acciones con precios de cierre. Código puro: se prueba en scripts/value-test.mjs.
// No hace falta saber cuántas unidades hay: el valor cargado se mueve igual que el precio desde el día de la carga.
export type Close = { d: string; p: number };
export type Position = { name: string; amount: number; symbol?: string };

const JUMP = 0.4; // un salto así de un cierre al otro suele ser una división de acciones o un dato malo: no se usa

// Cierre que corresponde a un valor cargado en ese momento. Antes del mediodía UTC todavía vale el cierre anterior.
export function refDay(at: Date): string {
  const d = new Date(at);
  if (d.getUTCHours() < 12) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Cuánto cambió el precio desde el día de referencia. null si no se puede saber con confianza.
export function growth(closes: Close[], ref: string): { ratio: number; at: string } | null {
  const l = [...closes].sort((a, b) => (a.d < b.d ? -1 : 1));
  let i = -1;
  while (i + 1 < l.length && l[i + 1].d <= ref) i++;
  if (i < 0 || (Date.parse(ref) - Date.parse(l[i].d)) / 86_400_000 > 7) return null;
  for (let k = i + 1; k < l.length; k++) if (Math.abs(l[k].p / l[k - 1].p - 1) > JUMP) return null;
  const last = l[l.length - 1];
  return last.d > l[i].d ? { ratio: last.p / l[i].p, at: last.d } : null;
}

// Reparte el saldo según las posiciones y actualiza las que tienen precio. Solo vale si alcanza a todas:
// una suma con fechas mezcladas no se podría explicar. "at" es el cierre más viejo de los usados.
export function revalue(balance: number, positions: Position[], closes: Record<string, Close[]>, ref: string) {
  const sum = positions.reduce((t, p) => t + p.amount, 0);
  if (!(sum > 0)) return null;
  const g = positions.map((p) => (p.symbol ? growth(closes[p.symbol] ?? [], ref) : null));
  if (g.some((x) => !x)) return null;
  const rows = positions.map((p, i) => ({ ...p, amount: (balance * p.amount / sum) * g[i]!.ratio }));
  return { value: rows.reduce((t, p) => t + p.amount, 0), positions: rows, at: g.map((x) => x!.at).sort()[0] };
}
