import { z } from "zod";
import { q, logEvent } from "./db";
import { FIAT, assetClass, arsPerUsd } from "./kraken";

// Cuentas que carga el usuario (bancos, brókers, billeteras). Las de Kraken las crea y actualiza la vigilancia.
export const KRAKEN_CONN = "API Kraken (servidor)";
// Registro de movimientos sin saldo (Money Lover): alimenta ingresos y gastos, no el patrimonio.
export const REGISTER_CONN = "Registro de gastos";
export const KINDS = ["Banco", "Bróker", "Billetera", "Dinero electrónico", "Exchange", "Efectivo", "Bien"] as const;
export const ACCOUNT_ZONES = ["AU", "UE", "AR", "US", "UK"] as const;
export const CLASSES = ["Efectivo", "ETF renta variable", "Acciones", "Renta fija", "Bitcoin", "Otras cripto", "Stablecoins", "Otros bienes"] as const;
export const CONNECTIONS = ["Manual", "CSV mensual"] as const;

export class AccountError extends Error { constructor(message: string, public status = 400) { super(message); } }

// Un número largo en el nombre o el uso suele ser un número de cuenta o tarjeta: no se guarda.
export const noLongNumber = (s: string) => !/\d(?:[\s.-]?\d){5,}/.test(s);
export const NO_NUMBERS = "No incluyas números de cuenta ni de tarjeta.";

export const accountInput = z.object({
  name: z.string().trim().min(2, "El nombre necesita al menos 2 caracteres.").max(60, "El nombre admite hasta 60 caracteres.").refine(noLongNumber, NO_NUMBERS),
  kind: z.enum(KINDS, "Elegí un tipo de cuenta válido."),
  zone: z.enum(ACCOUNT_ZONES, "Elegí un país válido."),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, "La moneda va con su código, por ejemplo AUD, EUR o BTC."),
  asset_class: z.enum(CLASSES, "Elegí una clase de activo válida.").optional(),
  purpose: z.string().trim().max(80, "El uso admite hasta 80 caracteres.").refine(noLongNumber, NO_NUMBERS).default(""),
  connection: z.enum(CONNECTIONS, "Elegí un método de carga válido.").default("Manual"),
});
export type AccountInput = z.infer<typeof accountInput>;

export const balanceInput = z.object({
  native_amount: z.number("El saldo tiene que ser un número.").finite().nullable(),
  base_amount: z.number("El equivalente tiene que ser un número.").finite().nullish(),
  as_of: z.iso.datetime({ offset: true, error: "La fecha del dato no es válida." }).optional(),
  source: z.string().trim().min(1).max(80),
});
export type BalanceInput = z.infer<typeof balanceInput>;

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new AccountError(r.error.issues[0].message);
  return r.data;
}

// Guarda los pesos por AUD a partir del dólar oficial del BCRA. false si no se pudo leer.
export async function refreshArs(uid: string, usdPerAud: number): Promise<boolean> {
  const ars = await arsPerUsd();
  if (!ars) return false;
  await q("insert into fx_rates values ($1,'ARS',$2) on conflict (user_id, currency) do update set per_base=excluded.per_base", [uid, ars * usdPerAud]);
  return true;
}

// AUD por unidad de la moneda, con lo último que guardó la vigilancia. null si no hay cotización.
export async function audPer(uid: string, currency: string): Promise<number | null> {
  if (currency === "AUD") return 1;
  const rate = async (c: string) => (await q("select per_base::float8 as r from fx_rates where user_id=$1 and currency=$2", [uid, c]))[0]?.r as number | undefined;
  let r = await rate(currency);
  if (!r && currency === "ARS") { const usd = await rate("USD"); if (usd && (await refreshArs(uid, usd))) r = await rate("ARS"); }
  if (r) return 1 / r;
  const px = (await q("select aud::float8 as p from price_history where asset=$1 and day >= current_date - 7 order by day desc limit 1", [currency]))[0];
  return px?.p ?? null;
}

export async function createAccount(uid: string, actor: string, a: AccountInput) {
  if (/^kraken\b/i.test(a.name)) throw new AccountError("Las cuentas de Kraken se cargan solas con la sincronización.");
  const cls = a.asset_class ?? (FIAT.has(a.currency) || a.currency === "ARS" ? "Efectivo" : assetClass(a.currency));
  const dup = await q("select id from accounts where user_id=$1 and lower(name)=lower($2)", [uid, a.name]);
  if (dup.length) throw new AccountError(`Ya existe una cuenta llamada "${a.name}".`, 409);
  const r = await q("insert into accounts (user_id,name,kind,zone,currency,asset_class,purpose,connection) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
    [uid, a.name, a.kind, a.zone, a.currency, cls, a.purpose, a.connection]);
  await logEvent(uid, actor, `Cuenta agregada: ${a.name}`, `${a.kind}, ${a.zone}, ${a.currency}`);
  return { id: r[0].id as string, name: a.name, currency: a.currency };
}

// Convierte un saldo a AUD. Si se indica el equivalente, vale ese.
export async function toBase(uid: string, currency: string, b: BalanceInput): Promise<number> {
  if (b.base_amount !== null && b.base_amount !== undefined) return b.base_amount;
  if (b.native_amount === null) throw new AccountError("Falta el saldo.");
  const rate = await audPer(uid, currency);
  if (rate === null) throw new AccountError(`No hay cotización de ${currency}. Indicá también el equivalente en AUD.`, 422);
  return b.native_amount * rate;
}

export function balanceDate(b: BalanceInput): Date {
  const d = b.as_of ? new Date(b.as_of) : new Date();
  if (d.getTime() > Date.now() + 5 * 60_000) throw new AccountError("La fecha del dato no puede ser futura.");
  return d;
}

export async function recordBalance(uid: string, actor: string, acc: { id: string; name: string; currency: string }, b: BalanceInput) {
  const base = await toBase(uid, acc.currency, b), at = balanceDate(b);
  await q("insert into balances (user_id,account_id,native_amount,base_amount,as_of,source) values ($1,$2,$3,$4,$5,$6)", [uid, acc.id, b.native_amount, base, at, b.source]);
  await logEvent(uid, actor, `Saldo registrado en ${acc.name}`, `Fuente: ${b.source}`);
  // Un saldo con fecha anterior al último queda en el historial, pero no lo reemplaza.
  const last = (await q("select max(as_of) as t from balances where account_id=$1", [acc.id]))[0].t;
  return { base_amount: base, as_of: at.toISOString(), is_latest: new Date(last).getTime() <= at.getTime() };
}

export async function manualAccount(uid: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AccountError("No existe esa cuenta.", 404);
  const a = (await q("select id, name, currency, connection from accounts where user_id=$1 and id=$2", [uid, id]))[0];
  if (!a) throw new AccountError("No existe esa cuenta.", 404);
  if (a.connection === KRAKEN_CONN) throw new AccountError("Esta cuenta se actualiza sola desde Kraken.", 409);
  if (a.connection === REGISTER_CONN) throw new AccountError("Es un registro de movimientos y no lleva saldo.", 409);
  return a as { id: string; name: string; currency: string };
}

// Solo para corregir un alta equivocada: con movimientos importados no se borra.
export async function deleteAccount(uid: string, actor: string, id: string) {
  const a = await manualAccount(uid, id);
  const n = (await q("select count(*)::int as n from transactions where account_id=$1", [a.id]))[0].n;
  if (n) throw new AccountError(`"${a.name}" tiene ${n} movimientos importados y no se puede borrar.`, 409);
  await q("delete from accounts where user_id=$1 and id=$2", [uid, a.id]);
  await logEvent(uid, actor, `Cuenta borrada: ${a.name}`);
}

export function accountFail(e: unknown): Response {
  if (e instanceof AccountError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "No se pudo guardar. Probá de nuevo." }, { status: 500 });
}
