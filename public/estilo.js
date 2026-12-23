/* Apariencia y movimiento compartidos. Se carga en <head> para aplicar el tema y el fondo antes del primer dibujo.
   No necesita que las pantallas lo llamen: escucha los clics y el cambio de sección.
   - Las opciones activas de .nav, .subnav y .tabs deslizan su cápsula desde la anterior.
   - Un button con id y aria-expanded anima la apertura del elemento que le sigue. */
(function () {
  "use strict";
  var root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
  var EASE = "cubic-bezier(.22,.8,.3,1)", SPRING = "cubic-bezier(.3,1.25,.4,1)";

  /* ---------- preferencias, guardadas en este navegador ---------- */
  var FONDOS = [
    ["aurora", "Aurora", "#2f7bf0", "#7a5bf0", "#12a594"], ["oceano", "Océano", "#1488cc", "#2b5fd9", "#19b5b0"],
    ["atardecer", "Atardecer", "#f0653a", "#d83a7c", "#7a4fe0"], ["bosque", "Bosque", "#1f9d61", "#0f8a8a", "#8aa62a"],
    ["uva", "Uva", "#8b4fe8", "#d0459a", "#4a5df0"], ["arena", "Arena", "#d99a2b", "#d9693b", "#a8854f"], ["grafito", "Grafito", "#6b7890", "#58657c", "#7d889c"]];
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento: vale hasta cerrar la página */ } }
  var fondo = read("mer_fondo") || "aurora", fuerza = parseInt(read("mer_fuerza"), 10);
  if (!(fuerza >= 0 && fuerza <= 100)) fuerza = 70;
  var isHex = function (v) { return /^#[0-9a-f]{6}$/i.test(v); };
  if (!isHex(fondo) && !FONDOS.some(function (f) { return f[0] === fondo; })) fondo = "aurora";
  function hue(hex, deg) { return "oklch(from " + hex + " l c calc(h + " + deg + "))"; }
  function colors(f) { return isHex(f) ? [f, hue(f, 38), hue(f, -38)] : FONDOS.filter(function (x) { return x[0] === f; })[0].slice(2); }
  function paint() {
    colors(fondo).forEach(function (c, i) { root.style.setProperty("--amb" + (i + 1), c); });
    root.style.setProperty("--amb-k", fuerza / 100);
  }
  root.dataset.theme = read("mer_theme") === "light" ? "light" : "dark";
  paint();
  function setTheme(t) {
    if (root.dataset.theme === t) return;
    function go() { root.dataset.theme = t; save("mer_theme", t); marks(); document.dispatchEvent(new CustomEvent("estilo:tema")); }
    if (document.startViewTransition && !still.matches) document.startViewTransition(go); else go();
  }

  /* ---------- ventana de Apariencia ---------- */
  var box = null;
  function marks() {
    if (!box) return;
    box.querySelectorAll("[data-tema]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.tema === root.dataset.theme); });
    box.querySelectorAll("[data-fondo]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.fondo === fondo); });
    var own = box.querySelector("label"), c = isHex(fondo) ? fondo : own.querySelector("input").value;
    own.classList.toggle("on", isHex(fondo));
    swatch(own.querySelector("i"), colors(c));
  }
  function swatch(el, c) { ["--a", "--b", "--c"].forEach(function (k, i) { el.style.setProperty(k, c[i]); }); }
  function build() {
    box = document.createElement("div"); box.className = "look"; box.setAttribute("popover", "auto"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Apariencia");
    box.innerHTML = '<h2>Apariencia</h2><span class="tabs" role="group" aria-label="Tema"><button type="button" data-tema="dark">Oscuro</button><button type="button" data-tema="light">Claro</button></span>' +
      '<h3>Color del fondo</h3><div class="sws">' + FONDOS.map(function (f) { return '<button type="button" data-fondo="' + f[0] + '"><i></i>' + f[1] + "</button>"; }).join("") +
      '<label><i></i>El tuyo<input type="color" value="' + (isHex(fondo) ? fondo : "#2f7bf0") + '" aria-label="Elegir tu color de fondo"></label></div>' +
      '<h3><label for="look-k">Intensidad del color</label></h3><input type="range" id="look-k" min="0" max="100" step="5" value="' + fuerza + '"><p>Se guarda en este navegador.</p>';
    document.body.appendChild(box);
    box.querySelectorAll("[data-fondo]").forEach(function (b) { swatch(b.firstChild, colors(b.dataset.fondo)); });
    box.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tema]"), f = e.target.closest("[data-fondo]");
      if (t) setTheme(t.dataset.tema);
      if (f) { fondo = f.dataset.fondo; save("mer_fondo", fondo); paint(); marks(); }
    });
    box.addEventListener("input", function (e) {
      if (e.target.type === "color") { fondo = e.target.value; save("mer_fondo", fondo); marks(); }
      else { fuerza = +e.target.value; save("mer_fuerza", fuerza); }
      paint();
    });
    marks();
  }
  function openLook(btn) {
    if (!box) build();
    var r = btn.getBoundingClientRect(), w = Math.min(330, innerWidth - 24);
    box.style.left = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)) + "px"; box.style.top = r.bottom + 18 + "px";
    box.togglePopover();
  }

  /* ---------- movimiento ---------- */
  var GROUPS = ".nav,.subnav,.tabs", ON = '[aria-pressed="true"],[aria-current="page"]';
  function keyOf(g) { return g.id || g.className + "|" + (g.getAttribute("aria-label") || ""); }
  function snapshot() {
    var m = {};
    document.querySelectorAll(GROUPS).forEach(function (g) { var a = g.querySelector(ON); if (a) m[keyOf(g)] = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight }; });
    return m;
  }
  // La cápsula es el ::before de la opción activa: se anima con transform desde donde estaba la anterior, aunque el HTML se haya vuelto a escribir.
  function glide(before) {
    var now = snapshot();
    document.querySelectorAll(GROUPS).forEach(function (g) {
      var k = keyOf(g), p = before[k], n = now[k]; if (!p || !n || (p.x === n.x && p.y === n.y)) return;
      g.querySelector(ON).animate([{ transformOrigin: "0 0", transform: "translate(" + (p.x - n.x) + "px," + (p.y - n.y) + "px) scale(" + p.w / n.w + "," + p.h / n.h + ")" }, { transformOrigin: "0 0", transform: "none" }],
        { duration: 300, easing: SPRING, pseudoElement: "::before" });
    });
  }
  function enter() {
    var v = document.getElementById("view"); if (!v) return;
    var L = Array.prototype.slice.call(v.querySelectorAll(".panel,.tile,.station,.tcard,.prop,.glass")).filter(function (e) { return !e.parentElement.closest(".panel,.glass") && e.getBoundingClientRect().top < innerHeight; }).slice(0, 14);
    (L.length ? L : [v]).forEach(function (e, i) {
      e.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: Math.min(i, 7) * 22, easing: EASE, fill: "backwards" });
    });
  }
  function unfold(id) {
    var b = document.getElementById(id), c = b && b.getAttribute("aria-expanded") === "true" && b.nextElementSibling; if (!c || !c.animate) return;
    c.style.overflow = "clip";
    c.animate([{ height: 0, opacity: 0 }, { height: c.offsetHeight + "px", opacity: 1 }], { duration: 260, easing: EASE }).onfinish = function () { c.style.overflow = ""; };
  }
  document.addEventListener("click", function (e) {
    var look = e.target.closest("#look"); if (look) { openLook(look); return; }
    if (still.matches) return;
    var t = e.target.closest(".tabs button"), x = e.target.closest('button[id][aria-expanded="false"]');
    if (t) { var s = snapshot(); requestAnimationFrame(function () { glide(s); }); }
    if (x) requestAnimationFrame(function () { unfold(x.id); });
  }, true);
  // Se registra antes que el dibujo de la pantalla: acá todavía está la sección anterior y en el próximo cuadro ya está la nueva.
  addEventListener("hashchange", function () { if (still.matches) return; var s = snapshot(); requestAnimationFrame(function () { glide(s); enter(); }); });

  /* ---------- lente de la barra superior ---------- */
  // Solo los navegadores basados en Chromium aplican un filtro SVG a lo que hay detrás; el resto usa el desenfoque de estilo.css.
  function lens() {
    var top = document.querySelector(".top"), ua = navigator.userAgentData;
    if (!top || !ua || !ua.brands.some(function (b) { return b.brand === "Chromium"; })) return;
    var NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"); svg.setAttribute("width", 0); svg.setAttribute("height", 0); svg.setAttribute("aria-hidden", "true"); svg.style.position = "absolute";
    document.body.appendChild(svg);
    // Mapa de desplazamiento: neutro en el centro; en el canto, rojo corre en horizontal y verde en vertical.
    function map() {
      var w = top.offsetWidth, h = top.offsetHeight, e = 14, r = 24;
      var m = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><defs><linearGradient id="x"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="#0f0"/><stop offset="1" stop-color="#000"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="' + e / 2 + '"/></filter></defs>' +
        '<rect width="100%" height="100%" fill="#000"/><rect width="100%" height="100%" fill="url(#x)"/><rect width="100%" height="100%" fill="url(#y)" style="mix-blend-mode:screen"/>' +
        '<rect x="' + e / 2 + '" y="' + e / 2 + '" width="' + (w - e) + '" height="' + (h - e) + '" rx="' + (r - e / 2) + '" fill="#808000" filter="url(#b)"/></svg>';
      svg.innerHTML = '<filter id="lente" x="0" y="0" width="' + w + '" height="' + h + '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="s"/><feImage href="data:image/svg+xml,' + encodeURIComponent(m) + '" x="0" y="0" width="' + w + '" height="' + h + '" result="m"/><feDisplacementMap in="s" in2="m" scale="60" xChannelSelector="R" yChannelSelector="G"/></filter>';
    }
    map(); root.classList.add("lens");
    var t; new ResizeObserver(function () { clearTimeout(t); t = setTimeout(map, 120); }).observe(top);
  }
  function start() { var a = document.createElement("div"); a.className = "amb"; a.innerHTML = "<i></i>"; document.body.prepend(a); lens(); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
