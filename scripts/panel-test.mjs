// Pruebas del panel de inicio: total mes a mes, cambios, efecto del mercado y pendientes. Montos inventados.
import { changes, cryptoEffect, monthly, todos } from "../lib/panel-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const acc = (id, cur, cls, aud) => ({ id, name: id, cur, cls, aud });
const accs = [acc("btc", "BTC", "Bitcoin", 240), acc("banco", "AUD", "Efectivo", 700), acc("imp", "AUD", "Efectivo", 50), acc("pesos", "ARS", "Efectivo", 10)];
const recs = [
  { id: "btc", d: "2026-01-01", nat: 1, aud: 100 }, { id: "btc", d: "2026-01-02", nat: 1, aud: 110 }, { id: "btc", d: "2026-01-20", nat: 1, aud: 90 },
  { id: "btc", d: "2026-01-21", nat: 2, aud: 200 }, { id: "btc", d: "2026-01-22", nat: 2, aud: 240 },
  { id: "banco", d: "2026-01-21", nat: 600, aud: 600 }, { id: "banco", d: "2026-01-22", nat: 700, aud: 700 }, { id: "imp", d: "2026-01-22", nat: 50, aud: 50 }];

const two = [acc("btc", "BTC", "Bitcoin", 250), acc("banco", "AUD", "Efectivo", 700)];
const mm = monthly(two, [{ id: "btc", d: "2025-11-30", nat: 1, aud: 90 }, { id: "btc", d: "2025-12-05", nat: 1, aud: 95 }, { id: "btc", d: "2025-12-31", nat: 1, aud: 99 }, { id: "banco", d: "2025-12-10", nat: 600, aud: 600 }, { id: "btc", d: "2026-02-02", nat: 1, aud: 240 }], "2026-02-03");
check("un mes por columna, también al cambiar de año", mm.months.join() === "2025-11,2025-12,2026-01,2026-02");
check("toma el último saldo del mes y el valor de hoy en el mes en curso", mm.rows[0].v.map((v) => v.aud).join() === "90,99,99,250");
check("repite el saldo anterior y lo marca", mm.rows[1].v[0] === null && mm.rows[1].v[2].aud === 600 && !mm.rows[1].v[2].fresh && mm.rows[1].v[1].fresh && !mm.rows[1].v[3].fresh);
check("indica qué parte estaba cargada", near(mm.covered[0], 250 / 950) && mm.covered[1] === 1);
check("se queda con los últimos meses", monthly(two, [{ id: "btc", d: "2024-01-01", nat: 1, aud: 1 }], "2026-02-03").months.length === 12);
const e = cryptoEffect(accs, recs);
check("el efecto del mercado no cuenta compras", near(e.find((x) => x.d === "2026-01-21").v, 10) && near(e.find((x) => x.d === "2026-01-22").v, 40) && near(e.find((x) => x.d === "2026-01-22").p, 0.2));
check("no compara a través de un hueco de datos", !e.some((x) => x.d === "2026-01-20"));
const c = changes(accs, recs, "2026-01-22", 1);
check("separa precio de movimientos", near(c.price, 40) && near(c.moves, 100) && c.rows.length === 2 && near(c.covered, 940 / 1000), JSON.stringify(c.rows));
check("sin dato cercano a la fecha no compara", changes(accs, recs, "2026-01-22", 10).rows.length === 0);
const base = { props: [], stale: [], movements: true, krakenError: null };
check("sin pendientes la lista queda vacía", todos(base).length === 0);
const t = todos({ props: [{ level: "sum", title: "Idea", next: "x" }], stale: ["A", "B", "C", "D"], movements: false, krakenError: "sin respuesta" });
check("ordena por urgencia", t.map((x) => x.k).join() === "kraken,stale,moves,prop" && t[1].d === "A, B, C y otras", t.map((x) => x.k).join());
process.exit(fails ? 1 : 0);
