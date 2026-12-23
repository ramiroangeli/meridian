import { q } from "./db";
import { TX_AUD } from "./plan";
import { classify } from "./moneylover-parse";

export type SpendMove = { d: string; c: string; t: string; v: number; cur: string; nat: number; w: number };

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
    aside: rows.filter((r) => r.kind === "transfer").map((r) => move(r, classify(r.c, r.t, r.aud).reason || "Traspaso propio")),
  };
}
