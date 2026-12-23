/*
 Meridiano · Chat de Agentes
 Muestra las conversaciones guardadas: tuyas con cada agente, entre agentes y lo que le reportan a Alma.
 Los datos llegan de /api/chat. Este archivo elige el canal, agrupa y dibuja.
*/
window.Chat = (function () {
  "use strict";
  var BOSS = "A";
  var root = null, x = null, data = null, error = "", chan = "alma", drafts = {}, open = {}, others = false, note = "", sending = false, waking = false, alt = false, conf = false, setup = null, cfg = "";

  /* ---------- cálculo ---------- */
  function isAgent(c) { return c !== "user" && c !== "sistema"; }
  // alma: todo lo que va y viene entre Alma y el equipo. equipo: agentes entre sí. Un código: tu charla con ese agente.
  function pick(items, ch) {
    return items.filter(function (m) {
      var mine = m.from === "user" || m.to === "user";
      if (ch === "alma") return !mine && (m.from === BOSS || m.to === BOSS);
      if (ch === "equipo") return !mine && m.k !== "run";
      return mine && (m.from === ch || m.to === ch);
    });
  }
  // Varios cierres de turno seguidos del mismo agente se muestran como uno, el último.
  function fold(list) {
    var out = [];
    list.forEach(function (m) {
      var p = out[out.length - 1];
      if (m.k === "run" && p && p.m.k === "run" && p.m.from === m.from) { p.prev.push(p.m); p.m = m; }
      else out.push({ m: m, prev: [] });
    });
    return out;
  }
  // El mensaje tuyo que lleva el estado: el último sin responder o, si no queda ninguno, el último que escribiste.
  function lastMine(list) {
    var L = list.filter(function (m) { return m.pending; });
    if (!L.length) L = list.filter(function (m) { return m.answered; });
    return L.length ? L[L.length - 1].id : null;
  }
  function dayKey(iso) { var d = new Date(iso); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }

  /* ---------- dibujo ---------- */
  var KIND = { task: "Tarea", run: "Cierre de turno", prop: "Propuesta" };
  var ST = {
    task: { open: ["En bandeja", "info"], in_progress: ["En curso", "info"], blocked: ["Bloqueada", "crit"], done: ["Hecha", "good"], cancelled: ["Cancelada", "idle"], cancelled_user: ["La cancelaste", "idle"] },
    reply: { done: ["Resuelta", "good"], blocked: ["Trabada", "crit"] },
    run: { done: ["Completado", "good"], wait: ["Espera datos", "warn"], appr: ["Dejó una propuesta", "warn"], err: ["Con error", "crit"] },
    prop: { pending: ["Espera tu decisión", "warn"], approved: ["La aprobaste", "good"], rejected: ["La rechazaste", "idle"], postponed: ["La pospusiste", "idle"] }
  };
  function agent(c) { return x.agents.filter(function (a) { return a.c === c; })[0]; }
  function first(c) { return x.who(c).split(" ")[0]; }
  function face(c) {
    var n = x.who(c).split(" ");
    return '<span class="ch-face" style="--c:' + (c === "user" ? "var(--ink)" : x.color(c)) + '" aria-hidden="true">' + x.esc(n[0].charAt(0) + (n[1] || "").charAt(0)) + "</span>";
  }
  function hour(iso) { return new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }); }
  function day(iso) {
    var now = new Date(), y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), k = dayKey(iso);
    if (k === dayKey(now)) return "Hoy"; if (k === dayKey(y)) return "Ayer";
    var d = new Date(iso), o = { weekday: "long", day: "numeric", month: "long" }; if (d.getFullYear() !== now.getFullYear()) o.year = "numeric";
    var s = d.toLocaleDateString("es-AR", o); return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function body(m) {
    var s = ST[m.k] && ST[m.k][m.st];
    return (m.title ? '<p class="ch-t">' + (m.k === "reply" ? "Sobre “" + x.esc(m.title) + "”" : x.esc(m.title)) + "</p>" : "") + (m.text ? '<p class="ch-b">' + x.esc(m.text) + "</p>" : "") +
      (KIND[m.k] || s ? '<p class="ch-m">' + (KIND[m.k] ? "<span>" + KIND[m.k] + "</span>" : "") + (s ? x.pill(s[0], s[1]) : "") + (m.k === "prop" && m.st === "pending" ? '<a href="#decisiones">Decidir</a>' : "") + "</p>" : "");
  }
  // Bajo tu último mensaje: si Claude ya fue avisado, si está contestando, si falló o si ya respondió.
  function wait(m) {
    if (m.id !== lastMine(pick(data.items, chan))) return "";
    if (m.answered) return '<p class="ch-s ok">Respondido</p>';
    var w = data.wake || {}, n = x.esc(first(m.to)), retry = '<button type="button" class="btn small" data-wake' + (waking ? " disabled" : "") + ">", see = w.url ? '<a href="' + x.esc(w.url) + '" target="_blank" rel="noopener">Ver en Claude</a>' : "";
    var t = {
      queued: ["Enviado. En unos segundos se le avisa a Claude."],
      sent: ["Claude ya recibió el aviso y está arrancando.", see],
      working: ['<i class="ch-dots" aria-hidden="true"><i></i><i></i><i></i></i>' + n + " está leyendo y preparando la respuesta.", see],
      failed: ["<b>No contestó.</b> " + x.esc(w.note || ""), retry + "Reintentar</button>" + see],
      idle: ["Guardado. Avisando a Claude.", retry + "Pedir respuesta</button>"],
      paused: ["Guardado. Los agentes están en pausa."]
    }[m.wait] || ["Guardado. " + n + " todavía no respondió."];
    return '<p class="ch-s ' + (m.wait || "off") + '">' + "<span>" + t[0] + "</span>" + (t[1] || "") + "</p>";
  }
  function bubble(e) {
    var m = e.m, mine = m.from === "user", dm = chan !== "alma" && chan !== "equipo";
    var head = "<b>" + x.esc(x.who(m.from)) + "</b>" + (dm ? "" : ' <span aria-hidden="true">→</span><span class="ch-sr"> a </span> ' + x.esc(x.who(m.to)));
    return '<li class="ch-i' + (mine ? " me" : "") + '">' + (mine ? "" : face(m.from)) + '<div class="ch-w"><p class="ch-h">' + head + " <time datetime=\"" + m.at + '">' + hour(m.at) + "</time>" + (m.src === "claude" ? "<span>charla en Claude</span>" : "") + '</p><div class="ch-c">' + body(m) + "</div>" +
      (m.pending || m.answered ? wait(m) : "") +
      (e.prev.length ? '<button type="button" class="ch-more" data-prev="' + m.id + '" aria-expanded="' + !!open[m.id] + '">' + (open[m.id] ? "Ocultar anteriores" : e.prev.length + (e.prev.length === 1 ? " cierre anterior" : " cierres anteriores")) + "</button>" +
        (open[m.id] ? '<ul class="ch-prev">' + e.prev.slice().reverse().map(function (p) { return "<li><time>" + day(p.at) + ", " + hour(p.at) + "</time>" + x.esc(p.text) + "</li>"; }).join("") + "</ul>" : "") : "") + "</div></li>";
  }
  var EMPTY = {
    alma: "Todavía nadie le reportó nada a Alma. Acá aparece el cierre de cada turno y lo que se escriben con ella.",
    equipo: "Los agentes todavía no hablaron entre sí. Acá aparecen las tareas que se pasan y los mensajes que se mandan."
  };
  function log() {
    if (!data) return '<p class="ch-none">' + (error ? x.esc(error) : "Cargando conversaciones…") + "</p>";
    var L = fold(pick(data.items, chan));
    if (!L.length) return '<p class="ch-none">' + (EMPTY[chan] || "Todavía no hay nada guardado con " + x.esc(x.who(chan)) + ". Las charlas que tuviste en Claude antes de esta pantalla no quedaron registradas en Meridiano.") + "</p>";
    var last = "";
    return (error ? '<p class="ch-none">' + x.esc(error) + "</p>" : "") + '<ol class="ch-l">' + L.map(function (e) { var k = dayKey(e.m.at), h = k !== last ? '<li class="ch-d">' + day(e.m.at) + "</li>" : ""; last = k; return h + bubble(e); }).join("") + "</ol>";
  }
  function row(id, icon, name, sub, last) {
    var n = data ? pick(data.items, id).filter(function (m) { return m.pending; }).length : 0;
    return '<button type="button" data-chan="' + id + '" aria-pressed="' + (chan === id) + '">' + icon + "<span><b>" + x.esc(name) + "</b><small>" + x.esc(last || sub) + "</small></span>" + (n ? '<i class="ch-n" title="Sin responder">' + n + "</i>" : "") + "</button>";
  }
  function list() {
    var lastOf = function (id) { var L = data ? pick(data.items, id) : [], m = L[L.length - 1]; return m ? { at: m.at, t: (m.from === "user" ? "Vos: " : isAgent(id) && id.length === 1 ? "" : first(m.from) + ": ") + (m.title && m.k !== "reply" ? m.title : m.text) } : null; };
    var A = x.agents.map(function (a) { return { a: a, l: lastOf(a.c) }; });
    var act = A.filter(function (r) { return r.l || r.a.c === BOSS || r.a.st !== "idea" || r.a.c === chan; }), rest = A.filter(function (r) { return act.indexOf(r) < 0; });
    act.sort(function (p, q) { return (q.a.c === BOSS) - (p.a.c === BOSS) || (p.l && q.l ? (p.l.at < q.l.at ? 1 : -1) : p.l ? -1 : q.l ? 1 : 0); });
    var one = function (r) { return row(r.a.c, face(r.a.c), r.a.p, r.a.title, r.l && r.l.t); }, la = lastOf("alma"), le = lastOf("equipo");
    return "<h3>Del equipo</h3>" + row("alma", '<span class="ch-face sq" aria-hidden="true">↑</span>', "Reportes a Alma", "Dirección", la && la.t) + row("equipo", '<span class="ch-face sq" aria-hidden="true">⇄</span>', "Entre agentes", "Tareas y mensajes", le && le.t) +
      "<h3>Con vos</h3>" + act.map(one).join("") +
      (rest.length ? '<button type="button" class="ch-more" data-others aria-expanded="' + others + '">' + (others ? "Ocultar puestos sin actividad" : rest.length + " puestos sin actividad") + "</button>" + (others ? rest.map(one).join("") : "") : "");
  }
  function ask(c) { return "Ponete en el rol de " + x.who(c) + " en Meridiano (agente " + c + ") y respondé mis mensajes."; }
  function head() {
    var t = chan === "alma" ? ["Reportes a Alma", "Lo que el equipo le informa a Alma Reyes, Dirección, y lo que ella les pide."] : chan === "equipo" ? ["Entre agentes", "Las tareas y los mensajes que se pasan entre ellos."] : [x.who(chan), (agent(chan) || {}).title || ""];
    return "<h2>" + x.esc(t[0]) + '</h2><p class="sub">' + x.esc(t[1]) + (data && data.partial ? " Se muestra lo más reciente." : "") + "</p>";
  }
  function composer() {
    if (chan === "alma" || chan === "equipo") return '<p class="ch-foot">Esta conversación es solo de lectura. Para intervenir, escribile a un agente.</p>';
    var n = first(chan), auto = data && data.wake && data.wake.cfg === "on", bad = data && data.wake && data.wake.cfg === "bad", vac = (agent(chan) || {}).st === "idea";
    var ask1 = '<p class="ch-ask"><q>' + x.esc(ask(chan)) + '</q> <button type="button" class="btn small" data-copy>Copiar pedido</button></p>';
    return '<form id="chatForm"><label class="ch-sr" for="ch-text">Mensaje para ' + x.esc(n) + '</label><textarea id="ch-text" rows="2" maxlength="2000" placeholder="Escribile a ' + x.esc(n) + '">' + x.esc(drafts[chan] || "") + '</textarea><button class="btn primary" type="submit"' + (sending ? " disabled" : "") + ">Enviar</button></form>" +
      '<div class="ch-foot">' + (auto
        ? "<p><b>" + (x.paused ? x.esc(n) + " no contesta ahora: los agentes están en pausa.</b>" : "La respuesta llega acá, en unos minutos.</b> Cada respuesta usa tu plan de Claude.") + (vac ? " Este puesto está sin activar: responde consultas, pero no trabaja por su cuenta." : "") + '</p><details class="ch-alt"' + (alt ? " open" : "") + "><summary>Pedirlo a mano desde Claude</summary>" + ask1 + "</details>"
        : "<p><b>" + (bad ? "Las respuestas automáticas están mal configuradas.</b> " + x.esc((data.wake.problems || []).join(" ")) + " Corregilo en Vercel y volvé a desplegar" : x.esc(n) + " no contesta al instante.</b> Lee tus mensajes cuando trabaja desde tu Claude" + (x.paused ? ", y ahora los agentes están en pausa" : "")) + ". Para que responda ahora, pegá este pedido en Claude:</p>" + ask1) +
      (auto ? "" : config()) + '<p id="ch-msg" role="status">' + x.esc(note) + "</p></div>";
  }

  // Lo que hay que copiar para crear la tarea en Claude. Se pide recién al abrirlo.
  function config() {
    var off = setup ? "" : " disabled";
    return '<details class="ch-alt ch-conf"' + (conf ? " open" : "") + '><summary>Configurar las respuestas automáticas</summary><p class="ch-ask"><button type="button" class="btn small" data-cfg="path"' + off + '>Copiar dirección del conector</button> <button type="button" class="btn small" data-cfg="prompt"' + off + ">Copiar instrucciones de la tarea</button></p><p>La dirección lleva una clave: pegala solo en Claude. Ese conector lee, propone y contesta; no puede operar.</p></details>";
  }
  function loadSetup() {
    if (setup) return;
    fetch("/api/chat/setup", { credentials: "same-origin" }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error); setup = j; [].forEach.call(root.querySelectorAll("[data-cfg]"), function (b) { b.disabled = false; }); }); }).catch(function (e) { say(e.message || "No se pudo leer la configuración."); });
  }
  function copy(text) { return navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(); }

  /* ---------- actualización: el cuadro de texto no se toca mientras se escribe ---------- */
  function el(id) { return root.querySelector("#" + id); }
  function bottom() { var b = el("ch-log"); b.scrollTop = b.scrollHeight; }
  function draw(all, toEnd) {
    if (!root || !root.isConnected) return;
    if (all || !el("ch-log")) {
      root.innerHTML = '<div class="chat panel"><nav class="ch-list" id="ch-list" aria-label="Conversaciones"></nav><section class="ch-main"><header id="ch-head"></header><div id="ch-log" class="ch-log" tabindex="0" role="region" aria-label="Mensajes"></div><footer id="ch-comp">' + composer() + "</footer></section></div>";
      toEnd = true;
    }
    var b = el("ch-log"), top = b.scrollTop, near = b.scrollHeight - top - b.clientHeight < 60, f = document.activeElement, ch = f && f.dataset ? f.dataset.chan : null;
    el("ch-head").innerHTML = head(); el("ch-list").innerHTML = list(); b.innerHTML = log();
    if (ch) { var again = root.querySelector('[data-chan="' + ch + '"]'); if (again) again.focus({ preventScroll: true }); }
    if (toEnd || near) bottom(); else b.scrollTop = top;
  }
  function say(t) { note = t; var m = el("ch-msg"); if (m) m.textContent = t; }
  function go(c) { if (c === chan) return; chan = c; note = ""; draw(true); var s = root.querySelector('[data-chan="' + c + '"]'); if (s) { s.focus({ preventScroll: true }); if (window.innerWidth <= 860) s.scrollIntoView({ block: "nearest", inline: "center" }); } }
  var lastText = "";
  function fetchAll(toEnd) {
    return fetch("/api/chat", { credentials: "same-origin" }).then(function (r) { if (r.status === 401) { location.href = "/login"; return null; } if (!r.ok) throw new Error(); return r.text(); }).then(function (t) {
      if (t === null || (t === lastText && !error)) return; lastText = t; data = JSON.parse(t); error = "";
      var c = (data.wake || {}).cfg || "", typing = document.activeElement && document.activeElement.id === "ch-text";
      if (c !== cfg && !typing) { cfg = c; draw(true); } else draw(false, toEnd);
    }).catch(function () { var e = "No se pudieron leer las conversaciones. Se vuelve a probar en unos segundos."; if (error !== e) { error = e; draw(); } });
  }
  function click(e) {
    var c = e.target.closest("[data-chan]"), p = e.target.closest("[data-prev]");
    if (c) go(c.dataset.chan);
    else if (p) { open[p.dataset.prev] = !open[p.dataset.prev]; draw(); var b = root.querySelector('[data-prev="' + p.dataset.prev + '"]'); if (b) b.focus({ preventScroll: true }); }
    else if (e.target.closest("[data-others]")) { others = !others; draw(); root.querySelector("[data-others]").focus({ preventScroll: true }); }
    else if (e.target.closest("[data-wake]")) rewake();
    else if (e.target.closest(".ch-conf summary")) { conf = !conf; if (conf) loadSetup(); setTimeout(bottom, 0); }
    else if (e.target.closest(".ch-alt summary")) { alt = !alt; setTimeout(bottom, 0); }
    else if (e.target.closest("[data-cfg]")) { var k = e.target.closest("[data-cfg]").dataset.cfg; copy(k === "path" ? location.origin + setup.path : setup.prompt).then(function () { say(k === "path" ? "Dirección copiada. Pegala solo en Claude." : "Instrucciones copiadas."); }, function () { say("No se pudo copiar. Probá desde otro navegador."); }); }
    else if (e.target.closest("[data-copy]")) copy(ask(chan)).then(function () { say("Copiado. Pegalo en tu Claude."); }, function () { say("No se pudo copiar. Seleccioná el texto del pedido."); });
  }
  function rewake() {
    if (waking) return;
    waking = true; draw(); say("Avisando a Claude…");
    var end = function (msg) { waking = false; say(msg); lastText = ""; return fetchAll(); };
    fetch("/api/chat/wake", { method: "POST", credentials: "same-origin" }).then(function (r) {
      if (r.status === 401) { location.href = "/login"; return; }
      return r.json().then(function (j) { return end(r.ok ? "" : j.error || "No se pudo avisar a Claude."); });
    }).catch(function () { return end("No se pudo conectar. Probá de nuevo."); });
  }
  function submit(e) {
    e.preventDefault(); e.stopPropagation(); if (sending) return;
    var to = chan, t = (drafts[to] || "").trim(), btn = root.querySelector("#chatForm button"); if (!t) { say("Escribí un mensaje."); return; }
    sending = true; btn.disabled = true; say("Enviando…");
    var end = function (msg) { sending = false; var b = root.querySelector("#chatForm button"); if (b) b.disabled = false; if (chan === to) say(msg); };
    fetch("/api/chat", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: to, body: t }) }).then(function (r) {
      if (r.status === 401) { location.href = "/login"; return; }
      return r.json().then(function (j) {
        if (!r.ok) { end(j.error || "No se pudo enviar. Probá de nuevo."); return; }
        if ((drafts[to] || "").trim() === t) drafts[to] = "";
        if (chan === to) el("ch-text").value = drafts[to];
        end(""); return fetchAll(true);
      });
    }).catch(function () { end("No se pudo conectar. Tu mensaje sigue acá: probá de nuevo."); });
  }
  function mount(node, ctx) {
    root = node; x = ctx;
    if (chan.length === 1 && !agent(chan)) chan = "alma";
    root.addEventListener("click", click); root.addEventListener("submit", submit);
    root.addEventListener("input", function (e) { if (e.target.id === "ch-text") drafts[chan] = e.target.value; });
    root.addEventListener("keydown", function (e) { if (e.target.id === "ch-text" && e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.form.requestSubmit(); } });
    draw(true); fetchAll(true);
  }
  // Mientras se espera una respuesta se mira más seguido.
  var ticks = 0;
  function busy() { return !!data && data.items.some(function (m) { return m.wait === "queued" || m.wait === "sent" || m.wait === "working"; }); }
  setInterval(function () { ticks++; if (root && root.isConnected && !document.hidden && (ticks % 4 === 0 || busy())) fetchAll(); }, 4000);
  // Datos nuevos del tablero: actualiza estados y la pausa sin tocar lo que se está escribiendo.
  function refresh(ctx) {
    if (!root || !root.isConnected) return false;
    var p = x.paused !== ctx.paused; x.agents = ctx.agents; x.paused = ctx.paused;
    var typing = document.activeElement && document.activeElement.id === "ch-text";
    if (p && !typing) draw(true); else draw();
    return true;
  }
  return { mount: mount, refresh: refresh, open: function (c) { chan = c; note = ""; }, calc: { pick: pick, fold: fold, lastMine: lastMine } };
})();
