// Agrupación de cuentas por entidad y logos (public/entidades.js). Datos inventados.
import { readFileSync } from "node:fs";
let fails = 0;
const check = (name, cond, extra = "") => { console.log((cond ? "ok   " : "FALLA") + " " + name + (extra ? "  " + extra : "")); if (!cond) fails++; };
const win = {};
new Function("window", readFileSync(new URL("../public/entidades.js", import.meta.url), "utf8"))(win);
const E = win.Entidades;
const acc = (n, aud, o = {}) => ({ n, aud, age: 10, manual: true, cls: "Efectivo", type: "Banco", ...o });

const accounts = [
  acc("Kraken: ETH", 100, { manual: false, type: "Exchange" }), acc("Brubank", 50), acc("Kraken: BTC", 300, { manual: false, age: 40, type: "Exchange" }),
  acc("Wise: EUR", 120), acc("wise: AUD", 30), acc("Autos (2)", 200, { cls: "Otros bienes", type: "Bien" }),
];
const g = E.group(accounts);
check("una fila por entidad, de mayor a menor", g.map((x) => x.n).join("|") === "Kraken|Autos (2)|Wise|Brubank", g.map((x) => x.n).join("|"));
check("el total es la suma de sus cuentas", g[0].aud === 400 && g[2].aud === 150);
check("la suma de entidades es la suma de cuentas", g.reduce((t, x) => t + x.aud, 0) === accounts.reduce((t, a) => t + a.aud, 0));
check("el desglose va de mayor a menor", g[0].items.map(E.detailOf).join("|") === "BTC|ETH");
check("la antigüedad es la del dato más viejo", g[0].age === 40);
check("distingue automático y estimado", g[0].auto && !g[3].auto && g[1].est && !g[2].est);
check("sin cuentas no falla", E.group([]).length === 0);
check("una cuenta sin detalle", E.detailOf(accounts[1]) === "");

for (const n of ["Kraken", "Trade Republic", "Wise", "CommBank", "NAB", "Santander España", "Brubank", "Mercado Pago", "Revolut", "Interactive Brokers"]) check("logo de " + n, E.hasLogo(n));
check("un nombre parecido no toma un logo ajeno", !E.hasLogo("Nabucco") && !E.hasLogo("Otro banco"));
check("sin logo usa un ícono distinto según el tipo", E.logo("Otro banco", "Banco") !== E.logo("Otro", "Bróker") && E.logo("Autos (2)", "Bien") !== E.logo("Casa", "Bien"));
check("el nombre no se escribe dentro del logo", !E.logo('<img src=x>', '"><b>').includes("<img") && !E.logo("x", '"><b>').includes("<b>"));

console.log(fails ? `\n${fails} fallas` : "\nTodo bien");
process.exit(fails ? 1 : 0);
