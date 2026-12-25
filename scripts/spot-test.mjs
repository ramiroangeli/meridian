// Compras puntuales: precio, volumen y límites. Uso: node --experimental-strip-types scripts/spot-test.mjs
import { checkItems, limitPrice, nextVolume, shouldMove } from "../lib/spot-calc.ts";
let fails = 0;
const check = (n, c, x = "") => { console.log((c ? "ok   " : "FALLA") + " " + n + (x ? "  " + x : "")); if (!c) fails++; };
const m = { ordermin: 0.00005, costmin: 0.5, lotDecimals: 8, pairDecimals: 1 }, zero = { vol: 0, cost: 0, fee: 0 }, now = Date.UTC(2026, 0, 1);
check("compra al mejor precio de compra", limitPrice("buy", 100, 101, 100, 1) === 100);
check("la compra no pasa el tope", limitPrice("buy", 105, 106, 100, 1) === 101);
check("la venta de AUD no baja del tope", limitPrice("fx", 0.6, 0.601, 0.65, 5) === 0.6435);
const v = nextVolume("buy", 1500, zero, 100000, 0.004, m);
check("el monto incluye la comisión", v * 100000 * 1.004 <= 1500 && v * 100000 * 1.004 > 1499.99, String(v));
check("descuenta lo ya comprado", Math.abs(nextVolume("buy", 1500, { vol: 0.01, cost: 1000, fee: 4 }, 100000, 0.004, m) - 496 / 100400) < 1e-8);
check("un resto menor al mínimo cierra la compra", nextVolume("buy", 1500, { vol: 0.0149, cost: 1493, fee: 5.98 }, 100000, 0.004, m) === 0);
check("nunca pide un volumen negativo", nextVolume("buy", 100, { vol: 1, cost: 200, fee: 1 }, 100, 0.004, m) === 0);
check("en el cambio, el volumen son los AUD", nextVolume("fx", 500, { vol: 120, cost: 78, fee: 0.1 }, 0.65, 0.002, { ...m, ordermin: 5 }) === 380);
check("mueve la orden solo si quedó atrás y pasó el tiempo", shouldMove("buy", 100, 101, 60000) && !shouldMove("buy", 100, 101, 1000) && !shouldMove("buy", 100, 99, 60000) && !shouldMove("buy", 101, 101, 60000) && shouldMove("fx", 0.65, 0.64, 60000));
check("límites de la compra", !checkItems([{ asset: "BTC", amount_aud: 5000 }], now) && !!checkItems([{ asset: "BTC", amount_aud: 5001 }], now) && !!checkItems([{ asset: "SOL", amount_aud: 100 }], now) && !!checkItems([{ asset: "BTC", amount_aud: 5 }], now) && !!checkItems([{ asset: "BTC", amount_aud: 100, not_before: "2026-03-01T00:00:00Z" }], now) && !!checkItems([], now));
if (fails) { console.log(fails + " fallas"); process.exit(1); } else console.log("todas pasan");
