// Cálculos del panel de inicio: total mes a mes, qué cambió y qué hay pendiente.
// Código puro, sin base de datos: se prueba en scripts/panel-test.mjs. Montos en AUD.
export type Rec = { id: string; d: string; nat: number | null; aud: number };
export type PanelAccount = { id: string; name: string; cur: string; cls: string; aud: number };

const CRYPTO = new Set(["Bitcoin", "Otras cripto"]);
const DAY = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const MAX_GAP = 3; // con más días sin datos no se une ni se compara: no se sabe qué pasó en el medio

function byAccount(recs: Rec[]) {
  const m = new Map<string, Rec[]>();
  for (const r of [...recs].sort((a, b) => (a.d < b.d ? -1 : 1))) m.set(r.id, [...(m.get(r.id) ?? []), r]);
  return m;
}
const lastUpTo = (list: Rec[], d: string) => { let x: Rec | null = null; for (const r of list) { if (r.d > d) break; x = r; } return x; };

// Último saldo de cada cuenta al cierre de cada mes. El mes en curso usa el valor de hoy.
// "fresh" indica si ese mes se cargó un dato nuevo; "covered", qué parte del total de hoy ya estaba cargada:
// con poca cobertura, el total de ese mes es parcial y no se puede comparar.
export function monthly(accs: PanelAccount[], recs: Rec[], today: string, keep = 12) {
  const m = byAccount(recs), total = accs.reduce((t, a) => t + a.aud, 0), now = today.slice(0, 7), months: string[] = [];
  const first = recs.reduce((x, r) => (r.d < x ? r.d : x), today).slice(0, 7);
  for (let k = first; k <= now; ) { months.push(k); const [y, n] = k.split("-").map(Number); k = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`; }
  const shown = months.slice(-keep);
  const rows = accs.map((a) => ({ id: a.id, n: a.name, cls: a.cls, v: shown.map((k) => {
    const list = m.get(a.id) ?? [], r = lastUpTo(list, k + "-31");
    return r ? { aud: k === now ? a.aud : r.aud, fresh: r.d.slice(0, 7) === k } : null;
  }) }));
  const covered = shown.map((_, i) => (total ? accs.reduce((t, a, j) => t + (rows[j].v[i] ? a.aud : 0), 0) / total : 0));
  return { months: shown, rows, covered };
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

export type Todo = { k: string; lvl: "urg" | "rev" | "sum"; t: string; d: string; href: string };
export type TodoInput = { props: { level: string; title: string; next: string }[]; stale: string[]; movements: boolean; krakenError: string | null };
export function todos(x: TodoInput): Todo[] {
  const out: Todo[] = [];
  for (const p of x.props) out.push({ k: "prop", lvl: p.level === "urg" ? "urg" : p.level === "rev" ? "rev" : "sum", t: p.title, d: p.next, href: "decisiones" });
  if (x.krakenError) out.push({ k: "kraken", lvl: "urg", t: "Kraken no se pudo leer", d: x.krakenError, href: "sistema" });
  if (x.stale.length) out.push({ k: "stale", lvl: "rev", t: x.stale.length === 1 ? "Actualizar un saldo de hace más de un mes" : `Actualizar ${x.stale.length} saldos de hace más de un mes`, d: x.stale.slice(0, 3).join(", ") + (x.stale.length > 3 ? " y otras" : ""), href: "cuentas" });
  if (!x.movements) out.push({ k: "moves", lvl: "rev", t: "Terminar de importar tus gastos", d: "En Caja, elegí el CSV de Money Lover y esperá el aviso de que quedó guardado.", href: "caja" });
  const rank = { urg: 0, rev: 1, sum: 2 };
  return out.map((t, i) => [t, i] as const).sort((a, b) => rank[a[0].lvl] - rank[b[0].lvl] || a[1] - b[1]).map(([t]) => t);
}
