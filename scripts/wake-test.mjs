// Pruebas del aviso a Claude: adónde se manda la clave y qué estado ve la persona.
import { fireError, waitState, wakeTarget } from "../lib/wake-calc.ts";
let fails = 0;
const check = (n, c) => { console.log((c ? "ok   " : "FALLA") + " " + n); if (!c) fails++; };
const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_01Abc/fire", T = "clave-de-prueba";
const cfg = (u, t, local = false) => wakeTarget(u, t, local).cfg;
check("sin variables queda apagado", cfg(undefined, undefined) === "off" && cfg("", " ") === "off");
check("con las dos variables, encendido, aunque se peguen con espacios", cfg(` ${URL_OK}\n`, ` ${T} `) === "on" && wakeTarget(` ${URL_OK}\n`, ` ${T} `, false).token === T);
check("falta una de las dos", cfg(URL_OK, "") === "bad" && cfg("", T) === "bad");
check("la clave solo viaja a Anthropic", ["https://ejemplo.com/v1/claude_code/routines/trig_01Abc/fire", "http://api.anthropic.com/v1/claude_code/routines/trig_01Abc/fire", "https://api.anthropic.com.ejemplo.com/v1/claude_code/routines/trig_01Abc/fire", "https://api.anthropic.com/v1/messages", "http://127.0.0.1:9/fire"].every((u) => cfg(u, T) === "bad"));
check("la dirección local sirve solo para pruebas", cfg("http://127.0.0.1:9/fire", T, true) === "on");

const now = Date.parse("2026-01-01T12:00:00Z"), min = (n) => new Date(now - n * 60000), o = { cfg: "on", paused: false, now };
check("recién enviado, en espera", waitState(min(0.5), undefined, o) === "queued");
check("sin aviso después de un rato", waitState(min(5), undefined, o) === "idle" && waitState(min(5), { status: "done", finished_at: min(8) }, o) === "idle");
check("aviso activo", waitState(min(1), { status: "sent", finished_at: null }, o) === "sent" && waitState(min(1), { status: "working", finished_at: null }, o) === "working");
check("falló después de que escribió", waitState(min(5), { status: "failed", finished_at: min(3) }, o) === "failed");
check("un fallo anterior no marca un mensaje nuevo", waitState(min(1), { status: "failed", finished_at: min(3) }, o) === "queued");
check("en pausa y sin configurar", waitState(min(1), undefined, { ...o, paused: true }) === "paused" && waitState(min(1), undefined, { ...o, cfg: "off" }) === "off");
check("cada rechazo se explica", new Set([400, 401, 403, 404, 429, 503].map(fireError)).size === 6);
process.exit(fails ? 1 : 0);
