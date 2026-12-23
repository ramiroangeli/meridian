import { q } from "./db";
import { KRAKEN_CONN, REGISTER_CONN } from "./accounts";
import { TX_AUD } from "./plan";
import { latestBalances } from "./state";
import { classify, destination } from "./moneylover-parse";
import { addMonths, monthlyClose, notices, type Flow, type ReviewAccount, type Spend } from "./review-calc";

async function load(uid: string) {
  const [accs, bal, tx, imp] = await Promise.all([
    latestBalances(uid),
    // Un saldo por cuenta y día alcanza para comparar capturas.
    q(`select distinct on (account_id, (as_of at time zone 'UTC')::date) account_id as id, as_of, native_amount::float8 as nat, base_amount::float8 as aud
         from balances where user_id=$1 and as_of > now() - interval '120 days' order by account_id, (as_of at time zone 'UTC')::date, as_of desc`, [uid]),
    q(`select t.id, t.posted_on as d, t.kind, t.category as c, t.description as t, t.currency as cur, t.amount::float8 as nat, (${TX_AUD})::float8 as aud
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.posted_on >= to_char(now() - interval '13 months','YYYY-MM') order by t.posted_on, t.id`, [uid]),
    q("select max(e.at) as at from events e join accounts a on a.user_id=e.user_id and e.action='Importaste ' || a.name where e.user_id=$1 and a.connection=$2", [uid, REGISTER_CONN]),
  ]);
  const accounts: ReviewAccount[] = accs.map((a) => {
    const snaps = bal.filter((b) => b.id === a.id).map((b) => ({ at: new Date(b.as_of).toISOString(), nat: b.nat ?? 0, aud: b.aud ?? 0 }));
    // El último saldo vale lo mismo que en el resto de la app: a la cotización de hoy.
    if (a.as_of) { const at = new Date(a.as_of).toISOString(), now = { at, nat: a.native_amount ?? 0, aud: a.base_amount ?? 0 }; if (snaps.length) snaps[snaps.length - 1] = now; else snaps.push(now); }
    return { name: a.name, cur: a.currency, cash: a.asset_class === "Efectivo", auto: a.connection === KRAKEN_CONN, good: a.asset_class === "Otros bienes", snaps };
  });
  const spends: Spend[] = tx.filter((r) => r.kind === "expense").map((r) => ({ id: r.id, d: r.d, c: r.nat > 0 && /ingreso|income/i.test(r.c) ? "Devoluciones" : r.c || "Sin categoría", t: r.t, v: -r.aud }));
  const flows: Flow[] = tx.map((r) => {
    const why = r.kind === "transfer" ? classify(r.c, r.t, r.nat, r.aud).reason || "Traspaso propio" : "", to = why === "Traspaso propio" && r.nat < 0 ? destination(r.t) : null;
    return { d: r.d, cur: r.cur, nat: r.nat, aud: r.aud, kind: r.kind, reason: to ? `Enviado a ${to}` : why };
  });
  return { accounts, spends, flows, lastImport: imp[0].at ? new Date(imp[0].at).toISOString() : null };
}

// Por defecto, el último mes terminado.
export async function closeView(uid: string, month?: string) {
  return monthlyClose({ month: month ?? addMonths(new Date().toISOString().slice(0, 7), -1), ...(await load(uid)) });
}

// Avisos que la persona todavía no recibió.
export async function pendingNotices(uid: string) {
  const [data, props, told] = await Promise.all([
    load(uid),
    q("select id, title, next_step as next from proposals where user_id=$1 and status='pending' order by created_at", [uid]),
    q("select key from agent_notices where user_id=$1", [uid]),
  ]);
  const seen = new Set(told.map((r) => r.key));
  return notices({ now: Date.now(), ...data, proposals: props as any[] }).filter((n) => !seen.has(n.key));
}

export async function markNotified(uid: string, agent: string, keys: string[]) {
  for (const k of new Set(keys)) await q("insert into agent_notices (user_id,key,agent_code) values ($1,$2,$3) on conflict do nothing", [uid, k, agent]);
}
