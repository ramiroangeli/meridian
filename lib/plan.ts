import { z } from "zod";
import { q, logEvent } from "./db";
import { AccountError, noLongNumber, NO_NUMBERS } from "./accounts";
import { ROLES, ROLE_NAMES, OUTSIDE, computePlan, savingRows, type PlanConfig, type PlanPosition, type Role } from "./plan-calc";

// El plan confirmado solo lo escribe el usuario desde el tablero. El conector deja una propuesta aparte (draft).
const EMPTY: PlanConfig = { emergency: null, cryptoCap: null, saving: null, mix: [] };
const amount = (what: string) => z.number(`${what}: tiene que ser un número.`).min(0, `${what}: no puede ser negativo.`).max(1e9, `${what}: es demasiado alto.`).nullable();
const label = (what: string) => z.string().trim().min(1, `${what}: falta el nombre.`).max(60, `${what}: hasta 60 caracteres.`).refine(noLongNumber, NO_NUMBERS);

export const planInput = z.object({
  emergency: amount("Reserva de emergencia"),
  cryptoCap: amount("Tope de cripto").refine((n) => n === null || n <= 100, "El tope de cripto va de 0 a 100%."),
  saving: amount("Ahorro mensual"),
  capital: amount("Capital propio").optional(),
  until: z.iso.date("La fecha de la meta no es válida.").nullish(),
  statement: z.string().trim().max(240, "El objetivo admite hasta 240 caracteres.").refine(noLongNumber, NO_NUMBERS).nullish(),
  mix: z.array(z.object({ name: label("Grupo"), pct: z.number("Cada grupo necesita un porcentaje.").gt(0, "Cada grupo necesita más de 0%.").max(100, "Un grupo no puede superar el 100%.") })).max(8, "Hasta 8 grupos.")
    .refine((m) => new Set(m.map((x) => x.name.toLowerCase())).size === m.length, "Hay dos grupos con el mismo nombre.")
    .refine((m) => !m.some((x) => x.name.toLowerCase() === OUTSIDE.toLowerCase()), `"${OUTSIDE}" ya existe para lo que no entra en ningún grupo.`)
    .refine((m) => !m.length || Math.abs(m.reduce((t, x) => t + x.pct, 0) - 100) < 0.05, "Los porcentajes de los grupos tienen que sumar 100."),
});
export const positionsInput = z.array(z.object({
  name: label("Posición"),
  grp: z.string().trim().max(60).default(OUTSIDE),
  amount: z.number("El valor de cada posición tiene que ser un número.").gt(0, "El valor de cada posición tiene que ser mayor que cero.").max(1e12),
})).max(40, "Hasta 40 posiciones por cuenta.");
export const roleInput = z.enum(ROLES, "Elegí un destino válido.").nullable();
export const savingInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes no es válido."),
  amount: z.number("El ahorro tiene que ser un número.").min(-1e9).max(1e9).nullable(),
});

export async function loadPlan(uid: string) {
  const r = (await q("select data, confirmed_at, draft, draft_at from plans where user_id=$1", [uid]))[0];
  return { config: (r?.data ?? null) as PlanConfig | null, confirmedAt: r?.confirmed_at ?? null, draft: (r?.draft ?? null) as PlanConfig | null, draftAt: r?.draft_at ?? null };
}

export async function savePlan(uid: string, p: PlanConfig) {
  await q(`insert into plans (user_id,data,confirmed_at) values ($1,$2,now())
           on conflict (user_id) do update set data=excluded.data, confirmed_at=now(), draft=null, draft_at=null`, [uid, JSON.stringify(p)]);
  await logEvent(uid, "Vos", "Guardaste los objetivos del plan");
}

// Lo que no se indica queda como está en el plan vigente.
export async function suggestPlan(uid: string, actor: string, part: Partial<PlanConfig>): Promise<PlanConfig> {
  const cur = await loadPlan(uid);
  const given = Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined));
  const p = { ...(cur.draft ?? cur.config ?? EMPTY), ...given } as PlanConfig;
  await q(`insert into plans (user_id,draft,draft_at) values ($1,$2,now()) on conflict (user_id) do update set draft=excluded.draft, draft_at=now()`, [uid, JSON.stringify(p)]);
  await logEvent(uid, actor, "Propuso objetivos para el plan", "Pendiente de tu confirmación en Plan");
  return p;
}

export async function discardDraft(uid: string) {
  await q("update plans set draft=null, draft_at=null where user_id=$1", [uid]);
  await logEvent(uid, "Vos", "Descartaste los objetivos propuestos");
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
  await q("update accounts set positions=$3, positions_at=now() where user_id=$1 and id=$2", [uid, a.id, JSON.stringify(rows)]);
  await logEvent(uid, actor, `Posiciones de ${a.name}`, `${rows.length} cargadas`);
}

export async function setSaving(uid: string, s: { month: string; amount: number | null }) {
  if (s.month > new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 7)) throw new AccountError("El mes no puede ser futuro.");
  if (s.amount === null) await q("delete from monthly_savings where user_id=$1 and month=$2", [uid, s.month]);
  else await q("insert into monthly_savings (user_id,month,amount) values ($1,$2,$3) on conflict (user_id,month) do update set amount=excluded.amount", [uid, s.month, s.amount]);
  await logEvent(uid, "Vos", s.amount === null ? `Borraste el ahorro cargado de ${s.month}` : `Cargaste el ahorro de ${s.month}`);
}

// accs: filas de latestBalances. Sin plan confirmado se compara contra la propuesta, y el tablero lo aclara.
export async function planView(uid: string, accs: any[]) {
  const [p, tx, manual] = await Promise.all([
    loadPlan(uid),
    q(`select substr(t.posted_on,1,7) as month,
              coalesce(sum(${TX_AUD}) filter (where t.kind='income'),0)::float8 as income,
              coalesce(-sum(${TX_AUD}) filter (where t.kind in ('expense','tax_reserve')),0)::float8 as out
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 group by 1`, [uid]),
    q("select month, amount::float8 as amount from monthly_savings where user_id=$1", [uid]),
  ]);
  const cfg = p.config ?? p.draft ?? EMPTY;
  return {
    config: cfg, confirmed: !!p.config, draft: p.draft, roles: ROLE_NAMES, outside: OUTSIDE,
    calc: computePlan(accs.map((a) => ({ name: a.name, purpose: a.purpose, cls: a.asset_class, role: a.role, aud: a.base_amount ?? 0, positions: a.positions ?? [] })), cfg),
    saving: savingRows(tx as any, manual as any),
  };
}

// Monto de un movimiento en AUD, con la última cotización guardada de su moneda.
export const TX_AUD = "t.amount / case when t.currency='AUD' then 1 else coalesce(f.per_base,1) end";
