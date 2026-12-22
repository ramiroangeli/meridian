// Pruebas del plan: destino de cada cuenta, reparto real y ahorro. Montos inventados.
import { roleOf, computePlan, savingRows, savingExtra } from "../lib/plan-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const acc = (name, cls, aud, purpose = "", role = null, positions = []) => ({ name, cls, aud, purpose, role, positions });

check("deduce impuestos, gasto e invertible", roleOf(acc("X", "Efectivo", 1, "Reserva fiscal")) === "tax" && roleOf(acc("X", "Efectivo", 1, "Gasto diario y cobros")) === "daily" && roleOf(acc("X", "Bitcoin", 1)) === "invest" && roleOf(acc("X", "Efectivo", 1, "Pendiente de invertir")) === "invest");
check("el efectivo ambiguo queda sin asignar", roleOf(acc("X", "Efectivo", 1, "Ahorro")) === "none" && roleOf(acc("X", "Efectivo", 1, "Viajes y transferencias")) === "none");
check("manda lo que eligió el usuario", roleOf(acc("X", "Efectivo", 1, "Reserva fiscal", "goal")) === "goal");

check("un bien que no es dinero no se invierte ni se reserva", roleOf(acc("Auto", "Vehículos", 1)) === "asset" && roleOf(acc("Auto", "Vehículos", 1, "", "invest")) === "asset");

const list = [acc("Fondo", "Efectivo", 1300, "", "emergency"), acc("Diario", "Efectivo", 200, "Gasto"), acc("Listo", "Efectivo", 50, "", "invest"), acc("BTC", "Bitcoin", 450), acc("Auto", "Vehículos", 1000),
  acc("ETF", "ETF renta variable", 2000, "", null, [{ name: "a", amount: 100 }, { name: "b", amount: 300 }]), acc("Sueltas", "Acciones", 500), acc("Vacía", "Efectivo", 0)];
const p = computePlan(list), sum = (l) => l.reduce((t, x) => t + x.aud, 0);
check("destinos y segmentos suman el total", near(Object.values(p.by).reduce((a, b) => a + b, 0), 5500) && near(sum(p.segments), 5500) && near(p.segments.reduce((t, x) => t + x.share, 0), 1));
check("efectivo, invertido y bienes quedan separados", near(p.cash, 1550) && near(p.invested, 2950) && near(p.by.asset, 1000) && near(p.ready, 50));
check("segmentos de mayor a menor, sin los vacíos", p.segments[0].name === "ETF" && p.segments.map((x) => x.name).join() === "ETF,Reserva de emergencia,Otros bienes,Acciones,Bitcoin,Gasto diario,Efectivo para invertir", p.segments.map((x) => x.name).join());
check("las posiciones reparten el saldo de la cuenta", p.holdings.length === 3 && p.holdings[0].name === "b" && near(p.holdings[0].aud, 1500) && near(p.holdings[0].share, 0.6) && near(sum(p.holdings), 2500));
const empty = computePlan([]);
check("sin cuentas no divide por cero", empty.total === 0 && empty.crypto.share === 0 && empty.segments.length === 0 && empty.holdings.length === 0);

const s = savingRows([{ month: "2026-01", income: 500, out: 300 }, { month: "2026-02", income: 0, out: 50 }, { month: "2026-03", income: 500, out: 600 }], [{ month: "2026-01", amount: 150 }]);
check("ahorro: lo cargado a mano gana y un mes sin ingresos no cuenta", s.length === 2 && s[0].month === "2026-03" && s[0].amount === -100 && s[1].amount === 150 && s[1].source === "a mano");
const g = { amount: 300, from: "2026-01", to: "2026-02" };
check("ahorro extra: suma solo el período", savingExtra(g, s).saved === 150 && savingExtra({ ...g, to: "2026-03" }, s).saved === 50);
check("ahorro extra: sin datos o sin meta", savingExtra({ ...g, from: "2027-02", to: "2027-07" }, s).saved === null && savingExtra(null, s) === null);
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
