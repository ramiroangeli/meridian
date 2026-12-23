// Pruebas de la pantalla Gastos: períodos, categorías y gráfico. Montos inventados.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL("../public/gastos.js", import.meta.url), "utf8"), ctx);
const { range, within, byCategory, covered, buckets, sent, total } = ctx.window.Gastos.calc;
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const r = (k, today = "2026-03-10") => { const o = range(k, today, "2025-06-05"); return o.from + " " + o.to; };

check("este mes, este año y todo llegan hasta hoy", r("month") === "2026-03-01 2026-03-10" && r("year") === "2026-01-01 2026-03-10" && r("all") === "2025-06-05 2026-03-10");
check("mes pasado, también en enero", r("last") === "2026-02-01 2026-02-28" && r("last", "2026-01-31") === "2025-12-01 2025-12-31");
check("últimos 12 meses no repite el día", r("12m") === "2025-03-11 2026-03-10" && r("12m", "2028-02-29") === "2027-03-01 2028-02-29");
check("un año o un mes puntual", r("2025") === "2025-01-01 2025-12-31" && r("2024-02") === "2024-02-01 2024-02-29" && r("2026") === "2026-01-01 2026-03-10");

const m = (d, c, v, w = 0) => ({ d, c, t: "", v, cur: "AUD", nat: v, w });
const M = [m("2026-01-05", "Gym", 30), m("2026-01-20", "Gimnasio", 20), m("2026-02-01", "gym ", 10), m("2026-02-28", "Viajes", 100, 1), m("2026-03-01", "Devoluciones", -15), m("2025-12-31", "Ropa", 40)];
const Y = within(M, { from: "2026-01-01", to: "2026-03-01" }, -1), C = byCategory(Y);
check("el período incluye los dos extremos", Y.length === 5 && within(M, { from: "2025-12-31", to: "2025-12-31" }, -1).length === 1);
check("ordena y une la misma categoría con otro nombre", C.map((c) => c.k).join() === "viajes,gym,devoluciones" && C[1].v === 60 && C[1].moves.length === 3);
check("las categorías suman el total, con devoluciones", total(Y) === 145 && C.reduce((t, c) => t + c.v, 0) === 145);
check("filtra por cartera", total(within(M, { from: "2026-01-01", to: "2026-03-01" }, 1)) === 100);

const W = [{ n: "a", from: "2025-12-31", to: "2026-03-01" }, { n: "b", from: "2026-02-28", to: "2026-02-28" }];
const cov = (from, to, w) => { const c = covered(W, { from, to }, w); return c && c.from + " " + c.to; };
check("reconoce la parte con datos", cov("2025-01-01", "2026-12-31", -1) === "2025-12-31 2026-03-01" && cov("2026-01-01", "2026-12-31", 1) === "2026-02-28 2026-02-28" && cov("2024-01-01", "2024-12-31", -1) === null);
const b = buckets(M, { from: "2025-12-31", to: "2026-03-10" }), d = buckets(M, { from: "2026-02-01", to: "2026-02-28" });
check("por mes cruza el año y no pierde nada", !b.daily && b.list.map((x) => x.k + ":" + x.v).join() === "2025-12:40,2026-01:50,2026-02:110,2026-03:-15");
check("por día en períodos cortos", d.daily && d.list.length === 28 && d.list[27].v === 100);
const S = sent([{ ...m("2026-02-01", "Traspaso propio", 100), to: "Argentina" }, { ...m("2026-02-09", "Traspaso propio", 50), to: "Argentina" }, m("2026-02-09", "Compra de vehículo", 900)]);
check("junta los envíos a otro país y deja afuera lo demás", S.length === 1 && S[0].to === "Argentina" && S[0].v === 150 && S[0].moves.length === 2);
process.exit(fails ? 1 : 0);
