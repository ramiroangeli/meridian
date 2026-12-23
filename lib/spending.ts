import { q } from "./db";
import { TX_AUD } from "./plan";
import { classify, destination, DESTINATIONS } from "./moneylover-parse";

// Filas con c: categoría, t: nota, aud: monto en AUD.
type Out = { c: string; t: string; aud: number };
const reason = (r: Out) => classify(r.c, r.t, r.aud).reason || "Traspaso propio";
const sentTo = (r: Out) => (reason(r) === "Traspaso propio" ? destination(r.t) : null);

export type SpendMove = { d: string; c: string; t: string; v: number; cur: string; nat: number; w: number; to?: string };

// Movimientos para la pantalla Gastos. El período, las sumas y los filtros se resuelven en public/gastos.js.
// v: gasto en AUD al último cambio leído, positivo si salió dinero. nat: lo mismo en la moneda original. w: posición en wallets.
export async function spendingMoves(uid: string) {
  const [accs, rows] = await Promise.all([
    q(`select a.id, a.name, min(t.posted_on) as desde, max(t.posted_on) as hasta
         from accounts a join transactions t on t.account_id=a.id where a.user_id=$1 group by a.id, a.name order by a.name`, [uid]),
    q(`select t.account_id as id, t.posted_on as d, t.kind, t.category as c, t.description as t, t.currency as cur, t.amount::float8 as nat, (${TX_AUD})::float8 as aud
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and (t.kind='expense' or (t.kind='transfer' and t.amount < 0)) order by t.posted_on desc, t.id`, [uid]),
  ]);
  const at = new Map(accs.map((a, i) => [a.id as string, i]));
  const move = (r: any, c: string): SpendMove => ({ d: r.d, c, t: r.t, v: -r.aud, cur: r.cur, nat: -r.nat, w: at.get(r.id)! });
  return {
    wallets: accs.map((a) => ({ n: a.name.replace(/^Money Lover: /, "") as string, from: a.desde as string, to: a.hasta as string })),
    // Una devolución cargada como ingreso descuenta gasto, pero no es una categoría de gasto.
    moves: rows.filter((r) => r.kind === "expense").map((r) => move(r, r.nat > 0 && /ingreso|income/i.test(r.c) ? "Devoluciones" : r.c || "Sin categoría")),
    // Lo que salió de la cuenta sin ser gasto, agrupado por motivo.
    aside: rows.filter((r) => r.kind === "transfer").map((r) => {
      const why = reason(r), to = sentTo(r);
      return { ...move(r, why), ...(to && { to }) };
    }),
    currencies: Object.fromEntries(DESTINATIONS.map((d) => [d.to, d.cur])),
  };
}

// Dinero enviado a otro país en los últimos 12 meses, por mes, y cuánto de su detalle ya está cargado como gasto. En AUD.
export async function sentAbroad(uid: string) {
  const since = "to_char(now() - interval '11 months','YYYY-MM')";
  const [out, detail] = await Promise.all([
    q(`select substr(t.posted_on,1,7) as m, t.category as c, t.description as t, (${TX_AUD})::float8 as aud
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind='transfer' and t.amount < 0 and t.posted_on >= ${since} order by t.posted_on`, [uid]),
    q(`select t.currency as cur, (-sum(${TX_AUD}))::float8 as v
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind='expense' and t.posted_on >= ${since} group by 1`, [uid]),
  ]);
  return DESTINATIONS.map((d) => ({
    to: d.to, cur: d.cur, detail: (detail.find((x) => x.cur === d.cur)?.v ?? 0) as number,
    moves: out.filter((r) => sentTo(r as Out) === d.to).map((r) => ({ m: r.m as string, v: -r.aud as number })),
  })).filter((d) => d.moves.length);
}
