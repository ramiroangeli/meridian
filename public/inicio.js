/* Panel de inicio: lo primero que se ve al entrar. Recibe datos y utilidades del tablero en "x" y devuelve HTML; los gráficos se dibujan después, al ancho real. */
window.Inicio = (function () {
  "use strict";
  var DAY = 864e5, GROUPS = [
    ["Efectivo", "var(--s1)", ["Efectivo", "Stablecoins"]],
    ["ETF y acciones", "var(--s2)", ["ETF renta variable", "Acciones", "Renta fija"]],
    ["Bitcoin", "var(--s4)", ["Bitcoin"]],
    ["Otras cripto", "var(--s3)", ["Otras cripto"]]];
  var x, win = 0; // win: 0 = 7 días, 1 = 30 días
  var ts = function (d) { return Date.parse(d + "T00:00:00Z"); };
  function dfmt(d, o) { return new Intl.DateTimeFormat("es-AR", Object.assign({ timeZone: "UTC" }, o)).format(new Date(typeof d === "number" ? d : ts(d))); }
  var dShort = function (d) { return dfmt(d, { day: "numeric", month: "short" }); };
  var dMonth = function (d) { return dfmt(d, { month: "short", year: "2-digit" }); };
  var dLong = function (d) { return dfmt(d, { day: "numeric", month: "long", year: "numeric" }); };
  function signed(v) { return (Math.abs(x.conv(v)) < 0.5 ? "" : v > 0 ? "+" : "−") + x.money(Math.abs(v)); }
  function tone(v) { return Math.abs(v) < 0.5 ? "" : v > 0 ? "up" : "down"; }
  function compact(v) { var a = Math.abs(v); return a >= 1e4 ? (v < 0 ? "-" : "") + x.nf(a / 1e3, a % 1e3 ? 1 : 0) + " mil" : x.nf(v, 0); }
  function panel(span, title, sub, body, more) { return '<section class="panel d' + span + '"><header><h2>' + title + "</h2>" + (more || "") + "</header>" + (sub ? '<p class="sub">' + sub + "</p>" : "") + body + "</section>"; }
  function table(head, rows) { return '<details><summary>Ver como tabla</summary><div class="scroll dtable"><table><tr>' + head.map(function (h, i) { return "<th" + (i ? ' class="r"' : "") + ">" + h + "</th>"; }).join("") + "</tr>" + rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return "<td" + (i ? ' class="r num"' : "") + ">" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</table></div></details>"; }
  function niceStep(span, n) { var s = Math.pow(10, Math.floor(Math.log10(span / n || 1))), k = span / n / s; return s * (k > 5 ? 10 : k > 2 ? 5 : k > 1 ? 2 : 1); }

  /* ---------- bloques ---------- */
  function hero() {
    var P = x.panel, cfg = x.plan.config, tot = x.assets, pc = P.pace, prop = !x.plan.confirmed;
    var goal = !cfg.capital ? '<a href="#plan">Definí tu meta de capital</a> para ver el camino.'
      : pc && pc.missing <= 0 ? "Llegaste a la meta de " + x.money(cfg.capital) + "."
      : "Faltan <b>" + x.money(cfg.capital - P.own) + "</b> para " + x.money(cfg.capital) + (cfg.until ? " el " + dLong(cfg.until) : "") + (pc && pc.perMonth ? ": unos <b>" + x.money(pc.perMonth) + "</b> por mes." : ".");
    return '<section class="panel d8 hero"><div class="hero-top"><div><p class="k">Capital propio</p><p class="big">' + x.money(P.own) + '</p><p class="sub">' + (Math.abs(tot - P.own) >= 1 ? x.money(tot) + " en total, con la reserva de impuestos y los pesos" : "Todo lo que tenés cargado") + "</p></div>" +
      '<div class="aim"><p class="k">Tu objetivo ' + (prop && (cfg.statement || cfg.capital) ? x.pill("Propuesto, sin confirmar", "warn", "▲") : "") + "</p>" + (cfg.statement ? '<p class="say">' + x.esc(cfg.statement) + "</p>" : '<p class="say"><a href="#plan">Escribí tu objetivo en Plan</a></p>') + "<p>" + goal + "</p></div></div>" +
      '<div class="chart" id="ch-own"></div>' + (P.history.length > 1 ? table(["Día", "Capital propio, " + x.base], P.history.slice().reverse().map(function (h) { return [dShort(h.d), x.nf(x.conv(h.v), 0)]; })) : "") + "</section>";
  }
  function todo() {
    var T = x.panel.todo, G = { urg: ["crit", "!"], rev: ["warn", "▲"], sum: ["info", "i"] }, N = { urg: "Urgente", rev: "Para revisar", sum: "Cuando puedas" };
    return panel(4, "Para decidir", "", T.length ? '<ul class="todo">' + T.slice(0, 7).map(function (t) {
      return '<li><a href="#' + t.href + '"><span class="ic ' + G[t.lvl][0] + '" role="img" aria-label="' + N[t.lvl] + '" title="' + N[t.lvl] + '">' + G[t.lvl][1] + "</span><span><b>" + x.esc(t.t) + "</b><small>" + x.esc(t.d) + "</small></span>" + (t.aud ? '<span class="num nw">' + x.money(t.aud) + "</span>" : "") + "</a></li>";
    }).join("") + "</ul>" + (T.length > 7 ? '<p class="sub">Y ' + (T.length - 7) + " más.</p>" : "") : x.empty("No hay nada pendiente."), T.length ? '<span class="cnt num">' + T.length + "</span>" : "");
  }
  function goals() {
    var c = x.plan.calc, cfg = x.plan.config, S = x.plan.saving, now = x.panel.today.slice(0, 7), sv = S.filter(function (r) { return r.month === now; })[0], last = sv || S[0];
    function cell(n, v, share, note, state, mark) {
      return '<div class="goal"><p class="k">' + n + '</p><p class="v">' + v + "</p>" + (share === null ? '<div class="gt none"></div>' : '<div class="gt" role="img" aria-label="' + x.esc(n) + ": " + x.pct(share) + '"><i class="' + state + '" style="width:' + Math.min(100, Math.max(0, share * 100)).toFixed(1) + '%"></i>' + (mark ? '<b style="left:' + mark + '%"></b>' : "") + "</div>") + "<small>" + note + "</small></div>";
    }
    var e = c.emergency, cr = c.crypto, off = c.mix.rows.slice().sort(function (a, b) { return Math.abs(b.diff) - Math.abs(a.diff); })[0], cap = cfg.capital, over = cr.room !== null && cr.room < 0;
    var scale = cr.cap ? Math.max(cr.cap * 1.6, cr.share * 110) : 0;
    return '<section class="goals d12" aria-label="Avance de tus metas">' +
      cell("Capital propio", cap ? x.pct(x.panel.own / cap) : "–", cap ? x.panel.own / cap : null, cap ? "de " + x.money(cap) : "Sin meta definida", "") +
      cell("Reserva de emergencia", x.money(e.have), e.target ? e.have / e.target : null, e.target === null ? "Sin monto objetivo" : e.missing > 1 ? "Faltan " + x.money(e.missing) + " para " + x.money(e.target) : "✓ Completa", e.missing > 1 ? "" : "ok") +
      cell("Reserva de impuestos", x.money(c.by.tax), x.liabs > 0 ? c.by.tax / x.liabs : null, x.liabs > 0 ? "de " + x.money(x.liabs) + " estimados" : "Falta el monto que confirme tu contador", x.liabs > 0 && c.by.tax >= x.liabs ? "ok" : "") +
      cell("Ahorro de " + dfmt((last ? last.month : now) + "-01", { month: "long" }), last ? x.money(last.amount) : "Sin medir", last && cfg.saving ? last.amount / cfg.saving : null, cfg.saving ? "Meta: " + x.money(cfg.saving) + " por mes" : "Sin meta mensual", last && cfg.saving && last.amount >= cfg.saving ? "ok" : "") +
      cell("Cripto sobre el total", x.pct(cr.share), cr.cap ? cr.share * 100 / scale : null, cr.cap ? (over ? "▲ Se pasa del tope de " : "✓ Dentro del tope de ") + x.nf(cr.cap, 0) + "%" : "Sin tope definido", over ? "bad" : "ok", cr.cap ? cr.cap / scale * 100 : 0) +
      cell(off ? "Peso de " + x.esc(off.name) : "Reparto de ETF", off && c.mix.total ? x.pct(off.share) : "–", off && c.mix.total ? off.share : null, off ? "Objetivo " + x.nf(off.pct, 0) + "%, el grupo más desviado" : "Definí el reparto en Plan", "", off ? off.pct : 0) + "</section>";
  }
  function split() {
    var tot = x.assets, g = GROUPS.map(function (G) { return { n: G[0], c: G[1], v: x.sum(x.accounts.filter(function (a) { return G[2].indexOf(a.cls) >= 0; }), function (a) { return a.aud; }) }; });
    var bar = '<div class="seg" role="img" aria-label="' + g.map(function (i) { return i.n + " " + x.pct(i.v / tot); }).join(", ") + '">' + g.filter(function (i) { return i.v > 0; }).map(function (i) { var s = i.v / tot; return '<span style="flex:' + s + " 1 0;background:" + i.c + '" title="' + i.n + ": " + x.money(i.v) + '">' + (s > 0.12 ? x.nf(s * 100, 0) + "%" : "") + "</span>"; }).join("") + "</div>";
    return panel(4, "En qué está", "Sobre " + x.money(tot) + " en total.", bar + '<div class="rows">' + g.map(function (i) { return '<div><span><i style="background:' + i.c + '"></i>' + i.n + '</span><span class="num">' + x.money(i.v) + '</span><span class="num m">' + x.pct(i.v / tot) + "</span></div>"; }).join("") + "</div>");
  }
  function where() {
    var FI = ["AUD", "USD", "EUR", "ARS", "GBP"], m = {}, cols = {}, tot = x.assets;
    x.accounts.forEach(function (a) { if (a.aud < 0.5) return; var c = FI.indexOf(a.cur) >= 0 ? a.cur : "Cripto"; if (a.cls === "Bitcoin" || a.cls === "Otras cripto") c = "Cripto"; cols[c] = (cols[c] || 0) + a.aud; m[a.zone] = m[a.zone] || {}; m[a.zone][c] = (m[a.zone][c] || 0) + a.aud; });
    var C = FI.concat("Cripto").filter(function (c) { return cols[c]; }), Z = x.zones.filter(function (z) { return m[z.id]; }), top = Math.max.apply(null, Z.map(function (z) { return Math.max.apply(null, C.map(function (c) { return m[z.id][c] || 0; })); }));
    return panel(4, "Dónde está", "Por país de la cuenta y moneda del saldo, en % del total.", '<div class="scroll"><table class="heat"><tr><th></th>' + C.map(function (c) { return "<th>" + c + "</th>"; }).join("") + "</tr>" + Z.map(function (z) {
      return "<tr><th>" + z.name + '<small data-tz="' + z.tz + '">' + x.clock(z.tz) + "</small></th>" + C.map(function (c) { var v = m[z.id][c] || 0; return v ? '<td style="--a:' + (12 + 68 * v / top).toFixed(0) + '%" title="' + z.name + ", " + c + ": " + x.money(v) + '">' + (v / tot < 0.01 ? "&lt;1" : x.nf(v / tot * 100, 0)) + "</td>" : '<td class="no">·</td>'; }).join("") + "</tr>"; }).join("") +
      "<tr class=\"tot\"><th>Total</th>" + C.map(function (c) { return "<td>" + (cols[c] / tot < 0.01 ? "&lt;1" : x.nf(cols[c] / tot * 100, 0)) + "</td>"; }).join("") + "</tr></table></div>");
  }
  function mix() {
    var M = x.plan.calc.mix, rows = M.rows, body;
    if (!rows.length || !M.total) body = x.empty('Definí el reparto y detallá tus posiciones en <a href="#plan">Plan</a>.');
    else {
      var top = Math.max.apply(null, rows.map(function (r) { return Math.max(r.share, r.pct / 100); })) * 1.08;
      body = '<div class="bul">' + rows.concat(M.outside > 0.5 ? [{ name: x.plan.outside, share: M.outside / M.total, pct: 0, aud: M.outside, diff: M.outside }] : []).map(function (r) {
        return '<div title="' + x.esc(r.name) + ": " + x.money(r.aud) + ", objetivo " + x.nf(r.pct, 0) + '%"><p><span>' + x.esc(r.name) + '</span><span class="num">' + x.pct(r.share) + '</span></p><div class="gt"><i style="width:' + (r.share / top * 100).toFixed(1) + '%"></i>' + (r.pct ? '<b style="left:' + (r.pct / 100 / top * 100).toFixed(1) + '%"></b>' : "") + "</div><small>" + (r.pct ? "Objetivo " + x.nf(r.pct, 0) + "% · " : "") + (Math.abs(r.diff) < 1 ? "En objetivo" : r.diff < 0 ? "Faltan " + x.money(-r.diff) : "Sobran " + x.money(r.diff)) + "</small></div>"; }).join("") + "</div>";
    }
    return panel(4, "ETF y acciones: hoy contra objetivo", rows.length && M.total ? "La marca vertical es el objetivo." : "", body);
  }
  function change() {
    var c = x.panel.change[win], tabs = '<span class="tabs" role="group" aria-label="Período">' + [7, 30].map(function (n, i) { return '<button type="button" data-win="' + i + '" aria-pressed="' + (i === win) + '">' + n + " días</button>"; }).join("") + "</span>";
    if (!c.rows.length) return panel(4, "Qué cambió", "", x.empty("Todavía no hay un saldo anterior para comparar."), tabs);
    var d = c.price + c.moves, rows = c.rows.filter(function (r) { return Math.abs(r.price + r.moves) >= 0.5; }).slice(0, 5), top = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.price + r.moves); }).concat(1));
    return panel(4, "Qué cambió", "Desde el " + dShort(c.from) + ". Mide el " + x.nf(c.covered * 100, 0) + "% de tu patrimonio: solo cuentas con un dato antes y otro después.",
      '<p class="mid ' + tone(d) + '">' + signed(d) + '</p><div class="pair"><span>Por precio y cambio<b class="num">' + signed(c.price) + "</b></span><span>Por movimientos<b class=\"num\">" + signed(c.moves) + "</b></span></div>" +
      '<div class="dv">' + rows.map(function (r) { var v = r.price + r.moves, w = (Math.abs(v) / top * 50).toFixed(1); return "<div><span>" + x.esc(r.n) + '</span><span class="ax"><i class="' + (v < 0 ? "neg" : "pos") + '" style="width:' + w + '%"></i></span><span class="num">' + signed(v) + "</span></div>"; }).join("") + "</div>", tabs);
  }
  function effect() {
    var E = x.panel.effect, last = E[E.length - 1];
    if (!E.length) return panel(8, "Cripto: qué hizo el mercado cada día", "", x.empty("Aparece con dos días seguidos de datos de Kraken."));
    var plus = E.filter(function (e) { return e.v > 0; }).length;
    return panel(8, "Cripto: qué hizo el mercado cada día", "Lo que ganó o perdió tu cripto de Kraken por precio, sin compras ni ventas. Subió " + plus + " de " + E.length + " días medidos; el último, " + signed(last.v) + ".", '<div class="chart" id="ch-eff"></div>' +
      table(["Día", x.base, "%"], E.slice().reverse().map(function (e) { return [dShort(e.d), signed(e.v), (e.p > 0 ? "+" : "") + x.pct(e.p)]; })));
  }
  function prices() {
    var P = x.panel.prices, val = {}; x.accounts.forEach(function (a) { val[a.cur] = (val[a.cur] || 0) + a.aud; });
    var K = Object.keys(P).filter(function (k) { return P[k].length > 1; }).sort(function (a, b) { return (val[b] || 0) - (val[a] || 0); }).slice(0, 6);
    if (!K.length) return "";
    return panel(12, "Precio de tus cripto", "En AUD, últimos 90 días con datos. Los huecos son días sin lectura.", '<div class="multi">' + K.map(function (k) { var a = P[k], p = a[a.length - 1].p, d = p / a[0].p - 1; return '<div><p><b>' + x.esc(k) + '</b><span class="num">' + x.nf(p, p < 10 ? 3 : p < 1000 ? 2 : 0) + '</span><span class="' + (d >= 0 ? "up" : "down") + ' num">' + (d >= 0 ? "▲ " : "▼ ") + x.pct(Math.abs(d)) + '</span></p><div class="chart" data-px="' + x.esc(k) + '"></div><small>Desde el ' + dShort(a[0].d) + "</small></div>"; }).join("") + "</div>");
  }
  function money() {
    if (!x.flow.m.length) return panel(12, "Tus gastos", "", '<div class="cta"><p>Falta tu CSV de Money Lover. Con él aparecen acá los gráficos de gasto por mes, por categoría y por día.</p><a class="btn primary" href="#caja">Subir el CSV en Caja</a></div>');
    var S = x.spending, C = x.panel.spendMonths, Ms = months(), cur = x.panel.today.slice(0, 7), done = Ms.filter(function (m) { return m.m !== cur; }), l = done[done.length - 1], prev = done.slice(0, -1), avg = prev.length ? x.sum(prev, function (m) { return m.e + m.d; }) / prev.length : 0, d = l && avg ? (l.e + l.d) / avg - 1 : null;
    var story = l ? "En " + dfmt(l.m + "-01", { month: "long" }) + " gastaste <b>" + x.money(l.e + l.d) + "</b>" + (d === null ? "." : Math.abs(d) < 0.03 ? ", igual que tu promedio anterior." : ", " + x.nf(Math.abs(d) * 100, 0) + "% " + (d > 0 ? "más" : "menos") + " que tu promedio anterior.") : "Hace falta un mes completo para comparar.";
    var top = S && S.rows.length ? S.rows[0].total : 0, all = S ? x.sum(S.rows, function (r) { return r.total; }) : 0;
    return panel(8, "Gastos e ingresos por mes", story, '<div class="chart" id="ch-mon"></div>' + table(["Mes", "Esencial", "Discrecional", "Ingreso"], Ms.slice().reverse().map(function (m) { return [dMonth(m.m + "-01"), x.money(m.e), x.money(m.d), x.money(m.i)]; }))) +
      panel(4, "En qué gastás", S && S.months ? "Promedio por mes, sobre " + S.months + (S.months === 1 ? " mes completo." : " meses completos.") : "", top ? '<div class="cat">' + S.rows.slice(0, 8).map(function (r) { return '<div title="' + (r.e ? "Esencial" : "Discrecional") + ", " + x.pct(r.total / all) + ' del gasto"><span>' + x.esc(r.c) + '</span><span class="gt"><i style="width:' + (r.total / top * 100).toFixed(1) + "%;background:var(--" + (r.e ? "s1" : "s2") + ')"></i></span><span class="num">' + x.money(r.total / S.months) + "</span></div>"; }).join("") + '</div><p class="sub">Total: ' + x.money(all / S.months) + ' por mes. <a href="#caja">Ver todas</a></p>' : x.empty("Hace falta un mes completo.")) +
      panel(8, "Cada categoría, mes a mes", "Más intenso es más gasto dentro de la misma categoría. Sirve para ver en qué mes se disparó cada una.", cats(C)) +
      panel(4, "Gasto día por día", "Últimas 26 semanas" + (x.panel.lastMove ? ", con datos hasta el " + dShort(x.panel.lastMove) : "") + ".", '<div class="chart" id="ch-cal"></div>' + peaks());
  }
  function peaks() {
    var P = x.panel.spend.filter(function (e) { return e.v > 0; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 4);
    return P.length ? '<p class="k" style="margin-top:14px">Los días de más gasto</p><div class="rows ag">' + P.map(function (e) { return "<div><span>" + dfmt(e.d, { weekday: "short", day: "numeric", month: "short" }) + '</span><span class="num">' + x.money(e.v) + "</span></div>"; }).join("") + "</div>" : "";
  }
  function months() {
    var o = {}; x.panel.spendMonths.forEach(function (r) { var m = o[r.m] = o[r.m] || { m: r.m, e: 0, d: 0, i: 0 }; if (r.k === "income") m.i += r.v; else m[r.e ? "e" : "d"] += -r.v; });
    return Object.keys(o).sort().map(function (k) { return o[k]; });
  }
  function cats(C) {
    var M = months().slice(-8).map(function (m) { return m.m; }), t = {}, v = {}; C.forEach(function (r) { if (r.k !== "expense" || M.indexOf(r.m) < 0) return; var c = r.c || "Sin categoría"; v[c] = v[c] || {}; v[c][r.m] = (v[c][r.m] || 0) - r.v; t[c] = (t[c] || 0) - r.v; });
    var K = Object.keys(t).filter(function (c) { return t[c] > 0; }).sort(function (a, b) { return t[b] - t[a]; }).slice(0, 9);
    if (!K.length) return x.empty("Todavía no hay gastos en estos meses.");
    return '<div class="scroll"><table class="heat wide"><tr><th></th>' + M.map(function (m) { return "<th>" + dfmt(m + "-01", { month: "short" }) + (m === x.panel.today.slice(0, 7) ? "*" : "") + "</th>"; }).join("") + "</tr>" + K.map(function (c) { var top = Math.max.apply(null, M.map(function (m) { return v[c][m] || 0; })); return "<tr><th>" + x.esc(c) + "</th>" + M.map(function (m) { var q = v[c][m] || 0; return q > 0 ? '<td class="num" style="--a:' + (8 + 62 * q / top).toFixed(0) + '%">' + x.nf(x.conv(q), 0) + "</td>" : '<td class="no">·</td>'; }).join("") + "</tr>"; }).join("") + '</table></div><p class="sub" style="margin:8px 0 0">En ' + x.base + "." + (M.indexOf(x.panel.today.slice(0, 7)) >= 0 ? " * Mes en curso, todavía incompleto." : "") + "</p>";
  }
  function fresh() {
    var g = {}; x.accounts.forEach(function (a) { var k = a.n.split(":")[0]; g[k] = g[k] || { n: k, age: 0, auto: !a.manual, aud: 0 }; g[k].age = Math.max(g[k].age, a.age); g[k].aud += a.aud; });
    var R = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.aud - a.aud; }), au = x.sum(R.filter(function (r) { return r.auto; }), function (r) { return r.aud; });
    return panel(8, "De cuándo es cada dato", x.pct(x.assets ? au / x.assets : 0) + " del total se actualiza solo. El resto vale lo que cargaste ese día.", '<div class="fresh">' + R.map(function (r) { var q = x.quality(r.age); return "<div><b>" + x.esc(r.n) + "</b>" + x.pill(r.auto ? "Automático" : "A mano", r.auto ? "info" : "idle") + '<span class="num">' + x.money(r.aud) + "</span><small>" + (q[1] === "good" ? "✓ " : q[1] === "idle" ? "" : "▲ ") + x.ageText(r.age) + (q[1] === "good" ? "" : ", " + q[0].toLowerCase()) + "</small></div>"; }).join("") + "</div>");
  }
  function team() {
    var A = x.agents.filter(function (a) { return a.last !== "nunca"; }).slice(0, 3), T = x.tasks.filter(function (t) { return t.st === "open" || t.st === "in_progress" || t.st === "blocked"; });
    return panel(4, "Tus agentes", "Leen este panel por el conector y dejan propuestas. Las decisiones y el dinero los manejás vos.", (A.length ? '<div class="rows ag">' + A.map(function (a) { return "<div><span>" + x.esc(a.p) + "<small>" + x.esc(a.task) + '</small></span><span class="m">' + x.esc(a.last) + "</span></div>"; }).join("") + "</div>" : x.empty("Ningún agente corrió todavía.")) + '<p class="sub"><a href="#tareas">' + T.length + (T.length === 1 ? " tarea abierta" : " tareas abiertas") + '</a> · <a href="#agentes">Ver el equipo</a></p>');
  }

  /* ---------- gráficos ---------- */
  function segs(a, val) { var out = [], cur = []; a.forEach(function (p, i) { if (i && (ts(p.d) - ts(a[i - 1].d)) / DAY > 3) { out.push(cur); cur = []; } cur.push(p); }); if (cur.length) out.push(cur); return out; }
  function line(seg, X, Y, v) { return seg.map(function (p, i) { return (i ? "L" : "M") + X(ts(p.d)).toFixed(1) + " " + Y(v(p)).toFixed(1); }).join(""); }
  function near(a, t) { var b = null; a.forEach(function (p) { if (!b || Math.abs(ts(p.d) - t) < Math.abs(ts(b.d) - t)) b = p; }); return b; }
  function own(box) {
    var P = x.panel, H = P.history.map(function (h) { return { d: h.d, v: x.conv(h.v), added: h.added }; }), cfg = x.plan.config, goal = cfg.capital && cfg.until && cfg.until > P.today ? { d: cfg.until, v: x.conv(cfg.capital) } : null;
    if (!H.length || (H.length < 2 && !goal)) { box.innerHTML = x.empty("La evolución aparece desde el segundo día con tus cuentas cargadas."); return; }
    var W = box.clientWidth, h = 230, L = 64, R = 18, T = 26, B = 26, a = H[0], z = H[H.length - 1], t0 = ts(a.d), t1 = goal ? ts(goal.d) : ts(z.d);
    var all = H.map(function (p) { return p.v; }).concat(goal ? [goal.v] : []), lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = Math.max((hi - lo) * 0.15, hi * 0.01), st = niceStep(hi - lo + 2 * pad, 4);
    lo = Math.floor((lo - pad) / st) * st; hi = Math.ceil((hi + pad) / st) * st;
    var X = function (t) { return L + (W - L - R) * (t - t0) / (t1 - t0); }, Y = function (v) { return T + (h - T - B) * (1 - (v - lo) / (hi - lo)); }, s = "";
    for (var g = lo; g <= hi + st / 2; g += st) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" stroke="var(--line)"/><text x="' + (L - 8) + '" y="' + (Y(g) + 4) + '" text-anchor="end">' + compact(g) + "</text>";
    var span = (t1 - t0) / DAY, n = Math.max(2, Math.min(7, Math.floor(W / 110)));
    for (var i = 0; i < n; i++) { var t = t0 + (t1 - t0) * i / (n - 1); s += '<text x="' + X(t) + '" y="' + (h - 6) + '" text-anchor="' + (i ? i === n - 1 ? "end" : "middle" : "start") + '">' + (span > 120 ? dMonth(t) : dShort(t)) + "</text>"; }
    if (goal) s += '<line x1="' + X(ts(z.d)) + '" y1="' + Y(z.v) + '" x2="' + X(t1) + '" y2="' + Y(goal.v) + '" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><circle cx="' + X(t1) + '" cy="' + Y(goal.v) + '" r="5" fill="var(--surface)" stroke="var(--s4)" stroke-width="2.5"/><text class="lbl" x="' + X(t1) + '" y="' + (Y(goal.v) - 12) + '" text-anchor="end">Meta ' + x.nf(goal.v, 0) + "</text>";
    segs(H).forEach(function (S) { if (S.length > 1) s += '<path d="' + line(S, X, Y, function (p) { return p.v; }) + "L" + X(ts(S[S.length - 1].d)) + " " + Y(lo) + "L" + X(ts(S[0].d)) + " " + Y(lo) + 'Z" fill="var(--s1)" opacity=".12"/><path d="' + line(S, X, Y, function (p) { return p.v; }) + '" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>'; });
    H.forEach(function (p) { if (p.added) s += '<circle cx="' + X(ts(p.d)) + '" cy="' + Y(p.v) + '" r="3.5" fill="var(--surface)" stroke="var(--s1)" stroke-width="2"/>'; });
    var hx = X(ts(z.d)), right = hx > W * 0.7;
    s += '<circle cx="' + hx + '" cy="' + Y(z.v) + '" r="5" fill="var(--s1)" stroke="var(--surface)" stroke-width="2"/><text class="lbl" x="' + (hx + (right ? -8 : 8)) + '" y="' + (Y(z.v) + (goal && goal.v > z.v ? 18 : -10)) + '" text-anchor="' + (right ? "end" : "start") + '">Hoy</text><circle class="dot" r="4" fill="var(--ink)" opacity="0"/>';
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Capital propio por día' + (goal ? " y camino hasta la meta" : "") + '">' + s + "</svg>" + (goal ? '<div class="legend"><span><i style="background:var(--s1)"></i>Capital medido</span><span><i class="dash"></i>Ritmo parejo hasta la meta, no es un pronóstico</span></div>' : "");
    var svg = box.querySelector("svg"), dot = svg.querySelector(".dot");
    x.tip(box, svg, function (fx) {
      if (fx < 0) { dot.setAttribute("opacity", 0); return null; }
      var t = t0 + (fx * W - L) / (W - L - R) * (t1 - t0), v, txt; if (t < t0 - 2 * DAY || t > t1 + 5 * DAY) return null;
      if (goal && t > ts(z.d) + (t1 - ts(z.d)) * 0.02) { t = Math.min(t, t1); v = z.v + (goal.v - z.v) * (t - ts(z.d)) / (t1 - ts(z.d)); txt = dShort(t) + " · ritmo a la meta"; }
      else { var p = near(H, t); t = ts(p.d); v = p.v; txt = dShort(p.d) + (p.added ? " · se cargaron " + p.added + (p.added === 1 ? " cuenta" : " cuentas") : ""); }
      dot.setAttribute("cx", X(t)); dot.setAttribute("cy", Y(v)); dot.setAttribute("opacity", 1);
      return { x: X(t) / W, y: Y(v) / h, html: txt + " <b>" + x.base + " " + x.nf(v, 0) + "</b>" };
    });
  }
  function eff(box) {
    var E = x.panel.effect, W = box.clientWidth, h = 190, L = 56, R = 8, T = 10, B = 24, v = E.map(function (e) { return x.conv(e.v); }), hi = Math.max.apply(null, v.concat(1)), lo = Math.min.apply(null, v.concat(-1)), st = niceStep(hi - lo, 4);
    hi = Math.ceil(hi / st) * st; lo = Math.floor(lo / st) * st;
    var t0 = ts(E[0].d), n = (ts(E[E.length - 1].d) - t0) / DAY + 1, bw = (W - L - R) / n, w = Math.max(2, Math.min(24, bw - 2)), X = function (d) { return L + bw * ((ts(d) - t0) / DAY + 0.5); }, Y = function (q) { return T + (h - T - B) * (1 - (q - lo) / (hi - lo)); }, s = "", lx = -99;
    for (var g = lo; g <= hi + st / 2; g += st) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" stroke="' + (Math.abs(g) < st / 2 ? "var(--muted)" : "var(--line)") + '"/><text x="' + (L - 8) + '" y="' + (Y(g) + 4) + '" text-anchor="end">' + compact(g).replace("-", "−") + "</text>";
    E.forEach(function (e, i) {
      var y0 = Y(0), y1 = Y(v[i]), H = Math.max(1, Math.abs(y1 - y0)), r = Math.min(4, H, w / 2), a = X(e.d) - w / 2, b = a + w, k = v[i] >= 0 ? -1 : 1, e1 = y0 + k * H;
      s += '<path d="M' + a + " " + y0 + "V" + (e1 - k * r) + "Q" + a + " " + e1 + " " + (a + r) + " " + e1 + "H" + (b - r) + "Q" + b + " " + e1 + " " + b + " " + (e1 - k * r) + "V" + y0 + 'Z" fill="var(--' + (v[i] >= 0 ? "pos" : "neg") + ')"/>';
      if (X(e.d) - lx > 62 && X(e.d) < W - 20) { lx = X(e.d); s += '<text x="' + lx + '" y="' + (h - 6) + '" text-anchor="middle">' + dShort(e.d) + "</text>"; }
      if (i && (ts(e.d) - ts(E[i - 1].d)) / DAY > 6) { var m = (X(e.d) + X(E[i - 1].d)) / 2; s += '<text x="' + m + '" y="' + (T + 12) + '" text-anchor="middle">sin datos</text>'; }
    });
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Ganancia o pérdida diaria de tu cripto por precio">' + s + "</svg>";
    x.tip(box, box.querySelector("svg"), function (fx) {
      if (fx < 0) return null; var t = t0 + ((fx * W - L) / bw - 0.5) * DAY, e = near(E, t); if (Math.abs(ts(e.d) - t) > 1.5 * DAY) return null;
      return { x: X(e.d) / W, y: Y(Math.max(0, x.conv(e.v))) / h, html: dShort(e.d) + " <b>" + signed(e.v) + "</b> · " + (e.p > 0 ? "+" : "") + x.pct(e.p) };
    });
  }
  function px(box) {
    var A = x.panel.prices[box.dataset.px], W = box.clientWidth, h = 74, t0 = ts(A[0].d), t1 = ts(A[A.length - 1].d), v = A.map(function (p) { return p.p; }), lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
    if (hi === lo) hi = lo + 1;
    var X = function (t) { return 5 + (W - 10) * (t - t0) / (t1 - t0 || 1); }, Y = function (q) { return 6 + (h - 12) * (1 - (q - lo) / (hi - lo)); }, s = "", z = A[A.length - 1];
    segs(A).forEach(function (S) { s += '<path d="' + line(S, X, Y, function (p) { return p.p; }) + '" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'; });
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Precio de ' + x.esc(box.dataset.px) + '">' + s + '<circle cx="' + X(t1) + '" cy="' + Y(z.p) + '" r="4" fill="var(--s1)" stroke="var(--surface)" stroke-width="2"/></svg>';
    x.tip(box, box.querySelector("svg"), function (fx) { if (fx < 0) return null; var p = near(A, t0 + (fx * W - 5) / (W - 10) * (t1 - t0)); return { x: X(ts(p.d)) / W, y: Y(p.p) / h, html: dShort(p.d) + " <b>AUD " + x.nf(p.p, p.p < 10 ? 3 : p.p < 1000 ? 2 : 0) + "</b>" }; });
  }
  function mon(box) {
    var A = months(), W = box.clientWidth, h = 220, L = 60, R = 8, T = 12, B = 24, hi = Math.max.apply(null, A.map(function (m) { return x.conv(Math.max(m.i, m.e + m.d)); }).concat(1)), st = niceStep(hi, 4), bw = (W - L - R) / A.length, w = Math.min(24, bw * 0.55), s = "";
    hi = Math.ceil(hi / st) * st; var Y = function (v) { return T + (h - T - B) * (1 - v / hi); };
    for (var g = 0; g <= hi + st / 2; g += st) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" stroke="var(--line)"/><text x="' + (L - 8) + '" y="' + (Y(g) + 4) + '" text-anchor="end">' + compact(g) + "</text>";
    A.forEach(function (m, i) {
      var cx = L + bw * (i + 0.5), e = x.conv(Math.max(0, m.e)), d = x.conv(Math.max(0, m.d)), now = m.m === x.panel.today.slice(0, 7) ? ' opacity=".55"' : "", inc = x.conv(m.i);
      if (e > 0) s += '<rect x="' + (cx - w / 2) + '" y="' + Y(e) + '" width="' + w + '" height="' + (Y(0) - Y(e)) + '" fill="var(--s1)"' + now + "/>";
      if (d > 0) s += '<rect x="' + (cx - w / 2) + '" y="' + Y(e + d) + '" width="' + w + '" height="' + Math.max(1, Y(e) - Y(e + d) - 2) + '" rx="3" fill="var(--s2)"' + now + "/>";
      if (inc > 0) s += '<line x1="' + (cx - w / 2 - 7) + '" x2="' + (cx + w / 2 + 7) + '" y1="' + Y(inc) + '" y2="' + Y(inc) + '" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/>';
      if (bw > 34 || i % 2 === 0) s += '<text x="' + cx + '" y="' + (h - 6) + '" text-anchor="middle">' + dfmt(m.m + "-01", { month: "short" }) + "</text>";
    });
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Gasto esencial, gasto discrecional e ingreso por mes">' + s + '</svg><div class="legend"><span><i style="background:var(--s1)"></i>Gasto esencial</span><span><i style="background:var(--s2)"></i>Gasto discrecional</span><span><i class="tick"></i>Ingreso</span></div>';
    x.tip(box, box.querySelector("svg"), function (fx) { if (fx < 0) return null; var i = Math.floor((fx * W - L) / bw), m = A[i]; if (!m) return null; return { x: (L + bw * (i + 0.5)) / W, y: Y(x.conv(Math.max(m.i, m.e + m.d))) / h + 0.12, html: dMonth(m.m + "-01") + " · esencial <b>" + x.money(m.e) + "</b><br>discrecional <b>" + x.money(m.d) + "</b><br>ingreso <b>" + x.money(m.i) + "</b>" }; });
  }
  function cal(box) {
    var M = {}, W = box.clientWidth, L = 26, T = 18, wk = 26, c = Math.min(20, (W - L) / wk), h = T + c * 7 + 4, end = ts(x.panel.today), dow = (new Date(end).getUTCDay() + 6) % 7, start = end - dow * DAY - (wk - 1) * 7 * DAY, s = "", lm = "";
    x.panel.spend.forEach(function (e) { if (e.v > 0) M[e.d] = e.v; });
    var vs = Object.keys(M).map(function (k) { return M[k]; }).sort(function (a, b) { return a - b; }), q = function (p) { return vs[Math.min(vs.length - 1, Math.floor(vs.length * p))]; }, cut = vs.length ? [q(.25), q(.5), q(.75)] : [];
    ["L", "", "X", "", "V", "", "D"].forEach(function (n, i) { if (n) s += '<text x="0" y="' + (T + c * i + c * 0.72) + '">' + n + "</text>"; });
    for (var i = 0; i < wk; i++) for (var j = 0; j < 7; j++) {
      var t = start + (i * 7 + j) * DAY; if (t > end) continue; var d = new Date(t).toISOString().slice(0, 10), v = M[d], k = v ? 1 + cut.filter(function (z) { return v > z; }).length : 0, late = x.panel.lastMove && d > x.panel.lastMove;
      if (!j) { var mo = dfmt(d, { month: "short" }); if (mo !== lm && i < wk - 1 && (i || dfmt(start + 14 * DAY, { month: "short" }) === mo)) { s += '<text x="' + (L + i * c) + '" y="11">' + mo + "</text>"; lm = mo; } }
      s += '<rect data-d="' + d + '" x="' + (L + i * c + 1) + '" y="' + (T + j * c + 1) + '" width="' + (c - 2) + '" height="' + (c - 2) + '" rx="2" ' + (late ? 'fill="none" stroke="var(--line)"' : 'fill="var(--q' + k + ')"') + "/>";
    }
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Gasto por día, últimas 26 semanas">' + s + '</svg><div class="legend"><span>Menos ' + [0, 1, 2, 3, 4].map(function (k) { return '<i style="background:var(--q' + k + ');margin:0 2px"></i>'; }).join("") + " Más</span></div>";
    x.tip(box, box.querySelector("svg"), function (fx, fy, t) { if (!t || !t.dataset || !t.dataset.d) return null; var d = t.dataset.d; return { x: fx, y: fy, html: dShort(d) + " <b>" + (x.panel.lastMove && d > x.panel.lastMove ? "sin datos" : x.money(M[d] || 0)) + "</b>" }; });
  }

  function html(ctx) {
    x = ctx;
    if (!x.accounts.length) return '<section class="panel"><h2>Empezá por tus cuentas</h2>' + x.empty('Agregá la primera en <a href="#cuentas">Cuentas</a> y el panel se arma solo.') + "</section>";
    return '<p class="stamp" id="stamp">' + stamp() + '</p><div class="dash">' + hero() + todo() + goals() + money() + split() + where() + mix() + effect() + change() + prices() + fresh() + team() + "</div>";
  }
  function stamp() { var k = x.panel.krakenAt; return (k ? "Kraken y cotizaciones: " + x.ageText(Math.max(0, Math.round((Date.now() - new Date(k)) / 6e4))) + ". " : "") + "Se vuelven a leer al abrir esta pantalla y cada 30 minutos mientras la tengas abierta."; }
  function draw() {
    var f = { "ch-own": own, "ch-eff": eff, "ch-mon": mon, "ch-cal": cal }; Object.keys(f).forEach(function (id) { var b = document.getElementById(id); if (b) f[id](b); });
    document.querySelectorAll("[data-px]").forEach(px);
  }
  return { html: html, draw: draw, setWindow: function (i) { win = i; } };
})();
