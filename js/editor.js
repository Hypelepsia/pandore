// Full-screen PDF editor: view + zoom, edit existing text, add text and stamps,
// highlight, mask, draw, sign, fill forms, organise pages, export.
import { $, esc, say, save, dropzone, icon, safeText, today, go } from './core.js';
import { sigs, onSigs, newSignature, profile } from './sigs.js';

let srcs = [], pages = [], name = 'document.pdf', tool = 'pan', color = '#111827', zoom = 1, mode = 'doc';
let hist = [], redo = [], io = null, btok = 0, zt = 0, drag = null, ctx = null, scol = '#111827', isel = null, sigSel = null;
const SC = () => $('scroll'), PW = () => $('pagesWrap'), VM = () => $('vmsg');
const COLS = [['#111827', 'Noir'], ['#1d4ed8', 'Bleu'], ['#b91c1c', 'Rouge'], ['#15803d', 'Vert'], ['#facc15', 'Jaune'], ['#ffffff', 'Blanc']];
const FAM = { s: 'Helvetica,Arial,sans-serif', r: "'Times New Roman',Times,serif", m: "'Courier New',Courier,monospace" };
const HINT = {
  pan: '',
  edit: 'Touche un texte encadré pour le modifier ou le supprimer.',
  add: 'Touche la page pour ajouter du texte. Fais glisser un texte ajouté pour le déplacer.',
  sign: 'Choisis une signature, puis touche la page. Fais-la glisser pour la déplacer.',
  hl: 'Fais glisser sur la zone à surligner.',
  mask: 'Fais glisser pour recouvrir une zone de la couleur du fond.',
  ink: 'Dessine avec le doigt.',
  erase: 'Touche un ajout pour l’effacer. Sur un texte modifié, l’original revient.'
};
const hasFields = () => srcs.some(s => s.fields.length);

/* ---------- open ---------- */
export function initEditor() {
  dropzone($('edrop'), $('ein'), fs => openPdfs(fs, { tool: document.body.dataset.route === 'signer' ? 'sign' : 'pan' }));
  $('vclose').addEventListener('click', closeViewer);
  $('eresume').addEventListener('click', openViewer);
  $('eclear').addEventListener('click', closeDoc);
  $('vmode').addEventListener('click', () => setMode(mode === 'doc' ? 'grid' : 'doc'));
  swatches($('vsw'), () => color, c => color = c);
  initTools(); initZoom(); initSheet(); initSign(); initGrid();
  $('vsave').addEventListener('click', () => { closeSheet(); pages.length && exportTo(pages, name); });
  $('gext').addEventListener('click', () => exportTo(pages.filter(p => p.sel), name.replace(/\.pdf$/, '') + '-extrait.pdf'));
  addEventListener('resize', () => { if (!$('viewer').hidden && mode === 'doc') setZoom(zoom); });
}
export function docState() {
  $('ebar').hidden = !pages.length;
  $('esum').textContent = pages.length ? name + ' · ' + pages.length + ' page' + (pages.length > 1 ? 's' : '') : '';
}

export async function openPdfs(fs, { tool: t = 'pan' } = {}) {
  const el = $('emsg');
  if (document.body.dataset.route !== 'editer' && document.body.dataset.route !== 'signer' && document.body.dataset.route !== 'remplir') go('editer');
  say(el, 'Ouverture…', 'busy');
  try {
    for (const f of fs) {
      const buf = await f.arrayBuffer();
      const js = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
      const S = { buf, js, pg: [], tc: [], fields: [], vals: {}, dirty: false };
      try { await readFields(S); } catch (e) { S.fields = []; }
      const si = srcs.push(S) - 1;
      for (let i = 0; i < js.numPages; i++) pages.push({ s: si, i, rot: 0, ops: [], sel: false });
      if (srcs.length === 1) name = f.name.replace(/\.pdf$/i, '') + '-modifié.pdf';
    }
    say(el, ''); openViewer();
    setTool(t);
    if (hasFields()) say(VM(), 'Ce PDF contient un formulaire : touche les champs bleus pour les remplir.');
  } catch (e) { say(el, 'Ce fichier n’a pas pu être ouvert. Il est peut-être protégé par mot de passe ou abîmé.', 'err'); }
}
function openViewer() {
  $('viewer').hidden = false; document.body.classList.add('viewing');
  $('vname').textContent = name; setMode('doc'); docState();
  $('vclose').focus();
}
function closeViewer() { $('viewer').hidden = true; document.body.classList.remove('viewing'); closeSheet(); docState(); }
function closeDoc() { srcs.forEach(s => s.js.destroy()); srcs = []; pages = []; hist = []; redo = []; updUndo(); PW().innerHTML = ''; docState(); say($('emsg'), ''); }
async function getPg(p) { const S = srcs[p.s]; return S.pg[p.i] ??= await S.js.getPage(p.i + 1); }

function swatches(el, get, set) {
  el.innerHTML = COLS.map(([c, n]) => `<button style="--c:${c}" data-c="${c}" aria-label="${n}"></button>`).join('');
  const upd = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === get()));
  el.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { set(b.dataset.c); upd(); } });
  upd(); return upd;
}

function setMode(m) {
  mode = m; closeSheet(); closeImgSheet();
  $('scroll').hidden = m !== 'doc'; $('gwrap').hidden = m === 'doc';
  $('vtools').hidden = m !== 'doc'; $('gtools').hidden = m === 'doc'; $('zoomer').hidden = m !== 'doc';
  $('signbar').hidden = m !== 'doc' || tool !== 'sign';
  $('vsw').hidden = m !== 'doc' || !['add', 'hl', 'ink'].includes(tool);
  $('vmode').innerHTML = m === 'doc' ? icon('grid', 'i sm') + '<span>Pages</span>' : icon('doc', 'i sm') + '<span>Document</span>';
  say(VM(), m === 'doc' ? HINT[tool] : 'Réordonne, pivote ou supprime les pages. Touche une page pour l’ouvrir.');
  m === 'doc' ? buildDoc() : renderGrid();
}

/* ---------- form fields (AcroForm) ---------- */
async function readFields(S) {
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList, PDFName } = PDFLib;
  const doc = await PDFDocument.load(S.buf, { ignoreEncryption: true, updateMetadata: false });
  const pgs = doc.getPages(), refIdx = new Map(pgs.map((p, i) => [p.ref.toString(), i]));
  for (const f of doc.getForm().getFields()) {
    const type = f instanceof PDFTextField ? 'text' : f instanceof PDFCheckBox ? 'check' : f instanceof PDFRadioGroup ? 'radio' : f instanceof PDFDropdown ? 'select' : f instanceof PDFOptionList ? 'list' : null;
    if (!type || f.isReadOnly?.()) continue;
    const n = f.getName(), opts = type === 'radio' || type === 'select' || type === 'list' ? f.getOptions() : [];
    let label = n;
    try { const tu = f.acroField.dict.get(PDFName.of('TU')); if (tu) label = tu.decodeText(); } catch (e) {}
    const fd = { name: n, type, opts, label, multi: type === 'text' && f.isMultiline(), max: type === 'text' ? f.getMaxLength() : undefined, widgets: [] };
    f.acroField.getWidgets().forEach((w, wi) => {
      let pi = w.P() ? refIdx.get(w.P().toString()) : undefined;
      if (pi == null) {
        const wr = doc.context.getObjectRef(w.dict)?.toString();
        pi = pgs.findIndex(pg => pg.node.Annots()?.asArray().some(a => a.toString() === wr));
      }
      if (pi == null || pi < 0) return;
      const r = w.getRectangle();
      if (r.width < 2 || r.height < 2) return;
      fd.widgets.push({ page: pi, r, opt: type === 'radio' ? opts[wi] : undefined });
    });
    if (!fd.widgets.length) continue;
    S.vals[n] = type === 'text' ? f.getText() || '' : type === 'check' ? f.isChecked() : type === 'radio' ? f.getSelected() || '' : (f.getSelected()[0] || '');
    S.fields.push(fd);
  }
}
function fieldsHtml(p) {
  const S = srcs[p.s], v = p._v1; if (!S.fields.length) return '';
  let h = '';
  S.fields.forEach((f, fi) => f.widgets.forEach(w => {
    if (w.page !== p.i) return;
    const a = v.convertToViewportPoint(w.r.x, w.r.y), b = v.convertToViewportPoint(w.r.x + w.r.width, w.r.y + w.r.height);
    const L = Math.min(a[0], b[0]) / v.width * 100, T = Math.min(a[1], b[1]) / v.height * 100, W = Math.abs(a[0] - b[0]) / v.width * 100, H = Math.abs(a[1] - b[1]) / v.height * 100;
    const st = `left:${L}%;top:${T}%;width:${W}%;height:${H}%;--fh:${Math.min(w.r.height, w.r.width)}`;
    const key = `data-s="${p.s}" data-f="${fi}"`, lab = `aria-label="${esc(f.label)}"`, val = S.vals[f.name];
    if (f.type === 'text') h += f.multi ? `<textarea class="ff" ${key} ${lab} style="${st}">${esc(val)}</textarea>`
      : `<input class="ff" ${key} ${lab} style="${st}" value="${esc(val)}"${f.max ? ` maxlength="${f.max}"` : ''} autocomplete="off">`;
    else if (f.type === 'check') h += `<input type="checkbox" class="ff ck" ${key} ${lab} style="${st}" ${val ? 'checked' : ''}>`;
    else if (f.type === 'radio') h += `<input type="radio" class="ff ck" name="r${p.s}-${fi}" value="${esc(w.opt ?? '')}" ${key} aria-label="${esc(f.label + ' : ' + (w.opt ?? ''))}" style="${st}" ${val === w.opt ? 'checked' : ''}>`;
    else h += `<select class="ff" ${key} ${lab} style="${st}"><option value=""></option>${f.opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  }));
  return h;
}
function onField(e) {
  const el = e.target.closest('.ff'); if (!el) return;
  const S = srcs[+el.dataset.s], f = S.fields[+el.dataset.f];
  const v = f.type === 'check' ? el.checked : f.type === 'radio' ? (el.checked ? el.value : S.vals[f.name]) : el.value;
  S.vals[f.name] = v; S.dirty = true;
  // Keep the other widgets of the same field (e.g. a name repeated on each page) in sync.
  PW().querySelectorAll(`.ff[data-s="${el.dataset.s}"][data-f="${el.dataset.f}"]`).forEach(o => {
    if (o === el) return;
    if (f.type === 'check') o.checked = v; else if (f.type === 'radio') o.checked = o.value === v; else o.value = v;
  });
}

/* ---------- document view ---------- */
const baseW = () => Math.max(200, Math.min(SC().clientWidth - 40, 1000));
async function buildDoc() {
  const tok = ++btok; io?.disconnect();
  PW().innerHTML = pages.map((p, k) => `<div class="dp" data-k="${k}"><canvas></canvas><svg xmlns="http://www.w3.org/2000/svg"></svg><div class="fl"></div><span class="pn">${k + 1}</span></div>`).join('');
  io = new IntersectionObserver(es => es.forEach(en => {
    const d = en.target; d._vis = en.isIntersecting;
    if (d._vis) { paint(d); if (tool === 'edit') overlay(d); } else if (pages.length > 6) free(d);
  }), { root: SC(), rootMargin: '700px 0px' });
  for (const d of PW().children) {
    const p = pages[+d.dataset.k], pg = await getPg(p); if (tok !== btok) return;
    p._v1 = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
    d.style.aspectRatio = p._v1.width + '/' + p._v1.height;
    sizeDp(d, p);
    d.querySelector('svg').setAttribute('viewBox', `0 0 ${p._v1.width} ${p._v1.height}`);
    d.querySelector('.fl').innerHTML = fieldsHtml(p);
    overlay(d); io.observe(d);
  }
}
function sizeDp(d, p) { const w = baseW() * zoom; d.style.width = w + 'px'; d.style.setProperty('--k', w / p._v1.width); }
async function paint(d) {
  const p = pages[+d.dataset.k]; if (!p?._v1 || d.dataset.rz === String(zoom)) return;
  const z = zoom, pg = await getPg(p), v1 = p._v1;
  let s = d.clientWidth * (devicePixelRatio || 1) / v1.width;
  s = Math.min(s, Math.sqrt(1.4e7 / (v1.width * v1.height)));
  const v = pg.getViewport({ scale: s, rotation: v1.rotation }), nc = document.createElement('canvas');
  nc.width = Math.floor(v.width); nc.height = Math.floor(v.height);
  d._task?.cancel();
  d._task = pg.render({ canvasContext: nc.getContext('2d'), viewport: v, annotationMode: srcs[p.s].fields.length ? pdfjsLib.AnnotationMode.ENABLE_FORMS : pdfjsLib.AnnotationMode.ENABLE });
  try { await d._task.promise; } catch (e) { return; }
  if (z !== zoom || !d.isConnected) return;
  d.querySelector('canvas').replaceWith(nc); d._vr = v; d.dataset.rz = String(z);
}
function free(d) { const c = d.querySelector('canvas'); if (c.width) c.replaceWith(document.createElement('canvas')); delete d.dataset.rz; d._vr = null; }

/* ---------- zoom: buttons, pinch, ctrl+wheel ---------- */
function setZoom(z, a) {
  z = Math.min(5, Math.max(.4, z)); const f = z / zoom; zoom = z;
  for (const d of PW().children) { const p = pages[+d.dataset.k]; p?._v1 && sizeDp(d, p); }
  $('zl').textContent = Math.round(z * 100) + ' %';
  if (a) { SC().scrollLeft = (SC().scrollLeft + a.x) * f - a.x; SC().scrollTop = (SC().scrollTop + a.y) * f - a.y; }
  clearTimeout(zt); zt = setTimeout(() => { for (const d of PW().children) if (d._vis) paint(d); }, 220);
}
let pin = null;
function initZoom() {
  const sc = SC(), mid = () => ({ x: sc.clientWidth / 2, y: sc.clientHeight / 2 });
  $('zi').addEventListener('click', () => setZoom(zoom * 1.25, mid()));
  $('zo').addEventListener('click', () => setZoom(zoom / 1.25, mid()));
  $('zl').addEventListener('click', () => setZoom(1));
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  sc.addEventListener('touchstart', e => { if (e.touches.length === 2) { pin = { d: dist(e.touches), z: zoom }; drag = null; } }, { passive: true });
  sc.addEventListener('touchmove', e => {
    if (!pin || e.touches.length !== 2) return;
    e.preventDefault(); const r = sc.getBoundingClientRect();
    setZoom(pin.z * dist(e.touches) / pin.d, { x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top });
  }, { passive: false });
  sc.addEventListener('touchend', e => { if (e.touches.length < 2) pin = null; });
  document.addEventListener('gesturestart', e => e.preventDefault());
  sc.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const r = sc.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY / 200), { x: e.clientX - r.left, y: e.clientY - r.top }); }, { passive: false });
  PW().addEventListener('input', onField); PW().addEventListener('change', onField);
}

/* ---------- original text, grouped into lines ---------- */
async function itemsOf(p) {
  const S = srcs[p.s]; if (S.tc[p.i]) return S.tc[p.i];
  const pg = await getPg(p), tc = await pg.getTextContent();
  const raw = tc.items.filter(t => t.str && t.str.trim() && Math.abs(t.transform[1]) < .01 && Math.abs(t.transform[2]) < .01 && t.transform[0] > 0 && t.transform[3] > 0)
    .map(t => ({ x: t.transform[4], y: t.transform[5], w: t.width, size: t.transform[3], str: t.str, font: t.fontName, fam: { serif: 'r', monospace: 'm' }[tc.styles[t.fontName]?.fontFamily] || 's' }))
    .sort((a, b) => Math.abs(a.y - b.y) > a.size * .3 ? b.y - a.y : a.x - b.x);
  const out = [];
  for (const t of raw) {
    const c = out[out.length - 1];
    if (c && Math.abs(c.y - t.y) < c.size * .3 && Math.abs(c.size - t.size) < .6 && t.x >= c.x + c.w - c.size * .3 && t.x - (c.x + c.w) < c.size * .8) {
      const gap = t.x - (c.x + c.w);
      c.str += (gap > c.size * .18 && !/\s$/.test(c.str) && !/^\s/.test(t.str) ? ' ' : '') + t.str; c.w = t.x + t.w - c.x;
    } else out.push({ ...t });
  }
  out.forEach(t => t.str = t.str.replace(/\s+/g, ' ').trim());
  // Cover box: stops short of the lines just above and below.
  out.forEach(t => {
    let top = t.y + t.size * .8, bot = t.y - t.size * .22;
    for (const o of out) {
      if (o === t || o.x >= t.x + t.w || o.x + o.w <= t.x) continue;
      if (o.y > t.y + t.size * .3) top = Math.min(top, o.y - o.size * .22 - .3);
      else if (o.y < t.y - t.size * .3) bot = Math.max(bot, o.y + o.size * .75 + .3);
    }
    top = Math.max(top, t.y + t.size * .6); bot = Math.min(bot, t.y - t.size * .08);
    t.box = [t.x - 1, bot, t.w + 2, top - bot];
  });
  return S.tc[p.i] = out;
}

/* ---------- overlay (everything drawn in PDF user space) ---------- */
const rotM = a => { const r = a * Math.PI / 180; return [Math.cos(r), Math.sin(r)]; };
function txtSvg(o) {
  const [c, s] = rotM(o.ang || 0);
  return `<text transform="matrix(${c},${s},${s},${-c},${o.x},${o.y})" font-size="${o.size}" font-family="${FAM[o.fam]}" font-weight="${o.bold ? 700 : 400}" fill="${o.c}">${o.text.split('\n').map((l, i) => `<tspan x="0" dy="${i ? o.size * 1.2 : 0}">${esc(l) || '&#160;'}</tspan>`).join('')}</text>`;
}
function opSvg(o, i) {
  if (o.t === 'rect') return `<rect class="op" data-o="${i}" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${o.c}"${o.hl ? ' fill-opacity=".4" style="mix-blend-mode:multiply"' : ''}/>`;
  if (o.t === 'ink') return `<polyline class="op" data-o="${i}" points="${o.pts.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}" fill="none" stroke="${o.c}" stroke-width="${o.w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (o.t === 'img') { const [c, s] = rotM(o.ang || 0); return `<g class="op${isel === o ? ' sel' : ''}" data-o="${i}"><image href="${esc(o.png)}" width="${o.w}" height="${o.h}" preserveAspectRatio="none" transform="matrix(${c},${s},${-s},${c},${o.x},${o.y}) translate(0,${o.h}) scale(1,-1)"/></g>`; }
  if (o.t === 'edit') return `<g class="op" data-o="${i}"><rect x="${o.box[0]}" y="${o.box[1]}" width="${o.box[2]}" height="${o.box[3]}" fill="${o.bg}"/>${o.text ? txtSvg(o) : ''}</g>`;
  return `<g class="op" data-o="${i}">${txtSvg(o)}</g>`;
}
function overlay(d, extra = '') {
  const p = pages[+d.dataset.k], v = p?._v1; if (!v) return;
  let h = `<g transform="matrix(${v.transform.join(',')})">` + p.ops.map(opSvg).join('') + extra;
  if (tool === 'edit') {
    const its = srcs[p.s].tc[p.i];
    if (its) {
      const done = new Set(p.ops.filter(o => o.t === 'edit').map(o => o.src));
      its.forEach((t, j) => { if (!done.has(j)) h += `<rect class="hit" data-t="${j}" x="${t.box[0]}" y="${t.box[1]}" width="${t.box[2]}" height="${t.box[3]}"/>`; });
      if (!its.length && d._vis) say(VM(), `Pas de texte modifiable sur la page ${+d.dataset.k + 1} (c’est sans doute un scan). Utilise « Masquer », puis « Texte ».`);
    } else if (d._vis) itemsOf(p).then(() => overlay(d)).catch(() => {});
  }
  d.querySelector('svg').innerHTML = h + '</g>';
}
const dpOf = k => PW().querySelector(`.dp[data-k="${k}"]`);
const refresh = p => { const d = dpOf(pages.indexOf(p)); d && overlay(d); };

/* ---------- tools ---------- */
function initTools() {
  document.querySelectorAll('#vtools [data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('vundo').addEventListener('click', () => step(hist, redo));
  $('vredo').addEventListener('click', () => step(redo, hist));
  const sc = SC();
  sc.addEventListener('pointerdown', down);
  sc.addEventListener('pointermove', move);
  sc.addEventListener('pointerup', up);
  sc.addEventListener('pointercancel', () => { drag = null; for (const d of PW().children) overlay(d); });
}
export function setTool(t) {
  tool = t; closeSheet(); closeImgSheet();
  document.querySelectorAll('#vtools [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  $('tpan').lastElementChild.textContent = hasFields() ? 'Remplir' : 'Défiler';
  SC().dataset.tool = t; SC().classList.toggle('drag', ['hl', 'mask', 'ink'].includes(t));
  $('signbar').hidden = t !== 'sign' || mode !== 'doc';
  $('vsw').hidden = mode !== 'doc' || !['add', 'hl', 'ink'].includes(t);
  if (t === 'sign') renderSignBar();
  say(VM(), HINT[t]);
  for (const d of PW().children) overlay(d);
}
function step(from, to) {
  const h = from.pop(); if (!h) return;
  to.push({ p: h.p, ops: JSON.stringify(h.p.ops) }); h.p.ops = JSON.parse(h.ops); isel = null; refresh(h.p); updUndo();
}
function pushHist(p, snap = JSON.stringify(p.ops)) { hist.push({ p, ops: snap }); redo = []; updUndo(); }
function updUndo() { $('vundo').disabled = !hist.length; $('vredo').disabled = !redo.length; }
function toPdf(e, d, p) { const r = d.getBoundingClientRect(); return p._v1.convertToPdfPoint((e.clientX - r.left) * p._v1.width / r.width, (e.clientY - r.top) * p._v1.height / r.height); }
function colAt(d, ux, uy) {
  const c = d.querySelector('canvas'), v = d._vr; if (!v || !c.width) return [255, 255, 255];
  const [x, y] = v.convertToViewportPoint(ux, uy);
  try { return [...c.getContext('2d').getImageData(Math.max(0, Math.min(c.width - 1, Math.round(x))), Math.max(0, Math.min(c.height - 1, Math.round(y))), 1, 1).data].slice(0, 3); } catch (e) { return [255, 255, 255]; }
}
const hex = a => '#' + a.map(n => n.toString(16).padStart(2, '0')).join('');
function bgOf(d, [x, y, w, h]) {
  const c = [[x - 1.5, y + h / 2], [x + w + 1.5, y + h / 2], [x + w / 2, y - 1.5], [x + w / 2, y + h + 1.5]].map(q => colAt(d, q[0], q[1]));
  c.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2])); return hex(c[1]);
}

function down(e) {
  const svg = e.target.closest('.dp svg'); if (!svg || tool === 'pan' || pin) return;
  const d = svg.parentNode, k = +d.dataset.k, p = pages[k], pt = toPdf(e, d, p);
  const op = e.target.closest('[data-o]'), oi = op ? +op.dataset.o : -1, o = p.ops[oi];
  if (tool === 'edit') { const h = e.target.closest('.hit'); if (h) openSheet({ k, j: +h.dataset.t }); else if (o && (o.t === 'edit' || o.t === 'text')) openSheet({ k, oi }); return; }
  if (tool === 'erase') { if (o) { pushHist(p); if (isel === o) isel = null; p.ops.splice(oi, 1); overlay(d); } return; }
  if ((tool === 'add' || tool === 'sign') && o && (o.t === 'text' || o.t === 'img')) {
    // Tap opens its settings, drag moves it.
    e.preventDefault(); svg.setPointerCapture(e.pointerId);
    drag = { kind: 'move', d, p, k, o, oi, a: pt, ox: o.x, oy: o.y, snap: JSON.stringify(p.ops), moved: false, id: e.pointerId };
    return;
  }
  if (tool === 'add') return openSheet({ k, pt });
  if (tool === 'sign') return placeSig(d, p, pt);
  e.preventDefault(); svg.setPointerCapture(e.pointerId);
  drag = { d, p, a: pt, pts: [pt], id: e.pointerId, bg: tool === 'mask' ? hex(colAt(d, pt[0], pt[1])) : null };
}
function dragOp() {
  const { a, pts } = drag, b = pts[pts.length - 1];
  if (tool === 'ink') return { t: 'ink', pts, c: color, w: 2 };
  const r = { t: 'rect', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
  return tool === 'hl' ? { ...r, hl: 1, c: color === '#111827' || color === '#ffffff' ? '#facc15' : color } : { ...r, c: drag.bg };
}
function move(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (pin) { drag = null; return; }
  const pt = toPdf(e, drag.d, drag.p);
  if (drag.kind === 'move') {
    const dx = pt[0] - drag.a[0], dy = pt[1] - drag.a[1];
    if (!drag.moved && Math.hypot(dx, dy) < 4 / zoom) return;
    drag.moved = true; drag.o.x = drag.ox + dx; drag.o.y = drag.oy + dy; overlay(drag.d); return;
  }
  drag.pts.push(pt); overlay(drag.d, opSvg(dragOp(), -1));
}
function up(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const g = drag; drag = null;
  if (g.kind === 'move') {
    if (g.moved) { pushHist(g.p, g.snap); overlay(g.d); }
    else if (g.o.t === 'text') openSheet({ k: g.k, oi: g.oi });
    else openImgSheet(g.p, g.o);
    return;
  }
  const o = dragOp_from(g);
  if (o.t === 'ink' ? o.pts.length > 1 : o.w > 2 && o.h > 2) { pushHist(g.p); g.p.ops.push(o); }
  overlay(g.d);
}
function dragOp_from(g) { const keep = drag; drag = g; const o = dragOp(); drag = keep; return o; }

/* ---------- text sheet (edit / add / stamps) ---------- */
function initSheet() {
  swatches($('ssw'), () => scol, c => scol = c);
  $('scancel').addEventListener('click', closeSheet);
  $('sok').addEventListener('click', () => applySheet(false));
  $('sdel').addEventListener('click', () => applySheet(true));
  $('stamps').addEventListener('click', e => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    const me = profile(), d = today();
    $('stx').value = { lu: 'Lu et approuvé', bpa: 'Bon pour accord', fait: `Fait à ${me.ville || '…'}, le ${d}`, date: d, nom: me.nom || '' }[b.dataset.st];
    $('stx').focus();
  });
}
function openSheet(c) {
  closeImgSheet(); ctx = c; const p = pages[c.k]; let v;
  if (c.j != null) {
    const t = srcs[p.s].tc[p.i][c.j]; let bold = false;
    try { bold = /bold|black|heavy|semibold|demi/i.test(srcs[p.s].pg[p.i].commonObjs.get(t.font)?.name || ''); } catch (e) {}
    v = { text: t.str, size: Math.round(t.size * 2) / 2, fam: t.fam, bold, c: '#111827' };
  } else if (c.oi != null) v = p.ops[c.oi];
  else v = { text: '', size: +$('ssz').value || 12, fam: $('sfam').value, bold: $('sbold').checked, c: color === '#ffffff' || color === '#facc15' ? '#111827' : color };
  $('stx').value = v.text; $('ssz').value = v.size; $('sfam').value = v.fam; $('sbold').checked = v.bold; scol = v.c;
  $('ssw').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === scol));
  $('sdel').hidden = c.pt != null; $('stamps').hidden = c.j != null;
  $('stitle').textContent = c.j != null ? 'Modifier ce texte' : c.oi != null ? 'Modifier l’ajout' : 'Ajouter du texte';
  $('sheet').hidden = false; $('stx').focus();
}
function closeSheet() { ctx = null; $('sheet').hidden = true; }
function applySheet(del) {
  if (!ctx) return;
  const { k } = ctx, p = pages[k], d = dpOf(k);
  const f = { text: del ? '' : $('stx').value.replace(/\s+$/, ''), size: Math.max(4, Math.min(96, +$('ssz').value || 12)), fam: $('sfam').value, bold: $('sbold').checked, c: scol };
  if (ctx.j != null) {
    const t = srcs[p.s].tc[p.i][ctx.j];
    if (!del && f.text === t.str) return closeSheet();
    pushHist(p); p.ops.push({ t: 'edit', src: ctx.j, x: t.x, y: t.y, ang: 0, box: [...t.box], bg: d ? bgOf(d, t.box) : '#ffffff', ...f });
  } else if (ctx.oi != null) {
    pushHist(p); const o = p.ops[ctx.oi];
    if (o.t === 'text' && !f.text) p.ops.splice(ctx.oi, 1); else Object.assign(o, f);
  } else if (f.text) {
    const a = p._v1.rotation, [c, s] = rotM(a);
    pushHist(p); p.ops.push({ t: 'text', x: ctx.pt[0] + s * f.size * .8, y: ctx.pt[1] - c * f.size * .8, ang: a, ...f });
  }
  closeSheet(); d && overlay(d);
}

/* ---------- signatures ---------- */
function initSign() {
  $('signbar').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sig) { sigSel = b.dataset.sig; renderSignBar(); }
    else if (b.id === 'signadd') { const s = await newSignature('sig'); if (s) { sigSel = s.id; renderSignBar(); } }
    else if (b.id === 'signini') initialAll();
  });
  onSigs(() => { if (tool === 'sign') renderSignBar(); });
  $('isz').addEventListener('input', () => {
    if (!isel) return; const k = isel.h / isel.w, cx = isel.x, cy = isel.y + isel.h;
    isel.w = +$('isz').value; isel.h = isel.w * k; isel.y = cy - isel.h; isel.x = cx; refresh(isel._p);
  });
  $('idel').addEventListener('click', () => { if (!isel) return; const p = isel._p; pushHist(p); p.ops.splice(p.ops.indexOf(isel), 1); closeImgSheet(); refresh(p); });
  $('idone').addEventListener('click', closeImgSheet);
}
function renderSignBar() {
  const all = sigs();
  if (!all.some(s => s.id === sigSel)) sigSel = all.find(s => s.kind === 'sig')?.id || all[0]?.id || null;
  $('signlist').innerHTML = all.map(s => `<button class="sigchip" data-sig="${esc(s.id)}" aria-pressed="${s.id === sigSel}" aria-label="${s.kind === 'ini' ? 'Paraphe' : 'Signature'}"><img alt="" src="${esc(s.png)}"></button>`).join('')
    || '<span class="muted">Aucune signature enregistrée.</span>';
}
function sigBox(p, s, sx, sy, w) {
  // (sx, sy) = top-left on screen, in page units. Returns an image op that stays upright on screen.
  const h = w * s.h / s.w, v = p._v1, [x, y] = v.convertToPdfPoint(sx, sy + h);
  return { t: 'img', png: s.png, x, y, w, h, ang: v.rotation };
}
async function placeSig(d, p, pt) {
  let s = sigs().find(o => o.id === sigSel);
  if (!s) { s = await newSignature('sig'); if (!s) return; sigSel = s.id; renderSignBar(); }
  const w = s.kind === 'ini' ? 56 : 150, h = w * s.h / s.w, [sx, sy] = p._v1.convertToViewportPoint(pt[0], pt[1]);
  pushHist(p); p.ops.push(sigBox(p, s, sx - w / 2, sy - h / 2, w)); overlay(d);
}
async function initialAll() {
  let s = sigs().find(o => o.kind === 'ini');
  if (!s) { s = await newSignature('ini'); if (!s) return; }
  for (const p of pages) {
    if (!p._v1) { const pg = await getPg(p); p._v1 = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 }); }
    const w = 48, h = w * s.h / s.w;
    pushHist(p); p.ops.push(sigBox(p, s, p._v1.width - w - 28, p._v1.height - h - 24, w)); refresh(p);
  }
  say(VM(), `Paraphe ajouté en bas à droite des ${pages.length} pages. « Annuler » le retire page par page.`, 'ok');
}
function openImgSheet(p, o) { closeSheet(); isel = o; o._p = p; $('isz').value = Math.round(o.w); $('isheet').hidden = false; refresh(p); }
function closeImgSheet() { const p = isel?._p; isel = null; $('isheet').hidden = true; p && refresh(p); }

/* ---------- page grid ---------- */
async function thumb(p, cv, w) {
  const pg = await getPg(p), v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: w / v0.width * (devicePixelRatio || 1) });
  cv.width = v.width; cv.height = v.height; await pg.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise;
}
function renderGrid() {
  const ns = pages.filter(p => p.sel).length;
  $('gsum').textContent = pages.length + ' page' + (pages.length > 1 ? 's' : '') + (ns ? ' · ' + ns + ' sélectionnée' + (ns > 1 ? 's' : '') : '');
  $('gext').disabled = !ns; $('gall').textContent = ns === pages.length ? 'Tout désélectionner' : 'Tout sélectionner';
  $('egrid').innerHTML = pages.map((p, k) => `<li class="pg${p.sel ? ' sel' : ''}">
    <button class="th" data-o="${k}" aria-label="Ouvrir la page ${k + 1}"><canvas id="c${k}" style="transform:rotate(${p.rot}deg)"></canvas></button>
    <label class="n"><input type="checkbox" data-c="${k}" ${p.sel ? 'checked' : ''}> Page ${k + 1}${p.ops.length ? ' · modifiée' : ''}</label>
    <div class="act">
      <button data-l="${k}" aria-label="Avancer la page ${k + 1}" ${k ? '' : 'disabled'}>${icon('left', 'i sm')}</button>
      <button data-r="${k}" aria-label="Pivoter la page ${k + 1}">${icon('rotate', 'i sm')}</button>
      <button data-x="${k}" aria-label="Supprimer la page ${k + 1}">${icon('trash', 'i sm')}</button>
      <button data-g="${k}" aria-label="Reculer la page ${k + 1}" ${k < pages.length - 1 ? '' : 'disabled'}>${icon('right', 'i sm')}</button>
    </div></li>`).join('');
  pages.forEach((p, k) => thumb(p, $('c' + k), 130).catch(() => {}));
}
function initGrid() {
  $('gall').addEventListener('click', () => { const all = pages.every(p => p.sel); pages.forEach(p => p.sel = !all); renderGrid(); });
  $('egrid').addEventListener('click', e => {
    const t = e.target.closest('[data-o],[data-l],[data-r],[data-x],[data-g],[data-c]'); if (!t) return; const d = t.dataset;
    if (d.o != null) { const k = +d.o; setMode('doc'); setTimeout(() => dpOf(k)?.scrollIntoView({ block: 'start' }), 80); return; }
    if (d.c != null) { pages[+d.c].sel = t.checked; return renderGrid(); }
    const k = +(d.l ?? d.r ?? d.x ?? d.g);
    if (d.r != null) pages[k].rot = (pages[k].rot + 90) % 360;
    if (d.x != null) { if (pages.length === 1) return say(VM(), 'Un PDF doit garder au moins une page.', 'err'); pages.splice(k, 1); }
    if (d.l != null && k > 0) [pages[k - 1], pages[k]] = [pages[k], pages[k - 1]];
    if (d.g != null && k < pages.length - 1) [pages[k + 1], pages[k]] = [pages[k], pages[k + 1]];
    renderGrid(); docState();
  });
}

/* ---------- export ---------- */
const rgbOf = h => PDFLib.rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
async function loadSrc(S) {
  const { PDFDocument, StandardFonts } = PDFLib;
  const doc = await PDFDocument.load(S.buf, { ignoreEncryption: true });
  if (!S.fields.length || !S.dirty) return doc;
  // Write the form values, then flatten so every viewer shows them the same way.
  const form = doc.getForm(), font = await doc.embedFont(StandardFonts.Helvetica);
  for (const fd of S.fields) {
    const v = S.vals[fd.name];
    try {
      const f = form.getField(fd.name);
      if (fd.type === 'text') { let t = safeText(font, v || ''); if (fd.max) t = t.slice(0, fd.max); f.setText(t); }
      else if (fd.type === 'check') v ? f.check() : f.uncheck();
      else if (v) f.select(v);
    } catch (e) {}
  }
  try { form.updateFieldAppearances(font); } catch (e) {}
  try { form.flatten(); } catch (e) {}
  return doc;
}
async function exportPdf(list) {
  const { PDFDocument, StandardFonts, degrees, BlendMode, LineCapStyle } = PDFLib;
  const out = await PDFDocument.create(), cache = {}, F = {}, I = {};
  const font = async (f, b) => F[f + b] ??= await out.embedFont(StandardFonts[{ s: b ? 'HelveticaBold' : 'Helvetica', r: b ? 'TimesRomanBold' : 'TimesRoman', m: b ? 'CourierBold' : 'Courier' }[f]]);
  const txt = async (pg, o) => { const fo = await font(o.fam, !!o.bold); pg.drawText(o.text.split('\n').map(l => safeText(fo, l)).join('\n'), { x: o.x, y: o.y, size: o.size, font: fo, color: rgbOf(o.c), rotate: degrees(o.ang || 0), lineHeight: o.size * 1.2 }); };
  for (const p of list) {
    cache[p.s] ??= await loadSrc(srcs[p.s]);
    const [pg] = await out.copyPages(cache[p.s], [p.i]); out.addPage(pg);
    for (const o of p.ops) {
      if (o.t === 'rect') pg.drawRectangle({ x: o.x, y: o.y, width: o.w, height: o.h, color: rgbOf(o.c), ...(o.hl ? { opacity: .4, blendMode: BlendMode.Multiply } : {}) });
      else if (o.t === 'ink') pg.drawSvgPath(o.pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(2) + ' ' + (-q[1]).toFixed(2)).join(' '), { x: 0, y: 0, borderColor: rgbOf(o.c), borderWidth: o.w, borderLineCap: LineCapStyle.Round });
      else if (o.t === 'img') pg.drawImage(I[o.png] ??= await out.embedPng(o.png), { x: o.x, y: o.y, width: o.w, height: o.h, rotate: degrees(o.ang || 0) });
      else { if (o.t === 'edit') pg.drawRectangle({ x: o.box[0], y: o.box[1], width: o.box[2], height: o.box[3], color: rgbOf(o.bg) }); if (o.text) await txt(pg, o); }
    }
    if (p.rot) pg.setRotation(degrees((pg.getRotation().angle + p.rot) % 360));
  }
  return out.save();
}
async function exportTo(list, fn) {
  $('vsave').disabled = true; say(VM(), 'Préparation du PDF…', 'busy');
  try { await save(fn, await exportPdf(list), VM()); }
  catch (e) { console.error(e); say(VM(), 'Le PDF n’a pas pu être créé. Réessaie ; si ça recommence, ce fichier est peut-être protégé.', 'err'); }
  $('vsave').disabled = false;
}
