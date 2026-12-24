import { z } from "zod";
import { q, logEvent } from "./db";
import { AccountError, noLongNumber, NO_NUMBERS, REGISTER_CONN } from "./accounts";
import { TX_AUD } from "./plan";
import { taxYears, BILLED, TAX_RATE, type TaxEntry } from "./tax-calc";

const localToday = () => new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10); // el huso más adelantado: nunca rechaza el "hoy" de la persona
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.").refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d, "La fecha no es válida.");
export const taxInput = z.object({
  amount: z.number("El monto tiene que ser un número.").gt(0, "El monto tiene que ser mayor que cero.").max(1e9),
  day: day.refine((d) => d <= localToday(), "La fecha no puede ser futura."),
  note: z.string().trim().max(80, "La nota puede tener hasta 80 caracteres.").refine(noLongNumber, NO_NUMBERS).default(""),
});

export async function taxView(uid: string) {
  const [log, billed] = await Promise.all([
    q("select id, day, kind, amount::float8 as amount, note, 'manual' as source, null as original from tax_log where user_id=$1 order by created_at desc", [uid]),
    // Lo facturado se lee en el momento: importar de nuevo lo actualiza sin duplicar.
    q(`select t.id, t.posted_on as day, 'billed' as kind, coalesce(e.amount, ${TX_AUD})::float8 as amount, t.description as note, 'import' as source,
              case when e.amount is null then null else (${TX_AUD})::float8 end as original
         from transactions t join accounts a on a.id=t.account_id
         left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
         left join tax_edits e on e.user_id=t.user_id and e.account_id=t.account_id and e.external_id=t.external_id
        where t.user_id=$1 and a.connection=$2 and t.kind='income' and t.category ~* $3`, [uid, REGISTER_CONN, BILLED]),
  ]);
  const entries = ([...log, ...billed] as TaxEntry[]).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return { rate: TAX_RATE, years: taxYears(entries, new Date().toISOString().slice(0, 10)), entries };
}

export async function addTax(uid: string, actor: string, e: z.infer<typeof taxInput>) {
  // Lo mismo cargado dos veces casi siempre es un error. Dos montos iguales del mismo día se distinguen por la nota.
  const r = await q(`insert into tax_log (user_id,day,kind,amount,note) select $1,$2,'set_aside',$3,$4
      where not exists (select 1 from tax_log where user_id=$1 and day=$2 and kind='set_aside' and amount=$3 and note=$4) returning id`, [uid, e.day, e.amount, e.note]);
  if (!r.length) throw new AccountError("Ya está cargado. Si es otro del mismo día y monto, agregale una nota para distinguirlo.", 409);
  await logEvent(uid, actor, `Separado para impuestos: AUD ${e.amount}`, e.day);
}

export const billedInput = z.object({
  id: z.uuid("No existe esa factura."),
  amount: z.number("El monto tiene que ser un número.").min(0, "El monto no puede ser negativo.").max(1e9).nullable(), // null: vuelve al importe importado
});

// Corrige cuánto cuenta un movimiento de facturación. El movimiento importado no cambia, así que Caja y Gastos siguen igual.
export async function correctBilled(uid: string, actor: string, c: z.infer<typeof billedInput>) {
  const t = (await q(`select t.account_id, t.external_id, t.posted_on from transactions t join accounts a on a.id=t.account_id
                       where t.user_id=$1 and t.id=$2 and a.connection=$3 and t.kind='income' and t.category ~* $4`, [uid, c.id, REGISTER_CONN, BILLED]))[0];
  if (!t) throw new AccountError("No existe esa factura.", 404);
  if (c.amount === null) await q("delete from tax_edits where user_id=$1 and account_id=$2 and external_id=$3", [uid, t.account_id, t.external_id]);
  else await q("insert into tax_edits (user_id,account_id,external_id,amount) values ($1,$2,$3,$4) on conflict (user_id,account_id,external_id) do update set amount=excluded.amount", [uid, t.account_id, t.external_id, c.amount]);
  await logEvent(uid, actor, c.amount === null ? "Facturado: volvió al importe de Money Lover" : `Facturado corregido: AUD ${c.amount}`, t.posted_on);
}

export async function deleteTax(uid: string, id: unknown) {
  const r = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? await q("delete from tax_log where user_id=$1 and id=$2 returning kind, amount::float8 as amount, day", [uid, id]) : [];
  if (!r.length) throw new AccountError("No existe ese registro.", 404);
  await logEvent(uid, "Vos", `Borraste un registro de impuestos: AUD ${r[0].amount}`, r[0].day);
}
