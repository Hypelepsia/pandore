// Compress a PDF or a photo under a target size.
import { $, fmtSize, ext, baseName, say, save, dropzone, imageToCanvas, canvasBlob, canvasJpeg } from './core.js';

let file = null, result = null;
const M = () => $('cmsg');
// PDF render settings tried in order: [dpi, JPEG quality].
const STEPS = [[150, .8], [130, .7], [110, .62], [96, .55], [84, .48], [72, .42], [60, .36], [50, .3]];

export function initCompress() {
  dropzone($('cdrop'), $('cin'), fs => pick(fs[0]));
  $('cgo').addEventListener('click', run);
  $('csave').addEventListener('click', () => result && save(result.name, result.bytes, M()));
}
export function pick(f) {
  file = f; result = null;
  $('cfile').textContent = f.name + ' · ' + fmtSize(f.size);
  $('cform').hidden = false; $('cres').hidden = true; say(M(), '');
}
const isPdf = f => f.type === 'application/pdf' || ext(f.name) === 'pdf';

async function run() {
  if (!file) return;
  const target = +$('ctarget').value * 1024 * 1024, gray = $('cgray').checked;
  $('cgo').disabled = true; $('cres').hidden = true;
  try {
    result = isPdf(file) ? await pdf(file, target, gray) : await photo(file, target, gray);
    const ok = result.bytes.length <= target;
    $('cbefore').textContent = fmtSize(file.size); $('cafter').textContent = fmtSize(result.bytes.length);
    $('cgain').textContent = '−' + Math.max(0, Math.round((1 - result.bytes.length / file.size) * 100)) + ' %';
    $('cnote').textContent = result.note;
    $('cres').hidden = false;
    say(M(), ok ? 'C’est sous la limite.' : 'Impossible de descendre sous la limite sans rendre le document illisible : voici la version la plus légère.', ok ? 'ok' : 'err');
  } catch (e) { say(M(), 'La compression a échoué. Le fichier est peut-être protégé ou abîmé.', 'err'); }
  $('cgo').disabled = false;
}

async function pdf(f, target, gray) {
  const buf = await f.arrayBuffer(), name = baseName(f.name) + '-compressé.pdf';
  say(M(), 'Optimisation sans perte…', 'busy');
  // 1. Lossless re-save: keeps text selectable.
  try {
    const doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
    const b = await doc.save({ useObjectStreams: true });
    if (b.length <= target && !gray) return { bytes: b.length < f.size ? b : new Uint8Array(buf), name, note: 'Compression sans perte : le texte reste sélectionnable.' };
  } catch (e) {}
  // 2. Re-render every page as an image, lowering resolution until it fits.
  const js = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
  let best = null;
  for (const [dpi, q] of STEPS) {
    const doc = await PDFLib.PDFDocument.create();
    for (let i = 1; i <= js.numPages; i++) {
      say(M(), `Compression à ${dpi} ppp : page ${i} sur ${js.numPages}…`, 'busy');
      const pg = await js.getPage(i), v1 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: dpi / 72 });
      const c = document.createElement('canvas'); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: x, viewport: v }).promise;
      if (gray) toGray(c);
      const im = await doc.embedJpg(await canvasJpeg(c, q));
      doc.addPage([v1.width, v1.height]).drawImage(im, { x: 0, y: 0, width: v1.width, height: v1.height });
      c.width = c.height = 0;
    }
    const b = await doc.save();
    if (!best || b.length < best.length) best = b;
    if (b.length <= target) break;
  }
  js.destroy();
  return { bytes: best, name, note: 'Pages converties en images : le texte n’est plus sélectionnable.' };
}

async function photo(f, target, gray) {
  const src = await imageToCanvas(f, 4000), name = baseName(f.name) + '-compressé.jpg';
  let best = null;
  for (const s of [1, .8, .65, .5, .4, .3, .22]) for (const q of [.85, .7, .55]) {
    say(M(), 'Compression de la photo…', 'busy');
    const c = document.createElement('canvas'); c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    if (gray) toGray(c);
    const b = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer());
    if (!best || b.length < best.length) best = b;
    if (b.length <= target) return { bytes: b, name, note: `${c.width} × ${c.height} pixels, format JPG.` };
  }
  return { bytes: best, name, note: 'Format JPG.' };
}

function toGray(c) {
  const x = c.getContext('2d'), im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
  x.putImageData(im, 0, 0);
}
