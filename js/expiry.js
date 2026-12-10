// Reads the expiry date printed on a document: PDF text when there is some,
// otherwise OCR (Tesseract, French, loaded on first use then kept offline).
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let tp, wp;
const loadT = () => tp ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = TESS; s.onload = () => res(window.Tesseract); s.onerror = () => { tp = null; rej(new Error('ocr')); }; document.head.append(s); });
const worker = () => wp ||= loadT().then(T => T.createWorker('fra')).catch(e => { wp = null; throw e; });

async function ocr(canvas) { const w = await worker(); return (await w.recognize(canvas)).data.text; }
async function bitmapCanvas(blob, max = 2200) {
  const b = await createImageBitmap(blob), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close?.(); return c;
}

/** All the text we can get from a stored file. */
export async function readText(rec) {
  if (rec.kind === 'pdf') {
    const js = await pdfjsLib.getDocument({ data: await rec.blob.arrayBuffer() }).promise;
    let t = '';
    for (let i = 1; i <= Math.min(js.numPages, 3); i++) t += (await (await js.getPage(i)).getTextContent()).items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join('') + '\n';
    if (t.replace(/\s/g, '').length < 40) {
      const p = await js.getPage(1), vp = p.getViewport({ scale: 2.2 }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; t = await ocr(c);
    }
    js.destroy(); return t;
  }
  if (rec.kind === 'image') return ocr(await bitmapCanvas(rec.blob));
  if (rec.kind === 'text') return rec.blob.text();
  return '';
}

const MOIS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
const iso = (y, m, d) => { if (y < 100) y += 2000; const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && y > 1990 && y < 2100 ? t.toISOString().slice(0, 10) : null; };
const KEY = /(expir|validit|valable|jusqu|fin de|[ée]ch[ée]ance|4b[.)]?\s|date limite)/i;

/** Best guess of the expiry date in a text, or null. */
export function findExpiry(text) {
  const found = [];
  const lines = text.split(/\n/);
  // Machine-readable zone of ID cards and passports (most reliable).
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z0-9<]{28,46}$/.test(l) || !l.includes('<')) continue;
    const dig = s => s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
    const pick = s => { s = dig(s); return /^\d{6}$/.test(s) ? iso(+s.slice(0, 2), +s.slice(2, 4), +s.slice(4, 6)) : null; };
    const d = l.length >= 42 && !l.startsWith('P') ? pick(l.slice(21, 27)) : l.length <= 32 && /^[0-9O]{6}/.test(l) ? pick(l.slice(8, 14)) : null;
    if (d) found.push({ d, s: 5 });
  }
  // Written dates, scored by the words just before them.
  const flat = text.replace(/\s+/g, ' ');
  const re = /(\d{1,2})\s?[\/.\- ]\s?(\d{1,2})\s?[\/.\- ]\s?(\d{4}|\d{2})(?!\d)|(\d{1,2})(?:er)? (janv\w*|f[ée]vr\w*|mars|avr\w*|mai|juin|juil\w*|ao[uû]t|sept\w*|oct\w*|nov\w*|d[ée]c\w*)\.? (\d{4})/gi;
  for (const m of flat.matchAll(re)) {
    const d = m[1] ? iso(+m[3], +m[2], +m[1]) : iso(+m[6], MOIS.findIndex(x => m[5].toLowerCase().replace('fev', 'fév').replace('aout', 'août').replace('dec', 'déc').startsWith(x)) + 1, +m[4]);
    if (!d) continue;
    const before = flat.slice(Math.max(0, m.index - 45), m.index);
    let s = KEY.test(before) ? 4 : /\bau\s*:?\s*$/i.test(before) ? 2 : 0;
    if (/(naissance|n[ée]e? le|d[ée]livr|[ée]mis|[ée]tabli|fait le|du\s*:?\s*$)/i.test(before.slice(-25))) s -= 3;
    if (s > 0) found.push({ d, s });
  }
  if (!found.length) return null;
  found.sort((a, b) => b.s - a.s || (b.d > a.d ? 1 : -1));
  return found[0].d;
}

export async function detectExpiry(rec) { return findExpiry(await readText(rec)); }

export const daysLeft = d => Math.round((Date.parse(d) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5);
export const fmtDate = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export function expLabel(d) {
  const n = daysLeft(d);
  return n < 0 ? 'Expiré depuis le ' + fmtDate(d) : n === 0 ? 'Expire aujourd’hui' : n <= 60 ? 'Expire dans ' + n + ' jour' + (n > 1 ? 's' : '') : 'Valable jusqu’au ' + fmtDate(d);
}
export const expLevel = d => { const n = daysLeft(d); return n < 0 ? 'bad' : n <= 60 ? 'warn' : 'ok'; };
