import { q } from "./db";
import { roleOf } from "./plan-calc";
import { TX_AUD, type planView } from "./plan";
import { changes, cryptoEffect, ownCapital, ownHistory, pace, todos, type PanelAccount, type Rec } from "./panel-calc";

const DAY = "(b.as_of at time zone 'UTC')::date";
const STALE_DAYS = 30;

// Datos del panel de inicio. accs: filas de latestBalances. plan: lo que devuelve planView.
export async function panelView(uid: string, accs: any[], plan: Awaited<ReturnType<typeof planView>>) {
  const [recs, prices, spend, spendMonths, moves, props, kraken] = await Promise.all([
    q(`select distinct on (b.account_id, ${DAY}) b.account_id as id, to_char(${DAY},'YYYY-MM-DD') as d, b.native_amount::float8 as nat, b.base_amount::float8 as aud
         from balances b where b.user_id=$1 and b.as_of > now() - interval '400 days' order by b.account_id, ${DAY}, b.as_of desc`, [uid]),
    q(`select asset, to_char(day,'YYYY-MM-DD') as d, aud::float8 as p from price_history where day > current_date - 90 and asset = any($1) order by day`,
      [accs.filter((a) => ["Bitcoin", "Otras cripto"].includes(a.asset_class) && (a.base_amount ?? 0) >= 1).map((a) => a.currency)]),
    q(`select t.posted_on as d, (-sum(${TX_AUD}))::float8 as v from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind='expense' and t.posted_on >= to_char(now() - interval '26 weeks','YYYY-MM-DD') group by 1 order by 1`, [uid]),
    q(`select substr(t.posted_on,1,7) as m, t.kind as k, case when t.kind='expense' then t.category else '' end as c, coalesce(t.kind='expense' and t.essential, false) as e, sum(${TX_AUD})::float8 as v
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind in ('income','expense') and t.posted_on >= to_char(now() - interval '11 months','YYYY-MM') group by 1,2,3,4 order by 1`, [uid]),
    q("select exists(select 1 from transactions where user_id=$1) as any, max(posted_on) as last from transactions where user_id=$1", [uid]),
    q("select level, title, next_step as next from proposals where user_id=$1 and status='pending' and level in ('urg','rev') order by case level when 'urg' then 0 else 1 end, created_at", [uid]),
    q("select ok, message, synced_at from source_status where user_id=$1 and source='kraken'", [uid]),
  ]);
  const list: PanelAccount[] = accs.map((a) => ({ id: a.id, name: a.name, cur: a.currency, cls: a.asset_class, aud: a.base_amount ?? 0,
    role: roleOf({ name: a.name, purpose: a.purpose, cls: a.asset_class, role: a.role }) }));
  const today = new Date().toISOString().slice(0, 10), own = ownCapital(list), c = plan.calc, k = kraken[0];
  const series: Record<string, { d: string; p: number }[]> = {};
  for (const r of prices) (series[r.asset] ??= []).push({ d: r.d, p: r.p });
  return {
    own, today,
    history: ownHistory(list, recs as Rec[]),
    pace: pace(own, plan.config.capital, plan.config.until, today),
    change: [changes(list, recs as Rec[], today, 7), changes(list, recs as Rec[], today, 30)],
    effect: cryptoEffect(list, recs as Rec[]).slice(-90),
    prices: series,
    spend: spend as { d: string; v: number }[],
    spendMonths: spendMonths as { m: string; k: string; c: string; e: boolean; v: number }[],
    lastMove: (moves[0].last ?? null) as string | null,
    krakenAt: k?.ok ? k.synced_at : null,
    todo: todos({
      props: props as any[], draft: !!plan.draft, confirmed: plan.confirmed, total: c.total,
      unassigned: list.filter((a) => a.role === "none" && a.aud > 0), cryptoOver: c.crypto.room === null ? 0 : -c.crypto.room, emergencyMissing: c.emergency.missing,
      stale: accs.filter((a) => a.as_of && Date.now() - new Date(a.as_of).getTime() > STALE_DAYS * 86_400_000).map((a) => a.name),
      movements: moves[0].any, krakenError: k && !k.ok && process.env.KRAKEN_API_KEY ? k.message : null,
    }),
  };
}
