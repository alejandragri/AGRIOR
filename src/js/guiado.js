/* ============ Guiado GPS en paralelo (líneas AB) sobre la foto aérea y los mapas de tus parcelas ============ */
S.lineas = {title: "Líneas AB", one: "línea AB", label: r => r.nombre, fields: [
  {k:"nombre", l:"Nombre", req:1}, {k:"parcela", l:"Parcela", t:"ref", ref:"parcelas"}, {k:"ancho", l:"Ancho de trabajo (m)", t:"num", req:1},
  {k:"a", l:"Punto A", hide:1}, {k:"b", l:"Punto B", hide:1}], cols:["nombre","parcela","ancho"]};

const G = {A:null, B:null, O:null, ancho:12, parcela:"", gps:null, sim:false, simT:null, run:false, aplicando:false,
  pos:null, hdg:0, vrot:0, vel:0, acc:null, t0:null, track:[], cells:new Set(), bruto:0, zoom:3, pan:[0,0], pasadas:new Set(), wake:null, lineaId:"",
  arriba:true, capa:"foto+sig", full:false, lado:-1, aqui:null, _raf:0,
  /* Contador de horas: tiempo acumulado + tramo en marcha; se para con «Pausar», con «Parar» o solo si el tractor está quieto */
  crono:{acum:0, desde:null, ini:null, fin:null}, pausa:null, autoPausa:true, autoMin:2, ultMov:0, anc:null, tParc:{}, aParc:{}, tick:null, lastTick:0, fueSim:false, tipo:""};
try { const s = JSON.parse(localStorage.getItem("mi-explotacion-guiado")||"null"); if (s) Object.assign(G, {ancho:s.ancho||12, parcela:s.parcela||"", A:s.A||null, B:s.B||null, lineaId:s.lineaId||"", arriba:s.arriba ?? true, capa:s.capa||"foto+sig", zoom:s.zoom||3, autoPausa:s.autoPausa ?? true, autoMin:s.autoMin||2, tipo:s.tipo||""}); } catch(e) {}
const gSave = () => { try { localStorage.setItem("mi-explotacion-guiado", JSON.stringify({ancho:G.ancho, parcela:G.parcela, A:G.A, B:G.B, lineaId:G.lineaId, arriba:G.arriba, capa:G.capa, zoom:G.zoom, autoPausa:G.autoPausa, autoMin:G.autoMin, tipo:G.tipo})); } catch(e) {} };

/* ---- Contador de horas de la labor ---- */
const cronoMs = () => G.crono.acum + (G.crono.desde ? Date.now() - G.crono.desde : 0);
const fmtCrono = ms => { const m = Math.floor(ms/60000); return `${Math.floor(m/60)}:${String(m%60).padStart(2,"0")}`; };
/* Reparte el tiempo en marcha entre la parcela que se pisa (o la elegida) */
function tickParc(){ const t = Date.now(); if (G.crono.desde && G.lastTick) { const k = G.aqui || G.parcela || ""; G.tParc[k] = (G.tParc[k]||0) + (t - G.lastTick); } G.lastTick = t; }
function cronoSeguir(){ const t = Date.now(); if (!G.crono.desde) G.crono.desde = t; if (!G.crono.ini) G.crono.ini = t; G.pausa = null; G.ultMov = t; G.anc = null; G.lastTick = t; }
function cronoPausar(motivo){ tickParc(); if (G.crono.desde) { G.crono.acum += Date.now() - G.crono.desde; G.crono.desde = null; G.crono.fin = Date.now(); } G.pausa = motivo; sesSave(); }
/* La labor a medias se guarda en el dispositivo: si se cierra la app o se sale del guiado no se pierde */
const SES_K = "mi-explotacion-guiado-sesion";
function sesSave(){
  try {
    if (!G.cells.size && cronoMs() < 30000) return localStorage.removeItem(SES_K);
    localStorage.setItem(SES_K, JSON.stringify({O:G.O, crono:{acum:cronoMs(), ini:G.crono.ini, fin:G.crono.desde ? Date.now() : G.crono.fin}, tParc:G.tParc, aParc:G.aParc, cells:[...G.cells], bruto:G.bruto, pas:[...G.pasadas], sim:G.fueSim, celda:celda(), parcela:G.parcela}));
  } catch(e) {}
}
function sesLeer(){
  try { const s = JSON.parse(localStorage.getItem(SES_K)||"null"); if (!s || s.celda !== celda()) return;
    Object.assign(G, {O:s.O, crono:{acum:s.crono.acum||0, desde:null, ini:s.crono.ini, fin:s.crono.fin}, pausa:"parado", tParc:s.tParc||{}, aParc:s.aParc||{}, cells:new Set(s.cells||[]), bruto:s.bruto||0, pasadas:new Set(s.pas||[]), fueSim:!!s.sim});
  } catch(e) {}
}
const laborAMedias = () => G.cells.size > 0 || cronoMs() >= 60000;
/* Cada segundo con el GPS en marcha: tiempo por parcela, pausa automática y marcador */
function tic(){
  tickParc();
  if (G.autoPausa && G.crono.desde && !G.sim && Date.now() - G.ultMov > G.autoMin*60000) { cronoPausar("auto"); toast(`⏸ Tractor parado: contador en pausa`); render(); return; }
  if (++G._n % 15 === 0) sesSave();
  stats();
}
const ANCHOS = [3, 4.5, 6, 9, 12, 15, 18, 21, 24, 28, 36];
const CAPAS = {"foto+sig":"Foto y recintos", "foto":"Solo foto", "no":"Sin foto"};

/* ---- Proyección local en metros alrededor de un origen fijo de la sesión ---- */
const R0 = 6378137;
const parcG = id => DB.parcelas.find(p => p.id === id && p.geo?.length > 2);
const conMapa = () => DB.parcelas.filter(p => p.geo?.length > 2);
function origen(lat, lng){ if (!G.O) G.O = G.A || centro(parcG(G.parcela)?.geo) || centro(conMapa()[0]?.geo) || (lat != null ? [lat, lng] : [39.5, -3.3]); return G.O; }
function toXY(lat, lng){ const o = origen(lat, lng); return [(lng-o[1])*Math.PI/180*R0*Math.cos(o[0]*Math.PI/180), (lat-o[0])*Math.PI/180*R0]; }
function toLL(x, y){ const o = origen(); return [o[0] + y/R0*180/Math.PI, o[1] + x/(R0*Math.cos(o[0]*Math.PI/180))*180/Math.PI]; }
function ejes(){ if (!G.A || !G.B) return null; const a = toXY(...G.A), b = toXY(...G.B), dx = b[0]-a[0], dy = b[1]-a[1], L = Math.hypot(dx, dy); if (L < 1) return null; const u = [dx/L, dy/L]; return {a, u, n:[-u[1], u[0]], L}; }
/* Desvío respecto a la pasada más cercana: k = número de pasada, e = metros a la izquierda de esa línea */
function desvio(p){ const E = ejes(); if (!E || !p) return null; const rx = p[0]-E.a[0], ry = p[1]-E.a[1], d = rx*E.n[0] + ry*E.n[1], k = Math.round(d / G.ancho); return {k, e: d - k*G.ancho, s: rx*E.u[0] + ry*E.u[1], E}; }

/* ---- Cobertura: celdas de ancho/4 marcadas a lo largo de cada tramo aplicado ---- */
const celda = () => Math.max(0.5, G.ancho/4);
function cubrir(p, q){
  const dx = q[0]-p[0], dy = q[1]-p[1], L = Math.hypot(dx, dy); if (L < 0.05 || L > 60) return;
  G.bruto += L * G.ancho; const kp = G.aqui || G.parcela || ""; G.aParc[kp] = (G.aParc[kp]||0) + L * G.ancho;
  const c = celda(), ux = dx/L, uy = dy/L, nx = -uy, ny = ux;
  for (let s = 0; s <= L; s += c/2) for (let w = -G.ancho/2 + c/2; w <= G.ancho/2; w += c/2) {
    const x = p[0] + ux*s + nx*w, y = p[1] + uy*s + ny*w; G.cells.add(`${Math.floor(x/c)},${Math.floor(y/c)}`);
  }
}
const haCubiertas = () => G.cells.size * celda()**2 / 10000;
const borrarCobertura = () => { G.cells = new Set(); G.bruto = 0; G.track = []; G.pasadas = new Set(); G.tParc = {}; G.aParc = {}; G.fueSim = false; G.pausa = null;
  G.crono = {acum:0, desde:null, ini:null, fin:null}; if (G.run) cronoSeguir(); sesSave(); };

function nuevaPos(lat, lng, acc, vel){
  let p = toXY(lat, lng);
  if (Math.hypot(p[0], p[1]) > 30000) { G.O = [lat, lng]; G.cells = new Set(); G.track = []; G.bruto = 0; G.anc = null; G.pos = null; p = [0, 0]; }
  G.acc = acc; if (vel != null && !isNaN(vel)) G.vel = vel;
  // ¿Se mueve de verdad? El GPS del móvil «baila» unos metros aunque el tractor esté quieto
  const anda = (vel != null && !isNaN(vel) && vel > 0.8) || !G.anc || Math.hypot(p[0]-G.anc[0], p[1]-G.anc[1]) > Math.max(6, (acc||5)*1.5);
  if (anda) { G.anc = p; G.ultMov = Date.now(); if (G.pausa === "auto") { cronoSeguir(); toast("▶ En marcha: el contador sigue"); setTimeout(render); } }
  if (G.pos) {
    const d = Math.hypot(p[0]-G.pos.xy[0], p[1]-G.pos.xy[1]);
    if (d < 0.8) { pedirPintar(); return; }
    G.hdg = Math.atan2(p[0]-G.pos.xy[0], p[1]-G.pos.xy[1]);
    if (G.aplicando && G.crono.desde) cubrir(G.pos.xy, p);
    G.track.push(p); if (G.track.length > 20000) G.track.shift();
  }
  G.pos = {xy:p, ll:[lat, lng]};
  const dv = desvio(p); if (dv && G.aplicando) G.pasadas.add(dv.k);
  const q = typeof parcelaEn === "function" ? parcelaEn(lat, lng) : null;
  const antes = G.aqui; tickParc(); G.aqui = q?.dentro ? q.p.id : null;
  if (G.aqui && !G.parcela) { G.parcela = G.aqui; gSave(); }
  if (antes !== G.aqui) { chip(); if (G.aqui && G.crono.desde && G.cells.size) toast(`📍 Entras en ${q.p.nombre}: lo de cada parcela se guarda aparte`); }
  pedirPintar();
}

/* ---- Simulación para probar sin moverse ---- */
function simular(){
  if (!G.A || !G.B) { if (!ladoLinea(0, true)) { G.A = toLL(-100, 0); G.B = toLL(100, 0); gSave(); } }
  const E = ejes(); if (!E) return toast("Elige primero la línea de guiado");
  let k = 0, dir = 1, s = -8, t = 0;
  pararGuiado(true);
  G.sim = true; G.run = true; G.aplicando = true; G.pos = null; G.pan = [0, 0]; borrarCobertura(); G.fueSim = true; cronoSeguir(); arrancarTic();
  G.simT = setInterval(() => {
    const v = 2.4; t += 0.25; s += dir * v * 0.5; // 8,6 km/h, paso de 0,5 s
    if (s > E.L + 8 || s < -8) { k++; dir = -dir; s = dir > 0 ? -8 : E.L + 8; }
    const ruido = Math.sin(t*0.9)*0.35 + Math.sin(t*2.3)*0.12 + (Math.random()-0.5)*0.08;
    const x = E.a[0] + E.u[0]*s + E.n[0]*(k*G.ancho + ruido), y = E.a[1] + E.u[1]*s + E.n[1]*(k*G.ancho + ruido);
    const ll = toLL(x, y); nuevaPos(ll[0], ll[1], 1.5, v);
  }, 500);
  render();
}

function startGPS(){
  if (!navigator.geolocation) return toast("Este dispositivo no tiene GPS disponible");
  pararGuiado(true);
  G.run = true; G.pan = [0, 0]; cronoSeguir(); arrancarTic();
  if (typeof parteAuto === "function") parteAuto();
  G.gps = navigator.geolocation.watchPosition(p => nuevaPos(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.speed), err => { toast(err.code === 1 ? "Permite el acceso a la ubicación para usar el guiado" : "Sin señal GPS"); }, {enableHighAccuracy:true, maximumAge:0, timeout:30000});
  try { navigator.wakeLock?.request("screen").then(w => G.wake = w).catch(()=>{}); } catch(e) {}
  render();
}
function arrancarTic(){ clearInterval(G.tick); G._n = 0; G.tick = setInterval(tic, 1000); }
function pararGuiado(silencio){
  if (G.run) cronoPausar("parado"); clearInterval(G.tick); G.tick = null;
  if (G.gps != null) navigator.geolocation.clearWatch(G.gps); G.gps = null;
  clearInterval(G.simT); G.simT = null; G.sim = false; G.run = false;
  try { G.wake?.release(); } catch(e) {} G.wake = null;
  if (!silencio) render();
}
function nuevaLinea(A, B, msg){ G.A = A; G.B = B; G.lineaId = ""; G.pasadas = new Set(); gSave(); if (msg) toast(msg); render(); }
function marcar(cual){
  const tomar = ll => { if (cual === "A") { G.A = ll; G.B = null; G.lineaId = ""; G.lado = -1; gSave(); toast("Punto A marcado. Avanza en línea recta y marca B"); render(); } else nuevaLinea(G.A, ll, "Punto B marcado: línea lista"); };
  if (G.pos && G.run) return tomar(G.pos.ll);
  if (!navigator.geolocation) return toast("Este dispositivo no tiene GPS disponible");
  toast("Buscando posición…");
  navigator.geolocation.getCurrentPosition(p => tomar([p.coords.latitude, p.coords.longitude]), () => toast("No se pudo obtener la posición"), {enableHighAccuracy:true, timeout:30000});
}
function rumbo(){
  const v = Number(($("#gRumbo")?.value || "").replace(",", "."));
  if (!G.A) return toast("Marca primero el punto A");
  if (isNaN(v)) return toast("Escribe el rumbo en grados (0 = norte, 90 = este)");
  const a = toXY(...G.A), r = v*Math.PI/180; nuevaLinea(G.A, toLL(a[0] + Math.sin(r)*200, a[1] + Math.cos(r)*200), `Línea a ${v}° creada`);
}
/* Lados de la parcela de más largo a más corto: la línea va paralela al lado que elijas */
function ladosParcela(p){
  const g = p?.geo; if (!g || g.length < 3) return [];
  return g.map((q, i) => { const r = g[(i+1) % g.length], a = toXY(...q), b = toXY(...r); return {a:q, b:r, m:Math.hypot(b[0]-a[0], b[1]-a[1])}; }).filter(l => l.m > 5).sort((x, y) => y.m - x.m);
}
function ladoLinea(i, silencio){
  const L = ladosParcela(parcG(G.parcela)); if (!L.length) { if (!silencio) toast("Esta parcela no tiene mapa: cárgalo con «Mapas de parcelas»"); return false; }
  G.lado = i % Math.min(L.length, 6); const l = L[G.lado];
  G.A = l.a; G.B = l.b; G.lineaId = ""; G.pasadas = new Set(); gSave();
  if (!silencio) { toast(`Pasadas paralelas al lado de ${fnum(Math.round(l.m))} m`); G.pan = [0, 0]; render(); }
  return true;
}

/* ---- Foto aérea (PNOA del IGN) y recintos SIGPAC pintados como teselas; se guardan para usarlas sin cobertura ---- */
const T2 = z => Math.pow(2, z);
const lng2t = (lng, z) => (lng + 180) / 360 * T2(z);
const lat2t = (lat, z) => { const r = lat*Math.PI/180; return (1 - Math.log(Math.tan(r) + 1/Math.cos(r)) / Math.PI) / 2 * T2(z); };
const t2lng = (x, z) => x / T2(z) * 360 - 180;
const t2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2*y/T2(z)))) * 180/Math.PI;
const urlSigT = (z, x, y) => { const n = T2(z), M = 2*Math.PI*R0, x0 = x/n*M - M/2, x1 = (x+1)/n*M - M/2, y1 = M/2 - y/n*M, y0 = M/2 - (y+1)/n*M;
  return `${SIGPAC_WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=AU.Sigpac:recinto&STYLES=recinto&FORMAT=image/png&TRANSPARENT=true&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${x0},${y0},${x1},${y1}`; };
const IMG = new Map();
function imagen(url){
  let t = IMG.get(url); if (t) { IMG.delete(url); IMG.set(url, t); return t; }
  t = new Image(); t.decoding = "async"; t.onload = pedirPintar; t.onerror = () => setTimeout(() => { if (IMG.get(url) === t) IMG.delete(url); }, 20000);
  t.src = url; IMG.set(url, t); if (IMG.size > 300) IMG.delete(IMG.keys().next().value); return t;
}
function fondo(c, V, w, h, dpr){
  if (G.capa === "no" || typeof urlOrto !== "function") return;
  const esq = [[0,0],[w,0],[0,h],[w,h]].map(([X, Y]) => toLL(...V.W(X, Y))), la = esq.map(e => e[0]), ln = esq.map(e => e[1]);
  const lat0 = (Math.min(...la) + Math.max(...la)) / 2;
  let z = Math.max(8, Math.min(19, Math.round(Math.log2(156543.034 * Math.cos(lat0*Math.PI/180) * V.sc * Math.min(2, dpr))))), x0, x1, y0, y1;
  for (;;) { x0 = Math.floor(lng2t(Math.min(...ln), z)); x1 = Math.floor(lng2t(Math.max(...ln), z)); y0 = Math.floor(lat2t(Math.max(...la), z)); y1 = Math.floor(lat2t(Math.min(...la), z)); if ((x1-x0+1)*(y1-y0+1) <= 64 || z <= 8) break; z--; }
  const capas = [urlOrto]; if (G.capa === "foto+sig" && z >= 14 && typeof SIGPAC_WMS !== "undefined") capas.push(urlSigT);
  for (const url of capas) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const im = imagen(url(z, x, y)); if (!im.complete || !im.naturalWidth) continue;
    const nw = toXY(t2lat(y, z), t2lng(x, z)), se = toXY(t2lat(y+1, z), t2lng(x+1, z)), [X, Y] = V.P(nw[0], nw[1]);
    c.setTransform(dpr*V.co, dpr*V.si, -dpr*V.si, dpr*V.co, dpr*X, dpr*Y);
    c.drawImage(im, 0, 0, (se[0]-nw[0])*V.sc + 0.7, (nw[1]-se[1])*V.sc + 0.7);
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---- Dibujo ---- */
const pedirPintar = () => { if (!G._raf) G._raf = requestAnimationFrame(() => { G._raf = 0; pintar(); }); };
function vista(w, h){
  const meta = G.arriba && G.pos ? -G.hdg : 0; let d = meta - G.vrot; d = Math.atan2(Math.sin(d), Math.cos(d)); G.vrot += Math.abs(d) < 0.02 ? d : d * 0.45;
  const sc = G.zoom, th = G.vrot, co = Math.cos(th), si = Math.sin(th);
  const base = G.pos?.xy || (G.A ? toXY(...G.A) : null) || (parcG(G.parcela) ? toXY(...centro(parcG(G.parcela).geo)) : [0, 0]);
  const ctr = [base[0] + G.pan[0], base[1] + G.pan[1]], cx = w/2, cy = G.pos && !G.pan[0] && !G.pan[1] ? h*0.64 : h/2;
  const P = (x, y) => { const vx = (x-ctr[0])*sc, vy = -(y-ctr[1])*sc; return [cx + co*vx - si*vy, cy + si*vx + co*vy]; };
  const W = (X, Y) => { const dx = X-cx, dy = Y-cy; return [ctr[0] + (co*dx + si*dy)/sc, ctr[1] - (-si*dx + co*dy)/sc]; };
  return {P, W, sc, co, si, th, cx, cy, ctr};
}
function pintar(){
  const cv = $("#gCanvas"); if (!cv) return;
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  if (cv.width !== Math.round(w*dpr) || cv.height !== Math.round(h*dpr)) { cv.width = Math.round(w*dpr); cv.height = Math.round(h*dpr); }
  const c = cv.getContext("2d"); c.setTransform(dpr,0,0,dpr,0,0);
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  c.fillStyle = col("--g-bg"); c.fillRect(0,0,w,h);
  const V = vista(w, h), P = V.P, sc = V.sc, foto = G.capa !== "no";
  fondo(c, V, w, h, dpr);
  if (foto) { c.fillStyle = "rgba(0,0,0,.18)"; c.fillRect(0,0,w,h); }
  // Parcelas con mapa: la elegida resaltada, las demás con su nombre
  const poli = g => { c.beginPath(); g.forEach((q, i) => { const [x, y] = P(...toXY(q[0], q[1])); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); };
  const etiquetas = [];
  for (const p of conMapa()) {
    const sel = p.id === G.parcela; poli(p.geo);
    c.fillStyle = sel ? "rgba(255,210,63,.10)" : foto ? "rgba(255,255,255,.04)" : col("--g-field"); c.fill();
    c.strokeStyle = sel ? col("--g-line-on") : foto ? "rgba(255,255,255,.85)" : col("--g-edge"); c.lineWidth = sel ? 3.5 : 1.6; c.stroke();
    if (sc > 0.2) { const ct = centro(p.geo), [x, y] = P(...toXY(ct[0], ct[1])); if (x > -50 && x < w+50 && y > -20 && y < h+20) etiquetas.push([p.nombre, x, y, sel]); }
  }
  // Cobertura (en metros, con la misma rotación que la vista)
  const cs = celda(), a = V.co*sc, b = V.si*sc, e0 = V.cx - a*V.ctr[0] - b*V.ctr[1], f0 = V.cy - b*V.ctr[0] + a*V.ctr[1];
  c.setTransform(dpr*a, dpr*b, dpr*b, -dpr*a, dpr*e0, dpr*f0); c.fillStyle = col("--g-cov");
  for (const k of G.cells) { const [i, j] = k.split(",").map(Number); c.fillRect(i*cs, j*cs, cs*1.04, cs*1.04); }
  c.setTransform(dpr,0,0,dpr,0,0);
  // Líneas guía: la pasada actual en amarillo, las vecinas discontinuas con su número
  const E = ejes(), dv = desvio(G.pos?.xy || V.ctr);
  if (E) {
    const span = Math.hypot(w, h)/sc, k0 = dv ? dv.k : 0, s0 = dv ? dv.s : 0, nVis = Math.min(40, Math.ceil(span/G.ancho/2/(G.ancho*sc >= 36 ? 1 : Math.ceil(36 / (G.ancho*sc))))+1);
    const paso = G.ancho*sc >= 36 ? 1 : Math.ceil(36 / (G.ancho*sc)); // con poco zoom, menos líneas para que no se emborrone
    for (let k = k0-nVis*paso; k <= k0+nVis*paso; k++) {
      if (k !== k0 && (k - k0) % paso) continue;
      const ox = E.a[0] + E.n[0]*k*G.ancho, oy = E.a[1] + E.n[1]*k*G.ancho, on = k === k0 && G.pos;
      const [x1,y1] = P(ox + E.u[0]*(s0-span), oy + E.u[1]*(s0-span)), [x2,y2] = P(ox + E.u[0]*(s0+span), oy + E.u[1]*(s0+span));
      c.beginPath(); c.moveTo(x1,y1); c.lineTo(x2,y2);
      if (on) { c.strokeStyle = "rgba(0,0,0,.45)"; c.lineWidth = 7; c.stroke(); }
      c.strokeStyle = on ? col("--g-line-on") : col("--g-line"); c.lineWidth = on ? 4 : 1.6; c.setLineDash(on ? [] : [10,8]); c.stroke(); c.setLineDash([]);
    }
    for (const [lbl, ll] of [["A", G.A], ["B", G.B]]) { const [x,y] = P(...toXY(ll[0], ll[1])); c.fillStyle = col("--g-line-on"); c.beginPath(); c.arc(x,y,11,0,7); c.fill(); c.strokeStyle = "#000"; c.lineWidth = 1.5; c.stroke(); c.fillStyle = "#111"; c.font = "bold 12px system-ui"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(lbl, x, y+0.5); }
  }
  // Nombres de parcela
  c.font = "600 13px system-ui"; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
  for (const [t, x, y, sel] of etiquetas.slice(0, 40)) { c.strokeStyle = "rgba(0,0,0,.75)"; c.lineWidth = 4; c.strokeText(t, x, y); c.fillStyle = sel ? col("--g-line-on") : "#fff"; c.fillText(t, x, y); }
  // Rastro
  if (G.track.length > 1) { c.beginPath(); G.track.forEach((q,i)=>{ const [x,y] = P(q[0],q[1]); i?c.lineTo(x,y):c.moveTo(x,y); }); c.strokeStyle = col("--g-track"); c.lineWidth = 1.5; c.stroke(); }
  // Tractor y apero
  if (G.pos) {
    const [x,y] = P(...G.pos.xy); c.save(); c.translate(x,y); c.rotate(G.hdg + V.th);
    const aw = Math.max(G.ancho*sc, 24);
    c.fillStyle = "rgba(0,0,0,.45)"; c.fillRect(-aw/2-1, 9, aw+2, 10);
    c.fillStyle = G.aplicando ? col("--g-cov-on") : "rgba(200,200,200,.6)"; c.fillRect(-aw/2, 10, aw, 8);
    c.beginPath(); c.moveTo(0,-24); c.lineTo(15,16); c.lineTo(0,9); c.lineTo(-15,16); c.closePath();
    c.fillStyle = col("--g-car"); c.fill(); c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.stroke(); c.restore();
  } else {
    const msg = G.run ? "Esperando señal GPS…" : !conMapa().length ? "Carga los mapas de tus parcelas" : "Pulsa «Empezar» en el tractor";
    c.font = "600 15px system-ui"; c.textAlign = "center"; c.strokeStyle = "rgba(0,0,0,.7)"; c.lineWidth = 4; c.strokeText(msg, w/2, h/2); c.fillStyle = "#fff"; c.fillText(msg, w/2, h/2);
  }
  // Escala y norte
  const m = [1,2,5,10,20,50,100,200,500,1000,2000].find(v => v*sc > 60) || 2000;
  c.fillStyle = "rgba(0,0,0,.55)"; c.fillRect(8, h-34, m*sc+12, 26); c.fillStyle = "#fff"; c.fillRect(14, h-14, m*sc, 3); c.font = "11px system-ui"; c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillText(m >= 1000 ? `${m/1000} km` : `${m} m`, 14, h-19);
  c.save(); c.translate(w-28, h-28); c.fillStyle = "rgba(0,0,0,.55)"; c.beginPath(); c.arc(0,0,18,0,7); c.fill(); c.rotate(V.th);
  c.fillStyle = "#ff5a4d"; c.beginPath(); c.moveTo(0,-13); c.lineTo(5,0); c.lineTo(-5,0); c.closePath(); c.fill(); c.fillStyle = "#ddd"; c.beginPath(); c.moveTo(0,13); c.lineTo(5,0); c.lineTo(-5,0); c.closePath(); c.fill();
  c.restore();
  if (Math.abs(G.vrot - (G.arriba && G.pos ? -G.hdg : 0)) > 0.02) pedirPintar();
  barra(dv);
}
function barra(dv){
  const bar = $("#gBar"); if (!bar) return;
  let big = "", sub = "", cls = "", leds = Array(15).fill("");
  if (G.run && G.pausa) { big = "⏸ En pausa"; sub = G.pausa === "auto" ? `Tractor parado más de ${G.autoMin} min · sigue solo al moverte` : "El contador de horas está parado · pulsa «Seguir»"; cls = "warn"; }
  else if (!G.A || !G.B) { big = G.A ? "Marca el punto B" : "Elige la línea"; sub = G.A ? "Avanza recto y pulsa «B»" : "Paso 3, abajo: por el lado de la parcela o marcando A y B"; }
  else if (!G.pos) { big = G.run ? "Buscando GPS…" : "Listo"; sub = G.run ? "Sal a cielo abierto si tarda" : `Ancho ${fnum(G.ancho)} m · pulsa «Empezar»`; }
  else if (dv) {
    const sentido = Math.sin(G.hdg)*dv.E.u[0] + Math.cos(G.hdg)*dv.E.u[1] >= 0 ? 1 : -1;
    const izq = dv.e * sentido; // metros a la izquierda de la línea, según el avance
    const cm = Math.round(Math.abs(izq)*100), paso = 0.08;
    const m = Math.max(-7, Math.min(7, Math.round(izq/paso)));
    leds = Array.from({length:15}, (_, i) => { const j = i - 7; if (j === 0) return "c"; const on = (m > 0 && j < 0 && -j <= m) || (m < 0 && j > 0 && j <= -m); return on ? (Math.abs(j) > 4 ? "r" : "a") : ""; });
    cls = cm <= 10 ? "ok" : cm <= 40 ? "warn" : "crit";
    const n = dv.k >= 0 ? dv.k + 1 : dv.k;
    big = cm <= 10 ? `<span class="gx-ok">✓</span> En línea` : izq > 0 ? `${cm < 100 ? cm + " cm" : fnum(Math.round(cm/10)/10) + " m"} <span class="gx-arr">▶</span>` : `<span class="gx-arr">◀</span> ${cm < 100 ? cm + " cm" : fnum(Math.round(cm/10)/10) + " m"}`;
    sub = cm <= 10 ? `Pasada ${n} · sigue recto` : `Pasada ${n} · gira a la ${izq > 0 ? "derecha" : "izquierda"}`;
  }
  bar.className = `gx-bar ${cls}`;
  bar.innerHTML = `<div class="g-leds">${leds.map(v=>`<i class="${v}"></i>`).join("")}</div><div class="gx-big">${big}</div><div class="gx-sub">${sub}</div>`;
  stats();
}
function stats(){
  const st = $("#gStats"); if (!st) return;
  const ha = haCubiertas(), solape = G.bruto ? Math.max(0, 1 - ha*10000/G.bruto) : 0, ms = cronoMs();
  st.innerHTML = [[G.crono.desde || !ms ? "Tiempo" : "Tiempo ⏸", `${fmtCrono(ms)}<small class="gx-seg">:${String(Math.floor(ms/1000)%60).padStart(2,"0")}</small>`, "h"], ["Trabajado", fnum(Math.round(ha*100)/100), "ha"], ["Velocidad", `${fnum(Math.round((G.vel||0)*36)/10)}`, "km/h"], ["Solape", Math.round(solape*100), "%"], ["GPS", G.acc!=null?`±${fnum(Math.round(G.acc*10)/10)}`:"—", G.acc!=null?"m":""]]
    .map(([k,v,u])=>`<div class="${k.startsWith("Tiempo") && !G.crono.desde && ms ? "gx-pause" : ""}"><span>${k}</span><b ${k==="GPS"&&G.acc>5?'class="g-bad"':""}>${v}<small> ${u}</small></b></div>`).join("");
}
function chip(){
  const el = $("#gChip"); if (!el) return;
  const aqui = G.aqui && DB.parcelas.find(p => p.id === G.aqui), sel = DB.parcelas.find(p => p.id === G.parcela);
  const cu = p => { const c = DB.cultivos.filter(x => x.parcela === p.id).sort((a, b) => Number(b.campana) - Number(a.campana))[0]; return c ? ` · ${esc(c.cultivo)}` : ""; };
  el.innerHTML = aqui ? `📍 Estás en <b>${esc(aqui.nombre)}</b>${cu(aqui)}` : sel ? `Parcela: <b>${esc(sel.nombre)}</b>${sel.superficie ? ` · ${fnum(sel.superficie)} ha` : ""}` : "";
  el.hidden = !el.innerHTML;
}

/* ---- Pantalla ---- */
const bigBtn = (act, txt, cls = "", extra = "") => `<button class="btn gx-b ${cls}" data-act="${act}" ${extra}>${txt}</button>`;
TABS.guia = {title: "Guiado", render(){
  const L = DB.lineas, parc = DB.parcelas.find(p => p.id === G.parcela), conM = conMapa().length, lados = ladosParcela(parcG(G.parcela));
  const ord = [...L].sort((a, b) => (b.parcela === G.parcela) - (a.parcela === G.parcela));
  const lineaTxt = G.A && G.B ? `${fnum(Math.round((Math.atan2(...(() => { const a = toXY(...G.A), b = toXY(...G.B); return [b[0]-a[0], b[1]-a[1]]; })())*180/Math.PI+360)%360))}°${G.lineaId ? ` · ${esc(refName("lineas", G.lineaId))}` : G.lado >= 0 ? ` · paralela al ${["lado más largo", "2.º lado", "3.er lado", "4.º lado", "5.º lado", "6.º lado"][G.lado]}` : ""}` : "";
  return `<div class="gx ${G.full ? "gx-full" : ""}" id="gx">
    <div class="gx-bar" id="gBar"></div>
    <div class="gx-view"><canvas id="gCanvas" aria-label="Vista de guiado"></canvas>
      <div class="gx-chip" id="gChip" hidden></div>
      <div class="gx-side">
        <button class="btn" data-act="g-zoom" data-z="1.5" aria-label="Acercar">+</button>
        <button class="btn" data-act="g-zoom" data-z="0.667" aria-label="Alejar">−</button>
        <button class="btn" data-act="g-centrar" aria-label="Centrar" title="Centrar">◎</button>
        <button class="btn" data-act="g-arriba" aria-label="${G.arriba ? "Tractor hacia arriba" : "Norte arriba"}" title="${G.arriba ? "Tractor hacia arriba" : "Norte arriba"}">${G.arriba ? "▲" : "N"}</button>
        <button class="btn" data-act="g-capa" aria-label="Fondo: ${CAPAS[G.capa]}" title="Fondo: ${CAPAS[G.capa]}">🛰</button>
        <button class="btn" data-act="g-full" aria-label="${G.full ? "Salir de pantalla completa" : "Pantalla completa"}" title="Pantalla completa">${G.full ? "✕" : "⛶"}</button>
      </div></div>
    <div class="gx-stats" id="gStats"></div>
    <div class="gx-ctl">
      ${G.run ? `${bigBtn("g-apl", G.aplicando ? "● Apero trabajando" : "○ Apero levantado", G.aplicando ? "gx-on" : "gx-off")}
        ${!G.B ? bigBtn(G.A ? "g-B" : "g-A", G.A ? "Marcar B" : "Marcar A", "gx-ab") : ""}
        ${G.pausa ? bigBtn("g-seguir", "▶ Seguir", "primary") : bigBtn("g-pausa", "⏸ Pausar", "gx-pau")}
        ${bigBtn("g-stop", "■ Parar", "danger")}`
      : `${bigBtn("g-start", laborAMedias() ? `▶ Seguir con la labor (${fmtCrono(cronoMs())} h)` : "▶ Empezar", "primary")}${laborAMedias() ? "" : bigBtn("g-sim", "Probar sin moverme")}`}
    </div>
    ${laborAMedias() ? `<div class="gx-ctl gx-ctl2"><button class="btn ${G.run ? "" : "primary"}" data-act="g-save">✓ Terminar labor${typeof parteAbierto === "function" && parteAbierto() ? " y añadir al parte" : " y guardar"}</button><button class="btn" data-act="g-reset">Borrar lo trabajado</button></div>` : ""}
  </div>
  <div class="gx-pasos">
    <section class="panel gx-paso"><h3><span class="gx-n">1</span> ¿Dónde vas a trabajar?</h3>
      <div class="fld"><label for="gParc">Parcela</label><select id="gParc"><option value="">Sin parcela</option>${DB.parcelas.map(p=>`<option value="${p.id}" ${p.id===G.parcela?"selected":""}>${esc(p.nombre)}${p.geo?.length > 2 ? "" : " (sin mapa)"}</option>`).join("")}</select></div>
      <p class="muted gx-nota">${conM ? `${conM} de ${DB.parcelas.length} parcelas tienen mapa y se ven en el guiado.` : "Tus parcelas aún no tienen mapa. Cárgalos para verlas en el guiado y trazar las pasadas por su lado."}${G.aqui ? " Al moverte, la app reconoce sola la parcela que pisas." : ""}</p>
      <div class="toolbar"><button class="btn ${conM < DB.parcelas.length ? "primary" : ""}" data-act="g-mapas">🗺 Mapas de parcelas</button>${parc && !parc.geo?.length ? `<span class="pill warn">Esta parcela no tiene mapa</span>` : ""}</div>
    </section>
    <section class="panel gx-paso"><h3><span class="gx-n">2</span> Ancho del apero</h3>
      <div class="gx-chips" role="group" aria-label="Ancho de trabajo">${ANCHOS.map(v => `<button class="chip ${v === G.ancho ? "on" : ""}" data-act="g-ancho" data-v="${v}">${fnum(v)} m</button>`).join("")}</div>
      <div class="fld"><label for="gAncho">Otro ancho (m)</label><input id="gAncho" type="number" step="0.1" min="0.5" inputmode="decimal" value="${G.ancho}"></div>
    </section>
    <section class="panel gx-paso"><h3><span class="gx-n">3</span> Línea de las pasadas</h3>
      ${G.A && G.B ? `<p class="gx-ok-line">✓ Línea lista: ${lineaTxt}</p>` : `<p class="muted gx-nota">Elige cómo trazar la primera pasada. Las demás salen paralelas, separadas por el ancho del apero.</p>`}
      <div class="gx-opts">
        ${lados.length ? `<button class="btn ${!G.A || !G.B ? "primary" : ""}" data-act="g-lado">📐 ${G.lado >= 0 ? "Probar otro lado ↻" : "Paralela al lado más largo"}</button>` : ""}
        <button class="btn" data-act="g-A">📍 Marcar A aquí</button>
        <button class="btn" data-act="g-B" ${G.A ? "" : "disabled"}>📍 Marcar B aquí</button>
      </div>
      <details class="gx-mas"><summary>Más opciones</summary>
        <div class="toolbar"><input id="gRumbo" type="text" inputmode="decimal" placeholder="Rumbo en grados" style="width:150px" aria-label="Rumbo en grados"><button class="btn" data-act="g-rumbo" ${G.A?"":"disabled"}>A + rumbo</button></div>
        <p class="muted gx-nota">Con A marcado, escribe la dirección (0 = norte, 90 = este).</p>
      </details>
      ${G.A && G.B && !G.lineaId ? `<div class="toolbar"><input id="gNom" type="text" placeholder="Nombre para guardarla" style="flex:1 1 140px" aria-label="Nombre de la línea"><button class="btn" data-act="g-guardar-linea">Guardar línea</button></div>` : ""}
      ${ord.length ? `<h4 class="gx-h4">Líneas guardadas</h4><ul class="alerts">${ord.map(l=>`<li style="border-left-color:var(--guiado)"><div><strong>${esc(l.nombre)}</strong><small>${esc(refName("parcelas",l.parcela)||"Sin parcela")} · ${fnum(l.ancho)} m</small></div><span class="when"><button class="btn" data-act="g-usar" data-id="${l.id}">Usar</button> <button class="btn" data-act="g-borrar-linea" data-id="${l.id}" aria-label="Borrar">×</button></span></li>`).join("")}</ul>` : ""}
    </section>
    <section class="panel gx-paso"><h3><span class="gx-n">4</span> Horas y parte del día</h3>
      <div class="fld chk"><input type="checkbox" id="gAuto" ${G.autoPausa ? "checked" : ""}><label for="gAuto">Parar el contador si el tractor está quieto</label></div>
      <div class="fld"><label for="gAutoMin">Quieto más de</label><select id="gAutoMin" ${G.autoPausa ? "" : "disabled"}>${[1, 2, 3, 5, 10].map(v => `<option value="${v}" ${v === G.autoMin ? "selected" : ""}>${v} min</option>`).join("")}</select></div>
      <p class="muted gx-nota">Con «⏸ Pausar» lo paras tú a mano. Al volver a moverte sigue solo. Si cruzas a otra parcela, al terminar se guarda una labor en cada una con sus horas y hectáreas.</p>
      ${typeof parteGuiado === "function" ? parteGuiado() : ""}
    </section>
  </div>
  <p class="muted gx-nota">La precisión depende del GPS: un móvil da unos 2 a 5 m, suficiente para abonar o tratar con apero ancho. Para sembrar o trabajar con anchos pequeños hace falta un receptor externo con corrección RTK o SBAS. Para ver la foto sin cobertura, descárgala antes en «Mapas de parcelas».</p>`;
}, mount(){ chip(); if (!G.pos && !G._enc && parcG(G.parcela)) { G._enc = true; encuadrar(); } pintar(); gestos(); }};

/* ---- Arrastrar para mover, pellizcar o rueda para acercar ---- */
function gestos(){
  const cv = $("#gCanvas"); if (!cv) return;
  const pts = new Map(); let d0 = 0, z0 = 1;
  cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; d0 = Math.hypot(a[0]-b[0], a[1]-b[1]); z0 = G.zoom; } });
  cv.addEventListener("pointermove", e => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 2) { pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()], d = Math.hypot(a[0]-b[0], a[1]-b[1]); if (d0 > 10) { G.zoom = Math.max(0.05, Math.min(40, z0 * d / d0)); pedirPintar(); } return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
    const co = Math.cos(G.vrot), si = Math.sin(G.vrot);
    G.pan[0] -= (co*dx + si*dy) / G.zoom; G.pan[1] += (-si*dx + co*dy) / G.zoom; pedirPintar();
  });
  const fin = e => { pts.delete(e.pointerId); if (pts.size < 2) d0 = 0; gSave(); };
  cv.addEventListener("pointerup", fin); cv.addEventListener("pointercancel", fin);
  cv.addEventListener("wheel", e => { e.preventDefault(); G.zoom = Math.max(0.05, Math.min(40, G.zoom * (e.deltaY < 0 ? 1.2 : 1/1.2))); pedirPintar(); }, {passive:false});
}

/* ---- Mapas de parcelas: del SIGPAC, desde un fichero o dibujados en el Mapa ---- */
/* Referencia SIGPAC de una parcela: la que dejó la importación de la PAC en las notas, o la de sus campos */
function refSigpac(p){
  const m = String(p.notas || "").match(/Referencia SIGPAC (\d+):(\d+):(\d*):(\d*):(\d+):(\d+):(\d*)/);
  if (m) return {prov:+m[1], mun:+m[2], ag:+m[3] || 0, zona:+m[4] || 0, pol:+m[5], par:+m[6], rec:m[7] === "" ? 1 : +m[7]};
  const num = v => /^\d+$/.test(String(v ?? "").trim()) ? Number(v) : null;
  const prov = num(p.provincia) ?? (typeof PAC_PROV !== "undefined" ? PAC_PROV.findIndex(n => n && norm(n) === norm(p.provincia)) : -1), mun = num(p.municipio);
  if (prov > 0 && mun != null && num(p.poligono) != null && num(p.parcela) != null) return {prov, mun, ag:0, zona:0, pol:num(p.poligono), par:num(p.parcela), rec:num(p.recinto) ?? 1};
  return null;
}
function dialogoMapas(msg){
  const dlg = $("#dlg"), P = DB.parcelas.filter(p => !p._demo || DB.parcelas.every(x => x._demo)), con = P.filter(p => p.geo?.length > 2);
  const busc = P.filter(p => !(p.geo?.length > 2) && refSigpac(p)), sinRef = P.filter(p => !(p.geo?.length > 2) && !refSigpac(p));
  dlg.innerHTML = `<form class="dlg" id="gmFrm" novalidate>
    <header><h2>Mapas de tus parcelas</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></header>
    <div class="body" style="grid-template-columns:1fr">
      <div class="gm-res"><div class="gm-bar"><i style="width:${P.length ? Math.round(con.length/P.length*100) : 0}%"></i></div>
        <p style="margin:6px 0 0"><strong>${con.length} de ${P.length} parcelas tienen mapa.</strong> Con el mapa las ves en el guiado, la app sabe en qué parcela estás y puedes trazar las pasadas por su lado.</p></div>
      ${msg ? `<p class="gm-msg">${msg}</p>` : ""}
      <div class="gm-opc">
        <div class="gm-card"><h4>🛰 Traer del SIGPAC</h4><p class="muted">Busca el contorno oficial de cada recinto con su referencia (polígono, parcela y recinto). Necesita internet.</p>
          <button type="button" class="btn primary" data-act="gm-sigpac" ${busc.length ? "" : "disabled"}>${busc.length ? `Buscar ${busc.length} mapa${busc.length === 1 ? "" : "s"}` : "No falta ninguno con referencia"}</button></div>
        <div class="gm-card"><h4>📁 Desde un fichero</h4><p class="muted">El fichero gráfico de la PAC o el que descargas del visor SIGPAC: KML, GeoJSON, GML o SHP en .zip. Se lee en este dispositivo.</p>
          <label class="btn" for="gmFile">Elegir fichero</label><input type="file" id="gmFile" accept=".kml,.json,.geojson,.gml,.xml,.zip" hidden></div>
        <div class="gm-card"><h4>✏️ Dibujar a mano</h4><p class="muted">En el Mapa, toca las esquinas sobre la foto o recorre el borde con el GPS.</p>
          <button type="button" class="btn" data-act="gm-dibujar">Ir al Mapa</button></div>
        ${typeof bajarMapas === "function" ? `<div class="gm-card"><h4>📥 Foto aérea sin cobertura</h4><p class="muted">Guarda la ortofoto de alrededor de tus parcelas para verla en el tractor sin datos. Mejor con wifi.</p>
          <button type="button" class="btn" data-act="gm-bajar" ${con.length ? "" : "disabled"}>Descargar foto aérea</button></div>` : ""}
      </div>
      <details><summary>Ver qué parcelas tienen mapa</summary><ul class="gm-list">${P.map(p => `<li><span class="${p.geo?.length > 2 ? "gm-si" : "gm-no"}">${p.geo?.length > 2 ? "✓" : "—"}</span> ${esc(p.nombre)}${p.superficie ? ` <small class="muted">${fnum(p.superficie)} ha</small>` : ""}${!(p.geo?.length > 2) && !refSigpac(p) ? ` <small class="muted">sin referencia SIGPAC</small>` : ""}</li>`).join("")}</ul></details>
      ${sinRef.length ? `<p class="muted gx-nota">${sinRef.length} parcela${sinRef.length === 1 ? "" : "s"} sin mapa no tiene${sinRef.length === 1 ? "" : "n"} referencia SIGPAC completa (provincia y municipio en número, polígono y parcela): usa un fichero o dibújala${sinRef.length === 1 ? "" : "s"}.</p>` : ""}
    </div>
    <footer><button type="button" class="btn" data-act="close">Cerrar</button></footer></form>`;
  if (!dlg.open) dlg.showModal();
}
async function mapasSigpac(btn){
  if (!navigator.onLine) return toast("Necesitas conexión a internet para buscar en el SIGPAC");
  const ps = DB.parcelas.filter(p => !(p.geo?.length > 2) && refSigpac(p)); let n = 0, ok = 0;
  btn.disabled = true;
  for (const p of ps) {
    btn.textContent = `Buscando ${++n} de ${ps.length}…`;
    const d = await pacSigpac(refSigpac(p));
    if (d?.geo?.length > 2) { p.geo = d.geo; p._u = now(); delete p._demo; ok++; } else if (n >= 3 && !ok) break;
  }
  if (ok) await save();
  dialogoMapas(ok ? `✓ ${ok} mapa${ok === 1 ? "" : "s"} cargado${ok === 1 ? "" : "s"} del SIGPAC.${ok < ps.length ? ` ${ps.length - ok} no se encontraron.` : ""}` : "El SIGPAC no ha respondido. Prueba más tarde, o descarga el fichero del recinto en el visor SIGPAC y cárgalo aquí.");
  render();
}
async function mapasFichero(file){
  let rs = []; try { rs = await pacLeer(file); } catch(e) { console.warn(e); }
  const conGeo = (rs || []).filter(r => r.geo?.length > 2);
  if (!conGeo.length) return dialogoMapas("Ese fichero no trae contornos que se puedan leer. Prueba con el KML, GML o SHP (.zip) del recinto.");
  let ok = 0, no = 0; const t = now();
  for (const r of conGeo) {
    let p = DB.parcelas.find(p => pacMisma(p, r)) || DB.parcelas.find(p => pacMisma(p, r, true));
    if (!p) { const c = DB.parcelas.filter(p => !p._demo && pacIgual(p.poligono, r.pol) && pacIgual(p.parcela, r.par) && (pacVacio(p.recinto) || pacVacio(r.rec) || pacIgual(p.recinto, r.rec))); if (c.length === 1) p = c[0]; }
    if (!p) { no++; continue; }
    p.geo = r.geo; p._u = t; ok++;
  }
  if (ok) await save();
  dialogoMapas(ok ? `✓ ${ok} mapa${ok === 1 ? "" : "s"} cargado${ok === 1 ? "" : "s"} desde el fichero.${no ? ` ${no} recinto${no === 1 ? "" : "s"} del fichero no coincide${no === 1 ? "" : "n"} con tus parcelas (puedes añadirlos con «Importar PAC»).` : ""}` : `Ningún recinto del fichero coincide con tus parcelas (por polígono, parcela y recinto). Añádelos con «Importar PAC» en Parcelas.`);
  render();
}

document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act;
  if (a.startsWith("gm-")) {
    if (a === "gm-sigpac") mapasSigpac(el);
    else if (a === "gm-dibujar") { $("#dlg").close(); pararGuiado(true); UI.mod = "agri"; UI.tab.agri = "mapa"; render(); }
    else if (a === "gm-bajar") { $("#dlg").close(); bajarMapas(); }
    return;
  }
  if (!a.startsWith("g-")) return;
  if (a === "g-start") startGPS();
  else if (a === "g-sim") simular();
  else if (a === "g-stop") { pararGuiado(); if (laborAMedias()) toast("Parado. Puedes seguir más tarde o terminar la labor"); }
  else if (a === "g-pausa") { cronoPausar("manual"); render(); toast("⏸ Contador en pausa"); }
  else if (a === "g-seguir") { cronoSeguir(); render(); toast("▶ El contador sigue"); }
  else if (a === "g-apl") { G.aplicando = !G.aplicando; render(); }
  else if (a === "g-A") marcar("A");
  else if (a === "g-B") marcar("B");
  else if (a === "g-rumbo") rumbo();
  else if (a === "g-lado") ladoLinea(G.lado + 1);
  else if (a === "g-mapas") dialogoMapas();
  else if (a === "g-ancho") { G.ancho = Number(el.dataset.v); gSave(); render(); }
  else if (a === "g-zoom") { G.zoom = Math.max(0.05, Math.min(40, G.zoom * Number(el.dataset.z))); gSave(); pintar(); }
  else if (a === "g-centrar") { G.pan = [0, 0]; if (!G.pos && parcG(G.parcela)) encuadrar(); pintar(); }
  else if (a === "g-arriba") { G.arriba = !G.arriba; gSave(); render(); }
  else if (a === "g-capa") { const k = Object.keys(CAPAS); G.capa = k[(k.indexOf(G.capa) + 1) % k.length]; gSave(); render(); toast(`Fondo: ${CAPAS[G.capa]}`); }
  else if (a === "g-full") pantallaCompleta(!G.full);
  else if (a === "g-reset") { borrarCobertura(); render(); }
  else if (a === "g-guardar-linea") { const nom = $("#gNom").value.trim() || `${refName("parcelas", G.parcela) || "Línea"} ${DB.lineas.length+1}`; const l = {id:uid(), nombre:nom, parcela:G.parcela, ancho:G.ancho, a:G.A, b:G.B, _u:now()}; DB.lineas.push(l); G.lineaId = l.id; gSave(); save(); render(); toast("Línea guardada"); }
  else if (a === "g-usar") { const l = DB.lineas.find(x=>x.id===el.dataset.id); if (!l) return; Object.assign(G, {A:l.a, B:l.b, ancho:Number(l.ancho), parcela:l.parcela||"", lineaId:l.id, lado:-1, pasadas:new Set(), pan:[0, 0]}); gSave(); render(); toast(`Usando ${l.nombre}`); }
  else if (a === "g-borrar-linea") { DB.lineas = DB.lineas.filter(x=>x.id!==el.dataset.id); tomb(el.dataset.id); if (G.lineaId === el.dataset.id) G.lineaId = ""; save(); render(); }
  else if (a === "g-save") { pantallaCompleta(false); dialogoLabor(); }
});
/* Ajusta el zoom para ver entera la parcela elegida */
function encuadrar(){
  const p = parcG(G.parcela), cv = $("#gCanvas"); if (!p || !cv) return;
  const xy = p.geo.map(q => toXY(...q)), xs = xy.map(q => q[0]), ys = xy.map(q => q[1]), c = toXY(...centro(p.geo)), base = G.A ? toXY(...G.A) : c;
  const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 30);
  G.zoom = Math.max(0.05, Math.min(40, Math.min(cv.clientWidth, cv.clientHeight) * 0.8 / ext)); G.pan = [c[0] - base[0], c[1] - base[1]];
}
function pantallaCompleta(on){
  if (G.full === on) return; G.full = on;
  try { if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch(e) {}
  render();
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && G.full && UI.mod === "guiado") { G.full = false; render(); } });
document.addEventListener("change", e => {
  if (e.target.id === "gAuto") { G.autoPausa = e.target.checked; G.ultMov = Date.now(); gSave(); render(); }
  if (e.target.id === "gAutoMin") { G.autoMin = Number(e.target.value) || 2; gSave(); }
  if (e.target.id === "gAncho") { const v = Number(e.target.value); if (v > 0) { G.ancho = v; gSave(); render(); } }
  if (e.target.id === "gParc") { G.parcela = e.target.value; G.lado = -1; gSave(); if (!G.pos && parcG(G.parcela)) { if (!G.A || !G.B) ladoLinea(0, true); render(); encuadrar(); pintar(); } else render(); }
  if (e.target.id === "gmFile" && e.target.files[0]) mapasFichero(e.target.files[0]);
});
window.addEventListener("resize", () => { if ($("#gCanvas")) pintar(); });
/* Al salir del módulo se para el GPS */
const _render1 = render;
render = function(){ if (UI.mod !== "guiado") { if (G.run) pararGuiado(true); if (G.full) { G.full = false; try { document.fullscreenElement && document.exitFullscreen(); } catch(e) {} } } _render1(); };

/* ---- Terminar la labor: una por parcela pisada, con sus horas y hectáreas; se añade al parte abierto ---- */
function repartoParcelas(){
  const net = haCubiertas(), f = G.bruto ? net*10000/G.bruto : 1, tot = cronoMs();
  const ok = id => id && DB.parcelas.some(p => p.id === id);
  let R = [...new Set([...Object.keys(G.aParc), ...Object.keys(G.tParc)])].filter(ok).map(id => ({id, ha:(G.aParc[id]||0)*f/10000, ms:G.tParc[id]||0}))
    .filter(r => r.ha >= 0.02 || r.ms >= 180000).sort((a, b) => b.ha - a.ha);
  if (!R.length) R = [{id:ok(G.parcela) ? G.parcela : "", ha:net, ms:tot}];
  // El tiempo fuera de parcela (caminos, vueltas) se reparte en proporción
  const dentro = R.reduce((s, r) => s + r.ms, 0), resto = Math.max(0, tot - dentro);
  R.forEach(r => r.ms += dentro ? resto * r.ms / dentro : resto / R.length);
  if (R.length === 1) R[0].ha = net;
  return R;
}
const r2 = v => Math.round(v*100)/100;
const hora = t => t ? new Date(t).toTimeString().slice(0, 5) : "";
function dialogoLabor(){
  pararGuiado(true); render();
  const R = repartoParcelas(), ha = haCubiertas(), ms = cronoMs(), sol = G.bruto ? Math.round(Math.max(0, 1-ha*10000/G.bruto)*100) : 0;
  const pa = typeof parteAbierto === "function" ? parteAbierto() : null, tipos = S.labores.fields.find(f => f.k === "tipo").o;
  const maq = pa?.maquina ? refName("maquinaria", pa.maquina) : (DB.labores.filter(l => l.maquinaria).slice(-1)[0]?.maquinaria || "");
  const desc = `Guiado GPS${G.fueSim ? " (simulación)" : ""}: ancho ${fnum(G.ancho)} m, ${G.pasadas.size} pasadas, solape ${sol} %`;
  const optP = v => `<option value=""></option>${DB.parcelas.map(p => `<option value="${p.id}" ${p.id === v ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}`;
  const dlg = $("#dlg");
  dlg.innerHTML = `<form class="dlg" id="glFrm" novalidate>
    <header><h2>Terminar labor</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></header>
    <div class="body" style="grid-template-columns:1fr">
      <div class="gl-res"><div><b>${fmtCrono(ms)}</b><span>horas</span></div><div><b>${fnum(r2(ha))}</b><span>ha</span></div><div><b>${G.pasadas.size}</b><span>pasadas</span></div><div><b>${sol} %</b><span>solape</span></div></div>
      <p class="muted gx-nota" style="margin:0">Desde las ${hora(G.crono.ini)} hasta las ${hora(G.crono.fin || Date.now())}. Las pausas no cuentan.</p>
      <div class="fld"><label for="gl_tipo">Labor *</label><select id="gl_tipo">${tipos.map(o => `<option ${o === (G.tipo || "Laboreo") ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></div>
      <div class="fld"><label for="gl_maq">Maquinaria</label><input id="gl_maq" value="${esc(maq)}"></div>
      <div class="fld full"><label>${R.length > 1 ? `Has trabajado en ${R.length} parcelas: se guarda una labor en cada una` : "Parcela"}</label>
        <table class="gl-tab"><thead><tr><th>Parcela</th><th>ha</th><th>Horas</th></tr></thead><tbody>
        ${R.map((r, i) => `<tr><td><select data-gl="p" aria-label="Parcela ${i+1}">${optP(r.id)}</select></td><td><input data-gl="ha" type="number" step="0.01" inputmode="decimal" value="${r2(r.ha)}" aria-label="Hectáreas"></td><td><input data-gl="h" type="number" step="0.01" inputmode="decimal" value="${r2(r.ms/3600000)}" aria-label="Horas"></td></tr>`).join("")}
        </tbody></table></div>
      <div class="fld full"><label for="gl_desc">Descripción</label><textarea id="gl_desc">${esc(desc)}</textarea></div>
      ${pa ? `<div class="fld chk full"><input type="checkbox" id="gl_parte" checked><label for="gl_parte">Añadir al parte abierto: <b>Parte ${esc(pa.numero||"")}</b> · ${esc(refName("trabajadores", pa.trabajador))}</label></div>`
        : DB.trabajadores.length ? `<div class="fld chk full"><input type="checkbox" id="gl_abrir" ${DB._meta.parte?.auto ? "checked" : ""}><label for="gl_abrir">Abrir el parte de hoy y añadirla</label></div>` : ""}
    </div>
    <footer><button type="button" class="btn" data-act="close">Seguir más tarde</button><button type="submit" class="btn primary">Guardar labor</button></footer></form>`;
  if (!dlg.open) dlg.showModal();
}
document.addEventListener("submit", e => {
  if (e.target.id !== "glFrm") return; e.preventDefault();
  const f = e.target, filas = [...f.querySelectorAll("tbody tr")].map(tr => ({p:tr.querySelector('[data-gl="p"]').value, ha:Number(tr.querySelector('[data-gl="ha"]').value)||"", h:Number(tr.querySelector('[data-gl="h"]').value)||""}));
  if (filas.some(r => !r.p)) return toast("Elige la parcela de cada labor");
  let pa = typeof parteAbierto === "function" ? parteAbierto() : null;
  if (pa && !$("#gl_parte")?.checked) pa = null;
  if (!pa && $("#gl_abrir")?.checked) pa = abrirParte({inicio:hora(G.crono.ini)});
  G.tipo = $("#gl_tipo").value; gSave();
  const fecha = G.crono.ini ? new Date(G.crono.ini - new Date().getTimezoneOffset()*6e4).toISOString().slice(0, 10) : today();
  for (const r of filas) DB.labores.push({id:uid(), fecha, parcela:r.p, tipo:G.tipo, maquinaria:$("#gl_maq").value.trim(), horas:r.h, coste:"", inicio:hora(G.crono.ini), fin:hora(G.crono.fin || Date.now()),
    superficie:r.ha, descripcion:$("#gl_desc").value.trim(), parte:pa?.id || "", _u:now()});
  borrarCobertura(); save(); $("#dlg").close(); render();
  toast(`${filas.length > 1 ? `${filas.length} labores guardadas` : "Labor guardada"}${pa ? ` en el parte ${pa.numero || ""}` : ""}`);
});
sesLeer();
