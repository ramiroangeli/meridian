import { z } from "zod";
import { randomUUID } from "node:crypto";
import { q, logEvent } from "./db";
import { AccountError, noLongNumber, NO_NUMBERS } from "./accounts";
import { TX_AUD } from "./plan";
import { EVERY, dates, detectFixed, perMonth, step, upcoming, type Fixed, type SpendRow } from "./fixed-calc";

export const fixedInput = z.object({
  name: z.string().trim().min(1, "Falta el nombre.").max(60, "El nombre puede tener hasta 60 caracteres.").refine(noLongNumber, NO_NUMBERS),
  amount: z.number("El monto tiene que ser un número.").gt(0, "El monto tiene que ser mayor que cero.").max(1e9),
  every: z.enum(EVERY, "Elegí cada cuánto se paga."),
  next: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "La fecha no es válida."),
});

export async function fixedView(uid: string) {
  const [rows, saved, end] = await Promise.all([
    q(`select t.posted_on as d, t.description as t, t.category as c, (-(${TX_AUD}))::float8 as v
         from transactions t left join fx_rates f on f.user_id=t.user_id and f.currency=t.currency
        where t.user_id=$1 and t.kind='expense' and t.amount < 0 and t.posted_on >= to_char(now() - interval '13 months','YYYY-MM-DD')`, [uid]),
    q("select key, name, amount::float8 as amount, every, next_on, hidden from fixed_expenses where user_id=$1 order by created_at", [uid]),
    q("select max(posted_on) as d from transactions where user_id=$1", [uid]),
  ]);
  const today = new Date().toISOString().slice(0, 10), hidden = new Set(saved.filter((s) => s.hidden).map((s) => s.key));
  const found = detectFixed(rows as SpendRow[], end[0].d ?? today, today);
  const manual = saved.filter((s) => !s.hidden).map((s): Fixed => {
    const f: Fixed = { key: s.key, name: s.name, category: "", every: s.every, amount: s.amount, last: null, next: s.next_on, left: null, before: null, status: "active", manual: true };
    return { ...f, next: dates(f, today, step(today, "year", 2))[0] ?? s.next_on };
  });
  const active = [...found.filter((f) => f.status === "active" && !hidden.has(f.key)), ...manual];
  return {
    active, ended: found.filter((f) => f.status !== "active" && !hidden.has(f.key)), hidden: found.filter((f) => hidden.has(f.key)).map((f) => ({ key: f.key, name: f.name })),
    monthly: active.reduce((t, f) => t + f.amount * perMonth(f.every), 0),
    next: upcoming(active, today, 30),
    due: [30, 60, 90].map((days) => ({ days, aud: upcoming(active, today, days).reduce((t, x) => t + x.amount, 0) })),
    dataEnd: (end[0].d ?? null) as string | null,
  };
}

export async function addFixed(uid: string, f: z.infer<typeof fixedInput>) {
  if (step(f.next, "month", 0) !== f.next) throw new AccountError("La fecha no es válida.");
  await q("insert into fixed_expenses (user_id,key,name,amount,every,next_on) values ($1,$2,$3,$4,$5,$6)", [uid, "m:" + randomUUID(), f.name, f.amount, f.every, f.next]);
  await logEvent(uid, "Vos", `Agregaste el gasto fijo ${f.name}`);
}

// Uno cargado a mano se borra; uno detectado se marca como "no es fijo" y se puede volver a mostrar.
export async function hideFixed(uid: string, key: unknown, hide: boolean) {
  if (typeof key !== "string" || !key || key.length > 300) throw new AccountError("No existe ese gasto fijo.", 404);
  if (key.startsWith("m:") || !hide) await q("delete from fixed_expenses where user_id=$1 and key=$2", [uid, key]);
  else await q("insert into fixed_expenses (user_id,key,hidden) values ($1,$2,true) on conflict (user_id,key) do nothing", [uid, key]);
}
