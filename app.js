"use strict";
// Version para compartir: solo muestra el estado actual de data/stock.enc.json.
// Sin historico, sin cambios y sin descargas. Los datos van cifrados (lo hace check.ps1):
// PBKDF2-SHA256 de la contrasena -> 64 bytes = clave AES-256-CBC + clave HMAC-SHA256.
(function () {
  const COLS = [
    { k: "modelo",     t: "Modelo" },
    { k: "ref",        t: "Referencia" },
    { k: "stock",      t: "Stock",     num: true },
    { k: "hoy",        t: "Hoy",       num: true, tip: "Unidades vendidas hoy, desde las 00:00" },
    { k: "tirada",     t: "Tirada",    num: true },
    { k: "vendidoPct", t: "% vendido", num: true, soloClub: true, tip: "Estimado: (tirada - stock disponible) / tirada x 100" },
    { k: "precio",     t: "Precio",    num: true },
  ];
  const NIVELES = ["crit", "low", "ok"];
  const NOV = "Novedades";
  const estado = { datos: null, hist: null, perfil: null, sec: "Club", q: "", orden: null, dir: 1 };
  try { const s = localStorage.getItem("stock-otto-sec"); if (s === "Tienda" || s === NOV) estado.sec = s; } catch (e) {}

  const $ = id => document.getElementById(id);
  // Pagina guardada de una version anterior con el app.js nuevo: se recarga una vez para traer la pagina nueva.
  if (!$("hoy")) {
    try { if (!sessionStorage.getItem("stock-otto-recarga")) { sessionStorage.setItem("stock-otto-recarga", "1"); location.reload(); return; } } catch (e) {}
  }
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nombre = m => String(m || "").replace(/^OttOmobile\s*-\s*.*?\bOT\d+\s*-\s*/i, "");
  const entero = v => Number.isInteger(v) ? v : null;
  const precioNum = p => parseFloat(String(p || "").replace(/[^\d.]/g, "")) || null;
  // Solo se enlaza a fichas de otto-models.com.
  const urlSegura = u => /^https:\/\/otto-models\.com\/[\w\-./]+\.html$/.test(String(u || "")) ? u : null;
  // Fotos: recortadas con IA (sin fondo) en fotos/<numero>.webp, las hace recortar.py en cada publicacion.
  // Si una aun no esta recortada, se usa la original de la tienda (con su fondo blanco).
  const fotoSegura = u => /^https:\/\/otto-models\.com\/\d+-[a-z_]+\/[a-z0-9-]+\.(webp|jpg|png)$/.test(String(u || "")) ? u : null;
  const fotoRecortada = u => fotoSegura(u) ? `fotos/${u.match(/\/(\d+)-/)[1]}.webp` : null;
  const imgFoto = (u, extra = "") => `<img src="${fotoRecortada(u)}" data-original="${esc(u)}" alt="" decoding="async" referrerpolicy="no-referrer"${extra}>`;
  const miniatura = u => fotoSegura(u) ? `<span class="foto" aria-hidden="true">${imgFoto(u, ' loading="lazy"')}</span>` : "";

  function fechaLocal(s) { // "yyyy-MM-dd HH:mm" en hora de Madrid
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s || ""));
    return m ? { y: +m[1], mo: +m[2], da: +m[3], hh: +m[4], mi: +m[5] } : null;
  }
  function haceMin(f) {
    const madrid = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
    return Math.round((madrid - new Date(f.y, f.mo - 1, f.da, f.hh, f.mi)) / 60000);
  }
  const dos = n => String(n).padStart(2, "0");

  // --- Formato de presentacion ---
  const numero = n => n.toLocaleString("es-ES");
  // Nombre para mostrar: quita "OttOmobile - Marca REF - " sea cual sea el formato de la referencia.
  const nombreVisible = m => nombre(m).replace(/^OttOmobile\s*-\s*.*?\b[A-Z]{1,3}\d+\s*-\s*/i, "");
  const precioTxt = p => { const n = precioNum(p); return n == null ? String(p || "") : n.toLocaleString("es-ES", { style: "currency", currency: "EUR" }); };
  const menos = s => s.replace(/^-/, "−");
  function cuando(f) {
    const hoy = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
    const dia = hoy.getFullYear() === f.y && hoy.getMonth() + 1 === f.mo && hoy.getDate() === f.da ? "hoy" : `el ${dos(f.da)}/${dos(f.mo)}`;
    return `${dia} a las ${dos(f.hh)}:${dos(f.mi)}`;
  }
  function hace(min) {
    if (min < 1) return "ahora mismo";
    return "hace " + (min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : ""));
  }
  const vacia = (texto, cols, cargando) =>
    `<tr class="vacia"><td class="empty" colspan="${cols}">${cargando ? '<span class="spinner" aria-hidden="true"></span>' : ""}${texto}</td></tr>`;

  const ahoraMadrid = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
  const ymd = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

  // --- Black Friday: la pestana solo aparece el dia BF_DIA (hora de Madrid) ---
  // No tiene datos propios: son los modelos de la Tienda cuya ficha trae al menos un 50 % de descuento.
  const BF = "BlackFriday", BF_DIA = "2027-11-26";
  const MITAD = 49;   // % de descuento minimo (redondeado): 69,90 -> 34,95 es un 50 %
  const NO_MODELO = /gift[\s-]*card|tarjeta[\s-]*regalo|cleaning[\s-]*kit|kit[\s-]*de[\s-]*limpieza/i;
  const bfHoy = () => ymd(ahoraMadrid()) === BF_DIA;
  const seccionDatos = () => estado.sec === BF ? "Tienda" : estado.sec;
  const productosBF = () => (estado.datos?.secciones?.Tienda?.productos || [])
    .filter(p => p.descuento >= MITAD && !NO_MODELO.test(p.modelo + " " + p.url));
  function todos() { return estado.sec === BF ? productosBF() : estado.datos?.secciones?.[estado.sec]?.productos || []; }

  // Si la ficha esta rebajada, el precio normal sale tachado al lado del actual.
  function precioCelda(p) {
    if (!p.precioAntes || precioNum(p.precioAntes) == null) return esc(precioTxt(p.precio));
    return `<s class="precio-antes">${esc(precioTxt(p.precioAntes))}</s><span class="precio-bf">${esc(precioTxt(p.precio))}</span>`;
  }

  const productos = () => filtrarOrdenar(todos());

  // El Club viene repartido en subpaginas (grupo): primero las del mes, despues las ventas especiales.
  const MES = /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) de \d{4}\b/i;
  function agrupar(lista) {
    const grupos = [];
    for (const p of lista) {
      const nombre = String(p.grupo || "");
      let g = grupos.find(x => x.nombre === nombre);
      if (!g) grupos.push(g = { nombre, productos: [] });
      g.productos.push(p);
    }
    const peso = g => MES.test(g.nombre) ? 0 : g.nombre === "Seguimiento manual" ? 2 : g.nombre ? 1 : 3;
    return grupos.sort((a, b) => peso(a) - peso(b));
  }

  // --- Historico (data/historico.enc.json, lo genera check.ps1) ---
  // Cada modelo trae puntos [minuto, stock] solo cuando cambia, en minutos desde hist.base (hora de Madrid).
  const DIA = 1440;
  const baseHist = () => { const [y, m, d] = String(estado.hist?.base || "2026-01-01").split("-").map(Number); return new Date(y, m - 1, d); };
  const aFecha = min => new Date(baseHist().getTime() + min * 60000);
  const minutoAhora = () => Math.floor((ahoraMadrid() - baseHist()) / 60000);
  const inicioHoy = () => { const d = ahoraMadrid(); d.setHours(0, 0, 0, 0); return Math.floor((d - baseHist()) / 60000); };
  const serie = ref => estado.hist?.modelos?.[ref] || null;

  // Vendidas = suma de bajadas; repuestas = suma de subidas (en la Tienda, cada bloque nuevo de 20).
  function movimientos(ref, desde) {
    const pts = serie(ref)?.puntos;
    if (!pts) return null;
    let vendidas = 0, repuestas = 0;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i][0] < desde) continue;
      const d = pts[i][1] - pts[i - 1][1];
      if (d < 0) vendidas -= d; else repuestas += d;
    }
    return { vendidas, repuestas };
  }
  // Un modelo que sale hoy a la venta (p. ej. el Club del mes) ya trae ventas antes de la primera lectura:
  // si se vio por primera vez hoy y se sabe la tirada, lo que falta hasta la tirada tambien es de hoy.
  function vendidasHoy(p) {
    const desde = inicioHoy(), m = movimientos(p.ref, desde);
    if (!m) return null;
    const pts = serie(p.ref).puntos, tir = entero(p.tirada ?? serie(p.ref).tirada);
    const salidaHoy = pts.length && pts[0][0] >= desde && tir > 0 && pts[0][1] < tir ? tir - pts[0][1] : 0;
    return m.vendidas + salidaHoy;
  }
  // Unidades al dia en los ultimos 3 dias (o lo que haya, si hay al menos 6 horas de datos).
  function ritmo(ref) {
    const pts = serie(ref)?.puntos;
    if (!pts?.length) return null;
    const ahora = minutoAhora(), ventana = Math.min(3 * DIA, ahora - pts[0][0]);
    if (ventana < 360) return null;
    return movimientos(ref, ahora - ventana).vendidas / (ventana / DIA);
  }
  // Dias hasta agotarse al ritmo actual. En la Tienda con 20 o menos no se sabe el stock real (bloques de 20).
  function prevision(p, sec) {
    const r = ritmo(p.ref), st = entero(p.stock);
    if (!r || st == null || st <= 0 || (sec === "Tienda" && st <= 20)) return null;
    return st / r;
  }
  const DIAS_SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  function quedaTxt(dias) {
    const f = ahoraMadrid(); f.setMinutes(f.getMinutes() + dias * DIA);
    const cuando = `${DIAS_SEM[f.getDay()]} ${f.getDate()}/${f.getMonth() + 1}`;
    return dias < 1 ? `hoy o mañana (${cuando})` : `~${Math.round(dias)} ${Math.round(dias) === 1 ? "día" : "días"} (${cuando})`;
  }
  const haceMinTxt = min => hace(Math.max(0, Math.round(min)));

  // Lo que ha cambiado desde la ultima vez que se abrio la web en este dispositivo.
  // Cada perfil (SR / JM) tiene la suya: lo que mira uno no cuenta como visto para el otro.
  const VISITA = () => "stock-otto-visita-" + (estado.perfil || "todos");
  let visitaPrevia = null;   // { t, stocks } de la visita anterior; se lee una vez por sesion y perfil
  function apuntarVisita() {
    // Eligiendo perfil no hay visita de nadie que apuntar.
    if (!estado.datos || (perfiles && !estado.perfil)) return;
    if (visitaPrevia === null) { try { visitaPrevia = JSON.parse(localStorage.getItem(VISITA())) || false; } catch (e) { visitaPrevia = false; } }
    if (document.hidden) return;   // lo que llega con la web de fondo no lo ha visto nadie todavia
    const stocks = {};
    for (const sec of ["Club", "Tienda"]) for (const p of estado.datos.secciones?.[sec]?.productos || []) stocks[p.ref] = p.stock;
    try { localStorage.setItem(VISITA(), JSON.stringify({ t: Date.now(), stocks })); } catch (e) {}
  }
  const cambioVisita = p => visitaPrevia && p.ref in visitaPrevia.stocks && entero(p.stock) != null && entero(visitaPrevia.stocks[p.ref]) != null
    ? p.stock - visitaPrevia.stocks[p.ref] : 0;

  // Novedades de 1:18 y 1:12 (modelos nuevos y los que vuelven a estar disponibles).
  const novedades = () => estado.hist?.novedades || [];
  // Solo cuenta como novedad lo de los ultimos 7 dias.
  const novedadesRecientes = (dias = 7) => novedades().filter(n => n.t >= minutoAhora() - dias * DIA);

  // --- Resumen de hoy (tarjetas sobre la lista) ---
  const tarjeta = (et, valor, sub, extra = "", claseValor = "") =>
    `<button type="button" class="tarjeta"${extra}><span class="tarjeta-et">${et}</span>` +
    `<span class="tarjeta-valor ${claseValor}">${valor}</span><span class="tarjeta-sub">${sub}</span></button>`;
  function pintarHoy(lista) {
    if (!estado.hist || estado.sec === BF) { $("hoy").innerHTML = ""; return; }
    const cards = [];
    const conHoy = lista.map(p => ({ p, v: vendidasHoy(p) || 0 }));
    const total = conHoy.reduce((a, x) => a + x.v, 0);
    cards.push(tarjeta("Vendidas hoy", numero(total), total ? `en ${conHoy.filter(x => x.v).length} de ${lista.length} modelos` : "sin ventas desde las 00:00"));
    const top = conHoy.slice().sort((a, b) => b.v - a.v)[0];
    if (top?.v) cards.push(tarjeta("Más vendido hoy", esc(nombreVisible(top.p.modelo)), `−${numero(top.v)} · ${esc(top.p.ref)}`, ` data-ref="${esc(top.p.ref)}"`));
    const pronto = lista.map(p => ({ p, d: prevision(p, estado.sec) })).filter(x => x.d != null).sort((a, b) => a.d - b.d)[0];
    if (pronto) cards.push(tarjeta("Antes en agotarse", esc(nombreVisible(pronto.p.modelo)), `${quedaTxt(pronto.d)} al ritmo actual`, ` data-ref="${esc(pronto.p.ref)}"`));
    if (visitaPrevia) {
      const n = lista.filter(p => cambioVisita(p)).length;
      cards.push(tarjeta("Desde tu última visita", n ? `${n} ${n === 1 ? "cambio" : "cambios"}` : "Sin cambios",
        `la abriste ${haceMinTxt((Date.now() - visitaPrevia.t) / 60000)}`));
    }
    const nov = novedadesRecientes().length;
    cards.push(tarjeta("Novedades", numero(nov), nov ? "en los últimos 7 días · ver" : "nada nuevo en 7 días", ` data-sec="${NOV}"`));
    $("hoy").innerHTML = cards.join("");
  }

  // --- Ficha de un modelo: datos, grafica de stock y prevision ---
  let fichaRef = null, fichaDias = 7;
  function buscarModelo(ref) {
    for (const sec of ["Club", "Tienda"]) {
      const p = (estado.datos?.secciones?.[sec]?.productos || []).find(x => x.ref === ref);
      if (p) return { p, sec };
    }
    const h = serie(ref);
    return h ? { p: { ref, modelo: h.modelo, url: h.url, tirada: h.tirada, grupo: h.grupo, stock: h.puntos.at(-1)?.[1] }, sec: h.seccion } : null;
  }
  function abrirFicha(ref) {
    const m = buscarModelo(ref);
    if (!m) return;
    fichaRef = ref;
    const { p, sec } = m;
    $("ficha-titulo").textContent = nombreVisible(p.modelo);
    $("ficha-sub").textContent = [p.ref, p.grupo || sec].filter(Boolean).join(" · ");
    const foto = fotoSegura(p.foto);
    $("ficha-foto").hidden = !foto;
    $("ficha-img").classList.remove("original");
    if (foto) { $("ficha-img").dataset.original = foto; $("ficha-img").src = fotoRecortada(foto); }
    else $("ficha-img").removeAttribute("src");
    const mov = d => movimientos(ref, minutoAhora() - d * DIA);
    const r = ritmo(ref), prev = prevision(p, sec), m7 = mov(7);
    const dato = (et, v, clase = "") => `<div class="dato"><span class="dato-et">${et}</span><span class="dato-valor ${clase}">${v}</span></div>`;
    const datos = [dato("Stock", entero(p.stock) == null ? "–" : numero(p.stock))];
    if (entero(p.tirada)) datos.push(dato("Tirada", numero(p.tirada)));
    if (typeof p.vendidoPct === "number") datos.push(dato("Vendido", p.vendidoPct.toLocaleString("es-ES") + " %"));
    const hoy = vendidasHoy(p);
    if (hoy != null) datos.push(dato("Hoy", hoy ? "−" + numero(hoy) : "0", hoy ? "baja" : ""));
    if (m7) datos.push(dato("Últimos 7 días", m7.vendidas ? "−" + numero(m7.vendidas) : "0", m7.vendidas ? "baja" : ""));
    if (r != null) datos.push(dato("Ritmo", `${numero(Math.round(r * 10) / 10)}/día`));
    if (prev != null) datos.push(dato("Se agota", quedaTxt(prev)));
    if (sec === "Tienda" && m7?.repuestas) datos.push(dato("Repuestas 7 días", "+" + numero(m7.repuestas), "sube"));
    $("ficha-datos").innerHTML = datos.join("");
    $("ficha-nota").textContent = sec === "Tienda"
      ? "La Tienda publica el stock en bloques de 20: las ventas se cuentan sumando las bajadas, y cada subida es un bloque nuevo."
      : prev != null ? "La previsión usa el ritmo de venta de los últimos 3 días." : "";
    const url = urlSegura(p.url);
    $("ficha-enlace").hidden = !url;
    if (url) $("ficha-enlace").href = url;
    if (!$("dlg-modelo").open) $("dlg-modelo").showModal();
    pintarGrafica();
  }
  function pintarGrafica() {
    document.querySelectorAll("#ficha-rango button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.dias === fichaDias));
    $("ficha-grafica").innerHTML = grafica(fichaRef, fichaDias);
  }
  // Escalones de stock entre dos minutos; el ancho del SVG es el de la caja, para que el texto no se encoja.
  function grafica(ref, dias) {
    const s = serie(ref), pts0 = s?.puntos;
    if (!pts0?.length) return '<p class="grafica-vacia">Todavía no hay histórico de este modelo.</p>';
    const fin = Math.max(s.visto || 0, pts0.at(-1)[0]);
    const ini = dias ? Math.max(fin - dias * DIA, pts0[0][0]) : pts0[0][0];
    let vigente = pts0[0][1];
    const pts = [];
    for (const [t, v] of pts0) { if (t <= ini) vigente = v; else if (t <= fin) pts.push([t, v]); }
    pts.unshift([ini, vigente]);
    const vals = pts.map(x => x[1]);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min = Math.max(0, min - 1); max += 1; }
    const W = Math.max(280, $("ficha-grafica").clientWidth || 560), H = 190, L = 44, R = 10, T = 10, B = 24;
    const span = Math.max(fin - ini, 60);
    const x = t => (L + (t - ini) / span * (W - L - R)).toFixed(1), y = v => (T + (max - v) / (max - min) * (H - T - B)).toFixed(1);
    let d = `M${x(pts[0][0])},${y(pts[0][1])}`;
    for (const [t, v] of pts.slice(1)) d += `H${x(t)}V${y(v)}`;
    d += `H${x(fin)}`;
    const corto = span <= 2 * DIA;
    const etiqueta = m => { const f = aFecha(m); return corto ? `${dos(f.getHours())}:${dos(f.getMinutes())}` : `${f.getDate()}/${f.getMonth() + 1}`; };
    const medio = Math.round((max + min) / 2);
    const lineasY = [max, medio, min].filter((v, i, a) => a.indexOf(v) === i);
    return `<svg class="grafica-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stock de ${numero(vals[0])} a ${numero(vals.at(-1))}">` +
      lineasY.map(v => `<line class="g-rejilla" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="g-texto" x="${L - 8}" y="${y(v)}" dy="0.35em" text-anchor="end">${numero(v)}</text>`).join("") +
      `<path class="g-area" d="${d}V${H - B}H${L}Z"/><path class="g-linea" d="${d}"/>` +
      `<circle class="g-punto" cx="${x(fin)}" cy="${y(pts.at(-1)[1])}" r="3.5"/>` +
      `<text class="g-texto" x="${L}" y="${H - 6}">${etiqueta(ini)}</text>` +
      `<text class="g-texto" x="${W - R}" y="${H - 6}" text-anchor="end">${corto ? etiqueta(fin) : "ahora"}</text></svg>`;
  }

  // --- Pestana Novedades ---
  const TIPO = { nuevo: "Nuevo", vuelve: "Vuelve a estar disponible" };
  // Menos de un dia: "hace 3 h"; si no, la fecha.
  const cuandoNov = (t, ahora) => { if (ahora - t < DIA) return haceMinTxt(ahora - t); const f = aFecha(t); return `${DIAS_SEM[f.getDay()]} ${f.getDate()}/${f.getMonth() + 1}`; };
  function pintarNovedades() {
    const q = estado.q.trim().toLowerCase();
    const lista = novedadesRecientes().filter(n => !q || `${n.modelo} ${n.ref} ${n.escala}`.toLowerCase().includes(q));
    $("cabecera").innerHTML = ["Modelo", "Referencia", "Escala", "Cuándo", "Precio", "Novedad"]
      .map((t, i) => `<th class="${i >= 4 ? "num" : ""}">${t}</th>`).join("");
    const ahora = minutoAhora(), sem = novedadesRecientes().length;
    $("chips").innerHTML = estado.hist ? `<span class="stat"><b>${numero(sem)}</b> en los últimos 7 días</span>` +
      `<span class="stat">Ventas especiales con cada actualización; 1:18 y 1:12 con las de Club + Tienda</span>` : "";
    $("hoy").innerHTML = "";
    $("filas").innerHTML = !estado.hist ? vacia("Cargando…", 6, true)
      : !lista.length ? vacia(q ? "Ninguna novedad coincide con la búsqueda." : "No hay novedades en los últimos 7 días.", 6)
      : lista.map(n => {
          const url = urlSegura(n.url), titulo = esc(n.modelo);
          return `<tr${fotoSegura(n.foto) ? ' class="con-foto"' : ""}><td class="modelo">${miniatura(n.foto)}${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${titulo}">${titulo}</a>` : titulo}</td>` +
            `<td class="extra dim" data-label="">${esc(n.ref)}</td><td class="extra dim" data-label="">${esc(n.escala)}</td>` +
            `<td class="extra dim" data-label="">${cuandoNov(n.t, ahora)}</td>` +
            `<td class="extra num dim${n.precio ? "" : " vacio"}" data-label="">${esc(precioTxt(n.precio))}</td>` +
            `<td class="num stock-cell"><span class="etiqueta ${n.tipo === "nuevo" ? "nuevo" : "vuelve"}">${n.tipo === "nuevo" ? "Nuevo" : "Vuelve"}</span>` +
            `<span class="sr-only"> · ${TIPO[n.tipo] || ""}${n.estado === "A" ? " · ya agotado" : ""}</span></td></tr>`;
        }).join("");
    const rev = estado.hist?.escalas?.revisado;
    $("estado").textContent = rev ? `1:18 y 1:12 revisados ${haceMinTxt(ahora - rev)}` : "";
  }
  function filtrarOrdenar(base) {
    let lista = base.slice();
    const q = estado.q.trim().toLowerCase();
    if (q) lista = lista.filter(p => (nombre(p.modelo) + " " + p.ref).toLowerCase().includes(q));
    if (estado.orden) {
      const k = estado.orden, val = p => k === "precio" ? precioNum(p.precio) : k === "modelo" ? nombre(p.modelo) : k === "hoy" ? vendidasHoy(p) : p[k];
      lista.sort((a, b) => {
        const va = val(a), vb = val(b);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        return (typeof va === "string" ? va.localeCompare(vb, "es") : va - vb) * estado.dir;
      });
    }
    return lista;
  }

  function fila(p, cols) {
    const nivel = NIVELES.includes(p.nivel) ? p.nivel : "ok";
    const url = urlSegura(p.url), stock = entero(p.stock), tirada = entero(p.tirada);
    const pct = typeof p.vendidoPct === "number" ? p.vendidoPct : null;
    const titulo = esc(nombreVisible(p.modelo));
    const hoy = vendidasHoy(p), cambio = cambioVisita(p);
    const celdas = {
      modelo: `<td class="modelo">${miniatura(p.foto)}${url
        ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${titulo}">${titulo}</a>`
        : titulo}</td>`,
      ref: `<td class="extra dim" data-label="">${esc(p.ref)}</td>`,
      stock: `<td class="num stock-cell"><span class="stock ${nivel}">${stock == null ? "–" : numero(stock)}</span></td>`,
      hoy: `<td class="extra num${hoy ? "" : " dim vacio"}" data-label="Hoy">${hoy ? `<span class="delta baja">${menos("-" + numero(hoy))}</span>` : hoy === 0 ? "0" : "–"}</td>`,
      tirada: `<td class="extra num dim${tirada ? "" : " vacio"}" data-label="Tirada">${tirada ? numero(tirada) : ""}</td>`,
      vendidoPct: `<td class="extra num dim${pct == null ? " vacio" : ""}" data-label="Vendido">${pct == null ? "–"
        : `<span class="meter" aria-hidden="true"><span class="meter-fill" data-pct="${Math.min(100, Math.max(0, pct))}"></span></span><span class="pct">${pct.toLocaleString("es-ES")} %</span>`}</td>`,
      precio: `<td class="extra num dim${p.precio ? "" : " vacio"}" data-label="">${precioCelda(p)}</td>`,
    };
    const clases = [cambio ? "cambiado" : "", fotoSegura(p.foto) ? "con-foto" : ""].filter(Boolean).join(" ");
    const marca = (clases ? ` class="${clases}"` : "") +
      (cambio ? ` title="${cambio < 0 ? "−" + numero(-cambio) : "+" + numero(cambio)} desde tu última visita"` : "");
    return `<tr data-ref="${esc(p.ref)}" tabindex="0"${marca}>` + cols.map(c => celdas[c.k]).join("") + "</tr>";
  }

  // Indicador del control segmentado: se coloca bajo la pestana elegida (anchos distintos en movil).
  function moverIndicador() {
    const t = $("tabs"), sel = t.querySelector('.tab[aria-selected="true"]');
    if (!sel || !sel.offsetWidth) return;
    t.style.setProperty("--x", sel.offsetLeft - 2 + "px");
    t.style.setProperty("--w", sel.offsetWidth + "px");
    if (!t.classList.contains("listo")) requestAnimationFrame(() => t.classList.add("listo"));
  }
  window.addEventListener("resize", moverIndicador);

  function pintar() {
    // Fuera de su dia la pestana Black Friday no existe; si estaba abierta se vuelve al Club.
    $("tab-bf").hidden = !bfHoy();
    if (estado.sec === BF && !bfHoy()) estado.sec = "Club";
    const cols = COLS.filter(c => (!c.soloClub || estado.sec === "Club") && (c.k !== "hoy" || estado.hist));
    document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", b.dataset.sec === estado.sec));
    $("tabs").dataset.sel = estado.sec;
    moverIndicador();
    pintarBoton();
    for (const sec of ["Club", "Tienda"]) {
      const n = estado.datos?.secciones?.[sec]?.productos?.length;
      $("n-" + sec).textContent = n ? n : "";
    }
    $("n-" + BF).textContent = bfHoy() ? productosBF().length || "" : "";
    $("n-" + NOV).textContent = novedadesRecientes().length || "";
    if (estado.sec === NOV) { pintarNovedades(); return; }

    $("cabecera").innerHTML = cols.map(c => {
      const dir = estado.orden === c.k ? (estado.dir > 0 ? "asc" : "desc") : null;
      return `<th class="${c.num ? "num" : ""}" data-k="${c.k}" tabindex="0"${c.tip ? ` title="${esc(c.tip)}"` : ""}${
        dir ? ` data-dir="${dir}" aria-sort="${dir === "asc" ? "ascending" : "descending"}"` : ""}>${c.t}</th>`;
    }).join("");
    $("cabecera").querySelectorAll("th").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.k;
        if (estado.orden === k) { if (estado.dir > 0) estado.dir = -1; else estado.orden = null; }
        else { estado.orden = k; estado.dir = 1; }
        pintar();
        $("cabecera").querySelector(`th[data-k="${k}"]`)?.focus({ preventScroll: true });
      });
      th.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); th.click(); } });
    });

    const t = todos();
    const crit = t.filter(p => p.nivel === "crit").length, low = t.filter(p => p.nivel === "low").length;
    const dato = (n, nivel, texto) => `<span class="stat${n ? "" : " zero"}"><span class="dot ${nivel}"></span><b>${n}</b> ${texto}</span>`;
    $("chips").innerHTML = estado.sec === BF ? (t.length ? `<span class="stat"><b>${t.length}</b> modelos de la Tienda a mitad de precio</span>` : "")
      : t.length ? dato(crit, "crit", "con 5 o menos") + dato(low, "low", "entre 6 y 20") : "";

    pintarHoy(t);
    const lista = productos();
    const grupos = agrupar(lista);
    $("filas").innerHTML = !lista.length
      ? (!estado.datos ? vacia("Cargando…", cols.length, true)
        : vacia(estado.q ? "Ningún modelo coincide con la búsqueda."
          : estado.sec === BF ? "Todavía no hay modelos a mitad de precio en la Tienda."
          : estado.sec === "Club" && estado.datos.secciones?.Club ? "Ahora mismo no hay nada a la venta en el Club ni en ventas especiales."
          : "No hay datos para esta sección.", cols.length))
      : grupos.length < 2 && !grupos[0]?.nombre ? lista.map(p => fila(p, cols)).join("")
      : grupos.map(g => `<tr class="grupo"><td colspan="${cols.length}"><span class="grupo-titulo">${esc(g.nombre || "Otros")}</span>` +
          `<span class="grupo-sub">${g.productos.length} ${g.productos.length === 1 ? "modelo" : "modelos"}</span></td></tr>` +
          g.productos.map(p => fila(p, cols)).join("")).join("");
    // El ancho de las barras se aplica desde JS: la CSP no permite estilos en el HTML.
    $("filas").querySelectorAll(".meter-fill").forEach(e => {
      const pct = +e.dataset.pct;
      e.style.width = pct + "%";
      e.classList.add(pct >= 95 ? "v5" : pct >= 75 ? "v4" : pct >= 65 ? "v3" : pct >= 50 ? "v2" : "v1");
    });

    const f = fechaLocal(estado.datos?.secciones?.[seccionDatos()]?.actualizado || estado.datos?.actualizado);
    if (f) {
      const min = haceMin(f);
      $("estado").innerHTML = `Actualizado ${cuando(f)}` +
        (min >= 0 ? ` · <span class="${min > 90 ? "viejo" : ""}">${hace(min)}</span>` : "");
    }
  }

  // --- Cifrado ---
  const CLAVE_GUARDADA = "stock-otto-k";
  const utf8 = new TextEncoder();
  const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const aB64 = b => btoa(String.fromCharCode(...b));

  async function derivar(clave, sal, iter) {
    const base = await crypto.subtle.importKey("raw", utf8.encode(clave), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: utf8.encode(sal), iterations: iter }, base, 512);
    return new Uint8Array(bits);
  }
  async function descifrar(sobre, k) {
    const iv = deB64(sobre.iv), ct = deB64(sobre.ct), mac = deB64(sobre.mac);
    const firmado = new Uint8Array(iv.length + ct.length); firmado.set(iv); firmado.set(ct, iv.length);
    const kMac = await crypto.subtle.importKey("raw", k.slice(32), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", kMac, mac, firmado)) throw new Error("clave");
    const kAes = await crypto.subtle.importKey("raw", k.slice(0, 32), "AES-CBC", false, ["decrypt"]);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-CBC", iv }, kAes, ct)));
  }
  async function bajarHist() {
    try {
      const r = await fetch("data/historico.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      estado.hist = await descifrar(await r.json(), estado.k);
    } catch (e) {}
  }
  async function bajarSobre() {
    const r = await fetch("data/stock.enc.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("red");
    return r.json();
  }

  // Se guarda la clave derivada (no la contrasena), atada a la sal y las iteraciones.
  function leerGuardada() {
    for (const s of [sessionStorage, localStorage]) {
      try { const v = JSON.parse(s.getItem(CLAVE_GUARDADA)); if (v?.k) return v; } catch (e) {}
    }
    return null;
  }
  function guardar(k, sobre, recordar) {
    const v = JSON.stringify({ k: aB64(k), sal: sobre.sal, iter: sobre.iter });
    try { (recordar ? localStorage : sessionStorage).setItem(CLAVE_GUARDADA, v); } catch (e) {}
  }
  // El perfil se guarda junto a la clave, en el mismo sitio (esta pestana o este dispositivo).
  function guardarPerfil(nombre, kp) {
    for (const s of [sessionStorage, localStorage]) {
      try {
        const v = JSON.parse(s.getItem(CLAVE_GUARDADA));
        if (v?.k) { v.perfil = nombre; v.kp = kp ? aB64(kp) : null; s.setItem(CLAVE_GUARDADA, JSON.stringify(v)); }
      } catch (e) {}
    }
  }
  function olvidar() {
    for (const s of [sessionStorage, localStorage]) { try { s.removeItem(CLAVE_GUARDADA); } catch (e) {} }
  }

  // --- Perfiles (SR / JM): tras la contrasena comun, cada uno entra con su PIN ---
  // perfiles.enc.json (lo genera cifrar-perfiles.ps1) trae un sobre por perfil, cifrado con la clave de la web
  // + su PIN. El token de GitHub del boton Actualizar va aparte (sobreAccion), con su propio PIN.
  let perfiles = null, perfilElegido = null;   // { SR: sobre, JM: sobre }
  let sobreAccion = null;
  async function bajarPerfiles() {
    try {
      const r = await fetch("perfiles.enc.json?t=" + Date.now(), { cache: "no-store" });
      const d = r.ok ? await r.json() : null;
      perfiles = d?.perfiles || null; sobreAccion = d?.accion || null;
    } catch (e) { perfiles = null; sobreAccion = null; }
    return perfiles;
  }
  async function clavePin(pin, sobre) {
    const base = await crypto.subtle.importKey("raw", utf8.encode(pin), "PBKDF2", false, ["deriveBits"]);
    const sal = new Uint8Array(64 + 16); sal.set(estado.k); sal.set(deB64(sobre.sal), 64);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: sobre.iter }, base, 512));
  }
  function mostrarPerfiles() {
    estado.perfil = null; visitaPrevia = null;
    clearInterval(temporizador); clearInterval(reloj);
    $("login").hidden = true; $("app").hidden = true; $("perfil").hidden = false;
    $("perfil-botones").innerHTML = Object.keys(perfiles).map(n =>
      `<button type="button" class="perfil-btn" data-perfil="${esc(n)}" aria-pressed="false">${esc(n)}</button>`).join("");
    elegirPerfil(Object.keys(perfiles).length === 1 ? Object.keys(perfiles)[0] : null);
  }
  function elegirPerfil(n) {
    perfilElegido = n;
    document.querySelectorAll(".perfil-btn").forEach(b => b.setAttribute("aria-pressed", b.dataset.perfil === n));
    $("pin-perfil-caja").hidden = !n; $("error-perfil").textContent = ""; $("pin-perfil").value = "";
    if (n) $("pin-perfil").focus();
  }
  // Con los datos ya descifrados: abre la web para el perfil elegido.
  function entrar() {
    $("perfil").hidden = true;
    $("quien").textContent = estado.perfil ? estado.perfil + " · Cambiar" : "";
    mostrarApp(true); pintar();
    cargar();   // datos del momento (pueden haber cambiado mientras se elegia perfil), historico y visita
  }
  // Tras la contrasena: si este dispositivo recuerda un perfil se entra directo; si no, se elige.
  async function despuesDeClave(g) {
    if (!await bajarPerfiles()) { entrar(); return; }
    if (g?.perfil && g.kp && perfiles[g.perfil]) {
      try { await descifrar(perfiles[g.perfil], deB64(g.kp)); estado.perfil = g.perfil; entrar(); return; } catch (e) {}
    }
    mostrarPerfiles();
  }

  // --- Actualizar a mano: lanza el workflow de GitHub solo para el Club (y sus ventas especiales), que es lo rapido.
  // La Tienda se queda como esta publicada hasta la siguiente actualizacion del reloj.
  // El token se abre con el PIN de actualizar, que se pide cada vez en todos los perfiles; se olvida al terminar.
  const PUBLICAR = 20, COLA = 5;    // segundos medidos que tarda GitHub en arrancar y Pages en publicar
  // Ejecuciones en las que basar la estimacion, de la mas parecida a la menos.
  const PARECIDAS = ["Manual · Club", "Reloj · Club"];
  const DURACION_GUARDADA = "stock-otto-dur-club";   // lo que tardo de verdad la ultima vez
  let accion = null, actualizando = false, fase = "", ocultarProgreso = null;
  const espera = ms => new Promise(r => setTimeout(r, ms));

  function pintarBoton() {
    const b = $("actualizar");
    b.hidden = !sobreAccion;
    b.disabled = actualizando;
    b.classList.toggle("girando", actualizando);
    b.querySelector("span").textContent = actualizando ? "Actualizando…" : "Actualizar";
  }

  async function gh(ruta, opciones = {}) {
    const r = await fetch(`https://api.github.com/repos/${accion.repo}${ruta}`, {
      ...opciones, cache: "no-store",
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${accion.token}`, "X-GitHub-Api-Version": "2022-11-28",
        ...(opciones.body ? { "Content-Type": "application/json" } : {}) },
    });
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new Error("permiso");
    if (!r.ok) throw new Error("github");
    return r.status === 204 ? null : r.json();
  }
  const ejecuciones = async (filtro = "") => (await gh(`/actions/workflows/${accion.workflow}/runs?per_page=10${filtro}`)).workflow_runs || [];

  // Estimacion del total: lo que tardo la ultima vez en este navegador o, si no hay,
  // la media de las ultimas ejecuciones de Club + Tienda.
  async function duracionEstimada() {
    try { const s = +localStorage.getItem(DURACION_GUARDADA); if (s > 10 && s < 600) return s; } catch (e) {}
    try {
      const runs = await ejecuciones("&status=success");
      const parecidas = PARECIDAS.map(t => runs.filter(x => x.display_title === t)).find(l => l.length) || runs;
      const d = parecidas
        .map(x => (new Date(x.updated_at) - new Date(x.run_started_at)) / 1000).filter(s => s > 0 && s < 600);
      if (d.length) return COLA + d.reduce((a, b) => a + b, 0) / d.length + PUBLICAR;
    } catch (e) {}
    return COLA + 20 + PUBLICAR;
  }

  function mostrarProgreso(seg, total) {
    const resta = Math.ceil(total - seg);
    $("progreso").hidden = false;
    $("progreso").className = "progreso";
    $("progreso-texto").textContent = `${fase} ` + (resta > 0
      ? `quedan ~${resta >= 60 ? Math.floor(resta / 60) + " min " + dos(resta % 60) + " s" : resta + " s"}` : "un momento…");
    $("progreso-barra").style.width = Math.min(95, seg / total * 100) + "%";
  }
  function terminar(ok, motivo) {
    const textos = {
      permiso: "No se ha podido actualizar: el token no es válido o ha caducado.",
      fallo: "No se ha podido actualizar: la consulta ha fallado en GitHub.",
      publicar: "Consulta hecha, pero la web aún no se ha publicado. Recarga en un minuto.",
    };
    $("progreso").hidden = false;
    $("progreso").className = "progreso " + (ok ? "ok" : "fallo");
    $("progreso-texto").textContent = ok ? "Club actualizado"
      : textos[motivo] || "No se ha podido actualizar.";
    $("progreso-barra").style.width = "100%";
    clearTimeout(ocultarProgreso);
    if (ok) ocultarProgreso = setTimeout(() => { $("progreso").hidden = true; }, 8000);
  }

  async function actualizar() {
    actualizando = true;
    pintarBoton();
    clearTimeout(ocultarProgreso);
    fase = "Preparando…";
    let tick = null;
    try {
      const ivAntes = (await bajarSobre()).iv;
      const total = await duracionEstimada(), t0 = Date.now();
      tick = setInterval(() => mostrarProgreso((Date.now() - t0) / 1000, total), 1000);
      mostrarProgreso(0, total);

      // Lanzar y localizar la ejecucion nueva (la que no estaba antes).
      const previas = new Set((await ejecuciones("&event=workflow_dispatch")).map(x => x.id));
      await gh(`/actions/workflows/${accion.workflow}/dispatches`, { method: "POST", body: JSON.stringify({ ref: accion.ref, inputs: { seccion: "Club" } }) });
      fase = "En cola…";
      let id = null;
      for (let i = 0; i < 20 && !id; i++) {
        await espera(3000);
        id = (await ejecuciones("&event=workflow_dispatch")).find(x => !previas.has(x.id))?.id;
      }
      if (!id) throw new Error("fallo");

      let run;
      do {
        await espera(4000);
        run = await gh(`/actions/runs/${id}`);
        fase = run.status === "completed" ? "Publicando…" : run.status === "in_progress" ? "Consultando el Club…" : "En cola…";
      } while (run.status !== "completed");
      if (run.conclusion !== "success") throw new Error("fallo");

      // Esperar a que GitHub Pages sirva los datos nuevos.
      for (let i = 0; i < 45; i++) {
        const sobre = await bajarSobre().catch(() => null);
        if (sobre && sobre.iv !== ivAntes) {
          try { localStorage.setItem(DURACION_GUARDADA, Math.round((Date.now() - t0) / 1000)); } catch (e) {}
          estado.datos = await descifrar(sobre, estado.k); await bajarHist();
          actualizando = false; apuntarVisita(); pintar(); terminar(true); return;
        }
        await espera(4000);
      }
      throw new Error("publicar");
    } catch (e) {
      terminar(false, e.message);
    } finally {
      clearInterval(tick);
      actualizando = false; accion = null;
      pintarBoton();
    }
  }

  $("actualizar").addEventListener("click", () => {
    if (actualizando || !sobreAccion) return;
    $("pin").value = ""; $("error-pin").textContent = "";
    $("dlg-pin").showModal();
  });
  $("pin-cancelar").addEventListener("click", () => $("dlg-pin").close());
  $("dlg-pin").addEventListener("close", () => { $("pin").value = ""; });
  $("form-pin").addEventListener("submit", async e => {
    e.preventDefault();
    if ($("pin-ok").disabled) return;
    $("error-pin").textContent = ""; $("pin-ok").disabled = true; $("pin-ok").classList.add("cargando");
    try {
      const a = await descifrar(sobreAccion, await clavePin($("pin").value.replace(/\D/g, ""), sobreAccion));   // lanza "clave" si el PIN no es correcto
      if (!$("dlg-pin").open) return;   // cancelado mientras se comprobaba
      $("dlg-pin").close();
      accion = a; actualizar();
    } catch (err) {
      $("error-pin").textContent = err.message === "clave" ? "PIN incorrecto." : "No se ha podido comprobar el PIN.";
      $("pin").select();
      const f = $("form-pin"); f.classList.remove("agitar"); void f.offsetWidth; f.classList.add("agitar");
    } finally {
      $("pin-ok").disabled = false; $("pin-ok").classList.remove("cargando");
    }
  });

  $("perfil-botones").addEventListener("click", e => {
    const b = e.target.closest(".perfil-btn");
    if (b) elegirPerfil(b.dataset.perfil);
  });
  $("perfil").addEventListener("submit", async e => {
    e.preventDefault();
    if (!perfilElegido || !perfiles?.[perfilElegido]) return;
    $("error-perfil").textContent = ""; $("entrar-perfil").disabled = true; $("entrar-perfil").classList.add("cargando");
    try {
      const sobre = perfiles[perfilElegido];
      const kp = await clavePin($("pin-perfil").value.replace(/\D/g, ""), sobre);
      await descifrar(sobre, kp);   // lanza "clave" si el PIN no es correcto
      estado.perfil = perfilElegido;
      guardarPerfil(perfilElegido, kp);
      entrar();
    } catch (err) {
      $("error-perfil").textContent = err.message === "clave" ? "PIN incorrecto." : "No se ha podido comprobar el PIN.";
      $("pin-perfil").select();
      const hoja = $("perfil").querySelector(".sheet");
      hoja.classList.remove("agitar"); void hoja.offsetWidth; hoja.classList.add("agitar");
    } finally {
      $("entrar-perfil").disabled = false; $("entrar-perfil").classList.remove("cargando");
    }
  });
  $("cambiar-perfil").addEventListener("click", () => { guardarPerfil(null, null); mostrarPerfiles(); });

  // --- Proxima actualizacion automatica ---
  // Copia del horario del reloj externo (cron-job.org, hora de Madrid): si se cambia alli, cambiarlo aqui.
  //   dias 1-11:  Club + Tienda a las :00, :15, :30 y :45, de 9:00 a 23:45
  //   dias 12-31: Club + Tienda a las 9, 12, 16 y 20 h (el Club puede tener ventas especiales cualquier dia)
  //   31/12/2026: ademas, solo Club cada 15 min hasta las 23:45 (trabajo temporal, caduca solo)
  //   BF_DIA (Black Friday): ademas, Club + Tienda a las :00 y :30 durante todo el dia
  const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const RELOJ = [
    { secs: ["Club", "Tienda"], dias: rango(1, 11), horas: rango(9, 23), minutos: [0, 15, 30, 45] },
    { secs: ["Club", "Tienda"], dias: rango(12, 31), horas: [9, 12, 16, 20], minutos: [0] },
    { secs: ["Club"], fecha: "2026-12-31", horas: rango(9, 23), minutos: [0, 15, 30, 45] },
    { secs: ["Club", "Tienda"], fecha: BF_DIA, horas: rango(0, 23), minutos: [0, 30] },
  ];
  const LLEGADA = 75;   // segundos desde la hora programada hasta que la web nueva esta publicada

  // Siguiente hora programada para una seccion, en hora de Madrid (busca minuto a minuto, max. 40 dias).
  function proxima(sec, desde) {
    const t = new Date(desde); t.setSeconds(0, 0);
    for (let i = 0; i < 40 * 24 * 60; i++) {
      t.setMinutes(t.getMinutes() + 1);
      if (RELOJ.some(r => r.secs.includes(sec) && (r.fecha ? ymd(t) === r.fecha : r.dias.includes(t.getDate())) &&
          r.horas.includes(t.getHours()) && r.minutos.includes(t.getMinutes()))) return t;
    }
    return null;
  }

  let siguiente = { sec: null, t: null }, esperando = false;
  function pintarSiguiente() {
    const sec = seccionDatos(), ahora = ahoraMadrid();
    // Se recalcula al cambiar de pestana o cuando ya ha pasado (y ha dado tiempo a publicar).
    if (siguiente.sec !== sec || !siguiente.t || ahora - siguiente.t > LLEGADA * 1000) {
      const antes = siguiente.sec === sec ? siguiente.t : null;
      siguiente = { sec, t: proxima(sec, ahora) };
      if (antes && !esperando) traerNuevos(sec);   // acaba de tocar: cargar los datos nuevos
    }
    const t = siguiente.t;
    if (!t || estado.sec === NOV) { $("siguiente").textContent = ""; return; }
    const seg = Math.round((t - ahora) / 1000);
    let txt;
    if (seg <= 0) txt = "Actualizando…";
    else if (seg < 3600) txt = `Próxima en ${Math.floor(seg / 60)}:${dos(seg % 60)}`;
    else {
      const mismoDia = t.toDateString() === ahora.toDateString();
      txt = `Próxima ${mismoDia ? "hoy" : `el ${dos(t.getDate())}/${dos(t.getMonth() + 1)}`} a las ${dos(t.getHours())}:${dos(t.getMinutes())}`;
    }
    $("siguiente").textContent = txt;
  }

  // Tras una actualizacion programada, reintenta unos minutos hasta que llegan los datos nuevos.
  async function traerNuevos(sec) {
    esperando = true;
    const antes = estado.datos?.secciones?.[sec]?.actualizado;
    try {
      for (let i = 0; i < 12 && estado.k; i++) {
        await cargar();
        if (estado.datos?.secciones?.[sec]?.actualizado !== antes) return;
        await espera(20000);
      }
    } finally { esperando = false; }
  }

  let temporizador = null, reloj = null;
  function mostrarApp(abierta) {
    $("app").hidden = !abierta; $("login").hidden = abierta; $("perfil").hidden = true;
    clearInterval(temporizador); clearInterval(reloj);
    $("siguiente").textContent = "";
    if (abierta) {
      temporizador = setInterval(cargar, 5 * 60 * 1000);   // por si se actualiza a mano desde otro sitio
      siguiente = { sec: null, t: null };
      reloj = setInterval(pintarSiguiente, 1000); pintarSiguiente();
      pintarBoton();
    }
    else {
      estado.datos = null; estado.hist = null; estado.k = null; estado.perfil = null; accion = null; visitaPrevia = null;
      $("progreso").hidden = true;
      for (const id of ["filas", "chips", "hoy", "estado", "n-Club", "n-Tienda", "n-" + NOV]) $(id).textContent = "";
      $("clave").value = ""; $("clave").focus();
    }
  }

  async function cargar() {
    try {
      const sobre = await bajarSobre();
      estado.datos = await descifrar(sobre, estado.k);
      await bajarHist();
    } catch (e) {
      // Si la clave ha cambiado en el servidor, se vuelve a pedir.
      if (e.message === "clave") { olvidar(); mostrarApp(false); $("error").textContent = "La contraseña ha cambiado."; }
      return;
    }
    apuntarVisita();
    pintar();
  }

  // Al volver a la web: traer lo ultimo (lo haya actualizado el reloj o el otro perfil) y apuntarlo como visto.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && estado.k && !$("app").hidden) cargar(); });

  $("login").addEventListener("submit", async e => {
    e.preventDefault();
    $("error").textContent = ""; $("entrar").disabled = true; $("entrar").textContent = "Comprobando…";
    $("entrar").classList.add("cargando");
    try {
      const sobre = await bajarSobre();
      const k = await derivar($("clave").value, sobre.sal, sobre.iter);
      estado.datos = await descifrar(sobre, k);
      estado.k = k;
      guardar(k, sobre, $("recordar").checked);
      await despuesDeClave(null);
    } catch (err) {
      $("error").textContent = err.message === "clave" ? "Contraseña incorrecta." : "No se han podido cargar los datos.";
      $("clave").select();
      const hoja = $("login").querySelector(".sheet");
      hoja.classList.remove("agitar"); void hoja.offsetWidth; hoja.classList.add("agitar");
    } finally {
      $("entrar").disabled = false; $("entrar").textContent = "Entrar";
      $("entrar").classList.remove("cargando");
    }
  });
  $("salir").addEventListener("click", () => { olvidar(); mostrarApp(false); });

  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => {
    const cambia = estado.sec !== b.dataset.sec;
    estado.sec = b.dataset.sec; estado.orden = null;
    try { localStorage.setItem("stock-otto-sec", estado.sec); } catch (e) {}
    pintar();
    if (cambia) { const l = $("lista"); l.classList.remove("cambio"); void l.offsetWidth; l.classList.add("cambio"); }
  }));
  $("q").addEventListener("input", e => { estado.q = e.target.value; pintar(); });

  const irA = sec => document.querySelector(`.tab[data-sec="${sec}"]`)?.click();
  $("filas").addEventListener("click", e => {
    if (e.target.closest("a")) return;
    const tr = e.target.closest("tr[data-ref]");
    if (tr) abrirFicha(tr.dataset.ref);
  });
  $("filas").addEventListener("keydown", e => {
    const tr = e.target.closest("tr[data-ref]");
    if (tr && e.target === tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirFicha(tr.dataset.ref); }
  });
  $("hoy").addEventListener("click", e => {
    const b = e.target.closest(".tarjeta");
    if (b?.dataset.ref) abrirFicha(b.dataset.ref); else if (b?.dataset.sec) irA(b.dataset.sec);
  });
  $("ficha-rango").addEventListener("click", e => {
    const b = e.target.closest("button[data-dias]");
    if (b) { fichaDias = +b.dataset.dias; pintarGrafica(); }
  });
  $("ficha-cerrar").addEventListener("click", () => $("dlg-modelo").close());
  // Sin recorte todavia: la original de la tienda. Si tampoco carga, se deja el hueco vacio.
  document.addEventListener("error", e => {
    const img = e.target;
    if (img.tagName !== "IMG") return;
    if (img.dataset.original && !img.classList.contains("original")) { img.classList.add("original"); img.src = img.dataset.original; return; }
    if (img.id === "ficha-img") $("ficha-foto").hidden = true;
    else img.closest(".foto")?.classList.add("sin-foto");
  }, true);
  $("dlg-modelo").addEventListener("click", e => { if (e.target === $("dlg-modelo")) $("dlg-modelo").close(); });

  if (!window.crypto?.subtle) {
    $("error").textContent = "Este navegador no permite descifrar los datos (hace falta https).";
    $("entrar").disabled = true;
  } else {
    const g = leerGuardada();
    if (g) {
      estado.k = deB64(g.k);
      bajarSobre().then(sobre => {
        if (sobre.sal !== g.sal || sobre.iter !== g.iter) throw new Error("clave");
        return descifrar(sobre, estado.k);
      }).then(d => { estado.datos = d; return despuesDeClave(g); })
        .catch(() => { olvidar(); mostrarApp(false); });
    }
  }
})();
