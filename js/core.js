// Shared helpers: DOM, formatting, saving files, storage, routing.
export const $ = id => document.getElementById(id);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtSize = n => n < 1024 ? n + ' o' : n < 1048576 ? Math.round(n / 1024) + ' Ko' : (n / 1048576).toFixed(1).replace('.', ',') + ' Mo';
export const ext = n => (n.split('.').pop() || '').toLowerCase();
export const baseName = n => n.replace(/\.[^.]+$/, '');
export const cleanName = n => (n.trim() || 'document').replace(/[\\/:*?"<>|]/g, '-');
export const icon = (n, cls = 'i') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const today = () => new Date().toLocaleDateString('fr-FR');

/** Status line under a tool. kind: '', 'ok', 'err', 'busy'. */
export function say(el, text, kind = '') {
  el.textContent = text || '';
  el.className = 'msg' + (kind ? ' ' + kind : '');
}

/* ---------- storage (never throws) ---------- */
export const store = {
  get(k, d) { try { const v = localStorage.getItem('pandore.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pandore.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};

/* ---------- saving: iOS share sheet, otherwise a download ---------- */
const MIME = { pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', html: 'text/html', csv: 'text/csv', json: 'application/json' };
const touch = matchMedia('(pointer:coarse)').matches;
const toFile = (n, d) => new File([d], n, { type: MIME[ext(n)] || 'application/octet-stream' });
function download(f) {
  const u = URL.createObjectURL(f), a = document.createElement('a');
  a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
async function share(files, el, label) {
  try { await navigator.share({ files }); say(el, label, 'ok'); return true; }
  catch (e) {
    if (e.name === 'AbortError') { say(el, 'Enregistrement annulé.'); return false; }
    if (e.name === 'NotAllowedError') {
      // The tap that started the work has expired: ask for a fresh one.
      say(el, 'Fichier prêt. ');
      const b = document.createElement('button');
      b.className = 'btn pri sm'; b.textContent = 'Enregistrer maintenant';
      return new Promise(r => { b.onclick = async () => { b.remove(); r(await share(files, el, label)); }; el.appendChild(b); });
    }
    files.forEach(download); say(el, label, 'ok'); return true;
  }
}
let saveHook = null;
export const onSave = fn => { saveHook = fn; };
export async function saveMany(list, el) {
  const files = list.map(([n, d]) => toFile(n, d));
  try { saveHook?.(files); } catch (e) { /* keeping a copy is optional */ }
  const label = files.length > 1 ? files.length + ' fichiers prêts à enregistrer.' : 'Enregistré : ' + files[0].name;
  if (touch && navigator.canShare?.({ files })) return share(files, el, label);
  for (const f of files) { download(f); if (files.length > 1) await sleep(250); }
  say(el, label, 'ok'); return true;
}
export const save = (n, d, el) => saveMany([[n, d]], el);

/* ---------- file pickers ---------- */
export function dropzone(zone, input, cb) {
  zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('over'); cb([...e.dataTransfer.files]); });
  input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; f.length && cb(f); });
}

/* ---------- PDF + image helpers ---------- */
export const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
/** Keep only characters the standard PDF font can encode. */
export function safeText(font, s) {
  let o = '';
  for (const ch of s) {
    if (ch === '\n') { o += ch; continue; }
    try { font.encodeText(ch); o += ch; } catch (e) { o += ch === '\t' ? '    ' : ch === '’' ? "'" : '?'; }
  }
  return o;
}
/** Decode any image the browser can read (HEIC on iOS included) into a canvas. */
export function imageToCanvas(src, max = 3000) {
  return new Promise((res, rej) => {
    const u = src instanceof Blob ? URL.createObjectURL(src) : src, im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      if (src instanceof Blob) URL.revokeObjectURL(u);
      res(c);
    };
    im.onerror = () => { if (src instanceof Blob) URL.revokeObjectURL(u); rej(new Error('image')); };
    im.src = u;
  });
}
export const canvasBlob = (c, type = 'image/jpeg', q = .9) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), type, q));
/** Flatten transparency onto white and encode as JPEG bytes. */
export async function canvasJpeg(c, q = .9) {
  const w = document.createElement('canvas'); w.width = c.width; w.height = c.height;
  const x = w.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w.width, w.height); x.drawImage(c, 0, 0);
  return new Uint8Array(await (await canvasBlob(w, 'image/jpeg', q)).arrayBuffer());
}
/** One image per page, fitted on A4 / Letter (auto orientation) or at its own size. */
export async function imagesToPdf(jpegs, { fmt = 'a4', margin = 0 } = {}) {
  const doc = await PDFLib.PDFDocument.create();
  for (const { bytes, w, h } of jpegs) {
    const im = await doc.embedJpg(bytes);
    let W, H;
    if (fmt === 'fit') { W = w * .75 + 2 * margin; H = h * .75 + 2 * margin; }
    else { [W, H] = SIZES[fmt]; if (w > h) [W, H] = [H, W]; }
    const k = Math.min((W - 2 * margin) / w, (H - 2 * margin) / h), pg = doc.addPage([W, H]);
    pg.drawImage(im, { x: (W - w * k) / 2, y: (H - h * k) / 2, width: w * k, height: h * k });
  }
  return doc;
}

/* ---------- router (hash based, works in the home-screen app) ---------- */
const routes = {};
export function route(name, cfg) { routes[name] = cfg; }
export function go(name) { if (location.hash.slice(1) === name) render(); else location.hash = name; }
/** Navigate and resolve once the new view is shown. */
export const goto = name => new Promise(r => {
  if (location.hash.slice(1) === name) { render(); return r(); }
  addEventListener('hashchange', () => setTimeout(r), { once: true }); location.hash = name;
});
export function back() { history.length > 1 ? history.back() : go(''); }
function render() {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.body.classList.contains('viewing')) document.startViewTransition(show); else show();
}
function show() {
  const name = location.hash.slice(1), r = routes[name] || routes[''];
  document.querySelectorAll('main > section').forEach(s => { s.hidden = s.id !== r.view; });
  $('apptitle').textContent = r.title;
  $('back').hidden = r === routes[''];
  document.body.dataset.route = name || 'home';
  document.title = r === routes[''] ? 'Pandore' : r.title + ' · Pandore';
  r.enter?.();
  scrollTo(0, 0);
  $(r.view).querySelector('h1,h2')?.focus?.({ preventScroll: true });
}
export function startRouter() { addEventListener('hashchange', render); render(); }
