// Cálculos del plan: para qué es cada parte del dinero, en qué está puesto y cuánto se ahorra.
// Describe lo que hay, sin compararlo con un reparto ideal. Código puro: se prueba en scripts/plan-test.mjs.
export const ROLES = ["daily", "tax", "emergency", "goal", "invest"] as const;
export type Role = (typeof ROLES)[number];
// "asset" (un vehículo, por ejemplo) y "none" se deducen: no se eligen.
export type AnyRole = Role | "asset" | "none";
export const ROLE_NAMES: Record<AnyRole, string> = {
  daily: "Gasto diario", tax: "Impuestos", emergency: "Reserva de emergencia", goal: "Meta con fecha", invest: "Invertible", asset: "Otros bienes", none: "Sin asignar",
};

export type PlanPosition = { name: string; amount: number; symbol?: string };
export type PlanAccount = { name: string; purpose: string; cls: string; role: string | null; aud: number; positions: PlanPosition[] };
export type SavingRow = { month: string; amount: number; source: "a mano" | "movimientos" };
export type SavingGoal = { amount: number; from: string; to: string };

const CASH = new Set(["Efectivo", "Stablecoins"]);
const CRYPTO = new Set(["Bitcoin", "Otras cripto"]);
const SECURITIES = new Set(["ETF renta variable", "Acciones", "Renta fija"]);

// Destino de una cuenta. Vale el que eligió el usuario; si no eligió, solo se deduce lo evidente.
// El efectivo sin destino claro queda sin asignar: nunca se cuenta como invertible por descarte.
export function roleOf(a: { name: string; purpose: string; cls: string; role: string | null }): AnyRole {
  if (!CASH.has(a.cls) && !CRYPTO.has(a.cls) && !SECURITIES.has(a.cls)) return "asset"; // no es dinero: no se puede reservar ni invertir
  if (a.role && (ROLES as readonly string[]).includes(a.role)) return a.role as Role;
  const t = `${a.purpose} ${a.name}`;
  if (/impuesto|fiscal/i.test(t)) return "tax";
  if (!CASH.has(a.cls)) return "invest";
  if (/emergencia/i.test(t)) return "emergency";
  if (/pendiente de invertir/i.test(t)) return "invest";
  if (/gasto/i.test(t)) return "daily";
  return "none";
}

export function computePlan(accounts: PlanAccount[]) {
  const by: Record<AnyRole, number> = { daily: 0, tax: 0, emergency: 0, goal: 0, invest: 0, asset: 0, none: 0 };
  const seg = new Map<string, number>(), held: { name: string; account: string; aud: number }[] = [];
  let total = 0, cash = 0, ready = 0, crypto = 0, securities = 0;
  for (const a of accounts) {
    const role = roleOf(a);
    total += a.aud; by[role] += a.aud;
    // El efectivo se separa por su destino; lo demás, por lo que es.
    const key = CASH.has(a.cls) ? (role === "invest" ? "Efectivo para invertir" : role === "none" ? "Efectivo sin asignar" : ROLE_NAMES[role]) : role === "asset" ? ROLE_NAMES.asset : a.cls === "ETF renta variable" ? "ETF" : a.cls;
    seg.set(key, (seg.get(key) ?? 0) + a.aud);
    if (CASH.has(a.cls)) { cash += a.aud; if (role === "invest") ready += a.aud; }
    if (CRYPTO.has(a.cls)) crypto += a.aud;
    if (!SECURITIES.has(a.cls)) continue;
    securities += a.aud;
    // Las posiciones reparten el saldo de la cuenta: así el total siempre coincide con el de Cuentas.
    const sum = a.positions.reduce((t, p) => t + p.amount, 0);
    if (sum <= 0) held.push({ name: a.name, account: a.name, aud: a.aud });
    else for (const p of a.positions) held.push({ name: p.name, account: a.name, aud: (a.aud * p.amount) / sum });
  }
  const share = (v: number, of: number) => (of ? v / of : 0);
  return {
    total, by, cash, ready, invested: securities + crypto,
    segments: [...seg].filter(([, aud]) => Math.abs(aud) >= 0.5).map(([name, aud]) => ({ name, aud, share: share(aud, total) })).sort((a, b) => b.aud - a.aud),
    holdings: held.filter((h) => h.aud > 0).map((h) => ({ ...h, share: share(h.aud, securities) })).sort((a, b) => b.aud - a.aud),
    // Sin metas: estos campos quedan para el panel de inicio, que todavía los lee.
    emergency: { have: by.emergency, target: null as number | null, missing: 0, surplus: 0 },
    crypto: { aud: crypto, share: share(crypto, total), cap: null as number | null, room: null as number | null },
    mix: { total: 0, rows: [] as { name: string; pct: number; aud: number; share: number; target: number; diff: number }[], outside: 0, undetailed: 0, next: null as string | null },
  };
}

// Ahorro por mes: ingreso menos gasto y reserva fiscal. Un monto cargado a mano reemplaza al calculado.
export function savingRows(flow: { month: string; income: number; out: number }[], manual: { month: string; amount: number }[]): SavingRow[] {
  const m = new Map<string, SavingRow>();
  for (const f of flow) if (f.income > 0) m.set(f.month, { month: f.month, amount: f.income - f.out, source: "movimientos" });
  for (const x of manual) m.set(x.month, { month: x.month, amount: x.amount, source: "a mano" });
  return [...m.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
}

// Ahorro extra: un total para un período. saved es null mientras ningún mes del período tenga datos.
export function savingExtra(goal: SavingGoal | null, rows: SavingRow[]) {
  if (!goal) return null;
  const inside = rows.filter((r) => r.month >= goal.from && r.month <= goal.to);
  return { ...goal, saved: inside.length ? inside.reduce((t, r) => t + r.amount, 0) : null };
}
