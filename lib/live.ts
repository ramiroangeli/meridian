import { q } from "./db";
import { ticker, ohlcDaily } from "./kraken";
import { resolve, allowedAssets, watchlist, audPerUsd, fxOf } from "./universe";

// Historial del mandato con dinero real, terminado en noviembre de 2026, y datos públicos de mercado.
// Solo lectura: Meridiano no tiene código para crear, cambiar ni cancelar órdenes en Kraken.

async function openPositions(mid: string) {
  return q("select id, asset, pair, quote, units::float8 as units, entry::float8 as entry, cost_aud::float8 as cost, sl::float8 as sl, tp::float8 as tp, rationale, opened_at from trading_positions where mandate_id=$1 and status='open' order by opened_at", [mid]);
}
const audOf = (m: any) => Number(m.book?.cash ?? 0);
const usdOf = (m: any) => Number(m.book?.usd ?? 0);
const cashTotal = (m: any, k: number) => audOf(m) + usdOf(m) * k;
const needsUsd = async (m: any, pos: any[]) => (usdOf(m) > 0 || pos.some((p) => p.quote === "USD") ? audPerUsd() : 1);

async function liveEquity(m: any) {
  const pos = await openPositions(m.id), k = await needsUsd(m, pos);
  let v = cashTotal(m, k);
  const marks: Record<string, number> = {};
  for (const p of pos) {
    const px = await ticker(p.pair), fx = fxOf(p.quote, k);
    if (px) { marks[p.asset] = px; v += p.units * px * fx; } else v += p.units * p.entry * fx;
  }
  return { equity: v, positions: pos, marks, k };
}

// Datos públicos de mercado: precio y estadísticas diarias de las monedas principales y de la lista de Nora.
export async function marketSnapshot(uid: string, assets?: string[]) {
  const out: any[] = [];
  const list = (assets && assets.length ? assets : await allowedAssets(uid)).map((a) => a.toUpperCase()).slice(0, 12);
  for (const asset of list) {
    let pair = asset, quote = "";
    try {
      const rp = await resolve(asset); pair = rp.pair; quote = rp.quote;
      const h = await ohlcDaily(pair), n = h.length, c = h.map((x) => x.c), last = c[n - 1];
      const sma = (k: number) => c.slice(-k).reduce((a, b) => a + b, 0) / k;
      let atr = 0; for (let i = n - 14; i < n; i++) atr += Math.max(h[i].h - h[i].l, Math.abs(h[i].h - h[i - 1].c), Math.abs(h[i].l - h[i - 1].c)); atr /= 14;
      const ch = (k: number) => last / c[n - 1 - k] - 1;
      const live = await ticker(pair);
      out.push({ moneda: asset, par: pair, cotiza_en: quote, precio_actual: live, cierre_diario: last, cambio_1d: ch(1), cambio_7d: ch(7), cambio_30d: ch(30), media_20d: sma(20), media_50d: sma(50), media_200d: n >= 200 ? sma(200) : null,
        atr_14d: atr, atr_pct: atr / last, maximo_30d: Math.max(...h.slice(-30).map((x) => x.h)), minimo_30d: Math.min(...h.slice(-30).map((x) => x.l)) });
    } catch (e: any) { out.push({ moneda: asset, par: pair, error: e?.message || "sin datos" }); }
  }
  return out;
}

export async function liveState(uid: string, m: any) {
  const { equity, positions, marks, k } = await liveEquity(m);
  const intents = await q("select asset, quote, amount_aud::float8 as amount, sl::float8 as sl, tp::float8 as tp, rationale, status, result, created_at from trading_intents where mandate_id=$1 order by created_at desc limit 20", [m.id]);
  const closed = await q("select asset, units::float8 as units, entry::float8 as entry, exit_price::float8 as exit, cost_aud::float8 as cost, proceeds_aud::float8 as proceeds, close_reason, closed_at from trading_positions where mandate_id=$1 and status='closed' order by closed_at desc limit 30", [m.id]);
  return {
    equity, cash: cashTotal(m, k), cashAud: audOf(m), cashUsd: usdOf(m), audPerUsd: k, liveFrom: m.live_from, rehearsal: !!(m.live_from && new Date(m.live_from).getTime() > Date.now()), approveFirst: m.approve_first,
    allowed: await allowedAssets(m.user_id),
    watch: await watchlist(m.user_id),
    positions: positions.map((p) => ({ asset: p.asset, pair: p.pair, quote: p.quote, fx: fxOf(p.quote, k), units: p.units, entry: p.entry, cost: p.cost, sl: p.sl, tp: p.tp, mark: marks[p.asset] ?? null, rationale: p.rationale, opened: p.opened_at })),
    intents, closed,
  };
}
