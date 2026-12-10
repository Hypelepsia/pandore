// Scanner: photos → corners → perspective correction → clean filter → PDF.
import { $, esc, say, save, cleanName, icon, imageToCanvas, canvasJpeg, imagesToPdf } from './core.js';
import { openPdfs } from './editor.js';

let shots = [], cur = -1;
const M = () => $('smsg2');
const FILTERS = [['doc', 'Document'], ['color', 'Couleur'], ['orig', 'Original']];

export async function addShots(fs) {
  for (const f of fs) await addShot(f);
  if (fs.length) edit(shots.length - fs.length);
}
export function initScan() {
  for (const id of ['scam', 'simp']) $(id).addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; addShots(fs); });
  $('sfilters').innerHTML = FILTERS.map(([k, n]) => `<button class="seg" data-f="${k}">${n}</button>`).join('');
  $('sfilters').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b && cur >= 0) { shots[cur].filter = b.dataset.f; preview(); } });
  $('srot').addEventListener('click', () => { if (cur < 0) return; const s = shots[cur]; s.rot = (s.rot + 90) % 360; preview(); });
  $('sauto').addEventListener('click', () => { if (cur < 0) return; shots[cur].q = detect(shots[cur].src); drawCrop(); preview(); });
  $('sfull').addEventListener('click', () => { if (cur < 0) return; shots[cur].q = [[0, 0], [1, 0], [1, 1], [0, 1]]; drawCrop(); preview(); });
  $('sdone').addEventListener('click', () => { cur = -1; $('scrop').hidden = true; renderStrip(); });
  $('sstrip').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i;
    if (b.dataset.a === 'e') edit(i);
    if (b.dataset.a === 'x') { shots.splice(i, 1); renderStrip(); }
    if (b.dataset.a === 'l' && i > 0) { [shots[i - 1], shots[i]] = [shots[i], shots[i - 1]]; renderStrip(); }
  });
  $('ssave').addEventListener('click', () => build(b => save(cleanName($('sname').value || 'scan').replace(/\.pdf$/i, '') + '.pdf', b, M())));
  $('sedit').addEventListener('click', () => build(b => openPdfs([new File([b], cleanName($('sname').value || 'scan') + '.pdf')])));
  initHandles();
  renderStrip();
}

async function addShot(f) {
  say(M(), 'Analyse de la photo…', 'busy');
  try {
    const src = await imageToCanvas(f, 2400);
    shots.push({ src, q: detect(src), filter: 'doc', rot: 0 });
    say(M(), '');
  } catch (e) { say(M(), 'Cette image n’a pas pu être lue.', 'err'); }
}

/* ---------- automatic page detection ---------- */
function detect(src) {
  const k = 320 / Math.max(src.width, src.height), w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h), hist = new Array(256).fill(0);
  for (let i = 0; i < g.length; i++) { g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; hist[g[i]]++; }
  // Otsu threshold: the page is assumed lighter than what surrounds it.
  let sum = 0, sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = g.length - wB; if (!wF) break;
    sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  // Largest bright connected region.
  const lab = new Int32Array(w * h).fill(-1); let bestN = 0, bestId = -1, id = 0;
  const stack = [];
  for (let s = 0; s < g.length; s++) {
    if (g[s] <= thr || lab[s] >= 0) continue;
    let n = 0; stack.push(s); lab[s] = id;
    while (stack.length) {
      const p = stack.pop(); n++; const px = p % w, py = (p - px) / w;
      for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, py > 0 ? p - w : -1, py < h - 1 ? p + w : -1])
        if (q >= 0 && lab[q] < 0 && g[q] > thr) { lab[q] = id; stack.push(q); }
    }
    if (n > bestN) { bestN = n; bestId = id; }
    id++;
  }
  const inset = [[.04, .04], [.96, .04], [.96, .96], [.04, .96]];
  if (bestN < g.length * .12 || bestN > g.length * .985) return inset;
  // Corners: extremes of x+y and x−y.
  let tl = [0, 0, 1e9], br = [0, 0, -1e9], tr = [0, 0, -1e9], bl = [0, 0, 1e9];
  for (let p = 0; p < g.length; p++) {
    if (lab[p] !== bestId) continue;
    const px = p % w, py = (p - px) / w, s1 = px + py, s2 = px - py;
    if (s1 < tl[2]) tl = [px, py, s1]; if (s1 > br[2]) br = [px, py, s1];
    if (s2 > tr[2]) tr = [px, py, s2]; if (s2 < bl[2]) bl = [px, py, s2];
  }
  return [tl, tr, br, bl].map(([px, py]) => [px / (w - 1), py / (h - 1)]);
}

/* ---------- perspective correction ---------- */
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
/** Homography taking output rectangle corners to the source quad. */
function homography(W, H, q) {
  const dst = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = q[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  return solve(A, b);
}
function warp(s, maxSide) {
  const { src } = s, q = s.q.map(([x, y]) => [x * src.width, y * src.height]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, maxSide / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
  const h = homography(W, H, q), sd = src.getContext('2d').getImageData(0, 0, src.width, src.height).data, SW = src.width, SH = src.height;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ox = out.getContext('2d'), im = ox.createImageData(W, H), od = im.data;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const z = h[6] * u + h[7] * v + 1, x = (h[0] * u + h[1] * v + h[2]) / z, y = (h[3] * u + h[4] * v + h[5]) / z;
    const x0 = Math.max(0, Math.min(SW - 2, x | 0)), y0 = Math.max(0, Math.min(SH - 2, y | 0)), fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0));
    const i = (y0 * SW + x0) * 4, o = (v * W + u) * 4;
    for (let c = 0; c < 3; c++) {
      const a = sd[i + c] + (sd[i + 4 + c] - sd[i + c]) * fx, b2 = sd[i + SW * 4 + c] + (sd[i + SW * 4 + 4 + c] - sd[i + SW * 4 + c]) * fx;
      od[o + c] = a + (b2 - a) * fy;
    }
    od[o + 3] = 255;
  }
  ox.putImageData(im, 0, 0);
  return out;
}
/** Even out lighting: divide by a blurred estimate of the paper's brightness. */
function clean(c, mode) {
  if (mode === 'orig') return c;
  const W = c.width, H = c.height, x = c.getContext('2d'), im = x.getImageData(0, 0, W, H), d = im.data;
  const B = 24, bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = new Float32Array(bw * bh);
  for (let y = 0; y < H; y += 2) for (let i = 0; i < W; i += 2) {
    const p = (y * W + i) * 4, l = .299 * d[p] + .587 * d[p + 1] + .114 * d[p + 2], b = ((y / B) | 0) * bw + ((i / B) | 0);
    if (l > bg[b]) bg[b] = l;
  }
  const sm = new Float32Array(bg.length);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = by + dy, xx = bx + dx; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += bg[yy * bw + xx]; n++; } }
    sm[by * bw + bx] = Math.max(40, s / n);
  }
  for (let y = 0; y < H; y++) {
    const fy = Math.min(bh - 1.001, Math.max(0, y / B - .5)), y0 = fy | 0, ty = fy - y0;
    for (let i = 0; i < W; i++) {
      const fx = Math.min(bw - 1.001, Math.max(0, i / B - .5)), x0 = fx | 0, tx = fx - x0;
      const a = sm[y0 * bw + x0], b = sm[y0 * bw + Math.min(bw - 1, x0 + 1)], c2 = sm[Math.min(bh - 1, y0 + 1) * bw + x0], e = sm[Math.min(bh - 1, y0 + 1) * bw + Math.min(bw - 1, x0 + 1)];
      const bgv = (a + (b - a) * tx) * (1 - ty) + (c2 + (e - c2) * tx) * ty, p = (y * W + i) * 4;
      if (mode === 'doc') {
        const n = (.299 * d[p] + .587 * d[p + 1] + .114 * d[p + 2]) / bgv, v = Math.max(0, Math.min(255, (n - .5) / .38 * 255));
        d[p] = d[p + 1] = d[p + 2] = v;
      } else for (let k = 0; k < 3; k++) d[p + k] = Math.min(255, d[p + k] / bgv * 250);
    }
  }
  x.putImageData(im, 0, 0);
  return c;
}
function rotate(c, r) {
  if (!r) return c;
  const o = document.createElement('canvas'), s = r % 180 !== 0;
  o.width = s ? c.height : c.width; o.height = s ? c.width : c.height;
  const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(r * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}
const render = (s, max) => rotate(clean(warp(s, max), s.filter), s.rot);

/* ---------- crop editor ---------- */
function edit(i) {
  cur = i; $('scrop').hidden = false;
  const s = shots[i], c = $('scropcv');
  c.width = s.src.width; c.height = s.src.height; c.getContext('2d').drawImage(s.src, 0, 0);
  $('scrop').scrollIntoView({ block: 'start' });
  drawCrop(); preview();
}
function drawCrop() {
  const s = shots[cur]; if (!s) return;
  const pts = s.q.map(([x, y]) => `${x * 100},${y * 100}`).join(' ');
  $('squad').setAttribute('points', pts);
  s.q.forEach(([x, y], i) => { const h = $('sh' + i); h.style.left = x * 100 + '%'; h.style.top = y * 100 + '%'; });
}
let pv = 0;
function preview() {
  const s = shots[cur]; if (!s) return;
  $('sfilters').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === s.filter));
  clearTimeout(pv);
  pv = setTimeout(() => { const c = render(s, 700), p = $('sprev'); p.width = c.width; p.height = c.height; p.getContext('2d').drawImage(c, 0, 0); s.thumb = c.toDataURL('image/jpeg', .7); }, 60);
}
function initHandles() {
  const box = $('scropbox');
  for (let i = 0; i < 4; i++) {
    const h = $('sh' + i);
    h.addEventListener('pointerdown', e => { e.preventDefault(); h.setPointerCapture(e.pointerId); h._on = true; });
    h.addEventListener('pointermove', e => {
      if (!h._on || cur < 0) return; const r = box.getBoundingClientRect();
      shots[cur].q[i] = [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
      drawCrop();
    });
    const end = () => { if (h._on) { h._on = false; preview(); } };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    h.addEventListener('keydown', e => {
      const m = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[e.key]; if (!m || cur < 0) return;
      e.preventDefault(); const q = shots[cur].q[i]; q[0] = Math.max(0, Math.min(1, q[0] + m[0])); q[1] = Math.max(0, Math.min(1, q[1] + m[1])); drawCrop(); preview();
    });
  }
}

/* ---------- page strip + export ---------- */
function renderStrip() {
  $('sstrip').innerHTML = shots.map((s, i) => `<li class="shot">
    <button class="th" data-a="e" data-i="${i}" aria-label="Recadrer la page ${i + 1}">${s.thumb ? `<img alt="" src="${s.thumb}">` : icon('doc')}</button>
    <span>Page ${i + 1}</span>
    <div class="act"><button data-a="l" data-i="${i}" aria-label="Avancer la page ${i + 1}" ${i ? '' : 'disabled'}>${icon('left', 'i sm')}</button>
    <button data-a="x" data-i="${i}" aria-label="Supprimer la page ${i + 1}">${icon('trash', 'i sm')}</button></div></li>`).join('');
  $('sout').hidden = !shots.length;
  shots.forEach((s, i) => { if (!s.thumb && !s.tp) s.tp = setTimeout(() => { s.thumb = render(s, 500).toDataURL('image/jpeg', .7); renderStrip(); }, 30 * i); });
}
async function build(then) {
  if (!shots.length) return;
  $('ssave').disabled = $('sedit').disabled = true;
  try {
    const jpegs = [];
    for (const [i, s] of shots.entries()) {
      say(M(), `Préparation de la page ${i + 1} sur ${shots.length}…`, 'busy');
      const c = render(s, 2000);
      jpegs.push({ bytes: await canvasJpeg(c, s.filter === 'doc' ? .72 : .8), w: c.width, h: c.height });
    }
    const doc = await imagesToPdf(jpegs, { fmt: $('sfmt').value });
    say(M(), ''); await then(await doc.save());
  } catch (e) { say(M(), 'Le PDF n’a pas pu être créé.', 'err'); }
  $('ssave').disabled = $('sedit').disabled = false;
}
