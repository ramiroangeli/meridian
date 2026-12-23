// Pruebas del cierre mensual y de los avisos. Montos inventados.
import { missing, monthlyClose, notices, reconcile, repeated, unusual } from "../lib/review-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
let n = 0;
const s = (d, c, v, t = "") => ({ id: "m" + ++n, d, c, t, v });
const hist = ["2026-01", "2026-02", "2026-03", "2026-04"].flatMap((m) => [s(m + "-05", "Comida", 80), s(m + "-20", "Comida", 100), s(m + "-10", "Gym", 40)]);
const odd = (...l) => unusual([...hist, ...l], "2026-05");

check("un mes normal no tiene nada raro", odd(s("2026-05-03", "Comida", 110), s("2026-05-09", "Gimnasio", 45)).length === 0);
check("marca un gasto muy por encima de lo habitual", odd(s("2026-05-03", "Comida", 400)).length === 1 && odd(s("2026-05-03", "Comida", 400))[0].text.includes("90"));
check("un monto chico no se marca aunque sea varias veces lo habitual", odd(s("2026-05-03", "Gym", 190)).length === 0);
check("categoría nueva: solo desde el monto alto", odd(s("2026-05-03", "Viajes", 250)).filter((x) => x.key.startsWith("gasto:")).length === 0 && odd(s("2026-05-03", "Viajes", 350)).length === 1);
check("muchos gastos chicos marcan la categoría una vez", odd(...Array.from({ length: 6 }, (_, i) => s(`2026-05-0${i + 1}`, "Comida", 90))).map((x) => x.key).join() === "categoria:2026-05:comida");
check("con poca historia no opina", unusual([s("2026-04-01", "Comida", 50), s("2026-05-01", "Comida", 900)], "2026-05").length === 0);
check("detecta gastos idénticos el mismo día", repeated([s("2026-05-01", "Ropa", 60, "x"), s("2026-05-01", "Ropa", 60, "x"), s("2026-05-02", "Ropa", 60, "x")], "2026-05")[0].veces === 2);

const acc = (name, snaps, o = {}) => ({ name, cur: "AUD", cash: true, auto: false, good: false, snaps: snaps.map(([at, nat]) => ({ at, nat, aud: nat })), ...o });
const old = acc("Banco", [["2026-04-01T12:00:00Z", 1000]]), auto = acc("K", [["2026-05-20T00:00:00Z", 5]], { auto: true, cash: false }), good = acc("Auto", [["2026-01-01T00:00:00Z", 9]], { good: true, cash: false });
const at = (day, o = {}) => notices({ now: Date.parse(`2026-05-${day}T12:00:00Z`), spends: hist, accounts: [old, good], lastImport: "2026-04-01T12:00:00Z", proposals: [], ...o });
check("antes del día 8 no reclama la actualización", at("07").length === 0);
check("desde el día 8, un solo aviso por saldos y gastos", at("08").length === 1 && at("08")[0].key === "carga:2026-05" && /saldos.*Money Lover/.test(at("08")[0].text));
const done = acc("Otro", [["2026-04-30T22:00:00Z", 1]]);
check("cargado a la mañana del 1 en Australia cuenta para el mes nuevo", missing([done], "2026-05").length === 0);
check("si actualizó algunas cuentas, no reclama las demás", at("20", { accounts: [old, done, good], lastImport: "2026-05-01T12:00:00Z" }).length === 0);
check("avisa si Kraken dejó de actualizarse", at("20", { accounts: [done, auto], lastImport: "2026-05-01T12:00:00Z" }).length === 0 && at("24", { accounts: [done, auto], lastImport: "2026-05-01T12:00:00Z" })[0].key === "kraken:2026-05-20");
check("una propuesta pendiente es algo para decidir", at("02", { proposals: [{ id: "p", title: "Elegir", next: "" }] })[0].kind === "decision");
check("un gasto raro viejo no se avisa", at("02", { spends: [...hist, s("2026-04-01", "Comida", 900)], now: Date.parse("2026-05-30T12:00:00Z"), lastImport: "2026-05-01T12:00:00Z", accounts: [done] }).length === 0);

const flows = [{ d: "2026-04-10", cur: "AUD", nat: -300, aud: -300, kind: "expense", reason: "" }, { d: "2026-04-11", cur: "AUD", nat: 500, aud: 500, kind: "income", reason: "" }, { d: "2026-04-12", cur: "AUD", nat: -100, aud: -100, kind: "transfer", reason: "Traspaso propio" }, { d: "2026-03-30", cur: "AUD", nat: -999, aud: -999, kind: "expense", reason: "" }];
const two = acc("Banco", [["2026-04-01T12:00:00Z", 1000], ["2026-05-01T12:00:00Z", 1150]]);
const rc = reconcile([two, good], flows);
check("compara capturas y descuenta los movimientos del período", rc.variacion === 150 && rc.efectivo_contra_movimientos[0].movimientos_netos === 100 && rc.efectivo_contra_movimientos[0].diferencia === 50, JSON.stringify(rc.efectivo_contra_movimientos));
check("con una sola captura no compara", reconcile([old], flows) === null);
check("si falta un saldo, no inventa la diferencia", reconcile([two, acc("Nueva", [["2026-05-01T12:00:00Z", 10]])], flows).efectivo_contra_movimientos[0].se_puede_comparar === false);
const c = monthlyClose({ month: "2026-04", spends: hist, flows, accounts: [two, old], lastImport: "2026-05-01T12:00:00Z" });
check("el cierre separa ingresos, gastos y traspasos", c.ingresos === 500 && c.gastos === 220 && c.ahorro === 280 && c.aparte_no_es_gasto["Traspaso propio"] === -100 && c.gasto_promedio === 220);
check("el cierre dice qué falta", c.falta.saldos.join() === "Banco" && c.falta.movimientos === false && monthlyClose({ month: "2026-04", spends: hist, flows, accounts: [two], lastImport: null }).falta.movimientos);
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
