import { z } from "zod";
import { q, logEvent } from "./db";
import { AccountError, noLongNumber, NO_NUMBERS } from "./accounts";
import { taxYears, TAX_RATE, type TaxEntry } from "./tax-calc";

const localToday = () => new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10); // el huso más adelantado: nunca rechaza el "hoy" de la persona
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.").refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d, "La fecha no es válida.");
export const taxInput = z.object({
  kind: z.enum(["billed", "set_aside"], "Elegí si lo facturaste o lo separaste."),
  amount: z.number("El monto tiene que ser un número.").gt(0, "El monto tiene que ser mayor que cero.").max(1e9),
  day: day.refine((d) => d <= localToday(), "La fecha no puede ser futura."),
  note: z.string().trim().max(80, "La nota puede tener hasta 80 caracteres.").refine(noLongNumber, NO_NUMBERS).default(""),
});

export async function taxView(uid: string) {
  const entries = (await q("select id, day, kind, amount::float8 as amount, note from tax_log where user_id=$1 order by day desc, created_at desc", [uid])) as TaxEntry[];
  return { rate: TAX_RATE, years: taxYears(entries, new Date().toISOString().slice(0, 10)), entries };
}

export async function addTax(uid: string, actor: string, e: z.infer<typeof taxInput>) {
  // Lo mismo cargado dos veces casi siempre es un error. Dos facturas iguales del mismo día se distinguen por la nota.
  const r = await q(`insert into tax_log (user_id,day,kind,amount,note) select $1,$2,$3,$4,$5
      where not exists (select 1 from tax_log where user_id=$1 and day=$2 and kind=$3 and amount=$4 and note=$5) returning id`, [uid, e.day, e.kind, e.amount, e.note]);
  if (!r.length) throw new AccountError("Ya está cargado. Si es otro del mismo día y monto, agregale una nota para distinguirlo.", 409);
  await logEvent(uid, actor, e.kind === "billed" ? `Facturado: AUD ${e.amount}` : `Separado para impuestos: AUD ${e.amount}`, e.day);
}

export async function deleteTax(uid: string, id: unknown) {
  const r = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? await q("delete from tax_log where user_id=$1 and id=$2 returning kind, amount::float8 as amount, day", [uid, id]) : [];
  if (!r.length) throw new AccountError("No existe ese registro.", 404);
  await logEvent(uid, "Vos", `Borraste un registro de impuestos: AUD ${r[0].amount}`, r[0].day);
}
