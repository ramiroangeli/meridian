// Cálculos del plan: qué dinero está reservado, cuánto es invertible y cuánto se aparta la cartera de su objetivo.
// Código puro, sin base de datos: se prueba en scripts/plan-test.mjs.
export const ROLES = ["daily", "tax", "emergency", "goal", "invest"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_NAMES: Record<Role | "none", string> = {
  daily: "Gasto diario", tax: "Impuestos", emergency: "Reserva de emergencia", goal: "Meta con fecha", invest: "Invertible", none: "Sin asignar",
};
export const OUTSIDE = "Fuera del objetivo";

export type PlanConfig = { emergency: number | null; cryptoCap: number | null; saving: number | null; mix: { name: string; pct: number }[];
  // Meta de largo plazo. Los planes guardados antes de sumar estos campos no los tienen.
  capital?: number | null; until?: string | null; statement?: string | null };
export type PlanPosition = { name: string; grp: string; amount: number };
export type PlanAccount = { name: string; purpose: string; cls: string; role: string | null; aud: number; positions: PlanPosition[] };
export type SavingRow = { month: string; amount: number; source: "a mano" | "movimientos" };

const CASH = new Set(["Efectivo", "Stablecoins"]);
const CRYPTO = new Set(["Bitcoin", "Otras cripto"]);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Destino de una cuenta. Vale el que eligió el usuario; si no eligió, solo se deduce lo evidente.
// El efectivo sin destino claro queda sin asignar: nunca se cuenta como invertible por descarte.
export function roleOf(a: { name: string; purpose: string; cls: string; role: string | null }): Role | "none" {
  if (a.role && (ROLES as readonly string[]).includes(a.role)) return a.role as Role;
  const t = `${a.purpose} ${a.name}`;
  if (/impuesto|fiscal/i.test(t)) return "tax";
  if (!CASH.has(a.cls)) return "invest";
  if (/emergencia/i.test(t)) return "emergency";
  if (/pendiente de invertir/i.test(t)) return "invest";
  if (/gasto/i.test(t)) return "daily";
  return "none";
}

export function computePlan(accounts: PlanAccount[], cfg: PlanConfig) {
  const by: Record<Role | "none", number> = { daily: 0, tax: 0, emergency: 0, goal: 0, invest: 0, none: 0 };
  let total = 0, investCash = 0, crypto = 0, undetailed = 0, outside = 0;
  const groups = cfg.mix.map((m) => ({ ...m, aud: 0 }));
  for (const a of accounts) {
    const role = roleOf(a);
    total += a.aud; by[role] += a.aud;
    if (CRYPTO.has(a.cls)) crypto += a.aud;
    if (role !== "invest") continue;
    if (CASH.has(a.cls)) { investCash += a.aud; continue; }
    if (CRYPTO.has(a.cls)) continue;
    // Las posiciones reparten el saldo de la cuenta: así el total siempre coincide con el de Cuentas.
    const sum = a.positions.reduce((t, p) => t + p.amount, 0);
    if (sum <= 0) { undetailed += a.aud; continue; }
    for (const p of a.positions) {
      const v = (a.aud * p.amount) / sum, g = groups.find((x) => same(x.name, p.grp));
      if (g) g.aud += v; else outside += v;
    }
  }
  const surplus = cfg.emergency === null ? 0 : Math.max(0, by.emergency - cfg.emergency);
  const missing = cfg.emergency === null ? 0 : Math.max(0, cfg.emergency - by.emergency);
  const mixTotal = groups.reduce((t, g) => t + g.aud, 0) + outside;
  const mix = groups.map((g) => { const target = (mixTotal * g.pct) / 100; return { name: g.name, pct: g.pct, aud: g.aud, share: mixTotal ? g.aud / mixTotal : 0, target, diff: g.aud - target }; });
  const under = mix.filter((m) => m.diff < -0.01).sort((a, b) => a.diff - b.diff)[0];
  return {
    total, by,
    invested: by.invest - investCash,
    ready: investCash + surplus,           // efectivo que se puede invertir hoy
    investable: by.invest + surplus,       // eso más lo que ya está invertido
    emergency: { have: by.emergency, target: cfg.emergency, missing, surplus },
    crypto: { aud: crypto, share: total ? crypto / total : 0, cap: cfg.cryptoCap, room: cfg.cryptoCap === null ? null : (total * cfg.cryptoCap) / 100 - crypto },
    mix: { total: mixTotal, rows: mix, outside, undetailed, next: under ? under.name : null },
  };
}

// Ahorro por mes: ingreso menos gasto y reserva fiscal. Un monto cargado a mano reemplaza al calculado.
export function savingRows(flow: { month: string; income: number; out: number }[], manual: { month: string; amount: number }[], keep = 12): SavingRow[] {
  const m = new Map<string, SavingRow>();
  for (const f of flow) if (f.income > 0) m.set(f.month, { month: f.month, amount: f.income - f.out, source: "movimientos" });
  for (const x of manual) m.set(x.month, { month: x.month, amount: x.amount, source: "a mano" });
  return [...m.values()].sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, keep);
}
