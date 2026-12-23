// Pruebas del aviso a Claude: adónde se manda la clave y qué estado ve la persona.
import { fireError, waitState, wakeTarget } from "../lib/wake-calc.ts";
let fails = 0;
const check = (n, c) => { console.log((c ? "ok   " : "FALLA") + " " + n); if (!c) fails++; };
const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_01Abc/fire", T = "sk-ant-oat01-clave_de-prueba";
const at = (u, t, local = false) => wakeTarget(u, t, local);
const good = (u, t) => { const r = at(u, t); return r.cfg === "on" && r.url === URL_OK && r.token === T; };
check("sin variables queda apagado", at(undefined, undefined).cfg === "off" && at("", " ").cfg === "off");
check("con las dos variables, encendido", good(URL_OK, T));
check("acepta espacios, comillas, Bearer y saltos de línea", good(` "${URL_OK}"\n`, `"${T}"`) && good(URL_OK, `Bearer ${T}`) && good(URL_OK, `Authorization: Bearer ${T}\n`) && good(URL_OK, T.slice(0, 20) + "\n" + T.slice(20)));
check("acepta el código solo, el enlace de la tarea y la dirección sin /fire", good("trig_01Abc", T) && good("https://claude.ai/code/routines/trig_01Abc", T) && good(URL_OK.replace("/fire", ""), T));
check("acepta el ejemplo completo y los valores cruzados", good(`curl -X POST ${URL_OK} \\\n -H "Authorization: Bearer sk-ant-oat01-xxxxx"`, T) && good(T, URL_OK));
check("la clave solo viaja a Anthropic", ["https://ejemplo.com/trig_01Abc/fire", "http://api.anthropic.com.ejemplo.com/trig_01Abc", "http://127.0.0.1:9/trig_01Abc"].every((u) => at(u, T).url === URL_OK) && at("http://127.0.0.1:9/fire", T).cfg === "bad");
const why = (u, t) => at(u, t).problems.join(" ");
check("dice qué variable falla", /^Falta CLAUDE_ROUTINE_TOKEN/.test(why(URL_OK, "")) && /^Falta CLAUDE_ROUTINE_URL/.test(why("", T)) && /^CLAUDE_ROUTINE_URL no/.test(why("https://ejemplo.com", T)) && /^CLAUDE_ROUTINE_TOKEN no/.test(why(URL_OK, "otra-cosa")));
check("nunca muestra el valor cargado", !/secreto|otra-cosa/.test(why("https://secreto", "otra-cosa")) && at("https://secreto", "otra-cosa").problems.length === 2);
check("la dirección local sirve solo para pruebas", at("http://127.0.0.1:9/fire", T, true).cfg === "on");

const now = Date.parse("2026-01-01T12:00:00Z"), min = (n) => new Date(now - n * 60000), o = { cfg: "on", paused: false, now };
check("recién enviado, en espera", waitState(min(0.5), undefined, o) === "queued");
check("sin aviso después de un rato", waitState(min(5), undefined, o) === "idle" && waitState(min(5), { status: "done", finished_at: min(8) }, o) === "idle");
check("aviso activo", waitState(min(1), { status: "sent", finished_at: null }, o) === "sent" && waitState(min(1), { status: "working", finished_at: null }, o) === "working");
check("falló después de que escribió", waitState(min(5), { status: "failed", finished_at: min(3) }, o) === "failed");
check("un fallo anterior no marca un mensaje nuevo", waitState(min(1), { status: "failed", finished_at: min(3) }, o) === "queued");
check("en pausa y sin configurar", waitState(min(1), undefined, { ...o, paused: true }) === "paused" && waitState(min(1), undefined, { ...o, cfg: "off" }) === "off");
check("cada rechazo se explica", new Set([400, 401, 403, 404, 429, 503].map(fireError)).size === 6);
process.exit(fails ? 1 : 0);
