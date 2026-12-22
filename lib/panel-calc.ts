// Cálculos del panel de inicio: capital propio en el tiempo, qué cambió, metas y qué hay para decidir.
// Código puro, sin base de datos: se prueba en scripts/panel-test.mjs. Montos en AUD.
export type Rec = { id: string; d: string; nat: number | null; aud: number };
export type PanelAccount = { id: string; name: string; cur: string; cls: string; role: string; aud: number };

const CRYPTO = new Set(["Bitcoin", "Otras cripto"]);
const DAY = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const MAX_GAP = 3; // con más días sin datos no se une ni se compara: no se sabe qué pasó en el medio

// Capital propio: lo que es tuyo para el largo plazo. Afuera quedan la reserva de impuestos y los pesos, que son para gastar.
export const isOwn = (a: { role: string; cur: string }) => a.role !== "tax" && a.cur !== "ARS";
export const ownCapital = (accs: PanelAccount[]) => accs.filter(isOwn).reduce((t, a) => t + a.aud, 0);

function byAccount(recs: Rec[]) {
  const m = new Map<string, Rec[]>();
  for (const r of [...recs].sort((a, b) => (a.d < b.d ? -1 : 1))) m.set(r.id, [...(m.get(r.id) ?? []), r]);
  return m;
}
const lastUpTo = (list: Rec[], d: string) => { let x: Rec | null = null; for (const r of list) { if (r.d > d) break; x = r; } return x; };

// Un punto por día con datos. Empieza cuando ya están cargadas las cuentas que suman la mayor parte del capital de hoy:
// antes de eso, la suba sería por cargar cuentas y no por tener más plata.
export function ownHistory(accs: PanelAccount[], recs: Rec[]) {
  const own = accs.filter(isOwn), total = own.reduce((t, a) => t + a.aud, 0), m = byAccount(recs);
  const days = [...new Set(recs.map((r) => r.d))].sort();
  const out: { d: string; v: number; added: number }[] = [], seen = new Set<string>();
  for (const d of days) {
    let v = 0, covered = 0, added = 0;
    for (const a of own) {
      const r = lastUpTo(m.get(a.id) ?? [], d);
      if (!r) continue;
      v += r.aud; covered += a.aud;
      if (!seen.has(a.id)) { seen.add(a.id); added++; }
    }
    if (total > 0 && covered / total >= 0.8) out.push({ d, v, added: out.length ? added : 0 });
  }
  return out;
}

// Qué cambió en n días, solo en cuentas con un dato antes y otro después de la fecha de referencia.
// "price" es el efecto del precio o del cambio sobre lo que ya había; "moves", lo que entró, salió o se volvió a valuar.
export function changes(accs: PanelAccount[], recs: Rec[], today: string, n: number) {
  const m = byAccount(recs), want = new Date(Date.parse(today) - n * DAY).toISOString().slice(0, 10);
  const total = accs.reduce((t, a) => t + a.aud, 0);
  const rows: { n: string; price: number; moves: number; from: string }[] = [];
  let covered = 0, base = 0;
  for (const a of accs) {
    const list = m.get(a.id) ?? [], r0 = lastUpTo(list, want), r1 = list[list.length - 1];
    if (!r0 || r0 === r1 || daysBetween(r0.d, want) > MAX_GAP + 1) continue;
    const split = !!r0.nat && !!r1.nat && r0.nat > 0 && r1.nat > 0;
    const price = split ? r0.nat! * (r1.aud / r1.nat! - r0.aud / r0.nat!) : 0;
    covered += a.aud; base += r0.aud;
    rows.push({ n: a.name, price, moves: r1.aud - r0.aud - price, from: r0.d });
  }
  rows.sort((a, b) => Math.abs(b.price + b.moves) - Math.abs(a.price + a.moves));
  const sum = (k: "price" | "moves") => rows.reduce((t, r) => t + r[k], 0);
  return { days: n, rows, price: sum("price"), moves: sum("moves"), base, covered: total ? covered / total : 0, from: rows.length ? rows.map((r) => r.from).sort()[0] : null };
}

// Cuánto movió el mercado a tus cripto entre un día con datos y el anterior. No cuenta compras, ventas ni depósitos.
export function cryptoEffect(accs: PanelAccount[], recs: Rec[]) {
  const m = byAccount(recs), out = new Map<string, { v: number; base: number }>();
  for (const a of accs) {
    if (!CRYPTO.has(a.cls) || /^(AUD|USD|EUR|GBP|ARS)$/.test(a.cur)) continue;
    const l = m.get(a.id) ?? [];
    for (let i = 1; i < l.length; i++) {
      const p = l[i - 1], c = l[i];
      if (!p.nat || !c.nat || daysBetween(p.d, c.d) > MAX_GAP) continue;
      const o = out.get(c.d) ?? { v: 0, base: 0 };
      o.v += p.nat * (c.aud / c.nat - p.aud / p.nat); o.base += p.aud;
      out.set(c.d, o);
    }
  }
  return [...out].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, o]) => ({ d, v: o.v, p: o.base ? o.v / o.base : 0 }));
}

// Meses que faltan hasta la fecha, para saber a qué ritmo hay que llegar.
export function pace(have: number, target: number | null | undefined, until: string | null | undefined, today: string) {
  if (!target || !until) return null;
  const months = daysBetween(today, until) / 30.44, missing = Math.max(0, target - have);
  return { missing, months: Math.max(0, months), perMonth: missing && months > 0 ? missing / Math.max(1, months) : missing ? null : 0 };
}

export type Todo = { k: string; lvl: "urg" | "rev" | "sum"; t: string; d: string; aud?: number; href: string };
export type TodoInput = {
  props: { level: string; title: string; next: string }[]; draft: boolean; confirmed: boolean;
  unassigned: { name: string; aud: number }[]; total: number; cryptoOver: number; emergencyMissing: number;
  stale: string[]; movements: boolean; krakenError: string | null;
};
export function todos(x: TodoInput): Todo[] {
  const out: Todo[] = [];
  for (const p of x.props) out.push({ k: "prop", lvl: p.level === "urg" ? "urg" : p.level === "rev" ? "rev" : "sum", t: p.title, d: p.next, href: "decisiones" });
  if (x.krakenError) out.push({ k: "kraken", lvl: "urg", t: "Kraken no se pudo leer", d: x.krakenError, href: "sistema" });
  if (x.draft || !x.confirmed) out.push({ k: "plan", lvl: "rev", t: x.draft ? "Confirmar o cambiar los objetivos propuestos" : "Definir tus objetivos", d: "Las metas del panel se miden contra estos valores.", href: "plan" });
  const none = x.unassigned.reduce((t, a) => t + a.aud, 0);
  if (none > x.total * 0.01 && none > 1) out.push({ k: "role", lvl: "rev", t: "Elegir para qué es el efectivo sin asignar", d: [...x.unassigned].sort((a, b) => b.aud - a.aud).slice(0, 3).map((a) => a.name).join(", "), aud: none, href: "plan" });
  if (x.emergencyMissing > 1) out.push({ k: "emergency", lvl: "rev", t: "Completar la reserva de emergencia", d: "Va antes de invertir más.", aud: x.emergencyMissing, href: "plan" });
  if (x.cryptoOver > 1) out.push({ k: "crypto", lvl: "rev", t: "Cripto está por encima de tu tope", d: "Se corrige vendiendo o dirigiendo los próximos aportes a otra parte.", aud: x.cryptoOver, href: "cartera" });
  if (x.stale.length) out.push({ k: "stale", lvl: "rev", t: x.stale.length === 1 ? "Actualizar un saldo vencido" : `Actualizar ${x.stale.length} saldos vencidos`, d: x.stale.slice(0, 3).join(", ") + (x.stale.length > 3 ? " y otras" : ""), href: "cuentas" });
  if (!x.movements) out.push({ k: "moves", lvl: "sum", t: "Subir tus gastos de Money Lover", d: "Sin movimientos no se puede medir gasto ni ahorro.", href: "caja" });
  const rank = { urg: 0, rev: 1, sum: 2 };
  return out.map((t, i) => [t, i] as const).sort((a, b) => rank[a[0].lvl] - rank[b[0].lvl] || a[1] - b[1]).map(([t]) => t);
}
