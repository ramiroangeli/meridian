import { q, logEvent } from "./db";
import { AccountError, audPer, REGISTER_CONN } from "./accounts";
import { parseMoneyLover, ParseError, type Move } from "./moneylover-parse";

const ZONE: Record<string, string> = { AUD: "AU", ARS: "AR", EUR: "UE", USD: "US", GBP: "UK" };
const sum = (m: Move[], k: string) => m.filter((x) => x.kind === k).reduce((t, x) => t + x.amount, 0);

// Importa la exportación completa de cada cartera. Reimportar actualiza: lo que ya no está en el período del archivo se quita.
// Es un registro de movimientos sin saldo, así que nunca cambia el patrimonio.
export async function importMoneyLover(uid: string, bytes: Uint8Array, save: boolean) {
  let parsed: ReturnType<typeof parseMoneyLover>;
  const rates: Record<string, number> = {};
  try {
    for (const c of new Set(Object.values(parseMoneyLover(bytes).wallets).flat().map((m) => m.currency))) {
      const r = await audPer(uid, c);
      if (!r) throw new AccountError(`No hay cotización de ${c}. Sincronizá desde Sistema y volvé a probar.`, 422);
      rates[c] = r;
    }
    parsed = parseMoneyLover(bytes, rates);
  } catch (e) { if (e instanceof ParseError) throw new AccountError(e.message); throw e; }
  const plan: { name: string; id?: string; moves: Move[]; from: string; to: string; ids: string[]; known: number; gone: number }[] = [];
  for (const [wallet, moves] of Object.entries(parsed.wallets)) {
    const name = `Money Lover: ${wallet}`, days = moves.map((m) => m.posted_on).sort(), from = days[0], to = days[days.length - 1], ids = moves.map((m) => m.external_id);
    const acc = (await q("select id, connection from accounts where user_id=$1 and name=$2", [uid, name]))[0];
    if (acc && acc.connection !== REGISTER_CONN) throw new AccountError(`Ya hay una cuenta con saldo llamada "${name}". Cambiá el nombre de la cartera o borrá esa cuenta.`, 409);
    const known = acc ? (await q("select external_id from transactions where account_id=$1 and external_id = any($2)", [acc.id, ids])).length : 0;
    const gone = acc ? (await q("select count(*)::int as n from transactions where account_id=$1 and posted_on between $2 and $3 and external_id like 'ml-%' and not (external_id = any($4))", [acc.id, from, to, ids]))[0].n : 0;
    plan.push({ name, id: acc?.id as string | undefined, moves, from, to, ids, known, gone });
  }
  const summary = plan.map((p) => ({ name: p.name, from: p.from, to: p.to, currency: [...new Set(p.moves.map((m) => m.currency))].join(", "), total: p.moves.length, added: p.moves.length - p.known, removed: p.gone,
    income: sum(p.moves, "income"), expense: -sum(p.moves, "expense"), set_aside: p.moves.filter((m) => m.reason).map((m) => ({ date: m.posted_on, amount: m.amount, note: m.description || m.category, reason: m.reason })) }));
  if (!save) return summary;
  for (const p of plan) {
    const id = p.id ?? (await q("insert into accounts (user_id,name,kind,zone,currency,asset_class,purpose,connection) values ($1,$2,'Registro de gastos',$3,$4,'Efectivo','Solo movimientos, sin saldo',$5) returning id",
      [uid, p.name, ZONE[p.moves[0].currency] ?? "AU", p.moves[0].currency, REGISTER_CONN]))[0].id;
    // Primero guarda y después quita: si algo falla en el medio no se pierde nada, y repetir la importación lo completa.
    await q(`insert into transactions (user_id,account_id,posted_on,amount,currency,description,kind,essential,category,external_id)
             select $1,$2,x.posted_on,x.amount,x.currency,x.description,x.kind,x.essential,x.category,x.external_id
               from jsonb_to_recordset($3::jsonb) as x(posted_on text, amount numeric, currency text, description text, kind text, essential boolean, category text, external_id text)
             on conflict (user_id,account_id,external_id) do update set kind=excluded.kind, essential=excluded.essential, description=excluded.description`, [uid, id, JSON.stringify(p.moves)]);
    await q("delete from transactions where account_id=$1 and posted_on between $2 and $3 and external_id like 'ml-%' and not (external_id = any($4))", [id, p.from, p.to, p.ids]);
    await logEvent(uid, "Vos", `Importaste ${p.name}`, `${p.moves.length} movimientos, ${p.moves.length - p.known} nuevos, ${p.gone} quitados`);
  }
  return summary;
}

// Gasto por categoría en los últimos 12 meses completos.
export async function spendingByCategory(uid: string, txAud: string) {
  const [r, n] = await Promise.all([
    q(`select t.category as c, bool_or(t.essential) as e, (-sum(${txAud}))::float8 as total
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind='expense' and substr(t.posted_on,1,7) >= to_char(now() - interval '12 months','YYYY-MM') and substr(t.posted_on,1,7) < to_char(now(),'YYYY-MM')
        group by 1 having -sum(${txAud}) > 0 order by 3 desc`, [uid]),
    q("select count(distinct substr(posted_on,1,7))::int as n from transactions where user_id=$1 and substr(posted_on,1,7) >= to_char(now() - interval '12 months','YYYY-MM') and substr(posted_on,1,7) < to_char(now(),'YYYY-MM')", [uid]),
  ]);
  return { months: n[0].n as number, rows: r.map((x) => ({ c: x.c || "Sin categoría", e: x.e, total: x.total })) };
}

export async function registers(uid: string) {
  return (await q(`select a.name, count(t.id)::int as n, min(t.posted_on) as desde, max(t.posted_on) as hasta, max(t.created_at) as at
                     from accounts a left join transactions t on t.account_id=a.id where a.user_id=$1 and a.connection=$2 group by a.id, a.name order by a.name`, [uid, REGISTER_CONN]));
}
