// Pruebas del plan: destino de cada cuenta, reservas, objetivo contra cartera y ahorro. Montos inventados.
import { roleOf, computePlan, savingRows } from "../lib/plan-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const acc = (name, cls, aud, purpose = "", role = null, positions = []) => ({ name, cls, aud, purpose, role, positions });
const none = { emergency: null, cryptoCap: null, saving: null, mix: [] };

check("deduce impuestos, gasto e invertible", roleOf(acc("X", "Efectivo", 1, "Reserva fiscal")) === "tax" && roleOf(acc("X", "Efectivo", 1, "Gasto diario y cobros")) === "daily" && roleOf(acc("X", "Bitcoin", 1)) === "invest" && roleOf(acc("X", "Efectivo", 1, "Pendiente de invertir")) === "invest");
check("el efectivo ambiguo queda sin asignar", roleOf(acc("X", "Efectivo", 1, "Ahorro")) === "none" && roleOf(acc("X", "Efectivo", 1, "Viajes y transferencias")) === "none");
check("manda lo que eligió el usuario", roleOf(acc("X", "Efectivo", 1, "Reserva fiscal", "goal")) === "goal");

const cfg = { emergency: 1000, cryptoCap: 10, saving: 100, mix: [{ name: "Mundo", pct: 70 }, { name: "Tecnología", pct: 30 }] };
const list = [acc("Fondo", "Efectivo", 1300, "", "emergency"), acc("Diario", "Efectivo", 200, "Gasto"), acc("Listo", "Efectivo", 50, "", "invest"), acc("BTC", "Bitcoin", 450),
  acc("ETF", "ETF renta variable", 2000, "", null, [{ name: "a", grp: "mundo", amount: 100 }, { name: "b", grp: "Tecnología", amount: 80 }, { name: "c", grp: "Otro", amount: 20 }]), acc("Sueltas", "Acciones", 500)];
const p = computePlan(list, cfg);
check("los destinos suman el total", near(Object.values(p.by).reduce((a, b) => a + b, 0), p.total) && near(p.total, 4500));
check("el excedente de la reserva es invertible", near(p.emergency.surplus, 300) && p.emergency.missing === 0 && near(p.ready, 350) && near(p.investable, 3300) && near(p.invested, 2950));
check("las posiciones reparten el saldo de la cuenta", near(p.mix.rows[0].aud, 1000) && near(p.mix.rows[1].aud, 800) && near(p.mix.outside, 200) && near(p.mix.undetailed, 500) && near(p.mix.total, 2000));
check("diferencia contra el objetivo", near(p.mix.rows[0].diff, -400) && near(p.mix.rows[1].diff, 200) && p.mix.next === "Mundo");
check("tope de cripto sobre el total", near(p.crypto.share, 0.1) && near(p.crypto.room, 0));
const short = computePlan([acc("Fondo", "Efectivo", 400, "", "emergency")], cfg);
check("reserva incompleta", near(short.emergency.missing, 600) && short.ready === 0 && short.mix.next === null);
const empty = computePlan([], none);
check("sin cuentas ni objetivos no divide por cero", empty.total === 0 && empty.crypto.share === 0 && empty.crypto.room === null && empty.emergency.missing === 0);

const s = savingRows([{ month: "2026-01", income: 500, out: 300 }, { month: "2026-02", income: 0, out: 50 }, { month: "2026-03", income: 500, out: 600 }], [{ month: "2026-01", amount: 150 }]);
check("ahorro: lo cargado a mano gana y un mes sin ingresos no cuenta", s.length === 2 && s[0].month === "2026-03" && s[0].amount === -100 && s[1].amount === 150 && s[1].source === "a mano");
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
