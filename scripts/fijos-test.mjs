// Pruebas de gastos fijos y del registro de impuestos. Datos inventados.
import { detectFixed, dates, step, upcoming, perMonth } from "../lib/fixed-calc.ts";
import { fiscalYear, taxYears } from "../lib/tax-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const row = (d, t, v, c = "Varios") => ({ d, t, v, c });
const monthly = (t, v, from, n, c) => Array.from({ length: n }, (_, i) => row(step(from, "month", i), typeof t === "function" ? t(i) : t, typeof v === "function" ? v(i) : v, c));
const weekly = (from, n, f) => Array.from({ length: n }, (_, i) => row(step(from, "week", i), f(i)[0], f(i)[1], "Alquiler"));
const one = (rows, end, today) => detectFixed(rows, end, today)[0];

check("un mes conserva el día o usa el último", step("2026-01-31", "month", 1) === "2026-02-28" && step("2026-01-31", "month", 2) === "2026-03-31" && step("2026-12-15", "month", 1) === "2027-01-15" && step("2028-02-29", "year", 1) === "2029-02-28");
const sub = one(monthly("Música", 12, "2026-06-16", 6), "2026-11-20", "2026-11-25");
check("suscripción mensual, con su próxima fecha", sub?.every === "month" && sub.amount === 12 && sub.status === "active" && sub.next === "2026-12-16" && sub.before === null, JSON.stringify(sub));
const rent = one(weekly("2026-09-04", 8, (i) => ["Casa w" + (i + 1), i < 7 ? 100 : 115]), "2026-10-25", "2026-10-26");
check("alquiler semanal numerado, avisa que subió", rent?.name === "Casa" && rent.every === "week" && rent.amount === 115 && rent.before === 100 && rent.next === "2026-10-30", JSON.stringify(rent));
const paid = one(monthly((i) => `Deuda cuota ${i + 9}/12`, (i) => (i === 3 ? 30 : 60), "2026-09-12", 4), "2026-12-16", "2026-12-24");
check("la última cuota lo da por terminado", paid?.status === "done" && paid.next === null && paid.amount === 60 && paid.name === "Deuda", JSON.stringify(paid));
const part = one(monthly((i) => `Deuda cuota ${i + 7}/12`, 60, "2026-09-12", 4), "2026-12-16", "2026-12-24");
check("con cuotas pendientes, no sigue después de la última", part?.left === 2 && dates(part, "2026-12-24", "2027-12-24").join() === "2027-01-12,2027-02-12", JSON.stringify(part));
const gone = monthly("Teléfono", 40, "2026-06-01", 5);
check("dejó de aparecer, según lo cargado", one(gone, "2026-12-16", "2026-12-24").status === "gone" && one(gone, "2026-10-05", "2026-12-24").status === "active");
const skip = [...monthly("Nube", 5, "2026-03-10", 3), ...monthly("Nube", 5, "2026-07-10", 3)];
check("un mes salteado no lo rompe", one(skip, "2026-09-20", "2026-09-21")?.every === "month");
const notes = monthly((i) => (i % 2 ? "" : "Plan " + "abcdef"[i]), 20.5, "2026-05-03", 6, "Seguro");
check("sin nota estable, por categoría y monto", one(notes, "2026-10-10", "2026-10-11")?.name === "Seguro");
const shop = [3, 9, 11, 20, 26, 27].map((d, i) => row(`2026-09-${String(d).padStart(2, "0")}`, "Súper", [40, 12, 75, 22, 60, 18][i]));
check("compras irregulares no son fijas", detectFixed([...shop, row("2026-09-05", "Café", 5), row("2026-09-17", "Café", 5), row("2026-09-19", "Café", 5)], "2026-09-30", "2026-10-01").length === 0);
const hand = { key: "m:1", name: "Alquiler", category: "", every: "fortnight", amount: 200, last: null, next: "2027-02-01", left: null, before: null, status: "active", manual: true };
check("a mano empieza en su fecha", dates(hand, "2026-12-24", "2027-03-02").join() === "2027-02-01,2027-02-15,2027-03-01" && dates(hand, "2027-02-10", "2027-03-01").join() === "2027-02-15");
const up = upcoming([sub, hand], "2027-01-10", 30);
check("próximos pagos en orden", up.map((x) => x.d + x.name).join() === "2027-01-16Música,2027-02-01Alquiler", JSON.stringify(up));
check("equivalente mensual", near(perMonth("month"), 1) && near(perMonth("week"), 365.25 / 84) && near(perMonth("year"), 1 / 12));

check("año fiscal de julio a junio", fiscalYear("2026-06-30") === 2025 && fiscalYear("2026-07-01") === 2026 && fiscalYear("2027-01-05") === 2026);
const y = taxYears([{ id: "1", day: "2026-08-01", kind: "billed", amount: 1000, note: "" }, { id: "2", day: "2026-08-02", kind: "set_aside", amount: 100, note: "" }, { id: "3", day: "2026-05-02", kind: "billed", amount: 200, note: "" }], "2026-12-24");
check("15% por año y separado aparte", y.length === 2 && y[0].year === 2026 && near(y[0].due, 150) && y[0].set === 100 && near(y[1].due, 30));
check("sin registros muestra el año en curso en cero", taxYears([], "2026-12-24")[0].billed === 0);
console.log(fails ? `\n${fails} fallas` : "\nTodo bien"); process.exit(fails ? 1 : 0);
