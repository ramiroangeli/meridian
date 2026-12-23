// Pruebas de la valuación de ETF y acciones con precios de cierre. Montos inventados.
import { refDay, growth, revalue } from "../lib/value.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const c = (...l) => l.map(([d, p]) => ({ d, p }));
check("a la tarde vale el cierre de ese día; a la mañana, el anterior", refDay(new Date("2026-03-10T16:30:00Z")) === "2026-03-10" && refDay(new Date("2026-03-10T07:00:00Z")) === "2026-03-09");
const A = c(["2026-03-11", 110], ["2026-03-10", 100], ["2026-03-09", 90]);
check("mide desde el día de la carga", near(growth(A, "2026-03-10").ratio, 1.1) && growth(A, "2026-03-10").at === "2026-03-11");
check("en fin de semana usa el último cierre anterior", near(growth(c(["2026-03-06", 50], ["2026-03-09", 55]), "2026-03-08").ratio, 1.1));
check("sin un cierre posterior no cambia nada", growth(A, "2026-03-11") === null);
check("sin un cierre cercano a la carga no calcula", growth(A, "2026-03-01") === null && growth(A, "2026-03-25") === null && growth([], "2026-03-10") === null);
check("una división de acciones no se toma como caída", growth(c(["2026-03-10", 100], ["2026-03-11", 25]), "2026-03-10") === null);
const pos = [{ name: "Uno", amount: 30, symbol: "A" }, { name: "Dos", amount: 10, symbol: "B" }], B = c(["2026-03-10", 10], ["2026-03-11", 9], ["2026-03-12", 8]);
const r = revalue(400, pos, { A, B }, "2026-03-10");
check("reparte el saldo y suma cada posición a su precio", near(r.value, 300 * 1.1 + 100 * 0.8) && near(r.positions[0].amount, 330) && r.positions[1].symbol === "B", JSON.stringify(r));
check("informa el cierre más viejo", r.at === "2026-03-11");
check("si falta el precio de una posición, no valúa la cuenta", revalue(400, pos, { A }, "2026-03-10") === null && revalue(400, [...pos, { name: "Tres", amount: 1 }], { A, B }, "2026-03-10") === null && revalue(400, [], {}, "2026-03-10") === null);
process.exit(fails ? 1 : 0);
