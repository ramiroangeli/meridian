// Pruebas del chat de Agentes: qué va en cada canal y cómo se agrupan los cierres. Textos inventados.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const ctx = { window: {}, setInterval() {} };
vm.runInNewContext(readFileSync(new URL("../public/chat.js", import.meta.url), "utf8"), ctx);
const { pick, fold, lastMine } = ctx.window.Chat.calc;
let fails = 0;
const check = (n, c) => { console.log((c ? "ok   " : "FALLA") + " " + n); if (!c) fails++; };
const m = (id, from, to, k = "msg") => ({ id, from, to, k, at: "2026-01-01T00:00:00Z" });
const I = [m("1", "user", "A"), m("2", "A", "user", "run"), m("3", "B", "A", "run"), m("4", "B", "A", "run"), m("5", "A", "B", "task"), m("6", "B", "A", "run"), m("7", "B", "C"), m("8", "sistema", "F", "task"), m("9", "C", "user", "prop")];
const ids = (ch) => Array.from(pick(I, ch), (x) => x.id).join("");
check("reportes a Alma: solo ella y el equipo", ids("alma") === "3456");
check("entre agentes: sin la persona ni los cierres", ids("equipo") === "578");
check("con un agente: solo su charla con la persona", ids("A") === "12" && ids("C") === "9" && ids("B") === "");
const F = fold(pick(I, "alma"));
check("junta cierres seguidos y muestra el último", F.map((f) => f.m.id + ":" + f.prev.length).join() === "4:1,5:0,6:0");
check("el estado va en el último sin responder", lastMine([{ id: "1", pending: true }, { id: "2", pending: true }, { id: "3", answered: true }]) === "2" && lastMine([{ id: "1", answered: true }, { id: "2", answered: true }, { id: "3" }]) === "2" && lastMine([{ id: "3" }]) === null);
process.exit(fails ? 1 : 0);
