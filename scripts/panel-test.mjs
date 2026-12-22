// Pruebas del panel de inicio: capital propio, historia, cambios, efecto del mercado y pendientes. Montos inventados.
import { ownCapital, ownHistory, changes, cryptoEffect, pace, todos } from "../lib/panel-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const acc = (id, cur, cls, aud, role = "invest") => ({ id, name: id, cur, cls, role, aud });
const accs = [acc("btc", "BTC", "Bitcoin", 240), acc("banco", "AUD", "Efectivo", 700, "none"), acc("imp", "AUD", "Efectivo", 50, "tax"), acc("pesos", "ARS", "Efectivo", 10, "daily")];
const recs = [
  { id: "btc", d: "2026-01-01", nat: 1, aud: 100 }, { id: "btc", d: "2026-01-02", nat: 1, aud: 110 }, { id: "btc", d: "2026-01-20", nat: 1, aud: 90 },
  { id: "btc", d: "2026-01-21", nat: 2, aud: 200 }, { id: "btc", d: "2026-01-22", nat: 2, aud: 240 },
  { id: "banco", d: "2026-01-21", nat: 600, aud: 600 }, { id: "banco", d: "2026-01-22", nat: 700, aud: 700 }, { id: "imp", d: "2026-01-22", nat: 50, aud: 50 }];

check("capital propio sin impuestos ni pesos", near(ownCapital(accs), 940));
const h = ownHistory(accs, recs);
check("la historia empieza cuando están cargadas las cuentas", h.length === 2 && h[0].d === "2026-01-21" && near(h[0].v, 800) && near(h[1].v, 940) && h[0].added === 0, JSON.stringify(h));
const e = cryptoEffect(accs, recs);
check("el efecto del mercado no cuenta compras", near(e.find((x) => x.d === "2026-01-21").v, 10) && near(e.find((x) => x.d === "2026-01-22").v, 40) && near(e.find((x) => x.d === "2026-01-22").p, 0.2));
check("no compara a través de un hueco de datos", !e.some((x) => x.d === "2026-01-20"));
const c = changes(accs, recs, "2026-01-22", 1);
check("separa precio de movimientos", near(c.price, 40) && near(c.moves, 100) && c.rows.length === 2 && near(c.covered, 940 / 1000), JSON.stringify(c.rows));
check("sin dato cercano a la fecha no compara", changes(accs, recs, "2026-01-22", 10).rows.length === 0);
check("ritmo hacia la meta", near(pace(400, 1000, "2026-03-04", "2026-01-02").perMonth, 600 / (61 / 30.44)) && pace(1000, 900, "2026-03-04", "2026-01-02").perMonth === 0 && pace(1, null, null, "2026-01-02") === null);
check("una meta vencida no inventa un ritmo", pace(400, 1000, "2025-12-01", "2026-01-02").perMonth === null);
const base = { props: [], draft: false, confirmed: true, unassigned: [], total: 1000, cryptoOver: 0, emergencyMissing: 0, stale: [], movements: true, krakenError: null };
check("sin pendientes la lista queda vacía", todos(base).length === 0);
const t = todos({ ...base, draft: true, cryptoOver: 20, props: [{ level: "urg", title: "Urgente", next: "x" }], unassigned: [{ name: "A", aud: 5 }], movements: false });
check("ordena por urgencia y omite montos mínimos", t[0].k === "prop" && t.map((x) => x.k).join() === "prop,plan,crypto,moves", t.map((x) => x.k).join());
process.exit(fails ? 1 : 0);
