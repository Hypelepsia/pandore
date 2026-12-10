// Create a PDF from images, text files and other PDFs, in order.
import { $, esc, fmtSize, ext, baseName, cleanName, say, save, dropzone, icon, SIZES, safeText, imageToCanvas, canvasJpeg } from './core.js';
import { openPdfs } from './editor.js';

let items = [];
const M = () => $('mmsg');
const kind = f => {
  const x = ext(f.name);
  if (f.type === 'application/pdf' || x === 'pdf') return 'pdf';
  if (f.type.startsWith('image/') || /^(heic|heif|jpe?g|png|gif|webp|bmp|tiff?)$/.test(x)) return 'img';
  return 'txt';
};

export const addFiles = fs => { fs.forEach(f => items.push({ f, k: kind(f) })); render(); };
export function initMake() {
  dropzone($('mdrop'), $('min'), addFiles);
  $('mlist').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.dataset.i, a = b.dataset.a;
    if (a === 'x') { items[i].url && URL.revokeObjectURL(items[i].url); items.splice(i, 1); }
    else { const j = a === 'u' ? i - 1 : i + 1; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; }
    render();
  });
  $('mclear').addEventListener('click', () => { items.forEach(m => m.url && URL.revokeObjectURL(m.url)); items = []; $('mname').value = ''; render(); say(M(), ''); });
  $('mgo').addEventListener('click', () => run(b => save(pdfName(), b, M())));
  $('mtoed').addEventListener('click', () => run(async b => { say(M(), ''); await openPdfs([new File([b], pdfName())]); }));
  render();
}

const pdfName = () => cleanName($('mname').value || baseName(items[0]?.f.name || 'document')).replace(/\.pdf$/i, '') + '.pdf';

function render() {
  $('mlist').innerHTML = items.map((m, i) => {
    if (m.k === 'img' && !m.url) m.url = URL.createObjectURL(m.f);
    return `<li class="row"><span class="thumb">${m.k === 'img' ? `<img alt="" src="${m.url}">` : m.k === 'pdf' ? 'PDF' : 'TXT'}</span>
      <span class="nm">${esc(m.f.name)}<small>${fmtSize(m.f.size)}</small></span>
      <button class="btn sm ghost" data-a="u" data-i="${i}" aria-label="Monter ${esc(m.f.name)}" ${i ? '' : 'disabled'}>${icon('up', 'i sm')}</button>
      <button class="btn sm ghost" data-a="d" data-i="${i}" aria-label="Descendre ${esc(m.f.name)}" ${i < items.length - 1 ? '' : 'disabled'}>${icon('down', 'i sm')}</button>
      <button class="btn sm ghost" data-a="x" data-i="${i}" aria-label="Retirer ${esc(m.f.name)}">${icon('close', 'i sm')}</button></li>`;
  }).join('');
  $('mlist').hidden = !items.length;
  $('mactions').hidden = !items.length;
  $('mname').placeholder = baseName(items[0]?.f.name || 'document');
}

async function build() {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  const fmt = $('mfmt').value, mar = +$('mmar').value, fs = +$('mfs').value;
  for (const [n, m] of items.entries()) {
    say(M(), `Conversion ${n + 1} sur ${items.length} : ${m.f.name}`, 'busy');
    if (m.k === 'pdf') {
      const src = await PDFDocument.load(await m.f.arrayBuffer(), { ignoreEncryption: true });
      (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p));
    } else if (m.k === 'img') {
      const c = await imageToCanvas(m.f), im = await doc.embedJpg(await canvasJpeg(c, .9)), w = c.width, h = c.height;
      let W, H;
      if (fmt === 'fit') { W = w * .75 + 2 * mar; H = h * .75 + 2 * mar; } else { [W, H] = SIZES[fmt]; if (w > h) [W, H] = [H, W]; }
      const k = Math.min((W - 2 * mar) / w, (H - 2 * mar) / h), pg = doc.addPage([W, H]);
      pg.drawImage(im, { x: (W - w * k) / 2, y: (H - h * k) / 2, width: w * k, height: h * k });
    } else {
      let t = await m.f.text();
      if (/^html?$/.test(ext(m.f.name))) t = new DOMParser().parseFromString(t, 'text/html').body.innerText || '';
      const [W, H] = SIZES[fmt === 'fit' ? 'a4' : fmt], Mg = Math.max(mar, 40), lh = fs * 1.35, maxW = W - 2 * Mg, lines = [];
      for (const raw of safeText(font, t.replace(/\r\n?/g, '\n')).split('\n')) {
        if (!raw) { lines.push(''); continue; }
        let cur = '';
        for (const w of raw.split(/(\s+)/)) {
          if (font.widthOfTextAtSize(cur + w, fs) <= maxW) { cur += w; continue; }
          if (cur.trim()) lines.push(cur.trimEnd());
          cur = w.trimStart();
          while (font.widthOfTextAtSize(cur, fs) > maxW) { let i = cur.length; while (i > 1 && font.widthOfTextAtSize(cur.slice(0, i), fs) > maxW) i--; lines.push(cur.slice(0, i)); cur = cur.slice(i); }
        }
        lines.push(cur.trimEnd());
      }
      let pg = null, y = 0;
      for (const l of lines) { if (!pg || y < Mg) { pg = doc.addPage([W, H]); y = H - Mg - fs; } pg.drawText(l, { x: Mg, y, size: fs, font, color: rgb(0, 0, 0) }); y -= lh; }
    }
  }
  return doc.save();
}

async function run(then) {
  if (!items.length) return say(M(), 'Ajoute au moins un fichier.', 'err');
  $('mgo').disabled = $('mtoed').disabled = true;
  try { await then(await build()); }
  catch (e) { say(M(), e?.message === 'image' ? 'Une image n’a pas pu être lue. Retire-la et réessaie.' : 'La conversion a échoué. Un des fichiers est peut-être protégé ou abîmé.', 'err'); }
  $('mgo').disabled = $('mtoed').disabled = false;
}
