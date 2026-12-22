import { z } from "zod";
import { q, logEvent } from "./db";
import { AccountError, audPer, noLongNumber, NO_NUMBERS } from "./accounts";
import { businessCalc, type Report } from "./business-calc";

// Un negocio se sigue aparte de lo personal: lo invertido, lo cobrado y lo gastado no son saldos y no suman al patrimonio.
const money = (what: string) => z.number(`${what}: tiene que ser un número.`).min(0, `${what}: no puede ser negativo.`).max(1e9, `${what}: es demasiado alto.`);
const text = (what: string, n: number) => z.string().trim().min(1, `${what}: falta completarlo.`).max(n, `${what}: hasta ${n} caracteres.`).refine(noLongNumber, NO_NUMBERS);
const day = z.iso.date("La fecha no es válida.");

export const businessInput = z.object({
  name: text("Nombre", 60),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "La moneda va con tres letras, por ejemplo AUD.").default("AUD"),
  started_on: day.nullable().optional().describe("Desde cuándo se acumulan los números. Omitilo si no se sabe."),
  units: z.number().int().min(0).max(10_000).nullable().optional().describe("Cantidad de unidades en marcha, por ejemplo autos."),
  asset_value: money("Valor de venta").nullable().optional().describe("Valor de venta actual de los bienes. Informativo: no suma al patrimonio."),
  cash_in_accounts: money("Dinero en tus cuentas").nullable().optional().describe("Dinero del negocio que ya está dentro de los saldos de las cuentas personales. Informativo: ya está contado."),
  as_of: day.describe("Fecha de los números, AAAA-MM-DD."),
  invested: money("Invertido"),
  income: money("Ingresos"),
  expenses: z.array(z.object({ name: text("Gasto", 60), amount: money("Gasto") })).max(30, "Hasta 30 gastos.").refine((x) => new Set(x.map((e) => e.name.toLowerCase())).size === x.length, "Hay dos gastos con el mismo nombre."),
  source: text("Fuente", 120),
});
export type BusinessInput = z.infer<typeof businessInput>;

// Los totales son acumulados. Un reporte de la misma fecha reemplaza al anterior; los demás quedan como historial.
export async function recordBusiness(uid: string, actor: string, b: BusinessInput) {
  if (b.as_of > new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10)) throw new AccountError("La fecha del dato no puede ser futura.");
  if (b.started_on && b.started_on > b.as_of) throw new AccountError("La fecha de inicio es posterior a la de los datos.");
  if ((await audPer(uid, b.currency)) === null) throw new AccountError(`No hay cotización de ${b.currency}.`, 422);
  const old = (await q("select id, currency from businesses where user_id=$1 and lower(name)=lower($2)", [uid, b.name]))[0];
  if (old && old.currency !== b.currency) throw new AccountError(`"${b.name}" ya está cargado en ${old.currency}.`, 409);
  // Lo que no se indica queda como estaba; null lo borra.
  const set = Object.entries({ started_on: b.started_on, units: b.units, asset_value: b.asset_value, cash_in_accounts: b.cash_in_accounts }).filter(([, v]) => v !== undefined);
  const id = old?.id ?? (await q("insert into businesses (user_id,name,currency) values ($1,$2,$3) returning id", [uid, b.name, b.currency]))[0].id;
  if (set.length) await q(`update businesses set ${set.map(([k], i) => `${k}=$${i + 2}`).join(", ")} where id=$1`, [id, ...set.map(([, v]) => v)]);
  await q(`insert into business_reports (business_id,as_of,invested,income,expenses,source) values ($1,$2,$3,$4,$5,$6)
           on conflict (business_id,as_of) do update set invested=excluded.invested, income=excluded.income, expenses=excluded.expenses, source=excluded.source, created_at=now()`,
    [id, b.as_of, b.invested, b.income, JSON.stringify(b.expenses), b.source]);
  await logEvent(uid, actor, `Negocio actualizado: ${b.name}`, `Datos al ${b.as_of}. Fuente: ${b.source}`);
}

export async function businesses(uid: string) {
  const [list, reports] = await Promise.all([
    q("select id, name, currency, started_on, units, asset_value::float8 as asset_value, cash_in_accounts::float8 as cash from businesses where user_id=$1 order by created_at", [uid]),
    q("select r.business_id, r.as_of, r.invested::float8 as invested, r.income::float8 as income, r.expenses, r.source from business_reports r join businesses b on b.id=r.business_id where b.user_id=$1 order by r.as_of desc", [uid]),
  ]);
  return Promise.all(list.map(async (b) => {
    const own = reports.filter((r) => r.business_id === b.id);
    return { id: b.id as string, name: b.name as string, currency: b.currency as string, aud: (await audPer(uid, b.currency)) ?? 1, started: b.started_on as string | null, units: b.units as number | null,
      assetValue: b.asset_value as number | null, cash: b.cash as number | null, asOf: own[0]?.as_of as string | undefined, source: own[0]?.source as string | undefined, calc: businessCalc(own as Report[]) };
  }));
}
