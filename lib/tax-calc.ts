// Registro de impuestos: lo que la persona dice que facturó y lo que separó. Aparta siempre el mismo porcentaje, sin estimar
// el impuesto real ni avisar si falta. Código puro: se prueba en scripts/fijos-test.mjs.
export const TAX_RATE = 0.15;
export type TaxKind = "billed" | "set_aside";
export type TaxEntry = { id: string; day: string; kind: TaxKind; amount: number; note: string };

// Año fiscal australiano, de julio a junio, nombrado por el año en que empieza.
export const fiscalYear = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 7 ? 1 : 0);

export function taxYears(entries: TaxEntry[], today: string) {
  const now = fiscalYear(today), by = new Map([[now, { year: now, billed: 0, set: 0 }]]);
  for (const e of entries) {
    const y = fiscalYear(e.day), r = by.get(y) ?? { year: y, billed: 0, set: 0 };
    if (e.kind === "billed") r.billed += e.amount; else r.set += e.amount;
    by.set(y, r);
  }
  return [...by.values()].sort((a, b) => b.year - a.year).map((r) => ({ ...r, due: r.billed * TAX_RATE }));
}
