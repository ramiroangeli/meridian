import { randomUUID } from "node:crypto";
import { q, logEvent } from "./db";
import { addOrder, balanceWith, bestQuote, cancelOrder, feeRate, findOrder, krakenConfigured, KrakenError, pairMeta, queryOrder, tradeConfigured, type OrderInfo } from "./kraken";
import { universe } from "./universe";
import { checkItems, limitPrice, nextVolume, shouldMove, SPOT, type Done, type Item, type Leg } from "./spot-calc";

/*
 Compras puntuales para mantener, aparte del mandato de Teo.
 Un agente las propone; no sale ninguna orden hasta que la persona aprueba esa compra en el tablero.
 Solo compra al contado, con órdenes límite que esperan en el libro. Nunca vende cripto, retira ni usa margen.
 No depende de "Pausar agentes": la aprobó la persona, y se frena con "Cancelar lo que falta".
*/
const aud = (n: number) => "AUD " + new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n);
const day = (iso: string) => new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso));
const log = (uid: string, action: string, result = "") => logEvent(uid, "Compra aprobada", action, result);
const FINAL = ["closed", "canceled", "expired"];

async function noMandate(uid: string) {
  if ((await q("select 1 from trading_mandates where user_id=$1 and mode='live' and status in ('active','paused')", [uid])).length)
    throw new Error("Hay un mandato de trading con dinero real en curso. Terminalo antes, para no mezclar el efectivo.");
}

export async function proposeSpot(uid: string, raw: Item[]) {
  const items = raw.map((i) => ({ ...i, asset: i.asset.toUpperCase() }));
  const bad = checkItems(items, Date.now()); if (bad) throw new Error(bad);
  if (!tradeConfigured()) throw new Error("Falta la clave de operación de Kraken en Vercel.");
  await noMandate(uid);
  if ((await q("select 1 from spot_buys where user_id=$1 and status in ('pending','active')", [uid])).length) throw new Error("Ya hay una compra esperando aprobación o en curso.");
  const u = await universe(), legs: Leg[] = [];
  for (const i of items) {
    const p = u[i.asset]; if (!p) throw new Error(`Kraken no ofrece ${i.asset} contra AUD ni USD.`);
    const common = { aud: i.amount_aud, notBefore: i.not_before ? new Date(i.not_before).toISOString() : null, ref: null, done: false, note: "" };
    if (p.quote === "USD") legs.push({ ...common, kind: "fx", asset: "USD", pair: "AUDUSD", quote: "USD", after: null });
    legs.push({ ...common, kind: "buy", asset: i.asset, pair: p.pair, quote: p.quote, after: p.quote === "USD" ? legs.length - 1 : null });
  }
  const total = items.reduce((t, i) => t + i.amount_aud, 0);
  const list = items.map((i) => `${aud(i.amount_aud)} de ${i.asset}${i.not_before ? ` desde el ${day(i.not_before)}` : ""}${u[i.asset].quote === "USD" ? " (pasando antes esos AUD a USD)" : ""}`).join("; ");
  const pr = await q("insert into proposals (user_id,agent_code,level,title,evidence,benefit,effort,risk,next_step) values ($1,'A','rev',$2,$3,$4,$5,$6,$7) returning id", [uid,
    `Comprar en Kraken por ${aud(total)}`,
    `${list}. Órdenes límite al mejor precio de compra del libro, comisión incluida en cada monto.`,
    "Paga la comisión de orden publicada y no cruza el spread", "Solo aprobar",
    `Dinero real. La orden sigue al precio hasta ${SPOT.maxDrift * 100}% por encima del primero de cada compra; si sube más, espera y puede no completarse. No carga stop de venta.`,
    "Aprobar envía las órdenes a Kraken, incluida la que tenga fecha posterior. Vale aunque los agentes estén en pausa"]);
  await q("insert into spot_buys (user_id, proposal_id, legs) values ($1,$2,$3)", [uid, pr[0].id, JSON.stringify(legs)]);
  return { estado: "esperando_aprobacion", detalle: list, nota: "El usuario la aprueba en Decisiones. Hasta entonces no sale ninguna orden." };
}

// Se llama cuando la persona resuelve la propuesta en el tablero. Devuelve null si la propuesta no es una compra.
export async function resolveSpot(uid: string, proposalId: string, approve: boolean): Promise<{ ok: boolean; error?: string } | null> {
  const b = (await q("select id, legs, created_at from spot_buys where user_id=$1 and proposal_id=$2 and status='pending'", [uid, proposalId]))[0];
  if (!b) return null;
  if (!approve) { await q("update spot_buys set status='rejected' where id=$1", [b.id]); return { ok: true }; }
  try {
    if (Date.now() - new Date(b.created_at).getTime() > 3 * 864e5) throw new Error("La propuesta tiene más de 3 días. Pedí una nueva.");
    await noMandate(uid);
    const bal = await balanceWith(krakenConfigured() ? "read" : "trade"), free = Number(bal.ZAUD ?? bal.AUD ?? 0);
    const need = (b.legs as Leg[]).filter((l) => l.kind === "fx" || l.after === null).reduce((t, l) => t + l.aud, 0);
    if (free + 0.01 < need) throw new Error(`En Kraken hay ${aud(free)} y la compra necesita ${aud(need)}.`);
  } catch (e: any) {
    await q("update spot_buys set status='failed', note=$2 where id=$1", [b.id, e?.message || "Error"]);
    return { ok: false, error: e?.message || "No se pudo empezar." };
  }
  await q("update spot_buys set status='active', approved_at=now() where id=$1", [b.id]);
  try { await stepSpot(uid); } catch (e: any) { return { ok: false, error: `Quedó aprobada, pero falló el primer envío: ${e?.message || "error"}` }; }
  return { ok: true };
}

type Row = { id: string; leg: number; txid: string | null; price: number; vol: number; cost: number; fee: number; status: string; created_at: Date };
const orders = (id: string): Promise<Row[]> => q("select id, leg, txid, price::float8 as price, vol_exec::float8 as vol, cost::float8 as cost, fee::float8 as fee, status, created_at from spot_orders where buy_id=$1 order by created_at", [id]);
const live = (o: Row) => o.status === "sending" || o.status === "open";
const total = (rows: Row[], leg: number): Done => rows.filter((r) => r.leg === leg).reduce((t, r) => ({ vol: t.vol + r.vol, cost: t.cost + r.cost, fee: t.fee + r.fee }), { vol: 0, cost: 0, fee: 0 });

async function save(o: Row, i: OrderInfo) {
  Object.assign(o, { vol: i.volExec, cost: i.cost, fee: i.fee, status: FINAL.includes(i.status) ? i.status : "open" });
  await q("update spot_orders set txid=$2, vol_exec=$3, cost=$4, fee=$5, status=$6 where id=$1", [o.id, o.txid, o.vol, o.cost, o.fee, o.status]);
}
// Pone al día una orden con lo que dice Kraken. Una que quedó sin respuesta se busca por su identificador antes de mandar otra.
async function sync(o: Row) {
  if (!o.txid) {
    const f = await findOrder(o.id);
    if (!f) { if (Date.now() - new Date(o.created_at).getTime() > SPOT.resendMs) { o.status = "void"; await q("update spot_orders set status='void' where id=$1", [o.id]); } return; }
    o.txid = f.txid; return save(o, f.info);
  }
  const i = await queryOrder(o.txid); if (i) await save(o, i);
}

async function stepLeg(uid: string, b: any, legs: Leg[], n: number, rows: Row[]) {
  const l = legs[n], now = Date.now();
  let cur = rows.find((r) => r.leg === n && live(r));
  if (cur) await sync(cur);
  if (cur && !live(cur)) cur = undefined;
  if (cur?.status === "sending") { l.note = "Esperando la confirmación de Kraken"; return; }
  const pull = async (o: Row) => { try { await cancelOrder(o.txid!); } catch { /* pudo completarse justo antes */ } await sync(o); return !live(o); };
  if (b.stop) { if (cur) await pull(cur); return; }
  if (l.done || (l.notBefore && Date.parse(l.notBefore) > now) || (l.after !== null && !legs[l.after].done)) return;

  const [m, { bid, ask }, fee] = await Promise.all([pairMeta(l.pair), bestQuote(l.pair), feeRate(l.pair)]);
  l.ref ??= l.kind === "buy" ? bid : ask;
  const price = limitPrice(l.kind, bid, ask, l.ref, m.pairDecimals);
  if (cur) {
    if (!shouldMove(l.kind, cur.price, price, now - new Date(cur.created_at).getTime())) return;
    if (!(await pull(cur))) return;
  }
  const usd = l.after === null ? null : total(rows, l.after), budget = usd ? usd.cost - usd.fee : l.aud, done = total(rows, n);
  const vol = nextVolume(l.kind, budget, done, price, fee, m);
  if (!vol && !done.vol) { l.note = "Kraken no acepta un monto tan chico"; return; }
  if (!vol) {
    l.done = true; l.note = "";
    await log(uid, l.kind === "fx" ? `Cambió AUD ${done.vol} a USD` : `Compró ${done.vol} ${l.asset}`, `${(done.cost / (done.vol || 1)).toFixed(m.pairDecimals)} ${l.quote} promedio, comisión ${done.fee.toFixed(2)} ${l.quote}`);
    return;
  }
  // Si la persona canceló mientras tanto, no sale nada nuevo.
  if ((await q("select stop from spot_buys where id=$1", [b.id]))[0]?.stop) return;
  const row: Row = { id: randomUUID(), leg: n, txid: null, price, vol: 0, cost: 0, fee: 0, status: "sending", created_at: new Date() };
  await q("insert into spot_orders (id, user_id, buy_id, leg, price, volume, status) values ($1,$2,$3,$4,$5,$6,'sending')", [row.id, uid, b.id, n, price, vol]);
  await q("update spot_buys set legs=$2 where id=$1", [b.id, JSON.stringify(legs)]);
  rows.push(row);
  try {
    const r = await addOrder({ pair: l.pair, type: l.kind === "buy" ? "buy" : "sell", ordertype: "limit", price: price.toFixed(m.pairDecimals), volume: vol.toFixed(m.lotDecimals), oflags: "post", cl_ord_id: row.id, deadline: new Date(Date.now() + 30_000).toISOString() });
    row.txid = r.txid; l.note = "";
    if (row.txid) { await q("update spot_orders set txid=$2, status='open' where id=$1", [row.id, row.txid]); row.status = "open"; await sync(row); }
  } catch (e: any) {
    l.note = e?.message || "Kraken no respondió";
    // Rechazo claro: no hay orden. Cualquier otra falla queda sin confirmar y se busca en la próxima pasada.
    if (e instanceof KrakenError && e.definite) { row.status = "failed"; await q("update spot_orders set status='failed' where id=$1", [row.id]); }
  }
}

// Una pasada: consulta Kraken, mueve lo que quedó atrás y manda lo que corresponda. Una sola a la vez.
export async function stepSpot(uid: string) {
  const b = (await q("update spot_buys set locked_until=now() + interval '2 minutes' where user_id=$1 and status='active' and (locked_until is null or locked_until < now()) returning *", [uid]))[0];
  if (!b) return spotView(uid);
  const legs = b.legs as Leg[];
  try {
    const rows = await orders(b.id);
    const last = Math.max(new Date(b.approved_at).getTime(), ...legs.map((l) => (l.notBefore ? Date.parse(l.notBefore) : 0)));
    const expired = !b.stop && Date.now() > last + SPOT.days * 864e5;
    if (expired) b.stop = true;
    if (!b.stop) await noMandate(uid);
    for (let n = 0; n < legs.length; n++) {
      try { await stepLeg(uid, b, legs, n, rows); } catch (e: any) { legs[n].note = e?.message || "Error"; }
    }
    const open = rows.some(live), all = legs.every((l) => l.done);
    const status = open ? "active" : all ? "done" : b.stop ? "cancelled" : "active";
    await q("update spot_buys set legs=$2, status=$3, stop=stop or $4 where id=$1", [b.id, JSON.stringify(legs), status, expired]);
    if (status === "cancelled") await log(uid, "Se canceló lo que faltaba comprar", expired ? "Pasó el plazo" : "Lo ya comprado queda en Kraken");
  } finally { await q("update spot_buys set locked_until=null where id=$1", [b.id]); }
  return spotView(uid);
}

export async function cancelSpot(uid: string) {
  const r = await q("update spot_buys set stop=true where user_id=$1 and status='active' returning id", [uid]);
  if (!r.length) throw new Error("No hay ninguna compra en curso.");
  return stepSpot(uid);
}

export async function spotView(uid: string) {
  const b = (await q("select * from spot_buys where user_id=$1 and status not in ('pending','rejected') order by created_at desc limit 1", [uid]))[0];
  if (!b) return null;
  const rows = await orders(b.id);
  return {
    status: b.status as string, stopping: b.stop && b.status === "active", note: b.note as string,
    legs: (b.legs as Leg[]).map((l, n) => {
      const d = total(rows, n), o = rows.find((r) => r.leg === n && live(r));
      return { kind: l.kind, asset: l.asset, pair: l.pair, quote: l.quote, aud: l.aud, from: l.notBefore, state: l.done ? "done" : o ? o.status : l.notBefore && Date.parse(l.notBefore) > Date.now() ? "scheduled" : "waiting",
        units: d.vol, avg: d.vol ? d.cost / d.vol : null, fee: d.fee, price: o?.price ?? null, note: l.note };
    }),
  };
}
