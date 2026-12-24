import { q, currentUser, logEvent } from "./db";
import { latestBalances } from "./state";
import { evaluate, type Alert } from "./rules";
import { stepMandates } from "./trading";
import { reconcileLive } from "./live";
import { KRAKEN_CONN, REGISTER_CONN, refreshArs } from "./accounts";
import { roleOf } from "./plan-calc";
import { refreshCloses } from "./market";
import { krakenConfigured, fetchKraken, fxPerAud, priceAud, assetClass, clearTickerCache, FIAT, type OpenOrder } from "./kraken";

const MAX_SYSTEM_TASKS_PER_DAY = 10;
const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function setStatus(uid: string, source: string, ok: boolean, message: string, detail: object = {}) {
  await q(`insert into source_status (user_id, source, ok, message, detail, synced_at) values ($1,$2,$3,$4,$5,now())
           on conflict (user_id, source) do update set ok=excluded.ok, message=excluded.message, detail=excluded.detail, synced_at=now()`,
    [uid, source, ok, message, JSON.stringify(detail)]);
}

async function upsertAccount(uid: string, name: string, cur: string, cls: string, purpose: string) {
  const r = await q(`insert into accounts (user_id,name,kind,zone,currency,asset_class,purpose,connection) values ($1,$2,'Exchange','AU',$3,$4,$5,$6)
                     on conflict (user_id, name) do update set asset_class=excluded.asset_class, connection=excluded.connection returning id`,
    [uid, name, cur, cls, purpose, KRAKEN_CONN]);
  return r[0].id as string;
}

// Trae saldos y órdenes de Kraken, los valúa en AUD y los guarda. Nunca opera.
async function syncKraken(uid: string, fx: { USD: number; EUR: number } | null) {
  const { holdings, open } = await fetchKraken();
  const today = new Date().toISOString().slice(0, 10), seen = new Set<string>(), noPrice: string[] = [];
  let total = 0;
  for (const h of holdings) {
    const p = await priceAud(h.base, fx);
    const value = p === null ? 0 : h.amount * p;
    if (p === null) noPrice.push(h.asset);
    else if (value < 1 && !FIAT.has(h.asset)) continue; // polvo: menos de AUD 1
    const name = `Kraken: ${h.asset}`; seen.add(name);
    const id = await upsertAccount(uid, name, h.asset, assetClass(h.asset), FIAT.has(h.asset) ? "Pendiente de invertir" : "Largo plazo");
    await q("insert into balances (user_id,account_id,native_amount,base_amount,source) values ($1,$2,$3,$4,'kraken-api')", [uid, id, h.amount, value]);
    if (p !== null && !FIAT.has(h.asset)) await q("insert into price_history (asset, day, aud) values ($1,$2,$3) on conflict (asset, day) do update set aud=excluded.aud", [h.asset, today, p]);
    total += value;
  }
  // Lo que ya no está en Kraken queda en cero, para no mostrar un saldo viejo como actual.
  const gone = await q("select id, name from accounts where user_id=$1 and connection=$2", [uid, KRAKEN_CONN]);
  for (const g of gone) if (!seen.has(g.name)) await q("insert into balances (user_id,account_id,native_amount,base_amount,source) values ($1,$2,0,0,'kraken-api')", [uid, g.id]);
  return { holdings: seen.size, total, open, noPrice };
}

// Trae cotizaciones y Kraken, y guarda la foto del mes. Solo lee: no corre reglas ni toca el mandato de trading.
async function syncData(uid: string, notes: string[]) {
  const fx = await fxPerAud();
  if (fx) { for (const [c, r] of Object.entries(fx)) await q("insert into fx_rates values ($1,$2,$3) on conflict (user_id, currency) do update set per_base=excluded.per_base", [uid, c, r]); }
  else notes.push("sin tipos de cambio nuevos");
  // El peso solo se consulta si hay cuentas en ARS.
  if (fx && (await q("select 1 from accounts where user_id=$1 and currency='ARS' limit 1", [uid])).length) {
    if (!(await refreshArs(uid, fx.USD))) notes.push("sin cotización nueva del peso (BCRA)");
  }

  let syncError: string | null = null, open: OpenOrder[] = [];
  if (krakenConfigured()) {
    try {
      const k = await syncKraken(uid, fx); open = k.open;
      const msg = `${pl(k.holdings, "activo", "activos")} por AUD ${Math.round(k.total).toLocaleString("es-AR")}, ${pl(k.open.length, "orden abierta", "órdenes abiertas")}` + (k.noPrice.length ? `; sin precio: ${k.noPrice.join(", ")}` : "");
      await setStatus(uid, "kraken", true, msg, { holdings: k.holdings, total: k.total, open: k.open.length, noPrice: k.noPrice });
      notes.push("Kraken: " + msg);
    } catch (e: any) {
      syncError = e?.message || "Error desconocido";
      await setStatus(uid, "kraken", false, syncError!);
      notes.push("Kraken con error");
    }
  } else await setStatus(uid, "kraken", false, "Sin configurar: faltan KRAKEN_API_KEY y KRAKEN_API_SECRET en Vercel.");

  // Cripto que está fuera de Kraken (en otro bróker, por ejemplo): se cotiza igual, para no dejarla al precio del día de la carga.
  const manual = await q("select distinct currency as c from accounts where user_id=$1 and connection not in ($2,$3) and asset_class in ('Bitcoin','Otras cripto','Stablecoins')", [uid, KRAKEN_CONN, REGISTER_CONN]);
  for (const { c } of manual) {
    if (FIAT.has(c) || c === "ARS") continue;
    const p = await priceAud(c === "BTC" ? "XBT" : c === "DOGE" ? "XDG" : c, fx);
    if (p !== null) await q("insert into price_history (asset, day, aud) values ($1,$2,$3) on conflict (asset, day) do update set aud=excluded.aud", [c, new Date().toISOString().slice(0, 10), p]);
  }
  const market = await refreshCloses(uid);
  if (market) notes.push(market.message);

  // Foto mensual del patrimonio. Los aportes quedan vacíos hasta tener movimientos importados.
  const accs = await latestBalances(uid);
  const assets = accs.reduce((t, a) => t + (a.base_amount ?? 0), 0);
  const liab = (await q("select coalesce(sum(base_amount),0)::float8 as t from liabilities where user_id=$1", [uid]))[0].t;
  await q("insert into net_worth_history (user_id, month, net, contributions) values ($1,$2,$3,null) on conflict (user_id, month) do update set net=excluded.net",
    [uid, new Date().toISOString().slice(0, 7), assets - liab]);
  return { accs, liab, open, syncError };
}

const REFRESH_MINUTES = 30;
// Actualización liviana al abrir el tablero. La marca se toma antes de leer, para que dos pestañas no consulten a la vez.
export async function refreshPrices(): Promise<{ refreshed: boolean }> {
  const u = await currentUser();
  if (u.demo || !krakenConfigured()) return { refreshed: false };
  const got = await q(`insert into source_status (user_id, source, ok, message, synced_at)
      select $1,'refresh',true,'Actualización al abrir el tablero',now()
       where not exists (select 1 from source_status k where k.user_id=$1 and k.source='kraken' and k.ok and k.synced_at > now() - interval '${REFRESH_MINUTES} minutes')
    on conflict (user_id, source) do update set synced_at=now() where source_status.synced_at < now() - interval '${REFRESH_MINUTES} minutes' returning 1`, [u.id]);
  if (!got.length) return { refreshed: false };
  clearTickerCache();
  const { syncError } = await syncData(u.id, []);
  return { refreshed: !syncError };
}

export type WatchResult = { ok: boolean; summary: string; alerts: string[]; tasks: number };

export async function runWatch(trigger: "cron" | "manual" | "agente"): Promise<WatchResult> {
  clearTickerCache();
  const u = await currentUser();
  // El mandato de trading usa precios públicos de Kraken, así que corre también con datos de ejemplo.
  let tradeNote: string | null = null;
  try { tradeNote = await stepMandates(u.id); } catch (e: any) { tradeNote = "Trading con error: " + (e?.message || "desconocido"); }
  try { const ln = await reconcileLive(u.id); if (ln) tradeNote = tradeNote ? tradeNote + ". " + ln : ln; } catch (e: any) { tradeNote = (tradeNote ? tradeNote + ". " : "") + "Mandato real con error: " + (e?.message || "desconocido"); }
  if (u.demo) return { ok: true, summary: "Datos de ejemplo: la vigilancia se activa cuando empieces con tus datos." + (tradeNote ? " " + tradeNote + "." : ""), alerts: [], tasks: 0 };
  const uid = u.id, notes: string[] = [];
  if (tradeNote) notes.push(tradeNote);

  const { accs, liab, open, syncError } = await syncData(uid, notes);

  // Reglas
  const held = accs.filter((a) => a.connection === KRAKEN_CONN && (a.base_amount ?? 0) > 0 && !FIAT.has(a.currency)).map((a) => a.currency);
  const prices: { asset: string; now: number; weekAgo: number | null }[] = [];
  for (const asset of held) {
    const p = await q(`select (select aud::float8 from price_history where asset=$1 order by day desc limit 1) as now,
                              (select aud::float8 from price_history where asset=$1 and day <= current_date - 7 order by day desc limit 1) as week`, [asset]);
    if (p[0].now) prices.push({ asset, now: p[0].now, weekAgo: p[0].week });
  }
  const taxAccs = accs.filter((a) => roleOf({ name: a.name, purpose: a.purpose, cls: a.asset_class, role: a.role }) === "tax");
  const alerts: Alert[] = evaluate({
    now: Date.now(),
    prices, openOrders: open.map((o) => ({ pair: o.pair, side: o.side, opened: o.opened })),
    reserve: taxAccs.length ? taxAccs.reduce((t, a) => t + (a.base_amount ?? 0), 0) : null, taxDue: liab, syncError,
  });

  let created = 0;
  if (!u.paused) {
    const today = (await q("select count(*)::int as n from agent_tasks where user_id=$1 and from_code='sistema' and created_at > now() - interval '1 day'", [uid]))[0].n;
    // Si el agente que corresponde todavía no trabaja, la alerta va a Alma: así alguien la lee.
    const active = new Set((await q("select code from agents where user_id=$1 and implemented", [uid])).map((r) => r.code));
    for (const alert of alerts) {
      const a = { ...alert, to: active.has(alert.to) ? alert.to : "A" };
      if (today + created >= MAX_SYSTEM_TASKS_PER_DAY) break;
      const dup = await q("select id from agent_tasks where user_id=$1 and to_code=$2 and status in ('open','in_progress','blocked') and lower(title)=lower($3)", [uid, a.to, a.title]);
      if (dup.length) continue;
      await q("insert into agent_tasks (user_id,from_code,to_code,title,detail,priority) values ($1,'sistema',$2,$3,$4,$5)", [uid, a.to, a.title, a.detail, a.priority]);
      created++;
    }
  }
  const summary = (alerts.length ? `${pl(alerts.length, "alerta", "alertas")}, ${pl(created, "tarea nueva", "tareas nuevas")}` : "Sin novedades") + (u.paused ? " (en pausa: no se crearon tareas)" : "") + (notes.length ? ". " + notes.join("; ") : "");
  await setStatus(uid, "watch", !syncError, summary, { trigger, alerts: alerts.map((a) => a.title) });
  await logEvent(uid, "Vigilancia", trigger === "cron" ? "Revisión diaria" : trigger === "manual" ? "Revisión pedida desde el tablero" : "Revisión pedida por un agente", summary);
  return { ok: !syncError, summary, alerts: alerts.map((a) => a.title), tasks: created };
}

// Borra los datos de ejemplo y deja el sistema listo para datos reales. Conserva agentes, organigrama e instrucciones.
export async function startReal() {
  const u = await currentUser();
  if (!u.demo) return false;
  for (const t of ["agent_notices", "agent_messages", "agent_tasks", "proposals", "agent_runs", "events", "fiscal_items", "net_worth_history", "liabilities", "accounts", "source_status", "plans", "monthly_savings", "tax_log", "tax_edits", "fixed_expenses"])
    await q(`delete from ${t} where user_id=$1`, [u.id]);
  await q("update agents set implemented=false where user_id=$1", [u.id]);
  await q("update users set demo=false, paused=false, name='Mi cuenta' where id=$1", [u.id]);
  await logEvent(u.id, "Vos", "Empezaste con tus datos", "Se borraron los datos de ejemplo");
  return true;
}
