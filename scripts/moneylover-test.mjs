// Pruebas del lector de Money Lover. Movimientos inventados.
import { destination, parseMoneyLover, ParseError } from "../lib/moneylover-parse.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const u16 = (s) => new Uint8Array(Buffer.from("\ufeff" + s, "utf16le")), u8 = (s) => new Uint8Array(Buffer.from(s));
const throws = (s) => { try { parseMoneyLover(u8(s)); return false; } catch (e) { return e instanceof ParseError; } };
const H = "Id\tFecha\tCategoria\tCantidad\tMoneda\tNota\tCuenta";
const rows = ["9\t01/02/2026\tSalario\t1,234.50\tAUD\tPago\tViaje", "8\t02/02/2026\tAlquiler\t-200\tAUD\t\tViaje", "7\t02/02/2026\tAlquiler\t-200\tAUD\t\tViaje",
  "6\t03/02/2026\tOtros gastos\t-500\tAUD\tTransferencia a otra cuenta\tViaje", "5\t04/02/2026\tTransporte\t-3000\tAUD\tAuto\tViaje", "4\t05/02/2026\tOtros ingresos\t2500\tAUD\tVenta auto\tViaje",
  "3\t06/02/2026\tOtros ingresos\t50\tAUD\tTax free compra\tViaje", "2\t07/02/2026\tTransporte\t-300\tAUD\tRegistro 1234 5678 9012\tViaje", "1\t08/02/2026\tCafé\t-4\tEUR\t\tOtra"];
const a = parseMoneyLover(u16([H, ...rows].join("\r\n"))), w = a.wallets.Viaje;
check("lee UTF-16 con tabulaciones y separa carteras", a.total === 9 && w.length === 8 && a.wallets.Otra[0].currency === "EUR");
check("fecha y miles", w[0].posted_on === "2026-02-01" && w[0].amount === 1234.5 && w[0].kind === "income");
check("dos gastos iguales el mismo día son dos", w[1].external_id !== w[2].external_id && w[1].essential);
check("traspaso, compra y venta de vehículo no son gasto ni ingreso", w[3].kind === "transfer" && w[4].kind === "transfer" && w[5].kind === "transfer");
check("una devolución descuenta gasto", w[6].kind === "expense" && w[6].amount === 50);
check("oculta números largos en la nota", !/1234/.test(w[7].description) && w[7].kind === "expense", w[7].description);
const b = parseMoneyLover(u16([H, ...rows.map((r, i) => r.replace(/^\d+/, String(100 + i)))].join("\n"))).wallets.Viaje;
check("la identidad no depende del Id", b.every((m, i) => m.external_id === w[i].external_id));
const c = parseMoneyLover(u8('Date,Category,Amount,Currency,Note,Wallet\n01/02/2026,Comida,-10,AUD,"pan, ""queso""\ny vino",X\n')).wallets.X[0];
check("CSV con comas, comillas y saltos de línea", c.description === 'pan, "queso"\ny vino' && c.amount === -10);
const pesos = u8("Date,Category,Amount,Currency,Note,Wallet\n01/02/2026,Transporte,-20000,ARS,Taxi,P\n02/02/2026,Otros ingresos,5000,ARS,Venta libro,P\n03/02/2026,Transporte,-9000000,ARS,Auto,P\n04/02/2026,Otros ingresos,300000,ARS,Transferencia desde AU,P\n");
const p = parseMoneyLover(pesos, { ARS: 0.001 }).wallets.P.map((m) => m.kind).join();
check("en pesos, un taxi es gasto y solo un monto grande es un vehículo", p === "expense,income,transfer,transfer", p);
check("reconoce el destino de un traspaso", destination("Transferencia para usar en ARG (2)") === "Argentina" && destination("Transferencia Argentina") === "Argentina" && destination("Transferencia a cargo") === null && destination("Transferencia a NAB") === null);
check("rechaza columnas, fecha y monto inválidos", throws("a,b\n1,2") && throws("Date,Category,Amount,Currency,Wallet\n2026-02-01,x,1,AUD,X") && throws("Date;Category;Amount;Currency;Wallet\n01/02/2026;x;1,5;AUD;X"));
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
