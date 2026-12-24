// Gastos fijos: los reconoce por repetición en los movimientos y calcula cuándo vuelven. Código puro: se prueba en scripts/fijos-test.mjs.
export const EVERY = ["week", "fortnight", "month", "year"] as const;
export type Every = (typeof EVERY)[number];
export type SpendRow = { d: string; t: string; c: string; v: number }; // día, nota, categoría, monto positivo en AUD
export type Fixed = {
  key: string; name: string; category: string; every: Every; amount: number;
  last: string | null; // último pago visto; null si se cargó a mano
  next: string | null; // null si terminó o dejó de aparecer
  left: number | null; // cuotas que faltan, si la nota las dice
  before: number | null; // monto anterior, si cambió en el último pago
  status: "active" | "done" | "gone"; manual: boolean;
};

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(d + "T00:00:00Z"), iso = (n: number) => new Date(n).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// La fecha n períodos después. Los meses conservan el día, o el último del mes si no existe.
export function step(from: string, every: Every, n: number): string {
  if (every === "week" || every === "fortnight") return iso(ms(from) + n * (every === "week" ? 7 : 14) * DAY);
  const [y, m, d] = from.split("-").map(Number), t = y * 12 + m - 1 + n * (every === "year" ? 12 : 1);
  return iso(Date.UTC(Math.floor(t / 12), t % 12, Math.min(d, new Date(Date.UTC(Math.floor(t / 12), (t % 12) + 1, 0)).getUTCDate())));
}

// Solo se detectan frecuencias con historia suficiente. Una anual se carga a mano.
const RHYTHM: { every: Every; days: number; slack: number; min: number }[] = [
  { every: "week", days: 7, slack: 1, min: 4 }, { every: "fortnight", days: 14, slack: 2, min: 4 }, { every: "month", days: 30.4, slack: 4.5, min: 3 },
];
const PART = /\(?\b(?:cuota|w|semana|sem|mes)\s*\d+(?:\s*(?:\/|de)\s*\d+)?\)?/gi;
const clean = (t: string) => t.replace(PART, " ").replace(/\s+/g, " ").trim();
const norm = (t: string) => clean(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

function read(key: string, name: string, rows: SpendRow[], dataEnd: string, today: string): Fixed | null {
  const days = new Map<string, SpendRow>();
  for (const r of rows) { const x = days.get(r.d); days.set(r.d, x ? { ...x, v: x.v + r.v } : r); }
  const l = [...days.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  if (l.length < 3) return null;
  const mid = median(l.map((r) => r.v));
  if (l.filter((r) => Math.abs(r.v - mid) <= mid * 0.2).length < l.length * 0.7) return null;
  const gaps = l.slice(1).map((r, i) => gap(l[i].d, r.d));
  // Un pago salteado no rompe el ritmo, pero la mayoría tiene que caer en fecha.
  const near = (g: number, days: number, slack: number) => Math.abs(g - days) <= slack;
  const r = RHYTHM.find((x) => l.length >= x.min && gaps.filter((g) => near(g, x.days, x.slack)).length >= gaps.length * 0.6 &&
    gaps.filter((g) => near(g, x.days, x.slack) || near(g, x.days * 2, x.slack * 2)).length >= gaps.length * 0.75);
  if (!r) return null;
  const last = l[l.length - 1], prev = l[l.length - 2], usual = median(l.slice(-3).map((x) => x.v));
  const amount = Math.abs(last.v - usual) < usual * 0.5 ? last.v : usual;
  const part = /(\d+)\s*(?:\/|de)\s*(\d+)/.exec(/\bcuota\b.*/i.exec(last.t)?.[0] ?? ""), left = part ? Math.max(0, Number(part[2]) - Number(part[1])) : null;
  const status = left === 0 ? "done" : gap(last.d, dataEnd) > r.days * 1.5 ? "gone" : "active";
  const out: Fixed = { key, name, category: last.c, every: r.every, amount, last: last.d, next: null, left, before: status === "active" && amount === last.v && Math.abs(last.v - prev.v) > prev.v * 0.02 ? prev.v : null, status, manual: false };
  if (status === "active") out.next = dates(out, today, step(today, "year", 1))[0] ?? null;
  return out;
}

// dataEnd: último movimiento cargado. Sin eso, un archivo sin actualizar parecería que todo dejó de pagarse.
export function detectFixed(rows: SpendRow[], dataEnd: string, today: string): Fixed[] {
  const out: Fixed[] = [], group = (l: SpendRow[], k: (r: SpendRow) => string) => {
    const m = new Map<string, SpendRow[]>();
    for (const r of l) { const key = k(r); if (key) m.set(key, [...(m.get(key) ?? []), r]); }
    return m;
  };
  const rest = new Set(rows.filter((r) => r.v > 0));
  const take = (m: Map<string, SpendRow[]>, name: (l: SpendRow[]) => string) => {
    for (const [key, l] of m) { const f = read(key, name(l), l, dataEnd, today); if (f) { out.push(f); l.forEach((r) => rest.delete(r)); } }
  };
  const latest = (l: SpendRow[]) => l.reduce((a, b) => (b.d >= a.d ? b : a));
  take(group([...rest], (r) => (norm(r.t).length > 2 ? "t:" + norm(r.t) : "")), (l) => clean(latest(l).t));
  // Lo que cambia de nota o no tiene: misma categoría y mismo monto exacto.
  take(group([...rest], (r) => (r.c ? `c:${r.c.toLowerCase()}:${r.v.toFixed(2)}` : "")), (l) => latest(l).c);
  return out.sort((a, b) => b.amount * perMonth(b.every) - a.amount * perMonth(a.every));
}

export const perMonth = (e: Every) => (e === "week" ? 365.25 / 12 / 7 : e === "fortnight" ? 365.25 / 12 / 14 : e === "month" ? 1 : 1 / 12);

// Fechas de pago desde "from" (incluida) hasta "to" (sin incluir). Uno detectado sigue desde su último pago; uno a mano, desde su próxima fecha.
export function dates(f: Pick<Fixed, "every" | "last" | "next" | "left" | "status">, from: string, to: string): string[] {
  const anchor = f.last ?? f.next, out: string[] = [];
  if (!anchor || f.status !== "active") return out;
  for (let n = f.last ? 1 : 0; n <= (f.left ?? 2000); n++) {
    const d = step(anchor, f.every, n);
    if (d >= to) break;
    if (d >= from) out.push(d);
  }
  return out;
}

export function upcoming(list: Fixed[], today: string, days: number) {
  return list.flatMap((f) => dates(f, today, iso(ms(today) + days * DAY)).map((d) => ({ d, name: f.name, amount: f.amount }))).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : b.amount - a.amount));
}
