// Saved signatures and initials, plus the name and town used by stamps.
import { $, esc, say, store, icon, imageToCanvas } from './core.js';

const listeners = new Set();
export const sigs = () => store.get('sigs', []);
export const profile = () => store.get('me', { nom: '', ville: '' });
export const onSigs = fn => listeners.add(fn);
const setSigs = v => { const ok = store.set('sigs', v); listeners.forEach(f => f()); return ok; };

/** Crop a canvas to its non-transparent pixels and return a PNG data URL. */
function trim(c) {
  const x = c.getContext('2d'), { width: W, height: H } = c, d = x.getImageData(0, 0, W, H).data;
  let t = H, l = W, r = 0, b = 0;
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) if (d[(y * W + i) * 4 + 3] > 8) { if (y < t) t = y; if (y > b) b = y; if (i < l) l = i; if (i > r) r = i; }
  if (r <= l || b <= t) return null;
  const p = 6, o = document.createElement('canvas');
  o.width = r - l + 1 + 2 * p; o.height = b - t + 1 + 2 * p;
  o.getContext('2d').drawImage(c, l - p, t - p, o.width, o.height, 0, 0, o.width, o.height);
  return { png: o.toDataURL('image/png'), w: o.width, h: o.height };
}

/** Turn a photo of a signature on paper into ink on a transparent background. */
async function fromPhoto(file, ink) {
  const c = await imageToCanvas(file, 1400), x = c.getContext('2d'), img = x.getImageData(0, 0, c.width, c.height), d = img.data;
  const lum = new Float32Array(d.length / 4);
  let max = 0;
  for (let i = 0; i < lum.length; i++) { lum[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; if (lum[i] > max) max = lum[i]; }
  const thr = max * .62, soft = max * .14, [r, g, b] = [1, 3, 5].map(i => parseInt(ink.slice(i, i + 2), 16));
  for (let i = 0; i < lum.length; i++) {
    const a = Math.max(0, Math.min(1, (thr - lum[i]) / soft + .5));
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  return trim(c);
}

/* ---------- drawing pad (a <dialog>) ---------- */
let padResolve = null, strokes = [];
function padSetup() {
  const dlg = $('pad'), cv = $('padcv'), x = cv.getContext('2d');
  const fit = () => {
    const r = cv.getBoundingClientRect(), k = devicePixelRatio || 1;
    cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k); redraw();
  };
  const ink = () => document.querySelector('#padink [aria-pressed=true]')?.dataset.c || '#111827';
  function redraw() {
    const k = devicePixelRatio || 1;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.setTransform(k, 0, 0, k, 0, 0);
    x.lineCap = x.lineJoin = 'round'; x.strokeStyle = ink();
    for (const s of strokes) {
      x.lineWidth = 2.6; x.beginPath(); x.moveTo(s[0][0], s[0][1]);
      for (let i = 1; i < s.length - 1; i++) x.quadraticCurveTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
      const e = s[s.length - 1]; x.lineTo(e[0], e[1]); x.stroke();
    }
    $('padempty').hidden = strokes.length > 0;
  }
  let cur = null;
  const pt = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); redraw(); });
  cv.addEventListener('pointermove', e => { if (!cur) return; cur.push(pt(e)); redraw(); });
  const end = () => { cur = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  $('padclear').addEventListener('click', () => { strokes = []; redraw(); });
  $('padink').addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    $('padink').querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', o === b)); redraw();
  });
  $('padcancel').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { padResolve?.(null); padResolve = null; });
  $('padok').addEventListener('click', () => {
    if (!strokes.length) return;
    const t = trim(cv); if (!t) return;
    const kind = $('padkind').value, all = sigs();
    all.unshift({ id: Date.now().toString(36), kind, ...t, w: t.w / (devicePixelRatio || 1), h: t.h / (devicePixelRatio || 1) });
    const r = padResolve; padResolve = null;
    if (!setSigs(all.slice(0, 8))) alertSpace();
    dlg.close(); r?.(all[0]);
  });
  $('padphoto').addEventListener('change', async () => {
    const f = $('padphoto').files[0]; $('padphoto').value = ''; if (!f) return;
    try {
      const t = await fromPhoto(f, ink()); if (!t) throw 0;
      const all = sigs(), s = { id: Date.now().toString(36), kind: $('padkind').value, ...t, w: t.w / 3, h: t.h / 3 };
      all.unshift(s);
      const r = padResolve; padResolve = null;
      if (!setSigs(all.slice(0, 8))) alertSpace();
      dlg.close(); r?.(s);
    } catch (e) { $('padempty').textContent = 'Aucune signature trouvée sur cette photo. Prends-la sur une feuille blanche, bien éclairée.'; }
  });
  addEventListener('resize', () => dlg.open && fit());
  return fit;
}
let fitPad = null;
const alertSpace = () => say($('smsg'), 'Le stockage de l’appareil est plein : la signature n’a pas pu être gardée.', 'err');

/** Open the pad. Resolves with the saved signature, or null. */
export function newSignature(kind = 'sig') {
  fitPad ??= padSetup();
  strokes = []; $('padkind').value = kind;
  $('padempty').textContent = 'Signe ici avec le doigt';
  $('pad').showModal(); fitPad();
  return new Promise(r => { padResolve = r; });
}

/* ---------- "Mes signatures" view ---------- */
export function initSigs() {
  const me = profile();
  $('menom').value = me.nom; $('meville').value = me.ville;
  const keep = () => store.set('me', { nom: $('menom').value.trim(), ville: $('meville').value.trim() });
  $('menom').addEventListener('input', keep); $('meville').addEventListener('input', keep);
  $('signew').addEventListener('click', () => newSignature('sig'));
  $('ininew').addEventListener('click', () => newSignature('ini'));
  $('siglist').addEventListener('click', e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    setSigs(sigs().filter(s => s.id !== b.dataset.del));
  });
  onSigs(renderSigs); renderSigs();
}
function renderSigs() {
  const all = sigs();
  $('siglist').innerHTML = all.map(s => `<li class="sigitem"><img alt="${s.kind === 'ini' ? 'Paraphe' : 'Signature'}" src="${esc(s.png)}"><span>${s.kind === 'ini' ? 'Paraphe' : 'Signature'}</span>
    <button class="btn sm ghost" data-del="${esc(s.id)}" aria-label="Supprimer cette ${s.kind === 'ini' ? 'paraphe' : 'signature'}">${icon('trash', 'i sm')}</button></li>`).join('')
    || '<li class="empty">Aucune signature pour l’instant. Elles restent sur cet appareil uniquement.</li>';
}
