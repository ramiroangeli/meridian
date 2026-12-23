/* Pantalla Gastos: cuánto se fue en cada categoría en el período elegido. Pide los movimientos una vez y filtra en el navegador. */
window.Gastos = (function () {
  "use strict";
  var DAY = 864e5, TOP = 12, DAILY = 62; // hasta 62 días el gráfico va por día; con más, por mes
  var SAME = { gimnasio: "gym" }; // categorías que Money Lover tiene con dos nombres
  var MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var ts = function (d) { return Date.parse(d + "T00:00:00Z"); };
  var iso = function (t) { return new Date(t).toISOString().slice(0, 10); };
  var add = function (d, n) { return iso(ts(d) + n * DAY); };
  var days = function (a, b) { return Math.round((ts(b) - ts(a)) / DAY) + 1; };
  var min = function (a, b) { return a < b ? a : b; }, max = function (a, b) { return a > b ? a : b; };
  function total(a) { return a.reduce(function (t, m) { return t + m.v; }, 0); }

  /* ---------- cálculos, sin pantalla: se prueban en scripts/gastos-test.mjs ---------- */
  // key: month, last, year, 12m, all, AAAA o AAAA-MM. Nunca pasa de hoy.
  function range(key, today, first) {
    var y = +today.slice(0, 4), m = +today.slice(5, 7), ym;
    if (key === "all") return { from: first || today, to: today };
    if (key === "year") return { from: y + "-01-01", to: today };
    if (key === "12m") return { from: add(iso(Date.UTC(y - 1, m - 1, Math.min(+today.slice(8), m === 2 ? 28 : 31))), 1), to: today };
    if (key === "month") return { from: today.slice(0, 8) + "01", to: today };
    if (key === "last") { ym = m === 1 ? y - 1 + "-12" : y + "-" + pad(m - 1); return range(ym, today, first); }
    if (/^\d{4}$/.test(key)) return { from: key + "-01-01", to: min(key + "-12-31", today) };
    return { from: key + "-01", to: min(iso(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)), today) };
  }
  function within(moves, r, w) { return moves.filter(function (m) { return m.d >= r.from && m.d <= r.to && (w < 0 || m.w === w); }); }
  function norm(c) { var k = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); return SAME[k] || k; }
  // Une la misma categoría escrita distinto y le deja el nombre más usado. De mayor a menor gasto.
  function byCategory(moves) {
    var g = {};
    moves.forEach(function (m) { var k = norm(m.c), o = g[k] = g[k] || { k: k, v: 0, moves: [], names: {} }; o.v += m.v; o.moves.push(m); o.names[m.c] = (o.names[m.c] || 0) + 1; });
    return Object.keys(g).map(function (k) { var o = g[k], n = Object.keys(o.names).sort(function (a, b) { return o.names[b] - o.names[a]; })[0]; return { k: k, n: n, v: o.v, moves: o.moves }; }).sort(function (a, b) { return b.v - a.v; });
  }
  // Parte del período que tiene datos cargados.
  function covered(wallets, r, w) {
    var W = wallets.filter(function (_, i) { return w < 0 || i === w; }); if (!W.length) return null;
    var from = max(r.from, W.map(function (x) { return x.from; }).sort()[0]), to = min(r.to, W.map(function (x) { return x.to; }).sort().pop());
    return from <= to ? { from: from, to: to } : null;
  }
  function buckets(moves, c) {
    var daily = days(c.from, c.to) <= DAILY, out = [], at = {}, k = daily ? c.from : c.from.slice(0, 7), end = daily ? c.to : c.to.slice(0, 7);
    while (k <= end) { at[k] = out.length; out.push({ k: k, v: 0 }); k = daily ? add(k, 1) : +k.slice(5) === 12 ? +k.slice(0, 4) + 1 + "-01" : k.slice(0, 5) + pad(+k.slice(5) + 1); }
    moves.forEach(function (m) { var i = at[daily ? m.d : m.d.slice(0, 7)]; if (i !== undefined) out[i].v += m.v; });
    return { daily: daily, list: out };
  }

  // Traspasos a otro país, por cartera de origen y destino.
  function sent(aside) {
    var g = {}; aside.forEach(function (m) { if (!m.to) return; var k = m.w + "|" + m.to, o = g[k] = g[k] || { w: m.w, to: m.to, v: 0, moves: [] }; o.v += m.v; o.moves.push(m); });
    return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.v - a.v; });
  }

  /* ---------- pantalla ---------- */
  var x, root, data = null, key = null, error = "", sel = { from: "", to: "" }, wal = -1, open = null, all = false;
  function dfmt(d, o) { return new Intl.DateTimeFormat("es-AR", Object.assign({ timeZone: "UTC" }, o)).format(new Date(ts(d))); }
  var dLong = function (d) { return dfmt(d, { day: "numeric", month: "short", year: "numeric" }); };
  function first() { return data.wallets.map(function (w) { return w.from; }).sort()[0]; }
  function now() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function is(k) { var r = range(k, now(), first()); return r.from === sel.from && r.to === sel.to; }
  function plural(n, a, b) { return n + " " + (n === 1 ? a : b); }
  function money(v) { return (v < 0 ? "−" : "") + x.money(Math.abs(v)); }

  function controls() {
    var P = [["month", "Este mes"], ["last", "Mes pasado"], ["year", "Este año"], ["12m", "Últimos 12 meses"], ["all", "Todo"]], hit = false;
    var tabs = P.map(function (p) { var on = !hit && is(p[0]); hit = hit || on; return '<button type="button" id="g-p-' + p[0] + '" data-period="' + p[0] + '" aria-pressed="' + on + '">' + p[1] + "</button>"; }).join("");
    var f = first(), t = now(), years = [], months = [];
    for (var y = +t.slice(0, 4); y >= +f.slice(0, 4); y--) { years.push(String(y)); for (var m = 12; m; m--) { var k = y + "-" + pad(m); if (k <= t.slice(0, 7) && k >= f.slice(0, 7)) months.push(k); } }
    var opt = function (k, n) { return '<option value="' + k + '"' + (is(k) ? " selected" : "") + ">" + n + "</option>"; };
    return '<section class="panel d12 gctl"><span class="tabs" role="group" aria-label="Período">' + tabs + '</span><form id="g-form"><label>Mes o año<select id="g-pick"><option value="">Elegir</option><optgroup label="Años">' + years.map(function (k) { return opt(k, k); }).join("") + '</optgroup><optgroup label="Meses">' + months.map(function (k) { return opt(k, MONTHS[+k.slice(5) - 1] + " " + k.slice(0, 4)); }).join("") + "</optgroup></select></label>" +
      '<label>Desde<input type="date" id="g-from" max="' + t + '" value="' + sel.from + '"></label><label>Hasta<input type="date" id="g-to" max="' + t + '" value="' + sel.to + '"></label>' +
      (data.wallets.length > 1 ? '<label>Cartera<select id="g-wal"><option value="-1">Todas</option>' + data.wallets.map(function (w, i) { return '<option value="' + i + '"' + (i === wal ? " selected" : "") + ">" + x.esc(w.n) + "</option>"; }).join("") + "</select></label>" : "") + '</form><p class="sub" id="g-msg" role="status"></p></section>';
  }
  function moveRows(L, cat) {
    return '<div class="scroll"><table class="gmov">' + L.map(function (m) {
      return '<tr><td class="num">' + dfmt(m.d, { day: "2-digit", month: "2-digit", year: "2-digit" }) + "</td><td>" + x.esc(m.t || m.c) + (cat && m.t ? "<small>" + x.esc(m.c) + "</small>" : "") + '</td><td class="r num">' + money(m.v) + (m.cur !== x.base ? "<small>" + m.cur + " " + x.nf(m.nat, 0) + "</small>" : "") + "</td></tr>"; }).join("") + "</table></div>";
  }
  function row(c, top, tot) {
    var on = open === c.k, big = c.moves.slice().sort(function (a, b) { return b.v - a.v; });
    return '<div class="gcat"><button type="button" id="g-c-' + x.esc(c.k) + '" data-cat="' + x.esc(c.k) + '" aria-expanded="' + on + '"><span class="n">' + x.esc(c.n) + "<small>" + plural(c.moves.length, "movimiento", "movimientos") + '</small></span><span class="gt"><i style="width:' + Math.max(0, c.v / top * 100).toFixed(1) + '%"></i></span><span class="num">' + money(c.v) + '</span><span class="num m">' + (tot > 0 ? x.pct(c.v / tot).replace("-", "−") : "") + "</span></button>" +
      (on ? '<div class="gdet"><div class="chart" data-chart="cat"></div>' + moveRows(big, false) + "</div>" : "") + "</div>";
  }
  // El detalle se busca en todas las carteras, aunque se esté mirando una sola.
  function trip(s) {
    var cur = data.currencies[s.to], d = total(within(data.moves, sel, -1).filter(function (m) { return m.cur === cur; }));
    return '<section class="panel d12 gsent"><div><header><h2>Salió de ' + x.esc(data.wallets[s.w].n) + " para el viaje a " + x.esc(s.to) + '</h2></header><p class="mid">' + money(s.v) + '</p><p class="sub">No está sumado en tus gastos. ' +
      (d > 0.5 ? "Lo que gastaste allá entra por el detalle en " + cur + ": " + money(d) + " en este período." : "Cuando cargues el detalle en " + cur + ", se cuenta cada gasto de allá y este envío sigue aparte, así nada se cuenta dos veces.") + "</p></div>" + moveRows(s.moves, false) + "</section>";
  }
  function view() {
    if (error) return '<div class="banner">' + x.esc(error) + "</div>";
    if (!data) return x.empty("Cargando tus gastos…");
    if (!data.moves.length) return '<section class="panel">' + x.empty('Todavía no hay gastos cargados. Importá el CSV de Money Lover en <a href="#caja">Caja</a>.') + "</section>";
    var L = within(data.moves, sel, wal), c = covered(data.wallets, sel, wal), title = dLong(sel.from) + " al " + dLong(sel.to);
    if (!L.length) return '<div class="dash">' + controls() + '<section class="panel d12"><h2>' + title + "</h2>" + x.empty("No hay gastos cargados en este período.") + "</section></div>";
    var tot = total(L), C = byCategory(L), n = days(c.from, c.to), shown = all ? C : C.slice(0, TOP), rest = C.slice(shown.length), big = L.slice().sort(function (a, b) { return b.v - a.v; }).slice(0, 8);
    var part = c.from > sel.from || c.to < sel.to, A = within(data.aside, sel, wal), why = {};
    var S = sent(A); A = A.filter(function (m) { return !m.to; });
    A.forEach(function (m) { (why[m.c] = why[m.c] || []).push(m); });
    return '<div class="dash">' + controls() +
      '<section class="panel d4"><p class="k">Gastaste, del ' + title + '</p><p class="big gbig">' + money(tot) + '</p><p class="sub">' + (n >= 45 ? "Unos " + money(tot / n * 365.25 / 12) + " por mes. " : "") + plural(L.length, "movimiento", "movimientos") + " en " + plural(C.length, "categoría", "categorías") + "." + (part ? " Hay datos del " + dLong(c.from) + " al " + dLong(c.to) + "." : "") + "</p>" +
      (A.length ? '<details><summary>Salió de tu cuenta, pero no es gasto: ' + money(total(A)) + "</summary>" + Object.keys(why).map(function (k) { return '<p class="k gwhy"><b>' + x.esc(k) + '</b> <span class="num">' + money(total(why[k])) + "</span></p>" + moveRows(why[k], false); }).join("") + "</details>" : "") + "</section>" +
      '<section class="panel d8"><header><h2>' + (n <= DAILY ? "Día por día" : "Mes a mes") + "</h2></header>" + (n > DAILY ? '<p class="sub">Tocá un mes para ver solo ese mes.</p>' : "") + '<div class="chart" data-chart="all"></div></section>' + S.map(trip).join("") +
      '<section class="panel d8"><header><h2>En qué se fue</h2></header><p class="sub">Tocá una categoría para ver sus movimientos.</p>' + shown.map(function (k) { return row(k, C[0].v, tot); }).join("") +
      (C.length > TOP ? '<p class="gmore"><button type="button" class="btn small" id="g-all" data-all>' + (all ? "Ver menos" : "Ver " + rest.length + " más, " + money(total([].concat.apply([], rest.map(function (k) { return k.moves; }))))) + "</button></p>" : "") + "</section>" +
      '<section class="panel d4"><header><h2>Los gastos más grandes</h2></header>' + moveRows(big, true) + "</section></div>";
  }
  // out: dinero enviado a otro país. Va en una barra al lado, no encima, porque no es gasto.
  function chart(box, moves, h, out) {
    var B = buckets(moves, covered(data.wallets, sel, wal)), D = B.list, W = box.clientWidth, L = 56, R = 4, T = 10, F = 22, v = D.map(function (b) { return Math.max(0, x.conv(b.v)); }), O = buckets(out || [], covered(data.wallets, sel, wal)).list, o = O.map(function (b) { return Math.max(0, x.conv(b.v)); }), any = o.some(function (q) { return q > 0; }), hi = Math.max.apply(null, v.concat(o, 1)), raw = hi / 3, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 5, 10].filter(function (k) { return k * p >= raw; })[0] * p;
    hi = Math.ceil(hi / st) * st; var bw = (W - L - R) / D.length, w = Math.max(2, Math.min(28, bw * 0.65)), Y = function (q) { return T + (h - T - F) * (1 - q / hi); }, every = Math.ceil((B.daily ? 48 : 40) / bw), s = "";
    var name = function (k, long) { return B.daily ? dfmt(k, long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" }) : dfmt(k + "-01", long || D.length > 12 ? { month: "short", year: "2-digit" } : { month: "short" }); };
    for (var g = 0; g <= hi + st / 2; g += st) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" stroke="var(--line)"/><text x="' + (L - 8) + '" y="' + (Y(g) + 4) + '" text-anchor="end">' + x.nf(g, st < 1 ? 1 : 0) + "</text>";
    D.forEach(function (b, i) {
      var cx = L + bw * (i + 0.5), y = Y(v[i]), H = Y(0) - y, r = Math.min(4, H, w / 2);
      if (H > 0) s += '<path d="M' + (cx - w / 2) + " " + Y(0) + "V" + (y + r) + "q0 " + -r + " " + r + " " + -r + "h" + (w - 2 * r) + "q" + r + " 0 " + r + " " + r + "V" + Y(0) + 'Z" fill="var(--s1)"/>';
      if (o[i] > 0) s += '<rect x="' + (cx + w / 2 + 2) + '" y="' + Y(o[i]) + '" width="' + Math.max(3, Math.min(10, (bw - w) / 2)) + '" height="' + (Y(0) - Y(o[i])) + '" rx="2" fill="var(--s5)"/>';
      if (i % every === 0) s += '<text x="' + cx + '" y="' + (h - 5) + '" text-anchor="middle">' + name(b.k) + "</text>";
    });
    box.innerHTML = '<svg width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + " " + h + '" role="img" aria-label="Gasto por ' + (B.daily ? "día" : "mes") + '">' + s + "</svg>" + (any ? '<div class="legend"><span><i style="background:var(--s1)"></i>Gasto</span><span><i style="background:var(--s5)"></i>Enviado a otro país, no es gasto</span></div>' : "");
    var svg = box.querySelector("svg"), idx = function (fx) { return Math.floor((fx * W - L) / bw); };
    x.tip(box, svg, function (fx) { var b = fx < 0 ? null : D[idx(fx)]; return b ? { x: (L + bw * (idx(fx) + 0.5)) / W, y: Math.max(0.35, Y(Math.max(v[idx(fx)], o[idx(fx)])) / h), html: name(b.k, true) + " <b>" + money(b.v) + "</b>" + (o[idx(fx)] > 0 ? "<br>Enviado, no es gasto <b>" + money(O[idx(fx)].v) + "</b>" : "") } : null; });
    if (!B.daily) { svg.style.cursor = "pointer"; svg.addEventListener("click", function (e) { var r = svg.getBoundingClientRect(), b = D[idx((e.clientX - r.left) / r.width)]; if (b) pick(b.k); }); }
  }
  function charts() {
    if (!data || !root || !root.isConnected) return;
    var L = within(data.moves, sel, wal), a = root.querySelector('[data-chart="all"]'), c = root.querySelector('[data-chart="cat"]');
    if (a) chart(a, L, 200, within(data.aside, sel, wal).filter(function (m) { return m.to; }));
    if (c) chart(c, L.filter(function (m) { return norm(m.c) === open; }), 130);
  }
  function draw() {
    var f = document.activeElement, id = f && root.contains(f) ? f.id : "";
    root.innerHTML = view(); charts();
    if (id && document.getElementById(id)) document.getElementById(id).focus({ preventScroll: true });
  }
  function pick(k) { sel = range(k, now(), first()); draw(); }
  function dates() {
    var a = document.getElementById("g-from").value, b = document.getElementById("g-to").value, msg = document.getElementById("g-msg");
    if (!a || !b || a < "2000-01-01" || b < "2000-01-01") return; // la fecha todavía se está escribiendo
    if (a > b) { msg.textContent = "La fecha “desde” tiene que ser anterior a “hasta”."; return; }
    sel = { from: a, to: b }; draw();
  }
  function click(e) {
    var p = e.target.closest("[data-period]"), c = e.target.closest("[data-cat]");
    if (p) pick(p.dataset.period);
    else if (c) { open = open === c.dataset.cat ? null : c.dataset.cat; draw(); }
    else if (e.target.closest("[data-all]")) { all = !all; draw(); }
  }
  function change(e) {
    if (e.target.id === "g-pick") { if (e.target.value) pick(e.target.value); }
    else if (e.target.id === "g-wal") { wal = +e.target.value; draw(); }
    else if (e.target.id === "g-from" || e.target.id === "g-to") dates();
  }
  // version cambia cuando hay movimientos o cotizaciones nuevas: recién ahí se vuelven a pedir los datos.
  function mount(el, ctx, version) {
    root = el; x = ctx;
    root.addEventListener("click", click); root.addEventListener("change", change); root.addEventListener("submit", function (e) { e.preventDefault(); });
    draw();
    if (key === version) return;
    key = version;
    fetch("/api/spending", { credentials: "same-origin" }).then(function (r) { if (r.status === 401) { location.href = "/login"; return null; } if (!r.ok) throw new Error(); return r.json(); }).then(function (j) {
      if (!j || key !== version) return;
      data = j; error = ""; if (wal >= j.wallets.length) wal = -1;
      if (!sel.from && j.wallets.length) sel = range("year", now(), first());
      if (root.isConnected) draw();
    }).catch(function () { if (key !== version) return; key = null; error = "No se pudieron leer tus gastos. Recargá la página para probar de nuevo."; if (root.isConnected) draw(); });
  }
  return { mount: mount, redraw: charts, calc: { range: range, within: within, byCategory: byCategory, covered: covered, buckets: buckets, sent: sent, total: total } };
})();
