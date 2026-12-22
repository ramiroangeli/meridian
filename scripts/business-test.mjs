// Pruebas del cálculo de un negocio. Montos inventados.
import { businessCalc } from "../lib/business-calc.ts";
let fails = 0;
const check = (n, c) => { console.log((c ? "ok   " : "FALLA") + " " + n); if (!c) fails++; };
const r = (as_of, invested, income, ...e) => ({ as_of, invested, income, expenses: e.map((amount, i) => ({ name: "g" + i, amount })) });
const a = businessCalc([r("2026-01-31", 1000, 200, 50), r("2026-02-28", 1000, 500, 20, 80)]);
check("usa el último reporte", a.income === 500 && a.expense === 100 && a.net === 400 && a.expenses[0].amount === 80);
check("recuperado y faltante", a.recovered === 0.4 && a.missing === 600);
check("variación contra el reporte anterior", a.change.since === "2026-01-31" && a.change.income === 300 && a.change.expense === 50 && a.change.net === 250);
check("historial en orden", a.history.map((h) => h.net).join() === "150,400");
const b = businessCalc([r("2026-01-31", 0, 10, 30)]);
check("sin inversión no divide por cero y admite pérdida", b.recovered === null && b.net === -20 && b.change === null);
check("sin reportes no hay cálculo", businessCalc([]) === null);
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
