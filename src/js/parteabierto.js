/* ============ Parte del día: se abre al empezar, se le van añadiendo labores y se cierra al final generando el parte ============ */
TAREAS.splice(TAREAS.indexOf("Otro"), 0, "Varias labores");
S.partes.fields.find(f => f.k === "estado").o = ["Abierto", "Pendiente", "Hecho", "Firmado"];
S.partes.fields.push({k:"pausa_desde", l:"En descanso desde", hide:1});
{ const L = S.labores.fields, i = L.findIndex(f => f.k === "horas");
  L.splice(i, 0, {k:"inicio", l:"Hora de inicio", t:"time"}, {k:"fin", l:"Hora de fin", t:"time"});
  L.splice(L.findIndex(f => f.k === "coste"), 0, {k:"superficie", l:"Superficie trabajada (ha)", t:"num", step:"0.01"});
  L.push({k:"parte", l:"Parte de trabajo", hide:1}); }

const abiertos = () => DB.partes.filter(p => p.estado === "Abierto").sort((a, b) => (b.fecha||"").localeCompare(a.fecha||""));
const parteAbierto = () => abiertos()[0] || null;
const laboresDe = p => DB.labores.filter(l => p && l.parte === p.id).sort((a, b) => (a.fecha + (a.inicio||"")).localeCompare(b.fecha + (b.inicio||"")));
const hhmm = () => new Date().toTimeString().slice(0, 5);
const minDe = t => t ? Number(t.slice(0, 2))*60 + Number(t.slice(3, 5)) : null;
function trabDefecto(){
  const W = DB.trabajadores.filter(w => w.activo !== false), m = DB._meta.parte?.trab;
  return W.find(w => w.id === m) || W.find(w => w.tipo === "Titular") || W[0] || DB.trabajadores[0];
}
const prefParte = v => { DB._meta.parte = {...(DB._meta.parte || {}), ...v}; DB._meta.titular_u = now(); };
/* Minutos que lleva abierto el parte, sin contar los descansos */
function minutosParte(p){
  const a = minDe(p.inicio); if (a == null) return 0;
  let d = (p.fecha === today() ? minDe(hhmm()) : minDe(p.fin || "23:59")) - a; if (d < 0) d += 1440;
  const enPausa = p.pausa_desde ? Math.round((Date.now() - p.pausa_desde) / 60000) : 0;
  return Math.max(0, d - Number(p.descanso || 0) - enPausa);
}
const fmtMin = m => `${Math.floor(m/60)}:${String(Math.round(m%60)).padStart(2, "0")}`;

function abrirParte({trab, maq, inicio, silencio} = {}){
  const w = trab || trabDefecto()?.id;
  if (!w) { toast("Da de alta primero a un trabajador (Partes › Trabajadores)"); return null; }
  const m = maq ?? DB._meta.parte?.maq ?? "";
  const p = {id:uid(), numero:siguienteNumero(), fecha:today(), trabajador:w, tarea:"Varias labores", actividad:"Agrícola", parcela:"", lote:"", apiario:"",
    inicio:inicio || hhmm(), fin:"", descanso:0, horas:"", maquina:m, horas_maq:"", superficie:"", trabajo:"", estado:"Abierto", notas:"", pausa_desde:"", _u:now()};
  DB.partes.push(p); prefParte({trab:w, maq:m}); save();
  if (!silencio) toast(`Parte ${p.numero} abierto a las ${p.inicio}`);
  return p;
}
/* Al pulsar «Empezar» en el guiado, si está activado, se abre solo el parte de hoy */
function parteAuto(){
  if (!DB._meta.parte?.auto || abiertos().some(p => p.fecha === today()) || !trabDefecto()) return;
  const p = abrirParte({silencio:true}); if (p) setTimeout(() => toast(`Parte de hoy abierto a las ${p.inicio} (${refName("trabajadores", p.trabajador)})`), 2700);
}
function pausaParte(p){
  if (p.pausa_desde) { p.descanso = Number(p.descanso || 0) + Math.round((Date.now() - p.pausa_desde) / 60000); p.pausa_desde = ""; toast("De vuelta: el parte sigue contando"); }
  else { p.pausa_desde = Date.now(); toast("⏸ Descanso: no cuenta en las horas del parte"); }
  p._u = now(); save(); render();
}
function cerrarParte(p){
  if (!p) return;
  if (typeof laborAMedias === "function" && laborAMedias()) { toast("Antes termina la labor del GPS que tienes a medias"); return dialogoLabor(); }
  if (p.pausa_desde) { p.descanso = Number(p.descanso || 0) + Math.round((Date.now() - p.pausa_desde) / 60000); p.pausa_desde = ""; }
  const L = laboresDe(p);
  p.fin = p.fecha === today() ? hhmm() : ([...new Set(L.map(l => l.fin).filter(Boolean))].sort().pop() || p.fin || "");
  rellenarParte(p);
  p.horas = ""; p.estado = "Hecho"; p._u = now(); save(); render();
  if (!p.fin) { openForm("partes", p.id); return toast("Pon la hora a la que acabaste y guarda"); }
  resumenCierre(p);
}
/* Rellena tarea, parcela, superficie, horas de máquina y trabajo realizado con las labores del parte */
function rellenarParte(p){
  const L = laboresDe(p), uniq = a => [...new Set(a.filter(Boolean))]; if (!L.length) return;
  // Solo se pisa lo que está vacío o lo que rellenó la propia app; lo escrito a mano se respeta
  const A = p._auto || {}, libre = k => p[k] === "" || p[k] == null || String(p[k]) === String(A[k] ?? "\u0000"), poner = (k, v) => { if (libre(k)) { p[k] = v; A[k] = v; } };
  const tipos = uniq(L.map(l => l.tipo)); if ((p.tarea === "Varias labores" || !p.tarea) && tipos.length === 1 && TAREAS.includes(tipos[0])) p.tarea = tipos[0];
  const ps = uniq(L.map(l => l.parcela)); poner("parcela", ps.length === 1 ? ps[0] : "");
  const ha = L.reduce((s, l) => s + Number(l.superficie || 0), 0); poner("superficie", ha ? Math.round(ha*100)/100 : "");
  const hm = L.reduce((s, l) => s + Number(l.horas || 0), 0); if (p.maquina) poner("horas_maq", hm ? Math.round(hm*100)/100 : "");
  poner("trabajo", L.map(l => `${p.fecha !== l.fecha ? `${fdate(l.fecha)} ` : ""}${l.inicio && l.fin ? `${l.inicio}-${l.fin} ` : ""}${l.tipo} en ${refName("parcelas", l.parcela)}${l.superficie ? ` (${fnum(l.superficie)} ha)` : ""}${l.descripcion ? `: ${l.descripcion}` : ""}`).join("\n"));
  p._auto = A;
}
/* ---- Añadir a un parte labores que ya estaban registradas (o quitarlas) ---- */
const sueltas = () => DB.labores.filter(l => !l.parte || !DB.partes.some(x => x.id === l.parte));
function dialogoVincular(p, todas, desde){
  const S0 = sueltas(), mismas = S0.filter(l => l.fecha === p.fecha), otras = S0.length - mismas.length;
  const L = (todas ? S0 : mismas).sort((a, b) => (b.fecha + (b.inicio||"")).localeCompare(a.fecha + (a.inicio||""))).slice(0, 200), dlg = $("#dlg");
  dlg.innerHTML = `<form class="dlg" id="pvFrm" novalidate data-p="${p.id}" data-desde="${desde || ""}">
    <header><h2>Añadir labores al parte ${esc(p.numero || "")}</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></header>
    <div class="body" style="grid-template-columns:1fr">
      <p class="muted" style="margin:0">${esc(refName("trabajadores", p.trabajador))} · ${fdate(p.fecha)}. Marca las labores ya registradas que quieres meter en este parte.</p>
      ${L.length ? `<ul class="pv-list">${L.map(l => `<li><label><input type="checkbox" value="${l.id}" ${l.fecha === p.fecha ? "checked" : ""}>
        <span class="pv-t"><span><b>${esc(l.tipo || "Labor")}</b> · ${esc(refName("parcelas", l.parcela))}</span><small>${todas || l.fecha !== p.fecha ? `${fdate(l.fecha)} · ` : ""}${l.inicio ? `${esc(l.inicio)}${l.fin ? `–${esc(l.fin)}` : ""} · ` : ""}${l.superficie ? `${fnum(l.superficie)} ha · ` : ""}${l.horas !== "" && l.horas != null ? `${fnum(l.horas)} h` : ""}${l.maquinaria ? ` · ${esc(l.maquinaria)}` : ""}</small></span></label></li>`).join("")}</ul>`
        : `<p class="pv-vacio">${todas ? "No hay labores sin parte." : `No hay labores del ${fdate(p.fecha)} sin parte.`}</p>`}
      ${!todas && otras ? `<button type="button" class="btn" data-act="pv-todas" data-id="${p.id}">Ver labores de otros días (${otras})</button>` : ""}
    </div>
    <footer><button type="button" class="btn" data-act="pv-volver">Cancelar</button><button type="submit" class="btn primary" ${L.length ? "" : "disabled"}>Añadir al parte</button></footer></form>`;
  if (!dlg.open) dlg.showModal();
}
function trasVincular(p, desde){
  if (p.estado !== "Abierto") rellenarParte(p);
  p._u = now(); save(); render();
  if (desde === "form") openForm("partes", p.id); else if ($("#dlg").open) $("#dlg").close();
}
document.addEventListener("submit", e => {
  if (e.target.id !== "pvFrm") return; e.preventDefault();
  const f = e.target, p = DB.partes.find(x => x.id === f.dataset.p); if (!p) return;
  const ids = [...f.querySelectorAll("input[type=checkbox]:checked")].map(i => i.value);
  if (!ids.length) return toast("Marca al menos una labor");
  for (const l of DB.labores) if (ids.includes(l.id)) { l.parte = p.id; l._u = now(); }
  $("#dlg").close(); trasVincular(p, f.dataset.desde);
  toast(`${ids.length} labor${ids.length === 1 ? "" : "es"} añadida${ids.length === 1 ? "" : "s"} al parte ${p.numero || ""}`);
});
/* Resumen al cerrar: el parte ya está hecho; desde aquí se descarga el PDF o se firma */
function resumenCierre(p){
  const L = laboresDe(p), ha = L.reduce((s, l) => s + Number(l.superficie || 0), 0), dlg = $("#dlg");
  dlg.innerHTML = `<form class="dlg" novalidate onsubmit="return false">
    <header><h2>Parte ${esc(p.numero || "")} cerrado</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></header>
    <div class="body" style="grid-template-columns:1fr">
      <div class="gl-res"><div><b>${esc(p.inicio)}–${esc(p.fin)}</b><span>horario</span></div><div><b>${fnum(Math.round(horasParte(p)*100)/100)}</b><span>horas</span></div><div><b>${L.length}</b><span>labores</span></div><div><b>${fnum(Math.round(ha*100)/100)}</b><span>ha</span></div></div>
      <p class="muted" style="margin:0">${esc(refName("trabajadores", p.trabajador))}${p.maquina ? ` · ${esc(refName("maquinaria", p.maquina))}` : ""}${Number(p.descanso) ? ` · ${p.descanso} min de descanso descontados` : ""}</p>
      ${L.length ? `<ul class="pa-lab">${L.map(l => `<li><span class="pa-h">${esc(l.inicio || "")}${l.fin ? `–${esc(l.fin)}` : ""}</span><span><b>${esc(l.tipo)}</b> · ${esc(refName("parcelas", l.parcela))}</span><span class="pa-n">${l.superficie ? `${fnum(l.superficie)} ha · ` : ""}${fnum(l.horas)} h</span></li>`).join("")}</ul>` : ""}
      <p class="muted gx-nota">Ya cuenta en el registro de jornada, en las horas de la máquina y en los costes de cada parcela.</p>
    </div>
    <footer><button type="button" class="btn" data-act="pa-firmar" data-id="${p.id}">✍ Revisar y firmar</button><button type="button" class="btn primary" data-act="parte-pdf" data-id="${p.id}">📄 Descargar PDF</button></footer></form>`;
  if (!dlg.open) dlg.showModal();
  toast("Parte cerrado");
}
function nuevaLaborParte(p){
  const L = laboresDe(p), ult = L.filter(l => l.fecha === today()).map(l => l.fin).filter(Boolean).sort().pop();
  openForm("labores");
  const set = (k, v) => { const f = $(`#f_${k}`); if (f && v != null && v !== "") f.value = v; };
  set("inicio", ult || p.inicio); set("fin", hhmm()); set("maquinaria", p.maquina ? refName("maquinaria", p.maquina) : "");
  set("parcela", (typeof G !== "undefined" && (G.aqui || G.parcela)) || "");
  $("#f_inicio")?.dispatchEvent(new Event("input"));
}
function dialogoAbrir(){
  if (!DB.trabajadores.length) { toast("Da de alta primero a un trabajador"); return openForm("trabajadores"); }
  const w = trabDefecto(), dlg = $("#dlg");
  dlg.innerHTML = `<form class="dlg" id="paFrm" novalidate>
    <header><h2>Abrir parte de hoy</h2><button type="button" class="x" data-act="close" aria-label="Cerrar">×</button></header>
    <div class="body">
      <div class="fld"><label for="pa_trab">Trabajador</label><select id="pa_trab">${DB.trabajadores.filter(x => x.activo !== false || x.id === w?.id).map(x => `<option value="${x.id}" ${x.id === w?.id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select></div>
      <div class="fld"><label for="pa_ini">Hora de inicio</label><input id="pa_ini" type="time" value="${hhmm()}"></div>
      <div class="fld"><label for="pa_maq">Máquina</label><select id="pa_maq"><option value="">Ninguna</option>${DB.maquinaria.map(m => `<option value="${m.id}" ${m.id === DB._meta.parte?.maq ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></div>
      <p class="muted full" style="margin:0;font-size:.88rem">Durante el día ve añadiendo las labores: a mano o al terminar cada trabajo con el Guiado GPS. Al final pulsa «Cerrar parte» y se rellena solo con las horas, las parcelas y las hectáreas.</p>
      <div class="fld chk full"><input type="checkbox" id="pa_auto" ${DB._meta.parte?.auto ? "checked" : ""}><label for="pa_auto">Los próximos días, abrir el parte solo al pulsar «Empezar» en el Guiado GPS</label></div>
    </div>
    <footer><button type="button" class="btn" data-act="close">Cancelar</button><button type="submit" class="btn primary">▶ Abrir parte</button></footer></form>`;
  dlg.showModal();
}
document.addEventListener("submit", e => {
  if (e.target.id !== "paFrm") return; e.preventDefault();
  prefParte({auto:$("#pa_auto").checked});
  const p = abrirParte({trab:$("#pa_trab").value, maq:$("#pa_maq").value, inicio:$("#pa_ini").value});
  $("#dlg").close(); if (p) render();
});

/* ---- Tarjeta del parte abierto (en Hoy, en Partes y en el Guiado) ---- */
function tarjetaParte(p){
  const L = laboresDe(p), ha = L.reduce((s, l) => s + Number(l.superficie || 0), 0), h = L.reduce((s, l) => s + Number(l.horas || 0), 0), viejo = p.fecha < today();
  const gps = typeof laborAMedias === "function" && laborAMedias();
  return `<div class="pa-card ${p.pausa_desde ? "pa-pausa" : ""}">
    <div class="pa-top"><div><strong>Parte ${esc(p.numero || "")} abierto</strong>
      <small>${esc(refName("trabajadores", p.trabajador))}${p.maquina ? ` · ${esc(refName("maquinaria", p.maquina))}` : ""} · desde las ${esc(p.inicio || "?")}${viejo ? ` del ${fdate(p.fecha)}` : ""}${Number(p.descanso) ? ` · ${p.descanso} min de descanso` : ""}</small></div>
      <div class="pa-reloj" data-pa-t="${p.id}">${p.pausa_desde ? "⏸ " : ""}${fmtMin(minutosParte(p))}<small> h</small></div></div>
    ${viejo ? `<p class="pa-aviso">Este parte sigue abierto desde el ${fdate(p.fecha)}. Ciérralo y pon la hora a la que acabaste.</p>` : ""}
    ${p.pausa_desde ? `<p class="pa-aviso">En descanso desde las ${new Date(p.pausa_desde).toTimeString().slice(0, 5)}: no cuenta en las horas.</p>` : ""}
    ${L.length ? `<ul class="pa-lab">${L.map(l => `<li data-edit="labores" data-id="${l.id}"><span class="pa-h">${esc(l.inicio || "")}${l.fin ? `–${esc(l.fin)}` : ""}</span><span><b>${esc(l.tipo)}</b> · ${esc(refName("parcelas", l.parcela))}</span><span class="pa-n">${l.superficie ? `${fnum(l.superficie)} ha · ` : ""}${fnum(l.horas)} h</span></li>`).join("")}</ul>
      <p class="muted pa-tot">${L.length} labor${L.length === 1 ? "" : "es"} · ${fnum(Math.round(ha*100)/100)} ha · ${fnum(Math.round(h*100)/100)} h de labores</p>`
      : `<p class="muted pa-tot">Aún sin labores. Añádelas según las vayas terminando.</p>`}
    ${gps ? `<p class="pa-gps">🛰 Labor con GPS ${G.run ? "en marcha" : "a medias"}: ${fmtCrono(cronoMs())} h · ${fnum(Math.round(haCubiertas()*100)/100)} ha <button class="btn" data-go="guiado">Ver</button> <button class="btn" data-act="g-save">Terminar labor</button></p>` : ""}
    <div class="toolbar pa-btns">
      <button class="btn" data-act="pa-labor" data-id="${p.id}">+ Añadir labor</button>
      ${sueltas().length ? `<button class="btn" data-act="pa-vincular" data-id="${p.id}">📋 Añadir ya registradas</button>` : ""}
      <button class="btn" data-go="guiado">🛰 Guiado GPS</button>
      ${viejo ? "" : `<button class="btn" data-act="pa-pausa" data-id="${p.id}">${p.pausa_desde ? "▶ Volver del descanso" : "⏸ Descanso"}</button>`}
      <span class="grow"></span>
      <button class="btn primary" data-act="pa-cerrar" data-id="${p.id}">■ Cerrar y generar parte</button>
    </div></div>`;
}
function bloqueParte(){
  const A = abiertos();
  if (A.length) return A.map(tarjetaParte).join("");
  const hecho = DB.partes.filter(p => p.fecha === today() && p.fin && laboresDe(p).length).sort((a, b) => (b.fin||"").localeCompare(a.fin||""))[0];
  if (hecho) return `<div class="pa-card pa-vacio"><div><strong>✓ Parte ${esc(hecho.numero || "")} cerrado</strong><small>${esc(refName("trabajadores", hecho.trabajador))} · ${esc(hecho.inicio)}–${esc(hecho.fin)} · ${laboresDe(hecho).length} labores · ${fnum(Math.round(horasParte(hecho)*100)/100)} h</small></div>
    <div class="toolbar"><button class="btn" data-act="parte-pdf" data-id="${hecho.id}">📄 PDF</button>${sueltas().some(l => l.fecha === hecho.fecha) ? `<button class="btn" data-act="pa-vincular" data-id="${hecho.id}">📋 Añadir labores</button>` : ""}<button class="btn" data-act="pa-abrir">▶ Abrir otro parte</button></div></div>`;
  return `<div class="pa-card pa-vacio"><div><strong>Parte de hoy sin abrir</strong><small>Ábrelo al empezar el día. Las labores que hagas, también con el GPS, se irán apuntando en él y al final se genera el parte.</small></div><button class="btn primary" data-act="pa-abrir">▶ Abrir parte de hoy</button></div>`;
}
/* En el Guiado, paso 4 */
function parteGuiado(){
  const p = parteAbierto();
  if (p) return `<p class="gx-ok-line">✓ Parte ${esc(p.numero || "")} abierto desde las ${esc(p.inicio)} (${esc(refName("trabajadores", p.trabajador))}). Cada labor que termines se añade a este parte.</p>`;
  return `<div class="toolbar"><button class="btn" data-act="pa-abrir">▶ Abrir parte de hoy</button></div>
    <div class="fld chk"><input type="checkbox" id="paAutoG" ${DB._meta.parte?.auto ? "checked" : ""}><label for="paAutoG">Abrir el parte solo al pulsar «Empezar»</label></div>`;
}
document.addEventListener("change", e => { if (e.target.id === "paAutoG") { prefParte({auto:e.target.checked}); save(); } });

{ const _ph = panelHoy; panelHoy = () => _ph().replace('<div class="hoy-grid">', `<div class="pa-wrap">${bloqueParte()}</div><div class="hoy-grid">`); }
{ const h0 = S.partes.help; Object.defineProperty(S.partes, "help", {get: () => `${h0}</p><div class="pa-wrap">${bloqueParte()}</div><p hidden>`}); }
/* El reloj del parte abierto se actualiza cada medio minuto */
setInterval(() => { for (const el of document.querySelectorAll("[data-pa-t]")) { const p = DB.partes.find(x => x.id === el.dataset.paT); if (p) el.innerHTML = `${p.pausa_desde ? "⏸ " : ""}${fmtMin(minutosParte(p))}<small> h</small>`; } }, 30000);

document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  if (el.dataset.act === "pv-todas") { const p = DB.partes.find(x => x.id === el.dataset.id), f = $("#pvFrm"); if (p) dialogoVincular(p, true, f?.dataset.desde); return; }
  if (el.dataset.act === "pv-volver") { const f = $("#pvFrm"); if (f?.dataset.desde === "form") openForm("partes", f.dataset.p); else $("#dlg").close(); return; }
  if (!el.dataset.act.startsWith("pa-")) return;
  const a = el.dataset.act, p = DB.partes.find(x => x.id === el.dataset.id);
  if (a === "pa-abrir") dialogoAbrir();
  else if (a === "pa-labor" && p) nuevaLaborParte(p);
  else if (a === "pa-pausa" && p) pausaParte(p);
  else if (a === "pa-vincular" && p) dialogoVincular(p, false, el.closest("#frm") ? "form" : "");
  else if (a === "pa-quitar") { const l = DB.labores.find(x => x.id === el.dataset.l), q = DB.partes.find(x => x.id === l?.parte); if (!l || !q) return; l.parte = ""; l._u = now(); trasVincular(q, "form"); toast("Labor quitada del parte (sigue en el cuaderno)"); }
  else if (a === "pa-firmar" && p) { $("#dlg").close(); openForm("partes", p.id); }
  else if (a === "pa-cerrar" && p) { $("#dlg").open && $("#dlg").close(); cerrarParte(p); }
});

/* ---- Formularios: la labor se apunta en el parte abierto; el parte enseña sus labores ---- */
FORM_EXTRA.push({
  html(t, r){
    if (t === "labores") {
      const p = r?.parte ? DB.partes.find(x => x.id === r.parte) : parteAbierto(); if (!p) return "";
      return `<div class="fld chk full"><input type="checkbox" id="f_alParte" ${!r || r.parte ? "checked" : ""}><label for="f_alParte">${r?.parte ? "En el" : "Añadir al"} parte ${esc(p.numero || "")} · ${esc(refName("trabajadores", p.trabajador))} (${fdate(p.fecha)})</label></div>`;
    }
    if (t === "partes" && r) {
      const L = laboresDe(r), hay = sueltas().length;
      if (!L.length && r.estado !== "Abierto" && !hay) return "";
      return `<div class="fld full"><label>Labores de este parte</label>${L.length ? `<ul class="pa-lab pa-lab-x">${L.map(l => `<li><span class="pa-h">${l.fecha !== r.fecha ? `${fdate(l.fecha)} ` : ""}${esc(l.inicio || "")}${l.fin ? `–${esc(l.fin)}` : ""}</span><span><b>${esc(l.tipo)}</b> · ${esc(refName("parcelas", l.parcela))}</span><span class="pa-n">${l.superficie ? `${fnum(l.superficie)} ha · ` : ""}${fnum(l.horas)} h</span><button type="button" class="btn pa-x" data-act="pa-quitar" data-l="${l.id}" aria-label="Quitar del parte" title="Quitar del parte">×</button></li>`).join("")}</ul>` : `<p class="muted" style="margin:0">Sin labores todavía.</p>`}
        <div class="toolbar">${hay ? `<button type="button" class="btn" data-act="pa-vincular" data-id="${r.id}">📋 Añadir labores ya registradas</button>` : ""}${r.estado === "Abierto" ? `<button type="button" class="btn primary" data-act="pa-cerrar" data-id="${r.id}">■ Cerrar parte ahora</button>` : ""}</div>
        ${L.length && r.estado !== "Abierto" ? `<span class="help">Al añadir o quitar labores se actualizan solos la superficie, las horas de máquina y el trabajo realizado.</span>` : ""}</div>`;
    }
    return "";
  },
  mount(t){
    if (t !== "labores") return;
    const calc = () => { const h = $("#f_horas"); if (!h || h.value) return; const a = minDe($("#f_inicio")?.value), b = minDe($("#f_fin")?.value); if (a == null || b == null) { h.placeholder = ""; return; } let d = b - a; if (d < 0) d += 1440; h.placeholder = `${fnum(Math.round(d/60*100)/100)} h calculadas`; };
    for (const id of ["f_inicio", "f_fin"]) $("#"+id)?.addEventListener("input", calc); calc();
  },
  collect(t, rec){
    if (t !== "labores") return;
    if (rec.horas === "" && rec.inicio && rec.fin) { let d = minDe(rec.fin) - minDe(rec.inicio); if (d < 0) d += 1440; rec.horas = Math.round(d/60*100)/100; }
    const chk = $("#f_alParte"); if (!chk) return;
    rec.parte = chk.checked ? (rec.parte || parteAbierto()?.id || "") : "";
  }
});
