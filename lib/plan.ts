import { z } from "zod";
import { q, logEvent } from "./db";
import { AccountError, noLongNumber, NO_NUMBERS } from "./accounts";
import { ROLES, ROLE_NAMES, computePlan, savingRows, savingExtra, type PlanPosition, type Role, type SavingGoal } from "./plan-calc";

// Sin metas. Se conserva la forma anterior para el panel de inicio, que todavía la lee.
type NoTargets = { emergency: number | null; cryptoCap: number | null; saving: number | null; capital: number | null; until: string | null; statement: string | null; mix: { name: string; pct: number }[] };
const NO_TARGETS: NoTargets = { emergency: null, cryptoCap: null, saving: null, capital: null, until: null, statement: null, mix: [] };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const label = (what: string) => z.string().trim().min(1, `${what}: falta el nombre.`).max(60, `${what}: hasta 60 caracteres.`).refine(noLongNumber, NO_NUMBERS);

export const goalInput = z.object({
  amount: z.number("El ahorro que buscás tiene que ser un número.").gt(0, "El ahorro que buscás tiene que ser mayor que cero.").max(1e9),
  from: z.string().regex(MONTH, "El mes de inicio no es válido."),
  to: z.string().regex(MONTH, "El mes de cierre no es válido."),
}).refine((g) => g.from <= g.to, "El mes de cierre no puede ser anterior al de inicio.");
export const positionsInput = z.array(z.object({
  name: label("Posición"),
  amount: z.number("El valor de cada posición tiene que ser un número.").gt(0, "El valor de cada posición tiene que ser mayor que cero.").max(1e12),
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/, "El símbolo no es válido.").optional(),
})).max(40, "Hasta 40 posiciones por cuenta.");
export const roleInput = z.enum(ROLES, "Elegí un destino válido.").nullable();
export const savingInput = z.object({
  month: z.string().regex(MONTH, "El mes no es válido."),
  amount: z.number("El ahorro tiene que ser un número.").min(-1e9).max(1e9).nullable(),
});

async function loadGoal(uid: string): Promise<SavingGoal | null> {
  return (await q("select data->'extra' as extra from plans where user_id=$1", [uid]))[0]?.extra ?? null;
}

// Reemplaza todo el plan guardado: los objetivos y propuestas de versiones anteriores se descartan.
export async function setGoal(uid: string, actor: string, g: SavingGoal | null) {
  await q(`insert into plans (user_id,data,confirmed_at) values ($1,$2,now())
           on conflict (user_id) do update set data=excluded.data, confirmed_at=now(), draft=null, draft_at=null`, [uid, JSON.stringify({ extra: g })]);
  await logEvent(uid, actor, g ? `Ahorro extra de ${g.from} a ${g.to}` : "Meta de ahorro extra quitada");
}

const account = async (uid: string, id: unknown) => {
  const a = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? (await q("select id, name, currency, asset_class from accounts where user_id=$1 and id=$2", [uid, id]))[0] : null;
  if (!a) throw new AccountError("No existe esa cuenta.", 404);
  return a as { id: string; name: string; currency: string; asset_class: string };
};

export async function setRole(uid: string, actor: string, id: unknown, role: Role | null) {
  const a = await account(uid, id);
  await q("update accounts set role=$3 where user_id=$1 and id=$2", [uid, a.id, role]);
  await logEvent(uid, actor, `Destino de ${a.name}: ${role ? ROLE_NAMES[role] : "automático"}`);
}

// Reemplaza el detalle completo de la cuenta. Va en una sola sentencia para no dejarlo a medias si algo falla.
export async function setPositions(uid: string, actor: string, id: unknown, rows: PlanPosition[]) {
  const a = await account(uid, id);
  if (!["ETF renta variable", "Acciones", "Renta fija"].includes(a.asset_class)) throw new AccountError("Solo se detallan cuentas de ETF, acciones o renta fija.");
  // El símbolo se conserva por nombre: el formulario de Plan no lo pide.
  const old = new Map(((await q("select positions from accounts where id=$1", [a.id]))[0].positions as PlanPosition[]).map((p) => [p.name, p.symbol]));
  const next = rows.map((p) => ({ ...p, symbol: p.symbol ?? old.get(p.name) }));
  await q("update accounts set positions=$3, positions_at=now() where user_id=$1 and id=$2", [uid, a.id, JSON.stringify(next)]);
  if (next.some((p) => p.symbol && old.get(p.name) !== p.symbol)) await q("delete from source_status where user_id=$1 and source='market'", [uid]); // símbolo nuevo: se lee en la próxima actualización
  await logEvent(uid, actor, `Posiciones de ${a.name}`, `${rows.length} cargadas`);
}

export async function setSaving(uid: string, s: { month: string; amount: number | null }) {
  if (s.month > new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 7)) throw new AccountError("El mes no puede ser futuro.");
  if (s.amount === null) await q("delete from monthly_savings where user_id=$1 and month=$2", [uid, s.month]);
  else await q("insert into monthly_savings (user_id,month,amount) values ($1,$2,$3) on conflict (user_id,month) do update set amount=excluded.amount", [uid, s.month, s.amount]);
  await logEvent(uid, "Vos", s.amount === null ? `Borraste el ahorro cargado de ${s.month}` : `Cargaste el ahorro de ${s.month}`);
}

// accs: filas de latestBalances.
export async function planView(uid: string, accs: any[]) {
  const [goal, tx, manual] = await Promise.all([
    loadGoal(uid),
    q(`select substr(t.posted_on,1,7) as month,
              coalesce(sum(${TX_AUD}) filter (where t.kind='income'),0)::float8 as income,
              coalesce(-sum(${TX_AUD}) filter (where t.kind in ('expense','tax_reserve')),0)::float8 as out
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 group by 1`, [uid]),
    q("select month, amount::float8 as amount from monthly_savings where user_id=$1", [uid]),
  ]);
  const saving = savingRows(tx as any, manual as any);
  return {
    config: NO_TARGETS, confirmed: true, draft: null, roles: ROLE_NAMES,
    extra: savingExtra(goal, saving),
    calc: computePlan(accs.map((a) => ({ name: a.name, purpose: a.purpose, cls: a.asset_class, role: a.role, aud: a.base_amount ?? 0, positions: a.positions ?? [] }))),
    saving: saving.slice(0, 12),
  };
}

// Monto de un movimiento en AUD, con la última cotización guardada de su moneda.
export const TX_AUD = "t.amount / case when t.currency='AUD' then 1 else coalesce(f.per_base,1) end";
