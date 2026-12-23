// Cierre mensual (Bruno) y avisos (Alma): qué gasto se sale de lo normal, qué falta cargar y si los saldos cierran con los movimientos.
// Código puro, sin base de datos: se prueba en scripts/review-test.mjs.
export type Spend = { id: string; d: string; c: string; t: string; v: number }; // v: gasto en AUD, positivo si salió dinero
export type Notice = { key: string; kind: "gasto" | "dato" | "decision"; text: string };
export type Snap = { at: string; nat: number; aud: number };
export type ReviewAccount = { name: string; cur: string; cash: boolean; auto: boolean; good: boolean; snaps: Snap[] }; // snaps: del más viejo al más nuevo

export const LIMITS = {
  move: 200, moveTimes: 2.5,       // un gasto: mínimo en AUD y cuántas veces lo habitual de su categoría
  rare: 300, rareUnder: 3,         // categoría con menos de 3 gastos previos: no hay "habitual", solo cuenta el monto
  category: 200, categoryTimes: 2, // una categoría en el mes: cuánto por encima del promedio y cuántas veces
  history: 6, minHistory: 3,       // meses que se comparan y mínimo de meses con datos para opinar
  repeat: 50,                      // dos gastos idénticos el mismo día
  recentDays: 45, graceDay: 8, krakenDays: 2, gapDays: 7,
};
const DAY = 86_400_000;
const fmt = (n: number) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(Math.round(n));
const date = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const norm = (s: string) => { const k = s.trim().toLowerCase(); return k === "gimnasio" ? "gym" : k; };
const r2 = (n: number) => Math.round(n * 100) / 100;
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const addMonths = (m: string, k: number) => { const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + k; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };

// Meses anteriores con los que se compara. Los que son previos al primer movimiento cargado no cuentan.
const pastMonths = (all: Spend[], m: string) => {
  const first = all.reduce((x, s) => (s.d < x ? s.d : x), "9999").slice(0, 7);
  return Array.from({ length: LIMITS.history }, (_, i) => addMonths(m, -i - 1)).filter((x) => x >= first);
};

// Gastos fuera de lo normal de un mes. Traspasos y compras de vehículos no llegan acá: no son gasto.
export function unusual(all: Spend[], m: string): Notice[] {
  const past = pastMonths(all, m), out: Notice[] = [], told = new Set<string>();
  if (past.length < LIMITS.minHistory) return out;
  const known = new Set(past), before = all.filter((s) => known.has(s.d.slice(0, 7))), now = all.filter((s) => s.d.slice(0, 7) === m);
  for (const s of now) {
    if (s.v < LIMITS.move) continue;
    const h = before.filter((x) => x.v > 0 && norm(x.c) === norm(s.c)).map((x) => x.v), rare = h.length < LIMITS.rareUnder;
    if (rare ? s.v < LIMITS.rare : s.v < LIMITS.moveTimes * median(h) || s.v <= Math.max(...h)) continue;
    told.add(norm(s.c));
    out.push({ key: `gasto:${s.id}`, kind: "gasto", text: `${s.c}${s.t ? ` (${s.t})` : ""}, AUD ${fmt(s.v)} el ${date(s.d)}. ${rare ? "Casi no hay gastos previos en esa categoría." : `Lo habitual ahí es AUD ${fmt(median(h))} por gasto.`}` });
  }
  for (const c of byCategory(now)) {
    if (told.has(c.key)) continue;
    const avg = before.filter((s) => norm(s.c) === c.key).reduce((t, s) => t + s.v, 0) / past.length;
    if (c.v - avg >= LIMITS.category && c.v >= LIMITS.categoryTimes * avg)
      out.push({ key: `categoria:${m}:${c.key}`, kind: "gasto", text: `${c.name} suma AUD ${fmt(c.v)} en ${m}. El promedio de los ${past.length} meses anteriores es AUD ${fmt(avg)}.` });
  }
  return out;
}

function byCategory(l: Spend[]) {
  const m = new Map<string, { key: string; name: string; v: number }>();
  for (const s of l) { const k = norm(s.c), o = m.get(k) ?? { key: k, name: s.c, v: 0 }; o.v += s.v; m.set(k, o); }
  return [...m.values()].sort((a, b) => b.v - a.v);
}

export function repeated(all: Spend[], m: string) {
  const seen = new Map<string, Spend[]>();
  for (const s of all) if (s.d.slice(0, 7) === m && s.v >= LIMITS.repeat) { const k = [s.d, norm(s.c), s.t.trim().toLowerCase(), s.v.toFixed(2)].join("|"); seen.set(k, [...(seen.get(k) ?? []), s]); }
  return [...seen.values()].filter((l) => l.length > 1).map((l) => ({ fecha: l[0].d, categoria: l[0].c, nota: l[0].t, monto: r2(l[0].v), veces: l.length }));
}

// La actualización de un mes se hace el día 1. En Australia eso todavía es el último día del mes anterior en UTC.
export const updateStart = (m: string) => Date.parse(m + "-01T00:00:00Z") - 14 * 3_600_000;
const last = (a: ReviewAccount) => a.snaps[a.snaps.length - 1] as Snap | undefined;
const manual = (l: ReviewAccount[]) => l.filter((a) => !a.auto && !a.good);

// Cuentas a mano sin un saldo de la actualización que empezó en el mes m.
export const missing = (accs: ReviewAccount[], m: string) => manual(accs).filter((a) => !last(a) || Date.parse(last(a)!.at) < updateStart(m)).map((a) => a.name);

export type AlertInput = { now: number; spends: Spend[]; accounts: ReviewAccount[]; lastImport: string | null; proposals: { id: string; title: string; next: string }[] };

// Lo único por lo que Alma le escribe a la persona. Las claves ya avisadas las filtra quien llama.
export function notices(i: AlertInput): Notice[] {
  const today = new Date(i.now).toISOString().slice(0, 10), m = today.slice(0, 7), from = new Date(i.now - LIMITS.recentDays * DAY).toISOString().slice(0, 10);
  const out: Notice[] = i.proposals.map((p) => ({ key: `propuesta:${p.id}`, kind: "decision" as const, text: `${p.title}.${p.next ? ` Próximo paso: ${p.next}` : ""}` }));
  const recent = new Set(i.spends.filter((s) => s.d >= from).map((s) => `gasto:${s.id}`));
  for (const k of [addMonths(m, -1), m]) out.push(...unusual(i.spends, k).filter((n) => !n.key.startsWith("gasto:") || recent.has(n.key)));
  // Los saldos a mano pueden tener días o semanas: solo se avisa si la actualización del mes no se hizo.
  if (Number(today.slice(8)) >= LIMITS.graceDay) {
    const hand = manual(i.accounts), what: string[] = [];
    if (hand.length && missing(i.accounts, m).length === hand.length) what.push("los saldos de las cuentas");
    if (i.lastImport && Date.parse(i.lastImport) < updateStart(m)) what.push("los gastos de Money Lover");
    if (what.length) out.push({ key: `carga:${m}`, kind: "dato", text: `Falta la actualización de este mes: ${what.join(" y ")}.` });
  }
  const kraken = i.accounts.filter((a) => a.auto).map((a) => last(a)?.at ?? "").sort().pop();
  if (kraken && i.now - Date.parse(kraken) > LIMITS.krakenDays * DAY) out.push({ key: `kraken:${kraken.slice(0, 10)}`, kind: "dato", text: `Kraken no se actualiza desde el ${date(kraken)}. Debería hacerlo solo todos los días.` });
  return out;
}

export type Flow = { d: string; cur: string; nat: number; aud: number; kind: string; reason: string };
export type CloseInput = { month: string; spends: Spend[]; flows: Flow[]; accounts: ReviewAccount[]; lastImport: string | null };

// Saldos de la última captura contra los de la captura anterior, y si el efectivo se movió lo mismo que los movimientos registrados.
export function reconcile(accs: ReviewAccount[], flows: Flow[]) {
  const hand = manual(accs), days = [...new Set(hand.flatMap((a) => a.snaps.map((s) => s.at.slice(0, 10))))].sort(), to = days[days.length - 1];
  const ref = to && days.filter((d) => Date.parse(to) - Date.parse(d) >= LIMITS.gapDays * DAY).pop();
  if (!to || !ref) return null;
  const rows = accs.filter((a) => a.snaps.length).map((a) => ({ a, now: last(a)!, prev: a.snaps.filter((s) => s.at.slice(0, 10) <= ref).pop() ?? null }));
  const same = rows.filter((r) => r.prev), sum = (l: typeof rows, f: (r: (typeof rows)[number]) => number) => l.reduce((t, r) => t + f(r), 0);
  const cash = [...new Set(flows.map((f) => f.cur))].flatMap((cur): Record<string, unknown>[] => {
    const l = rows.filter((r) => r.a.cash && !r.a.auto && r.a.cur === cur);
    if (!l.length) return [];
    const off = l.filter((r) => !r.prev || r.now.at.slice(0, 10) <= ref).map((r) => r.a.name);
    if (off.length) return [{ moneda: cur, se_puede_comparar: false, sin_dos_saldos: off }];
    const f = flows.filter((x) => x.cur === cur && x.d > ref && x.d <= to), delta = sum(l, (r) => r.now.nat - r.prev!.nat), net = f.reduce((t, x) => t + x.nat, 0);
    return [{ moneda: cur, se_puede_comparar: true, cuentas: l.map((r) => r.a.name), variacion_de_saldos: r2(delta), movimientos_netos: r2(net), de_los_cuales_traspasos: r2(f.filter((x) => x.kind === "transfer").reduce((t, x) => t + x.nat, 0)), diferencia: r2(delta - net) }];
  });
  return {
    captura_anterior: ref, captura_actual: to,
    total_anterior: r2(sum(same, (r) => r.prev!.aud)), total_actual: r2(sum(same, (r) => r.now.aud)), variacion: r2(sum(same, (r) => r.now.aud - r.prev!.aud)),
    cuentas: same.map((r) => ({ cuenta: r.a.name, anterior: r2(r.prev!.aud), actual: r2(r.now.aud), variacion: r2(r.now.aud - r.prev!.aud) })).filter((r) => r.variacion).sort((a, b) => Math.abs(b.variacion) - Math.abs(a.variacion)),
    cuentas_sin_saldo_anterior: rows.filter((r) => !r.prev).map((r) => r.a.name),
    efectivo_contra_movimientos: cash,
  };
}

export function monthlyClose(i: CloseInput) {
  const past = pastMonths(i.spends, i.month), next = addMonths(i.month, 1), now = i.spends.filter((s) => s.d.slice(0, 7) === i.month), known = new Set(past);
  const before = i.spends.filter((s) => known.has(s.d.slice(0, 7))), flow = i.flows.filter((f) => f.d.slice(0, 7) === i.month);
  const income = flow.filter((f) => f.kind === "income").reduce((t, f) => t + f.aud, 0), spent = now.reduce((t, s) => t + s.v, 0);
  const avg = (l: Spend[]) => (past.length ? r2(l.reduce((t, s) => t + s.v, 0) / past.length) : null);
  const aside: Record<string, number> = {};
  for (const f of flow) if (f.kind === "transfer") aside[f.reason] = r2((aside[f.reason] ?? 0) + f.aud);
  const imported = !!i.lastImport && Date.parse(i.lastImport) >= updateStart(next);
  return {
    mes: i.month, moneda: "AUD",
    falta: { saldos: missing(i.accounts, next), movimientos: !imported },
    movimientos: now.length + flow.filter((f) => f.kind !== "expense").length,
    ingresos: r2(income), gastos: r2(spent), ahorro: r2(income - spent), gasto_promedio: avg(before), meses_comparados: past.length,
    gasto_por_categoria: byCategory(now).map((c) => ({ categoria: c.name, monto: r2(c.v), promedio: avg(before.filter((s) => norm(s.c) === c.key)) })),
    aparte_no_es_gasto: aside,
    fuera_de_lo_normal: unusual(i.spends, i.month).map((n) => ({ clave: n.key, texto: n.text })),
    posibles_repetidos: repeated(i.spends, i.month),
    saldos: reconcile(i.accounts, i.flows),
  };
}
