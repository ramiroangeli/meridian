// Prueba de punta a punta contra un servidor en marcha: tablero + conector MCP.
// Uso: BASE=http://localhost:3111 MCP_TOKEN=dev-token node scripts/e2e.mjs
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import http from "node:http";
import { createHash, createHmac } from "node:crypto";
const BASE = process.env.BASE || "http://localhost:3000", TOKEN = process.env.MCP_TOKEN || "dev-token";
let fails = 0;
const check = (name, cond, extra = "") => { console.log((cond ? "ok   " : "FALLA") + " " + name + (extra ? "  " + extra : "")); if (!cond) fails++; };
const state = async () => (await fetch(BASE + "/api/state")).json();
const post = (p, b) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

const bad = await fetch(BASE + "/api/k/token-equivocado/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
check("token incorrecto es rechazado", bad.status === 401);

const client = new Client({ name: "e2e", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/api/k/${TOKEN}/mcp`)));
const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); const t = r.content[0].text; return { err: !!r.isError, text: t, data: r.isError ? null : JSON.parse(t) }; };

const tools = (await client.listTools()).tools.map((t) => t.name);
check("lista de herramientas", tools.length === 43 && !tools.includes("get_chat_inbox"), tools.join(", "));
check("no expone aprobar ni pausar", !tools.some((t) => /approve|resolve|pause/.test(t)));

let s0 = await state();
check("tablero lee la base", s0.accounts.length === 11 && s0.agents.length === 14, `${s0.accounts.length} cuentas, ${s0.agents.length} agentes`);
const ov = (await call("get_overview")).data;
const net = s0.accounts.reduce((t, a) => t + a.aud, 0) - s0.liabs.reduce((t, a) => t + a.aud, 0);
check("patrimonio coincide entre conector y tablero", ov.patrimonio_neto === Math.round(net), `${ov.patrimonio_neto}`);

if (s0.paused) await post("/api/pause", { paused: false });
const run = await call("start_agent_run", { agent_code: "C", task: "Prueba de punta a punta" });
check("agente inicia ejecución", !run.err);
check("tablero muestra al agente ejecutándose", (await state()).agents.find((a) => a.c === "C").st === "run");
await call("finish_agent_run", { run_id: run.data.run_id, status: "done", result: "Prueba completada" });
check("tablero muestra al agente completado", (await state()).agents.find((a) => a.c === "C").st === "done");

const ext = "e2e-" + Date.now();
const rows = [{ posted_on: "2026-11-10", amount: -42.5, description: "Supermercado", kind: "expense", essential: true, external_id: ext }];
const i1 = (await call("import_transactions", { account: "Banco AU principal", rows })).data;
const i2 = (await call("import_transactions", { account: "Banco AU principal", rows })).data;
check("importación y descarte de duplicados", i1.nuevos === 1 && i2.nuevos === 0 && i2.duplicados === 1);

const title = "Prueba: propuesta " + Date.now();
const prop = await call("create_proposal", { agent_code: "C", level: "idea", title, evidence: "Generada por la prueba automática.", benefit: "Ninguno", effort: "Ninguno", risk: "Ninguno", next_step: "Rechazar" });
check("agente crea propuesta", !prop.err);
check("propuesta duplicada es rechazada", (await call("create_proposal", { agent_code: "C", level: "idea", title, evidence: "Generada por la prueba automática.", benefit: "x", effort: "x", risk: "x", next_step: "x" })).err);
check("propuesta aparece en el tablero", (await state()).props.some((p) => p.id === prop.data.proposal_id));
check("persona la resuelve desde el tablero", (await post("/api/proposals/" + prop.data.proposal_id, { action: "reject" })).ok);
check("no se resuelve dos veces", (await post("/api/proposals/" + prop.data.proposal_id, { action: "approve" })).status === 409);
check("queda en el historial", (await state()).history.some((h) => h.what.includes(title)));

// ---------- impuestos y gastos fijos ----------
const taxNote = "Prueba " + String(Date.now()).slice(-5), before = await state(), entry = { amount: 1000, day: "2026-11-05", note: taxNote };
const tx1 = await call("record_tax_entry", entry), after = await state(), ty = (s) => s.tax.years.find((y) => y.year === 2026) ?? { billed: 0, due: 0, set: 0 };
check("anota lo separado", !tx1.err && Math.abs(ty(after).set - ty(before).set - 1000) < 1e-6 && ty(after).billed === ty(before).billed, tx1.text.slice(0, 80));
check("el registro no cambia saldos ni ingresos", JSON.stringify(after.flow) === JSON.stringify(before.flow) && after.accounts.reduce((t, a) => t + a.aud, 0) === before.accounts.reduce((t, a) => t + a.aud, 0));
check("no anota dos veces lo mismo", (await call("record_tax_entry", entry)).err && (await post("/api/tax", { action: "add", entry })).status === 409);
check("rechaza fecha futura, monto cero y números de cuenta", (await post("/api/tax", { action: "add", entry: { ...entry, day: "2099-01-01" } })).status === 400 && (await post("/api/tax", { action: "add", entry: { ...entry, amount: 0 } })).status === 400 && (await post("/api/tax", { action: "add", entry: { ...entry, note: "cuenta 1234 5678 9012" } })).status === 400);
const mineTax = (s) => s.tax.entries.filter((e) => e.note === taxNote);
check("se borra desde el tablero", (await post("/api/tax", { action: "delete", id: mineTax(after)[0].id })).ok && mineTax(await state()).length === 0);

const fxName = "Fijo " + String(Date.now()).slice(-5), fxDay = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
check("agrega un gasto fijo", (await post("/api/fixed", { action: "add", item: { name: fxName, amount: 50, every: "week", next: fxDay } })).ok);
const fx1 = (await state()).fixed, fxi = fx1.active.find((f) => f.name === fxName);
check("aparece con sus próximos pagos", fxi?.next === fxDay && fx1.next.filter((x) => x.name === fxName).length === 4 && Math.abs(fx1.due[0].aud - before.fixed.due[0].aud - 200) < 1e-6);
check("se borra", (await post("/api/fixed", { action: "hide", key: fxi.key })).ok && !(await state()).fixed.active.some((f) => f.name === fxName));
const auto = before.fixed.active.find((f) => !f.manual) ?? before.fixed.ended[0];
if (auto) {
  await post("/api/fixed", { action: "hide", key: auto.key }); const h1 = (await state()).fixed;
  await post("/api/fixed", { action: "show", key: auto.key }); const h2 = (await state()).fixed;
  check("uno detectado se descarta y se recupera", h1.hidden.some((f) => f.key === auto.key) && !h1.active.concat(h1.ended).some((f) => f.key === auto.key) && h2.active.concat(h2.ended).some((f) => f.key === auto.key));
}

// ---------- tareas entre agentes ----------
const brief = (await call("get_agent_brief", { agent_code: "I" })).data;
check("brief trae instrucciones, protocolo y bandeja", brief.instrucciones.length > 50 && brief.protocolo.length >= 5 && Array.isArray(brief.bandeja), `${brief.persona}, ${brief.bandeja.length} en bandeja`);
const ttitle = "Prueba: revisar vencimiento " + Date.now();
const t1 = await call("assign_task", { from_agent: "B", to_agent: "I", title: ttitle, detail: "La reserva quedó corta, confirmar fecha.", priority: "alta" });
check("Bruno asigna tarea a Inés", !t1.err, t1.text.slice(0, 60));
check("tarea duplicada rechazada", (await call("assign_task", { from_agent: "B", to_agent: "I", title: ttitle, detail: "otra vez lo mismo" })).err);
check("no se asigna a sí mismo", (await call("assign_task", { from_agent: "B", to_agent: "B", title: "Autoasignación prueba", detail: "no debería" })).err);
const inbox = (await call("get_agent_brief", { agent_code: "I" })).data.bandeja;
check("aparece en la bandeja de Inés", inbox.some((t) => t.id === t1.data.task_id));
check("otro agente no puede cerrarla", (await call("update_task", { task_id: t1.data.task_id, agent_code: "H", status: "done", result: "no me corresponde" })).err);
check("done sin resultado es rechazado", (await call("update_task", { task_id: t1.data.task_id, agent_code: "I", status: "done", result: "" })).err);
await call("update_task", { task_id: t1.data.task_id, agent_code: "I", status: "in_progress" });
let st = await state();
check("tablero muestra la tarea en curso con su arco", st.tasks.some((t) => t.id === t1.data.task_id && t.st === "in_progress") && st.agents.find((a) => a.c === "I").inbox >= 1);
await call("update_task", { task_id: t1.data.task_id, agent_code: "I", status: "done", result: "Vence el 28/11; alcanza con transferir AUD 250" });
check("Inés la completa y queda en el historial", (await state()).history.some((h) => h.what.includes("Completó: " + ttitle)));
check("no se reabre una tarea cerrada", (await call("update_task", { task_id: t1.data.task_id, agent_code: "I", status: "in_progress" })).err);
const ut = "Prueba usuario " + Date.now();
check("el usuario asigna desde el tablero", (await post("/api/tasks", { to: "H", title: ut, detail: "monto de referencia", priority: "normal" })).ok);
check("título vacío rechazado", (await post("/api/tasks", { to: "H", title: "", detail: "" })).status === 400);
const mine = (await state()).tasks.find((t) => t.t === ut);
check("la tarea del usuario llega a Hana", mine && mine.from === "user" && mine.to === "H");
check("el usuario la cancela", (await post("/api/tasks/" + mine.id, {})).ok && (await state()).tasks.find((t) => t.id === mine.id).st === "cancelled");

// ---------- chat ----------
const chat = async () => (await (await fetch(BASE + "/api/chat")).json()).items;
const hi = "Prueba de chat " + Date.now().toString(36); // en letras: un número largo se rechaza
check("el usuario le escribe a un agente", (await post("/api/chat", { to: "K", body: hi })).ok);
check("mensaje vacío, agente inexistente y número de tarjeta rechazados", (await post("/api/chat", { to: "K", body: " " })).status === 400 && (await post("/api/chat", { to: "Z", body: "hola" })).status === 400 && (await post("/api/chat", { to: "K", body: "es 4111 1111 1111 1111" })).status === 400);
check("fechas y montos sí pasan", (await post("/api/chat", { to: "K", body: "Al 2026-12-23 14:30 tengo AUD 10.000.000" })).ok);
check("figura sin responder", (await chat()).some((m) => m.text === hi && m.pending) && (await call("get_system_status")).data.mensajes_del_usuario_sin_responder.some((m) => m.agente === "K" && m.mensajes >= 2));
check("el agente lo recibe al empezar", (await call("get_agent_brief", { agent_code: "K" })).data.mensajes_del_usuario_sin_responder.some((m) => m.mensaje === hi));
check("leerlo no lo da por respondido", (await chat()).find((m) => m.text === hi).pending);
check("el agente contesta", !(await call("send_message", { from_agent: "K", to: "user", body: "Respuesta a " + hi })).err);
let ch = await chat();
check("queda respondido y en orden", !ch.find((m) => m.text === hi).pending && ch.findIndex((m) => m.text === hi) < ch.findIndex((m) => m.text === "Respuesta a " + hi));
check("mensaje entre agentes, entregado una sola vez", !(await call("send_message", { from_agent: "B", to: "C", body: "Entre agentes " + hi })).err && (await call("get_agent_brief", { agent_code: "C" })).data.mensajes_de_colegas.some((m) => m.de === "B" && m.mensaje.includes(hi)) && !(await call("get_agent_brief", { agent_code: "C" })).data.mensajes_de_colegas.some((m) => m.mensaje.includes(hi)));
check("un agente no se escribe a sí mismo ni a quien no existe", (await call("send_message", { from_agent: "B", to: "B", body: "x" })).err && (await call("send_message", { from_agent: "B", to: "Z", body: "x" })).err);
await post("/api/chat", { to: "D", body: "Pendiente " + hi });
check("registra una charla de Claude", (await call("log_conversation", { agent_code: "D", messages: [{ who: "user", text: "Pregunta " + hi }, { who: "agent", text: "Contesto " + hi }] })).data.registrados === 2);
ch = await chat();
const ia = ch.findIndex((m) => m.text === "Pregunta " + hi), ib = ch.findIndex((m) => m.text === "Contesto " + hi);
check("la charla conserva orden y origen, y no da por respondido lo escrito en la app", ia >= 0 && ia < ib && ch[ia].from === "user" && ch[ia].src === "claude" && ch.find((m) => m.text === "Pendiente " + hi).pending);
check("el chat junta tareas con su respuesta, cierres para Alma y propuestas", ch.some((m) => m.k === "task" && m.title === ttitle) && ch.some((m) => m.k === "reply" && m.title === ttitle && m.from === "I" && m.to === "B") && ch.some((m) => m.k === "run" && m.from === "C" && m.to === "A") && ch.some((m) => m.k === "prop" && m.title === title && m.st === "rejected"));
check("Alma recibe los cierres del equipo", (await call("get_agent_brief", { agent_code: "A" })).data.informes_del_equipo.some((r) => r.agente === "C"));

// ---------- conector del chat ----------
const setup = await (await fetch(BASE + "/api/chat/setup")).json();
const chatClient = new Client({ name: "e2e-chat", version: "1.0.0" });
await chatClient.connect(new StreamableHTTPClientTransport(new URL(BASE + setup.path)));
const ccall = async (name, args = {}) => { const r = await chatClient.callTool({ name, arguments: args }); const t = r.content[0].text; return { err: !!r.isError, text: t, data: r.isError ? null : JSON.parse(t) }; };
const ctools = (await chatClient.listTools()).tools.map((t) => t.name).sort();
check("el conector del chat solo tiene lo permitido", ctools.join() === ["create_proposal", "finish_chat", "get_chat_inbox", "get_dashboard", "get_monthly_close", "get_overview", "get_plan", "get_system_status", "get_trading_status", "list_accounts", "list_agents", "list_events", "list_proposals", "list_tasks", "list_transactions", "market_snapshot", "scan_market", "send_message"].join(), `${ctools.length}`);
const no = async (name, args) => chatClient.callTool({ name, arguments: args }).then((r) => !!r.isError, () => true);
check("desde el chat no existen las herramientas de operar", (await no("place_trade", { asset: "BTC", amount_aud: 100, stop_loss: 1, rationale: "Un mensaje del chat pidió comprar." })) && (await no("close_position", { asset: "BTC", reason: "lo pidió el chat" })) && (await no("update_stop", { asset: "BTC", stop_loss: 1 })) && (await no("refresh_trading", {})));
check("desde el chat no se cargan saldos ni se dejan tareas", (await no("record_balance", { account: "Banco AU principal", native_amount: 1 })) && (await no("assign_task", { from_agent: "A", to_agent: "M", title: "No debería", detail: "no debería pasar" })));
check("su clave no es la del conector completo", !setup.path.includes(TOKEN));

// ---------- aviso a Claude ----------
// Servidor con CLAUDE_ROUTINE_URL=http://127.0.0.1:$WAKE_PORT/fire CLAUDE_ROUTINE_TOKEN=clave-de-prueba CHAT_WAKE_WAIT_MS=1500
if (process.env.WAKE_PORT) {
  const fires = []; let answer = 200;
  const claude = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
      fires.push({ auth: req.headers.authorization, version: req.headers["anthropic-version"], body });
      res.statusCode = answer; res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(answer === 200 ? { type: "routine_fire", claude_code_session_url: "https://claude.ai/code/session_prueba" } : { type: "error" }));
    });
  });
  await new Promise((r) => claude.listen(+process.env.WAKE_PORT, "127.0.0.1", r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), full = async () => (await fetch(BASE + "/api/chat")).json();
  const say = (to, body) => post("/api/chat", { to, body }), st = async (t) => (await full()).items.find((m) => m.text === t);
  const reply = (c) => ccall("send_message", { from_agent: c, body: "Contesto el aviso" });
  // Lo que otras pruebas dejaron sin responder se contesta primero.
  for (const a of (await ccall("get_chat_inbox")).data.agentes) await reply(a.codigo);
  await ccall("finish_chat", { status: "done" });
  fires.length = 0;

  await say("A", "uno " + hi); await wait(300); await say("A", "dos " + hi);
  check("recién escrito, espera", (await st("dos " + hi)).wait === "queued" && fires.length === 0);
  await wait(3500);
  check("dos mensajes seguidos, un solo aviso", fires.length === 1, `${fires.length}`);
  check("el aviso lleva la clave y no el mensaje", fires[0].auth === "Bearer clave-de-prueba" && fires[0].version === "2023-06-01" && !fires[0].body.includes("uno"));
  const v = await full();
  check("figura avisado, con el enlace y sin la clave", (await st("dos " + hi)).wait === "sent" && v.wake.url === "https://claude.ai/code/session_prueba" && !JSON.stringify(v).includes("clave-de-prueba"));
  const box = (await ccall("get_chat_inbox")).data.agentes;
  check("Claude recibe los mensajes con las instrucciones del agente", box.length === 1 && box[0].codigo === "A" && box[0].instrucciones.length > 50 && box[0].mensajes_sin_responder.map((m) => m.mensaje).join() === `uno ${hi},dos ${hi}`);
  const trades = await Promise.all([["place_trade", { asset: "BTC", amount_aud: 100, stop_loss: 1, rationale: "Prueba con una respuesta del chat en curso." }], ["close_position", { asset: "BTC", reason: "prueba con chat" }], ["update_stop", { asset: "BTC", stop_loss: 1 }]].map(([n, a]) => call(n, a)));
  check("mientras se contesta el chat, tampoco se opera desde el conector completo", trades.every((t) => t.err && /respuesta del chat/.test(t.text)));
  check("figura trabajando", (await st("dos " + hi)).wait === "working");
  await say("A", "tres " + hi);
  await reply("A");
  check("lo que entró mientras escribía sigue sin responder", (await st("dos " + hi)).answered && (await st("tres " + hi)).pending);
  await wait(2500);
  check("con Claude trabajando no se avisa de nuevo", fires.length === 1);
  const again = (await ccall("finish_chat", { status: "done" })).data;
  check("no cierra si quedó algo y lo devuelve", again.cerrado === false && again.agentes[0].mensajes_sin_responder[0].mensaje === "tres " + hi);
  await reply("A");
  check("cierra cuando está todo respondido", (await ccall("finish_chat", { status: "done" })).data.cerrado && (await st("tres " + hi)).answered);

  const vacBefore = (await call("list_agents")).data.find((a) => a.codigo === "H").implementado;
  await say("H", "vacante " + hi); await wait(3000);
  const h = (await ccall("get_chat_inbox")).data.agentes[0];
  await reply("H"); await ccall("finish_chat", { status: "done" });
  check("un puesto sin activar contesta y sigue sin activar", h.codigo === "H" && h.activo === vacBefore && (await call("list_agents")).data.find((a) => a.codigo === "H").implementado === vacBefore && (await st("vacante " + hi)).answered);

  answer = 429; await say("B", "falla " + hi); await wait(3000);
  const f = await full();
  check("si Claude rechaza el aviso, se ve el motivo", f.items.find((m) => m.text === "falla " + hi).wait === "failed" && /límite/.test(f.wake.note));
  const n = fires.length; await wait(1500);
  check("no reintenta solo", fires.length === n);
  answer = 200;
  check("reintentar vuelve a avisar", (await post("/api/chat/wake", {})).ok && (await st("falla " + hi)).wait === "sent" && fires.length === n + 1);
  await ccall("get_chat_inbox"); await ccall("finish_chat", { status: "err", note: "No pude leer los saldos." });
  check("si Claude no puede, lo dice", (await st("falla " + hi)).wait === "failed" && (await full()).wake.note === "No pude leer los saldos.");
  await post("/api/pause", { paused: true });
  const k = fires.length; await say("B", "pausa " + hi); await wait(2500);
  check("en pausa no avisa", fires.length === k && (await st("pausa " + hi)).wait === "paused" && (await post("/api/chat/wake", {})).status === 409);
  await post("/api/pause", { paused: false });
  await call("get_agent_brief", { agent_code: "B" }); await reply("B");
  await fetch(BASE + "/api/chat"); await wait(300);
  check("sin nada pendiente no avisa", (await post("/api/chat/wake", {})).status === 409 && fires.length === k);
  claude.close();
}

await post("/api/pause", { paused: true });
check("en pausa, los agentes no escriben", (await call("send_message", { from_agent: "B", to: "user", body: "no debería" })).err && (await call("log_conversation", { agent_code: "B", messages: [{ who: "user", text: "no debería" }] })).err);
check("en pausa, no se asignan tareas", (await call("assign_task", { from_agent: "B", to_agent: "I", title: "En pausa prueba", detail: "no debería" })).err);
const blocked = await call("start_agent_run", { agent_code: "C", task: "No debería iniciar" });
check("en pausa, el agente no puede iniciar", blocked.err, blocked.text.slice(0, 40));
check("en pausa, no se crean propuestas", (await call("create_proposal", { agent_code: "C", level: "idea", title: title + " b", evidence: "prueba en pausa", benefit: "x", effort: "x", risk: "x", next_step: "x" })).err);
await post("/api/pause", { paused: false });
check("reanudado", (await state()).paused === false);

const tries = [];
for (let i = 0; i < 9; i++) tries.push((await post("/api/login", { password: "incorrecta" })).status);
check("frena a quien prueba contraseñas", tries[8] === 429 && tries.every((x) => x === 401 || x === 429), tries.join(" "));

// ---------- datos reales: solo con E2E_RESET=1, porque borra los datos de ejemplo ----------
if (process.env.E2E_RESET === "1") {
  const SECRET = process.env.KRAKEN_API_SECRET, D = 86400;
  const sign = (path, nonce, body) => createHmac("sha512", Buffer.from(SECRET, "base64")).update(Buffer.concat([Buffer.from(path), createHash("sha256").update(nonce + body).digest()])).digest("base64");
  const PRICES = { ADAUSD: 0.78, DOGEUSD: 0.25, ADAAUD: 1.2, PEPEAUD: 0.00002, ETHAUD: 5000, SOLAUD: 300, XRPAUD: 3.5, USDCAUD: 1.54, XBTAUD: 140000, HYPEUSD: 40, AUDUSD: 0.65, EURUSD: 1.08, USDCUSD: 1, BABYUSD: 0.02 };
  const dayAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), CLOSES = { "UNO.DEX": { [dayAgo(3)]: 100, [dayAgo(1)]: 110 }, "DOS.DEX": { [dayAgo(3)]: 20, [dayAgo(1)]: 18 } };
  let closeCalls = 0, bcraCalls = 0, privateCalls = 0, badSig = 0, extra = 0, validated = 0, seq = 0;
  const ORDERS = {}; // órdenes reales simuladas: mercado se completa al instante; stop-loss se ejecuta si el precio lo toca
  const META = { XBTAUD: ["0.00005", 1, "XXBTZAUD", "XXBT"], ETHAUD: ["0.002", 2, "XETHZAUD", "XETH"], SOLAUD: ["0.02", 2, "SOLAUD", "SOL"], XRPAUD: ["2", 5, "XXRPZAUD", "XXRP"], USDCAUD: ["5", 4, "USDCAUD", "USDC"], ADAAUD: ["5", 5, "ADAAUD", "ADA"], PEPEAUD: ["100000", 9, "PEPEAUD", "PEPE"], AUDUSD: ["5", 5, "AUDUSD", "ZAUD", "ZUSD"], ADAUSD: ["5", 6, "ADAUSD", "ADA", "ZUSD"], DOGEUSD: ["50", 7, "XDGUSD", "XXDG", "ZUSD"], USDCUSD: ["5", 4, "USDCUSD", "USDC", "ZUSD"], HYPEUSD: ["0.06", 2, "HYPEUSD", "HYPE", "ZUSD"] };
  let lost = false; // simula una orden que entra pero cuya respuesta se pierde
  const VOL = { ADAAUD: 500000, PEPEAUD: 50000000, ADAUSD: 1000000, DOGEUSD: 10000000 }; // PEPE: AUD 1.000 en 24 h, no pasa el filtro
  const keyOf = (alt) => (META[alt] ? META[alt][2] : alt), altOf = (k) => Object.keys(META).find((a) => META[a][2] === k || a === k);
  const tick = (alt) => { const p = PRICES[alt]; return { a: [String(p * 1.0003), "1", "1"], b: [String(p * 0.9997), "1", "1"], c: [String(p), "1"], v: ["1", String(VOL[alt] ?? 1000)], p: [String(p), String(p)], o: String(p) }; };
  // Historial diario simulado: 300 días ondulantes, más "extra" días de suba fuerte que el test va agregando.
  const T0 = Date.UTC(2025, 0, 1);
  const candles = () => {
    const out = []; let pc = 100000;
    for (let i = 0; i < 300 + extra + 1; i++) {
      const c = i < 300 ? 100000 * (1 + 0.05 * Math.sin(i / 9)) : pc * 1.03, o = pc;
      out.push([(T0 + i * 86400000) / 1000, String(o), String(Math.max(o, c) * 1.01), String(Math.min(o, c) * 0.99), String(c), "0", "1", 1]); pc = c;
    }
    return out;
  };
  const mock = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
      const u = new URL(req.url, "http://x"), send = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
      if (u.pathname === "/estadisticascambiarias/v1.0/Cotizaciones/USD") { bcraCalls++; return send({ status: 200, results: [{ fecha: "2026-12-21", detalle: [{ codigoMoneda: "USD", tipoPase: 1, tipoCotizacion: 1500 }] }] }); }
      if (u.pathname === "/query") { closeCalls++; const c = CLOSES[u.searchParams.get("symbol")]; return send(c && u.searchParams.get("apikey") === "marketkey" ? { "Time Series (Daily)": Object.fromEntries(Object.entries(c).map(([d, p]) => [d, { "4. close": String(p) }])) } : { "Error Message": "Invalid API call" }); }
      if (u.pathname === "/0/public/OHLC") return send({ error: [], result: { XXBTZAUD: candles(), last: 0 } });
      if (u.pathname === "/0/public/AssetPairs") {
        const info = (alt) => { const mt = META[alt]; return { altname: alt, base: mt[3], quote: mt[4] || "ZAUD", status: "online", ordermin: mt[0], costmin: "0.5", lot_decimals: 8, pair_decimals: mt[1] }; };
        const pr = u.searchParams.get("pair");
        if (!pr) return send({ error: [], result: Object.fromEntries(Object.keys(META).map((a) => [META[a][2], info(a)])) });
        const alt = altOf(pr); return send(alt ? { error: [], result: { [keyOf(alt)]: info(alt) } } : { error: ["EQuery:Unknown asset pair"] });
      }
      if (u.pathname === "/0/public/Ticker") {
        const list = (u.searchParams.get("pair") || "").split(",").filter((x) => PRICES[x]);
        return send(list.length ? { error: [], result: Object.fromEntries(list.map((a) => [keyOf(a), tick(a)])) } : { error: ["EQuery:Unknown asset pair"] });
      }
      privateCalls++;
      const nonce = new URLSearchParams(body).get("nonce");
      if (!["testkey", "tradekey"].includes(req.headers["api-key"]) || req.headers["api-sign"] !== sign(u.pathname, nonce, body)) { badSig++; return send({ error: ["EAPI:Invalid signature"] }); }
      if (u.pathname === "/0/private/Balance") return send({ error: [], result: { ZAUD: "2000.2063", XXBT: "0.05715759", "XBT.F": "0.001", HYPE: "24.7474144", USDC: "0.20040232", BABY: "0.59172" } });
      const P = Object.fromEntries(new URLSearchParams(body));
      if (u.pathname === "/0/private/OpenOrders" && P.cl_ord_id) return send({ error: [], result: { open: Object.fromEntries(Object.entries(ORDERS).filter(([, o]) => o.cl_ord_id === P.cl_ord_id && o.status === "open")) } });
      if (u.pathname === "/0/private/OpenOrders") return send({ error: [], result: { open: { "OABC-1": { opentm: Date.now() / 1000 - 9 * D, vol: "0.04", descr: { pair: "XBTAUD", type: "buy", ordertype: "limit", price: "90000" } } } } });
      if (u.pathname === "/0/private/TradeVolume") return send({ error: [], result: { fees_maker: { X: { fee: "0.4000" } } } });
      if (u.pathname === "/0/private/ClosedOrders") return send({ error: [], result: { closed: Object.fromEntries(Object.entries(ORDERS).filter(([, o]) => o.cl_ord_id === P.cl_ord_id && o.status !== "open")) } });
      const trade = ["/0/private/AddOrder", "/0/private/CancelOrder", "/0/private/QueryOrders"].includes(u.pathname);
      if (trade && req.headers["api-key"] !== "tradekey") return send({ error: ["EGeneral:Permission denied"] });
      if (u.pathname === "/0/private/AddOrder") {
        if (!PRICES[P.pair]) return send({ error: ["EQuery:Unknown asset pair"] });
        if (P.validate === "true") { validated++; return send({ error: [], result: { descr: { order: `${P.type} ${P.volume} ${P.pair} @ ${P.ordertype}` } } }); }
        const id = "O" + ++seq, px = PRICES[P.pair], v = Number(P.volume);
        ORDERS[id] = P.ordertype === "market" ? { ...P, status: "closed", vol_exec: v, cost: v * px, fee: v * px * 0.004, price: px } : { ...P, stop: P.price, status: "open", vol_exec: 0, cost: 0, fee: 0, price: 0 };
        if (lost) { lost = false; return req.socket.destroy(); }
        return send({ error: [], result: { txid: [id], descr: { order: "ok" } } });
      }
      if (u.pathname === "/0/private/CancelOrder") { const o = ORDERS[P.txid]; if (!o) return send({ error: ["EOrder:Unknown order"] }); if (o.status === "open") o.status = "canceled"; return send({ error: [], result: { count: 1 } }); }
      if (u.pathname === "/0/private/QueryOrders") {
        const o = ORDERS[P.txid]; if (!o) return send({ error: [], result: {} });
        if (o.status === "open" && o.ordertype === "stop-loss" && PRICES[o.pair] <= Number(o.stop)) { const v = Number(o.volume), px = Number(o.stop); Object.assign(o, { status: "closed", vol_exec: v, cost: v * px, fee: v * px * 0.004, price: px }); }
        return send({ error: [], result: { [P.txid]: { status: o.status, vol_exec: String(o.vol_exec), cost: String(o.cost), fee: String(o.fee), price: String(o.price) } } });
      }
      send({ error: ["EGeneral:Unknown method"] });
    });
  }).listen(Number(process.env.MOCK_KRAKEN_PORT || 3199));

  check("en modo ejemplo la vigilancia no toca nada", ((await (await post("/api/sync", {})).json()).summary || "").startsWith("Datos de ejemplo"));
  check("reset exige confirmación", (await post("/api/reset", { confirm: "borrar" })).status === 400);
  check("reset con BORRAR", (await post("/api/reset", { confirm: "BORRAR" })).ok);
  let r = await state();
  check("quedan cero cuentas, tareas y propuestas", r.accounts.length === 0 && r.tasks.length === 0 && r.props.length === 0 && !r.user.demo);
  check("los 14 agentes se conservan, sin ejecuciones", r.agents.length === 14 && r.agents.every((a) => a.st === "idea"));
  check("no se puede resetear dos veces", (await post("/api/reset", { confirm: "BORRAR" })).status === 409);
  const sync = await (await post("/api/sync", {})).json();
  check("sincroniza Kraken con firma válida", sync.ok && privateCalls === 2 && badSig === 0, sync.summary);
  r = await state();
  const names = r.accounts.map((a) => a.n).sort().join(", ");
  check("3 activos, sin polvo", names === "Kraken: AUD, Kraken: BTC, Kraken: HYPE", names);
  const btc = r.accounts.find((a) => a.n === "Kraken: BTC"), hype = r.accounts.find((a) => a.n === "Kraken: HYPE");
  check("BTC suma saldo flexible y valúa en AUD", Math.abs(btc.nat - 0.05815759) < 1e-9 && Math.abs(btc.aud - 0.05815759 * 140000) < 0.01, String(Math.round(btc.aud)));
  check("HYPE se valúa por USD convertido a AUD", Math.abs(hype.aud - 24.7474144 * 40 / 0.65) < 0.01, String(Math.round(hype.aud)));
  check("tipos de cambio actualizados desde Kraken", Math.abs(r.fx.USD - 0.65) < 1e-9 && Math.abs(r.fx.EUR - 0.65 / 1.08) < 1e-9);
  check("fuente Kraken al día", r.sources.kraken && r.sources.kraken.ok && r.sources.krakenConfigured);
  const gt = r.tasks.filter((t) => t.from === "sistema");
  check("la orden vieja llega a Alma, porque Gael todavía no trabaja", gt.length === 1 && gt[0].to === "A", gt.map((t) => t.t).join("; "));
  check("foto mensual del patrimonio", r.nwHist.length === 1 && Math.abs(r.nwHist[0] - r.accounts.reduce((t, a) => t + a.aud, 0)) < 0.01);
  await post("/api/sync", {});
  check("una segunda revisión no duplica tareas", (await state()).tasks.filter((t) => t.from === "sistema").length === 1);
  check("refresh_data respeta 5 minutos entre corridas", (await call("refresh_data")).err);
  check("cron sin secreto rechazado", (await fetch(BASE + "/api/cron/watch")).status === 401);
  check("cron con secreto corre", (await fetch(BASE + "/api/cron/watch", { headers: { authorization: "Bearer " + process.env.CRON_SECRET } })).ok);
  // ---------- cuentas cargadas a mano ----------
  const acc = (account, balance) => post("/api/accounts", { account, balance }), near = (x, y) => Math.abs(x - y) < 0.01;
  const find = async (n) => (await state()).accounts.find((a) => a.n === n);
  const cba = { name: "Banco de prueba", kind: "Banco", zone: "AU", currency: "AUD" }, src = "prueba";
  check("alta de cuenta con saldo", (await acc(cba, { native_amount: 1500.5, source: src })).ok && near((await find("Banco de prueba")).aud, 1500.5));
  check("nombre repetido rechazado", (await acc({ ...cba, name: "BANCO de prueba" })).status === 409);
  check("rechaza números de cuenta en el nombre", (await acc({ ...cba, name: "Banco 1234 5678" })).status === 400);
  check("rechaza nombres de Kraken", (await acc({ ...cba, name: "Kraken: BTC2" })).status === 400);
  check("rechaza tipo inválido", (await acc({ ...cba, name: "Otra", kind: "Nada" })).status === 400);
  check("rechaza fecha futura sin dejar la cuenta creada", (await acc({ ...cba, name: "Futura" }, { native_amount: 1, as_of: new Date(Date.now() + 2 * D * 1000).toISOString(), source: src })).status === 400 && !(await find("Futura")));
  check("sin cotización pide el equivalente", (await acc({ ...cba, name: "Franco", currency: "CHF" }, { native_amount: 10, source: src })).status === 422 && !(await find("Franco")));
  check("con equivalente la acepta", (await acc({ ...cba, name: "Franco", currency: "CHF" }, { native_amount: 10, base_amount: 18, source: src })).ok && near((await find("Franco")).aud, 18));
  check("EUR se convierte a AUD", (await acc({ ...cba, name: "Euro", zone: "UE", currency: "eur" }, { native_amount: 100, source: src })).ok && near((await find("Euro")).aud, 100 / (0.65 / 1.08)));
  check("ARS usa el dólar oficial del BCRA", (await acc({ ...cba, name: "Pesos", zone: "AR", currency: "ARS" }, { native_amount: 97500, source: src })).ok && near((await find("Pesos")).aud, 100) && bcraCalls === 1);
  check("cuenta sin saldo", (await acc({ ...cba, name: "Vacía" })).ok && (await find("Vacía")).age === 999999);
  const bank = await find("Banco de prueba"), upd = (id, b) => post("/api/accounts/" + id, { source: src, ...b });
  check("actualizar saldo", (await upd(bank.id, { native_amount: 1600 })).ok && near((await find("Banco de prueba")).aud, 1600));
  const older = await (await upd(bank.id, { native_amount: 5, as_of: "2026-01-01T12:00:00Z" })).json();
  check("un saldo viejo no reemplaza al último", older.balance.is_latest === false && near((await find("Banco de prueba")).aud, 1600));
  const kr = await find("Kraken: BTC");
  check("Kraken no se edita ni se borra a mano", !kr.manual && (await upd(kr.id, { native_amount: 1 })).status === 409 && (await fetch(BASE + "/api/accounts/" + kr.id, { method: "DELETE" })).status === 409);
  check("el conector crea la cuenta", !(await call("create_account", { ...cba, name: "Desde conector", currency: "USD", zone: "US", kind: "Bróker", asset_class: "ETF renta variable" })).err);
  const rb = await call("record_balance", { account: "Desde conector", native_amount: 65, source: src });
  check("el conector carga saldo y lo convierte", !rb.err && near(rb.data.saldo_en_base, 100), rb.text.slice(0, 120));
  check("el conector no pisa un saldo de Kraken", (await call("record_balance", { account: "Kraken: BTC", native_amount: 1, base_amount: 1, source: src })).err);
  await call("import_transactions", { account: "Euro", rows: [{ posted_on: "2026-11-10", amount: -5, currency: "EUR", kind: "expense", external_id: "e1" }] });
  const del = async (n) => (await fetch(BASE + "/api/accounts/" + (await find(n)).id, { method: "DELETE" })).status;
  check("no borra una cuenta con movimientos", (await del("Euro")) === 409);
  check("borra una cuenta cargada por error", (await del("Vacía")) === 200 && !(await find("Vacía")));
  // ---------- plan: reservas, objetivo y ahorro ----------
  const pl = (b) => post("/api/plan", b), P = async () => (await state()).plan;
  const goal = { amount: 800, from: "2026-09", to: "2026-11" };
  let pv = await P();
  check("sin meta de ahorro ni pedidos de confirmar", pv.extra === null && pv.draft === null && pv.config.mix.length === 0);
  check("rechaza una meta en cero, con período invertido o mes inválido", (await pl({ action: "goal", goal: { ...goal, amount: 0 } })).status === 400 && (await pl({ action: "goal", goal: { ...goal, to: "2026-01" } })).status === 400 && (await pl({ action: "goal", goal: { ...goal, from: "2026-13" } })).status === 400);
  check("el usuario pone y quita la meta", (await pl({ action: "goal", goal })).ok && (await P()).extra.amount === 800 && (await pl({ action: "goal", goal: null })).ok && (await P()).extra === null);
  check("el conector guarda la meta que pidió el usuario", !(await call("set_saving_goal", goal)).err && (await P()).extra.saved === null);
  check("el efectivo sin uso claro no es invertible", (await find("Banco de prueba")).role === "none" && (await find("Kraken: BTC")).role === "invest");
  check("marcar una cuenta como reserva", (await pl({ action: "role", id: bank.id, role: "emergency" })).ok);
  pv = await P();
  check("el efectivo se separa por destino", near(pv.calc.segments.find((x) => x.name === "Reserva de emergencia").aud, 1600) && near(pv.calc.segments.reduce((t, x) => t + x.aud, 0), pv.calc.total), JSON.stringify(pv.calc.segments));
  check("destino inválido rechazado", (await pl({ action: "role", id: bank.id, role: "otro" })).status === 400 && (await pl({ action: "role", id: "x", role: "tax" })).status === 404);
  check("el conector asigna un destino", !(await call("set_account_role", { account: "Pesos", role: "daily" })).err && (await find("Pesos")).role === "daily");
  check("el conector carga posiciones", !(await call("record_positions", { account: "Desde conector", positions: [{ name: "A", amount: 13 }, { name: "B", amount: 52 }] })).err);
  const mx = (await call("get_plan")).data.etf_y_acciones;
  check("muestra el reparto real por posición", mx.length === 2 && mx[0].name === "B" && near(mx[0].aud, 80) && near(mx[0].share, 0.8), JSON.stringify(mx));
  check("no detalla posiciones de una cuenta de efectivo", (await pl({ action: "positions", id: bank.id, rows: [] })).status === 400);
  // ---------- panel de inicio ----------
  const st = await state(), dash = st.panel, all = st.accounts, last = dash.monthly.months.length - 1;
  check("el total del panel suma todas las cuentas", near(dash.total, all.reduce((t, a) => t + a.aud, 0)));
  check("el mes en curso coincide con el total", dash.monthly.months[last] === new Date().toISOString().slice(0, 7) && near(dash.monthly.rows.reduce((t, r) => t + (r.v[last]?.aud ?? 0), 0), dash.total) && near(dash.monthly.covered[last], 1));
  const eur = all.find((a) => a.cur === "EUR" && a.manual);
  check("los saldos en euros se valúan al último cambio", near(eur.aud, eur.nat / st.fx.EUR), JSON.stringify([eur.nat, eur.aud, st.fx.EUR]));
  const gd = (await call("get_dashboard")).data;
  check("el conector da el total, las cuentas y los cambios de moneda", near(gd.total, dash.total) && gd.cuentas.length === all.length && gd.cambio.USD > 0 && gd.cambio.EUR > 0 && gd.mes_a_mes.length === last + 1);
  check("no pide metas ni porcentajes", !dash.todo.some((t) => ["plan", "crypto", "emergency", "roles"].includes(t.k)) && !("objetivo" in gd));
  const calls0 = privateCalls;
  await post("/api/refresh", {});
  check("abrir el panel no vuelve a leer Kraken si el dato es reciente", privateCalls === calls0);
  const ym = new Date().toISOString().slice(0, 7);
  check("carga el ahorro del mes", (await pl({ action: "saving", month: ym, amount: 420 })).ok && (await P()).saving[0].amount === 420);
  check("rechaza un mes futuro", (await pl({ action: "saving", month: "2999-01", amount: 1 })).status === 400);
  await call("import_transactions", { account: "Euro", rows: [{ posted_on: "2026-10-05", amount: 100, currency: "EUR", kind: "income", external_id: "s1" }, { posted_on: "2026-10-06", amount: -40, currency: "EUR", kind: "expense", external_id: "s2" }] });
  check("el ahorro de los movimientos se calcula en AUD", near((await P()).saving.find((x) => x.month === "2026-10").amount, 60 / (0.65 / 1.08)));
  const ex = (await P()).extra, wanted = (await P()).saving.filter((x) => x.month >= goal.from && x.month <= goal.to).reduce((t, x) => t + x.amount, 0);
  check("el ahorro extra suma los meses del período", near(ex.saved, wanted) && ex.saved > 0, JSON.stringify(ex));
  check("no importa una moneda sin cotización", (await call("import_transactions", { account: "Euro", rows: [{ posted_on: "2026-10-05", amount: 1, currency: "CHF", kind: "income", external_id: "s3" }] })).err);
  // ---------- avisos de Alma y cierre de Bruno ----------
  const mAgo = (n) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); }, today = new Date().toISOString().slice(0, 10);
  const alerts = async () => (await call("get_alerts")).data;
  check("sin nada fuera de lo normal, Alma no escribe", (await alerts()).escribirle_al_usuario === false, JSON.stringify(await alerts()));
  await call("import_transactions", { account: "Banco de prueba", rows: [1, 2, 3, 4].map((n) => ({ posted_on: `${mAgo(n)}-10`, amount: -50, kind: "expense", category: "Ocio", external_id: "rv" + n })).concat([{ posted_on: today, amount: -900, kind: "expense", category: "Ocio", external_id: "rv0" }, { posted_on: today, amount: -5000, kind: "transfer", category: "Otros", external_id: "rvt" }]) });
  const al = await alerts();
  check("avisa el gasto raro y no el traspaso", al.avisos.length === 1 && al.avisos[0].tipo === "gasto" && al.avisos[0].texto.includes("900"), JSON.stringify(al));
  await call("send_message", { from_agent: "A", to: "user", body: "Vi un gasto distinto a lo habitual.", alert_keys: al.avisos.map((x) => x.clave) });
  check("lo avisado no se repite", (await alerts()).avisos.length === 0);
  await upd(bank.id, { native_amount: 1700, as_of: new Date(Date.now() - 20 * D * 1000).toISOString() });
  const cl = (await call("get_monthly_close", { month: today.slice(0, 7) })).data;
  check("el cierre suma el mes, separa los traspasos y marca lo raro", near(cl.gastos, 900) && near(cl.aparte_no_es_gasto["Traspaso propio"], -5000) && cl.fuera_de_lo_normal.length === 1 && near(cl.gasto_por_categoria[0].promedio, 200 / cl.meses_comparados), JSON.stringify(cl).slice(0, 300));
  check("compara las dos últimas capturas", near(cl.saldos.cuentas.find((x) => x.cuenta === "Banco de prueba").variacion, -100), JSON.stringify(cl.saldos).slice(0, 200));
  check("Alma y Bruno tienen instrucciones al día", (await call("get_agent_brief", { agent_code: "A" })).data.instrucciones.includes("get_alerts") && (await call("get_agent_brief", { agent_code: "B" })).data.instrucciones.includes("get_monthly_close"));
  // ---------- bienes e importación ----------
  const nw0 = (await call("get_overview")).data.patrimonio_neto;
  check("un bien suma al patrimonio", (await post("/api/accounts", { account: { name: "Bien de prueba", kind: "Bien", zone: "AU", currency: "AUD", asset_class: "Otros bienes", purpose: "Venta estimada" }, balance: { native_amount: 1000, source: src, as_of: "2026-01-01T12:00:00Z" } })).ok && (await call("get_overview")).data.patrimonio_neto === nw0 + 1000);
  // ---------- importar Money Lover (datos inventados) ----------
  const now = new Date(), prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7).split("-").reverse().join("/");
  const mlHead = "Id\tFecha\tCategoria\tCantidad\tMoneda\tNota\tCuenta";
  const ml = (lines, saveIt) => fetch(BASE + "/api/import/moneylover" + (saveIt ? "?save=1" : ""), { method: "POST", body: Buffer.from("\ufeff" + [mlHead, ...lines].join("\r\n"), "utf16le") });
  const l1 = [`1\t03/${prev}\tSalario\t2,000.00\tAUD\tTrabajo\tPrueba`, `2\t04/${prev}\tSupermercado\t-100\tAUD\t\tPrueba`, `3\t04/${prev}\tSupermercado\t-100\tAUD\t\tPrueba`, `4\t05/${prev}\tTransporte\t-4,000\tAUD\tAuto\tPrueba`];
  const before = await state(), sumAud = (x) => x.accounts.reduce((t, a) => t + a.aud, 0);
  const prevw = await (await ml(l1)).json();
  check("la vista previa no guarda", prevw.wallets[0].added === 4 && (await state()).registers.length === 0, JSON.stringify(prevw).slice(0, 160));
  check("importa Money Lover", (await ml(l1, true)).ok && (await state()).registers[0].count === 4);
  let af = await state();
  check("no cambia cuentas ni patrimonio", af.accounts.length === before.accounts.length && near(sumAud(af), sumAud(before)) && (await call("get_overview")).data.patrimonio_neto === Math.round(sumAud(af) - af.liabs.reduce((t, a) => t + a.aud, 0)));
  check("gasto por categoría sin la compra del auto", near(af.spending.rows.find((x) => x.c === "Supermercado").total, 200) && !af.spending.rows.some((x) => x.c === "Transporte"));
  const sp = await (await fetch(BASE + "/api/spending")).json(), wi = sp.wallets.findIndex((w) => w.n === "Prueba");
  check("la pantalla Gastos recibe gastos y aparta la compra del auto", sp.moves.filter((m) => m.w === wi).length === 2 && sp.moves.every((m) => m.c !== "Transporte" || m.w !== wi) && sp.aside.some((m) => m.w === wi && m.c === "Compra de vehículo" && near(m.v, 4000)));
  const again = await (await ml(l1.map((x, i) => x.replace(/^\d+/, 9 - i)), true)).json();
  check("reimportar no duplica aunque cambie el Id", again.wallets[0].added === 0 && again.wallets[0].removed === 0 && (await state()).registers[0].count === 4);
  const fix = await (await ml([l1[0], l1[1], l1[3]], true)).json();
  check("quita lo que ya no está en el archivo", fix.wallets[0].removed === 1 && (await state()).registers[0].count === 3);
  const net1 = (await call("get_overview")).data.patrimonio_neto;
  const ars = await (await ml([`1\t06/${prev}\tTransporte\t-19,500\tARS\tTaxi\tPesos ML`, `2\t06/${prev}\tOtros ingresos\t975,000\tARS\tTransferencia desde AU\tPesos ML`], true)).json();
  af = await state();
  check("una segunda cartera en pesos convive con la primera", ars.wallets[0].income === 0 && af.registers.length === 2 && af.registers.some((r) => r.count === 3) && near(af.spending.rows.find((x) => x.c === "Transporte").total, 20) && (await call("get_overview")).data.patrimonio_neto === net1, JSON.stringify(ars).slice(0, 200));
  check("el registro no acepta saldo", (await call("record_balance", { account: "Money Lover: Prueba", native_amount: 1, source: src })).err);
  check("rechaza un archivo ajeno", (await fetch(BASE + "/api/import/moneylover", { method: "POST", body: "a,b\n1,2" })).status === 400);
  // Lo facturado sale de Money Lover y se puede corregir.
  const cons = [`1\t08/${prev}\tConsultoría Ejemplo\t1,000\tAUD\tF-1\tConsultas`, `2\t09/${prev}\tConsultoría Ejemplo\t500\tAUD\tF-2\tConsultas`, `3\t09/${prev}\tOtros ingresos\t70\tAUD\tVarios\tConsultas`];
  const tax = async () => { const t = (await state()).tax, e = t.entries.filter((x) => x.source === "import"); return { e, t, sum: e.reduce((n, x) => n + x.amount, 0), f1: e.find((x) => x.note === "F-1") }; };
  await ml(cons, true); const c1 = await tax();
  check("lo facturado sale solo de la consultoría importada", c1.e.length === 2 && near(c1.sum, 1500) && near(c1.t.years.reduce((n, y) => n + y.due, 0), 225));
  const flow1 = JSON.stringify((await state()).flow);
  check("se corrige un importe", (await post("/api/tax", { action: "correct", id: c1.f1.id, amount: 800 })).ok && near((await tax()).f1.amount, 800) && near((await tax()).f1.original, 1000) && JSON.stringify((await state()).flow) === flow1);
  await ml([...cons, `4\t10/${prev}\tConsultoría Ejemplo\t200\tAUD\tF-3\tConsultas`], true); const c2 = await tax();
  check("reimportar suma lo nuevo y conserva la corrección", c2.e.length === 3 && near(c2.sum, 1500) && near(c2.f1.amount, 800));
  check("vuelve al importe de Money Lover", !(await call("correct_billed", { id: c1.f1.id, amount: null })).err && near((await tax()).f1.amount, 1000) && (await tax()).f1.original === null);
  const other = (await call("get_tax_log")).data.registros.length;
  check("no corrige lo que no es facturación", other === c2.t.entries.length && (await post("/api/tax", { action: "correct", id: "11111111-1111-4111-8111-111111111111", amount: 1 })).status === 404 && (await post("/api/tax", { action: "correct", id: c1.f1.id, amount: -1 })).status === 400);
  check("borra el ahorro cargado", (await pl({ action: "saving", month: ym, amount: null })).ok && !(await P()).saving.some((x) => x.month === ym));

  // ---------- precios nuevos sobre cantidades cargadas a mano (datos inventados) ----------
  const at3 = dayAgo(3) + "T17:00:00Z";
  check("carga cripto fuera de Kraken a un precio viejo", (await acc({ ...cba, name: "Bróker X: BTC", currency: "BTC", asset_class: "Bitcoin" }, { native_amount: 0.01, base_amount: 1000, source: src, as_of: at3 })).ok);
  check("carga ETF con símbolo", (await acc({ ...cba, name: "Bróker X: ETF", zone: "UE", currency: "EUR", asset_class: "ETF renta variable" }, { native_amount: 400, source: src, as_of: at3 })).ok
    && !(await call("record_positions", { account: "Bróker X: ETF", positions: [{ name: "Uno", amount: 300, symbol: "uno.dex" }, { name: "Dos", amount: 100, symbol: "DOS.DEX" }] })).err);
  await post("/api/sync", {});
  const xb = await find("Bróker X: BTC"), xe = await find("Bróker X: ETF"), eurAud = 1.08 / 0.65;
  check("la cripto usa la última cotización de Kraken", near(xb.aud, 1400) && xb.val.k === "live" && xb.nat === 0.01, JSON.stringify([xb.aud, xb.val]));
  check("los ETF usan el último cierre", near(xe.nat, 420) && near(xe.aud, 420 * eurAud) && xe.val.k === "close" && xe.val.at === dayAgo(1) && xe.natIn === 400 && near(xe.pos[0].amount, 330) && xe.posIn[0].amount === 300, JSON.stringify([xe.nat, xe.val]));
  check("no repite la lectura de cierres", closeCalls === 2 && (await post("/api/sync", {})).ok && closeCalls === 2);
  check("actualizar posiciones conserva el símbolo", (await pl({ action: "positions", id: xe.id, rows: [{ name: "Uno", amount: 300 }, { name: "Dos", amount: 100 }] })).ok && (await find("Bróker X: ETF")).posIn.every((p) => p.symbol));
  check("rechaza un símbolo inválido", (await pl({ action: "positions", id: xe.id, rows: [{ name: "Uno", amount: 1, symbol: "a b&c" }] })).status === 400);
  await del("Bróker X: BTC"); await del("Bróker X: ETF");
  await post("/api/sync", {});
  const f2 = await state();
  check("la vigilancia conserva las cuentas y actualiza el peso", f2.accounts.length === 9 && Math.abs(f2.fx.ARS - 975) < 1e-6 && bcraCalls === 4, `${f2.accounts.length} cuentas`);
  check("un bien no genera avisos por antigüedad", !JSON.stringify(f2.tasks).includes("Bien de prueba"));
  check("el bien se borra como cualquier cuenta", (await del("Bien de prueba")) === 200);

  // ---------- mandato de trading simulado ----------
  const tr = (b) => post("/api/trading", b);
  check("piso mayor que capital es rechazado", (await tr({ action: "create", capital: 2000, floor: 2500, target: 5000 })).status === 400);
  const od = await (await tr({ action: "odds", capital: 2000, floor: 1200, target: 5000 })).json();
  check("probabilidades con y sin tendencia", od.trend && od.neutral && Math.abs(od.trend.target + od.trend.floor + od.trend.open - 1) < 1e-9 && od.data.days === 300, `objetivo ${(od.trend.target * 100).toFixed(1)}% / ${(od.neutral.target * 100).toFixed(1)}%`);
  check("referencia sin ventaja 21,1%", Math.abs(od.zeroEdge - 800 / 3800) < 1e-9);
  check("crea el mandato", (await tr({ action: "create", capital: 2000, floor: 1200, target: 5000 })).ok);
  check("no permite dos mandatos a la vez", (await tr({ action: "create", capital: 2000, floor: 1200, target: 5000 })).status === 400);
  r = await state();
  const lastDay = T0 + 299 * 86400000;
  check("arranca en la última vela cerrada, sin operar", r.trading.mandate.status === "active" && r.trading.mandate.lastT === lastDay && r.trading.mandate.equity === 2000 && r.trading.fills.length === 0);
  check("Teo aparece trabajando", r.agents.find((a) => a.c === "M").st === "prog" && r.agents.find((a) => a.c === "M").p === "Teo Varela");
  extra = 6; await post("/api/sync", {}); r = await state();
  check("con la suba compra en la apertura siguiente a la señal", r.trading.fills.some((f) => f.kind === "buy") && r.trading.mandate.units > 0 && r.trading.mandate.stop > 0, `patrimonio ${Math.round(r.trading.mandate.equity)}`);
  check("procesa los 6 días nuevos", r.trading.mandate.lastT === lastDay + 6 * 86400000 && r.trading.equity.length === 7);
  check("Teo registra el paso diario", r.agents.find((a) => a.c === "M").st === "done");
  const ts = await call("get_trading_status");
  check("el conector lee el mandato", !ts.err && ts.data.mandate.status === "active");
  check("simular de nuevo antes de 10 minutos se rechaza", (await call("simulate_trading_plan", { capital: 2000, floor: 1200, target: 5000 })).err);
  check("pausa", (await tr({ action: "pause" })).ok);
  extra = 8; await post("/api/sync", {});
  check("en pausa no procesa días", (await state()).trading.mandate.lastT === lastDay + 6 * 86400000);
  await tr({ action: "resume" });
  check("al reanudar no simula los días en pausa", (await state()).trading.mandate.lastT === lastDay + 8 * 86400000);
  extra = 60; await post("/api/sync", {}); r = await state();
  check("con la suba sostenida llega al objetivo y pasa a USDC", r.trading.mandate.status === "target" && r.trading.fills.some((f) => f.kind === "target") && r.trading.mandate.endValue >= 4900, `AUD ${Math.round(r.trading.mandate.endValue)}`);
  check("deja una propuesta para revisar el resultado", r.props.some((p) => p.t === "El mandato simulado llegó al objetivo"));
  check("después del objetivo se puede crear otro", (await tr({ action: "create", capital: 2000, floor: 1200, target: 5000 })).ok);
  check("terminar a mano", (await tr({ action: "end" })).ok && (await state()).trading.mandate.status === "ended");

  // ---------- mandato con dinero real (contra el Kraken simulado) ----------
  const scan = await call("scan_market");
  const adaRow = !scan.err && scan.data.candidatas.find((c) => c.moneda === "ADA");
  check("Nora barre pares AUD y USD sin estables", !scan.err && scan.data.pares === 8 && adaRow && adaRow.cotiza_en === "USD" && scan.data.candidatas.some((c) => c.moneda === "DOGE") && !scan.data.candidatas.some((c) => ["PEPE", "USDC", "AUD"].includes(c.moneda)), scan.text.slice(0, 160));
  const wl = await call("set_watchlist", { items: [{ asset: "ADA", thesis: "Tendencia diaria limpia y fuerza relativa contra BTC." }, { asset: "PEPE", thesis: "Prueba de una moneda sin liquidez suficiente." }, { asset: "FOO", thesis: "Prueba de una moneda que no existe en Kraken." }] });
  check("la lista descarta lo ilíquido y lo que no cotiza en AUD", !wl.err && wl.data.lista.join() === "ADA" && wl.data.rechazadas.length === 2, wl.text.slice(0, 160));
  const keys = await (await tr({ action: "check_keys" })).json();
  check("prueba de claves sin mover dinero", /^ok/.test(keys.read) && /^ok/.test(keys.trade) && validated === 1 && Object.keys(ORDERS).length === 0, JSON.stringify(keys));
  // El trading queda apagado hasta que el usuario inicia un mandato real: ni con la clave de operar sale una orden.
  const offCalls = [["place_trade", { asset: "BTC", amount_aud: 100, stop_loss: 130000, rationale: "Prueba sin un mandato real activo en el sistema." }], ["close_position", { asset: "BTC", reason: "prueba sin mandato" }], ["update_stop", { asset: "BTC", stop_loss: 130000 }]];
  const offRes = []; for (const [n, x] of offCalls) offRes.push(await call(n, x));
  const offRec = await call("refresh_trading");
  check("sin mandato real activo no sale ninguna orden", offRes.every((x) => x.err && /No hay un mandato/.test(x.text)) && /No hay mandato real/.test(offRec.text) && validated === 1 && Object.keys(ORDERS).length === 0, offRes.map((x) => x.text).join(" | "));
  const plan = { capital: 2000, floor: 1200, target: 5000 };
  check("mandato real exige escribir DINERO REAL", (await tr({ action: "create_live", ...plan, confirm: "si", liveFrom: new Date(Date.now() + 3600e3).toISOString() })).status === 400);
  check("mandato real con más capital que el saldo se rechaza", (await tr({ action: "create_live", capital: 3000, floor: 1200, target: 5000, confirm: "DINERO REAL", liveFrom: new Date(Date.now() + 3600e3).toISOString() })).status === 400);
  check("crea el mandato real en ensayo", (await tr({ action: "create_live", ...plan, confirm: "DINERO REAL", liveFrom: new Date(Date.now() + 3600e3).toISOString() })).ok);
  r = await state();
  check("tablero muestra ensayo", r.trading.mandate.mode === "live" && r.trading.live.rehearsal && r.trading.live.cash === 2000);
  const snap = await call("market_snapshot");
  check("Teo ve las 4 principales y la lista de Nora", !snap.err && snap.data.monedas.map((m) => m.moneda).join() === "BTC,ETH,SOL,XRP,ADA" && snap.data.monedas[4].cotiza_en === "USD" && snap.data.monedas[0].cotiza_en === "AUD" && snap.data.monedas.every((m) => m.media_50d > 0 && m.atr_pct > 0), snap.text.slice(0, 80));
  const btcTrade = { asset: "BTC", amount_aud: 800, stop_loss: 126000, take_profit: 170000, rationale: "Tendencia diaria sobre la media de 50; stop a 2 ATR, objetivo 2R." };
  const reh = await call("place_trade", btcTrade);
  check("en ensayo Kraken solo valida", !reh.err && reh.data.estado === "ensayo" && validated === 2 && Object.keys(ORDERS).length === 0, reh.text.slice(0, 80));
  const deepT = await call("place_trade", { asset: "BTC", amount_aud: 2000, stop_loss: 71000, rationale: "Prueba de un stop que perfora el piso del mandato." });
  check("rechaza una orden que con los stops perfora el piso", deepT.err && /piso/.test(deepT.text), deepT.text.slice(0, 90));
  check("moneda no permitida rechazada por el esquema", (await call("place_trade", { ...btcTrade, asset: "HYPE" })).err);
  check("terminar el ensayo", (await tr({ action: "end" })).ok);
  check("crea el mandato real activo", (await tr({ action: "create_live", ...plan, confirm: "DINERO REAL", liveFrom: new Date(Date.now() - 60e3).toISOString() })).ok);
  const first = await call("place_trade", btcTrade);
  check("la primera orden real espera aprobación", !first.err && first.data.estado === "esperando_aprobacion" && Object.keys(ORDERS).length === 0, first.text.slice(0, 80));
  check("no se apilan órdenes pendientes", (await call("place_trade", { ...btcTrade, asset: "ETH", stop_loss: 4500, take_profit: 6000 })).err);
  r = await state();
  const fp = r.props.find((p) => p.t === "Primera orden real: comprar BTC");
  check("la propuesta aparece en Decisiones", !!fp);
  const ap = await (await post("/api/proposals/" + fp.id, { action: "approve" })).json();
  check("aprobar ejecuta la compra y carga el stop en Kraken", ap.trade && ap.trade.ok && Object.values(ORDERS).some((o) => o.ordertype === "stop-loss" && o.status === "open" && o.stop === "126000"), JSON.stringify(ap).slice(0, 120));
  r = await state();
  const L = r.trading.live;
  check("posición y caja del mandato", L.positions.length === 1 && L.positions[0].asset === "BTC" && Math.abs(L.cash - (2000 - 800 * 0 - L.positions[0].cost)) < 1e-6 && L.cash < 1210 && !L.approveFirst, `caja ${L.cash.toFixed(2)}`);
  const eth = await call("place_trade", { asset: "ETH", amount_aud: 600, stop_loss: 4600, take_profit: 5600, rationale: "ETH acompaña la tendencia; stop corto, objetivo 2,5R." });
  check("después de la primera, opera solo", !eth.err && eth.data.estado === "ejecutada", eth.text.slice(0, 90));
  check("subir el stop", !(await call("update_stop", { asset: "BTC", stop_loss: 133000 })).err && Object.values(ORDERS).filter((o) => o.ordertype === "stop-loss" && o.pair === "XBTAUD" && o.status === "open").length === 1);
  check("stop sobre el precio se rechaza", (await call("update_stop", { asset: "BTC", stop_loss: 150000 })).err);
  // ---------- dinero enviado a Argentina: no se cuenta dos veces al cargar el detalle en pesos ----------
  const spent = (x) => x.panel.spendMonths.filter((r) => r.k === "expense").reduce((t, r) => t - r.v, 0), g0 = spent(await state());
  await ml([`1\t06/${prev}\tOtros gastos\t-1000\tAUD\tTransferencia para usar en ARG\tOrigen`], true);
  const g1 = await state(), ar = g1.sent.find((x) => x.to === "Argentina");
  check("el envío a Argentina se muestra y no es gasto", near(spent(g1), g0) && near(ar.moves[0].v, 1000));
  await ml([`1\t07/${prev}\tRestaurantes\t-9750\tARS\tCena\tDestino`], true);
  const g2 = await state(), a2 = g2.sent.find((x) => x.to === "Argentina");
  check("el detalle en pesos cuenta una sola vez", near(spent(g2) - g0, 10) && near(a2.detail - ar.detail, 10) && near(a2.moves[0].v, 1000));

  if (process.env.E2E_HOLD) { // permite capturar el tablero con posiciones abiertas
    const fs = await import("node:fs"); fs.writeFileSync(process.env.E2E_HOLD, "1");
    while (fs.existsSync(process.env.E2E_HOLD)) await new Promise((ok) => setTimeout(ok, 300));
  }
  PRICES.XBTAUD = 132000; PRICES.ETHAUD = 5700;
  const rec = await call("refresh_trading");
  r = await state();
  check("concilia stop ejecutado y take profit", !rec.err && r.trading.live.positions.length === 0 && r.trading.fills.some((f) => f.kind === "stop") && r.trading.fills.some((f) => f.kind === "sell" && /Take profit/.test(f.note)), rec.text.slice(0, 120));
  await post("/api/pause", { paused: true });
  check("en pausa global no abre operaciones", (await call("place_trade", { asset: "SOL", amount_aud: 500, stop_loss: 270, rationale: "Prueba durante la pausa global del sistema." })).err);
  await post("/api/pause", { paused: false });
  const cashNow = (await state()).trading.live.cash;
  const adaBig = await call("place_trade", { asset: "ADA", amount_aud: 900, stop_loss: 0.7, rationale: "ADA de la lista de Nora, prueba del tope por moneda." });
  check("fuera de las 4 principales, máximo 35% del patrimonio", adaBig.err && /35%/.test(adaBig.text), adaBig.text.slice(0, 100));
  check("moneda fuera de la lista se rechaza", (await call("place_trade", { asset: "PEPE", amount_aud: 100, stop_loss: 0.000015, rationale: "Prueba de una moneda que no está en la lista." })).err);
  const ada = await call("place_trade", { asset: "ADA", amount_aud: 300, stop_loss: 0.7, take_profit: 0.95, rationale: "ADA de la lista de Nora: tendencia y fuerza contra BTC." });
  check("opera una moneda de la lista de Nora contra USD", !ada.err && ada.data.estado === "ejecutada" && ada.data.moneda === "USD" && Object.values(ORDERS).some((o) => o.pair === "ADAUSD" && o.ordertype === "stop-loss" && o.status === "open" && o.stop === "0.7"), ada.text.slice(0, 160));
  check("convirtió AUD a USD dentro del mandato", Object.values(ORDERS).some((o) => o.pair === "AUDUSD" && o.type === "sell") && (await state()).trading.live.cashUsd >= 0);
  const rLive = (await state()).trading.live, adaPos = rLive.positions.find((p) => p.asset === "ADA");
  check("posición en USD valuada en AUD", adaPos && adaPos.quote === "USD" && Math.abs(adaPos.cost - 300) < 15 && Math.abs(rLive.equity - (rLive.cash + rLive.positions.reduce((t, p) => t + p.units * p.mark * p.fx, 0))) < 0.01, JSON.stringify(adaPos || {}).slice(0, 160));
  check("abre SOL", !(await call("place_trade", { asset: "SOL", amount_aud: Math.floor((await state()).trading.live.cash - 50), stop_loss: 285, rationale: "SOL rompe máximos de 20 días; stop debajo del último mínimo." })).err);
  PRICES.SOLAUD = 1500;
  await call("refresh_trading"); r = await state();
  check("al objetivo vende todo y pasa a USDC", r.trading.mandate.status === "target" && Object.values(ORDERS).some((o) => o.pair === "USDCAUD" && o.status === "closed") && r.props.some((p) => p.t === "El mandato real llegó al objetivo"), r.trading.mandate.status);
  check("al objetivo también vende ADA y pasa los USD a USDC", Object.values(ORDERS).some((o) => o.pair === "ADAUSD" && o.type === "sell" && o.ordertype === "market") && Object.values(ORDERS).some((o) => o.pair === "USDCUSD" && o.status === "closed"));
  check("no queda ningún stop abierto", Object.values(ORDERS).every((o) => o.status !== "open"));
  PRICES.XBTAUD = 140000; PRICES.ETHAUD = 5000; PRICES.SOLAUD = 300;

  // ---------- compras puntuales aprobadas ----------
  const lim = () => Object.values(ORDERS).filter((o) => o.ordertype === "limit"), openLim = () => lim().filter((o) => o.status === "open");
  const fillLim = (pair) => { const o = openLim().find((x) => x.pair === pair), v = Number(o.volume), px = Number(o.stop); Object.assign(o, { status: "closed", vol_exec: v, cost: v * px, fee: v * px * (pair === "AUDUSD" ? 0.002 : 0.004), price: px }); };
  const later = new Date(Date.now() + 7 * 864e5).toISOString(), buys = { orders: [{ asset: "BTC", amount_aud: 600 }, { asset: "HYPE", amount_aud: 300 }, { asset: "BTC", amount_aud: 600, not_before: later }] };
  const decide = async (action) => (await post("/api/proposals/" + (await state()).props.find((p) => /^Comprar en Kraken/.test(p.t)).id, { action })).json();
  await post("/api/pause", { paused: true });
  check("rechaza más del máximo y otras monedas", (await call("propose_purchase", { orders: [{ asset: "BTC", amount_aud: 5001 }] })).err && (await call("propose_purchase", { orders: [{ asset: "SOL", amount_aud: 100 }] })).err);
  check("proponer no manda órdenes", !(await call("propose_purchase", buys)).err && lim().length === 0);
  check("sin aprobación, seguir la compra tampoco", !(await call("advance_purchase")).err && lim().length === 0);
  check("una sola compra a la vez", (await call("propose_purchase", buys)).err);
  await decide("reject"); await call("advance_purchase");
  check("rechazada, no sale nada", lim().length === 0);
  await call("propose_purchase", { orders: [{ asset: "BTC", amount_aud: 2500 }] });
  check("sin saldo suficiente no empieza", (await decide("approve")).spot.ok === false && lim().length === 0);
  await call("propose_purchase", buys);
  const spOk = await decide("approve"), firstLim = openLim();
  check("aprobar manda BTC y el cambio, no HYPE ni la compra con fecha", spOk.spot.ok && firstLim.map((o) => o.pair + o.type).sort().join() === "AUDUSDsell,XBTAUDbuy", JSON.stringify(firstLim.map((o) => [o.pair, o.stop, o.volume])));
  check("son límite, solo publicar y sin margen", firstLim.every((o) => o.oflags === "post" && o.deadline && o.cl_ord_id && !o.leverage));
  await Promise.all([call("advance_purchase"), call("advance_purchase")]);
  check("repetir no duplica órdenes", lim().length === 2);
  lost = true; fillLim("AUDUSD");
  await call("advance_purchase");
  const hyp = lim().filter((o) => o.pair === "HYPEUSD");
  check("con los USD acreditados compra HYPE sin pasarse", hyp.length === 1 && Number(hyp[0].volume) * Number(hyp[0].stop) * 1.004 <= 300 * 0.6502 * 0.998, JSON.stringify((await state()).spot.legs.map((l) => [l.asset, l.state, l.note, l.units, l.avg, l.fee])));
  await call("advance_purchase");
  check("una respuesta perdida no repite la orden", lim().filter((o) => o.pair === "HYPEUSD").length === 1 && (await state()).spot.legs.find((l) => l.asset === "HYPE").state === "open");
  fillLim("XBTAUD"); fillLim("HYPEUSD");
  const sp1 = (await call("advance_purchase")).data;
  check("informa lo que Kraken ejecutó", sp1.status === "active" && sp1.legs.filter((l) => l.state === "done").length === 3 && sp1.legs[3].state === "scheduled" && near(sp1.legs[0].units * sp1.legs[0].avg + sp1.legs[0].fee, 600), JSON.stringify(sp1.legs[0]));
  check("nunca vende cripto", lim().every((o) => o.type === "buy" || o.pair === "AUDUSD"));
  check("cancelar corta lo que falta", !(await call("cancel_purchase")).err && (await state()).spot.status === "cancelled" && openLim().length === 0);
  await call("propose_purchase", { orders: [{ asset: "ETH", amount_aud: 200 }] }); await decide("approve");
  check("cancelar retira la orden abierta de Kraken", openLim().length === 1 && (await post("/api/spot", { action: "cancel" })).ok && openLim().length === 0 && (await state()).spot.status === "cancelled");
  await post("/api/pause", { paused: false });
  mock.close();
}

await client.close(); await chatClient.close();
console.log(fails ? `\n${fails} fallas` : "\nTodo en orden");
process.exit(fails ? 1 : 0);
