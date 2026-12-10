// Local storage of files (IndexedDB): recent files and the wallet ("Mon portefeuille").
// Everything stays on the device.
import { ext } from './core.js';

export const CATS = [
  ['identite', 'Identité', 'id', 'Carte d’identité, passeport, permis'],
  ['vehicule', 'Véhicule', 'car', 'Carte grise, assurance auto'],
  ['sante', 'Santé', 'health', 'Carte Vitale, mutuelle, ordonnances'],
  ['impots', 'Impôts', 'tax', 'Avis d’imposition, déclarations'],
  ['logement', 'Logement', 'home', 'Bail, quittances, assurance habitation'],
  ['travail', 'Travail', 'work', 'Contrat, fiches de paie, attestations'],
  ['banque', 'Banque', 'bank', 'RIB, relevés'],
  ['famille', 'Famille', 'family', 'Livret de famille, actes'],
  ['autres', 'Autres', 'folder', 'Tout le reste']
];
export const catOf = k => CATS.find(c => c[0] === k);
const MAX_RECENT = 25;

let dbp;
const db = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('pandore', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('files', mode), s = t.objectStore('files'), out = fn(s); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); };

export const all = () => tx('readonly', s => s.getAll()).then(l => l.sort((a, b) => b.added - a.added));
export const get = id => tx('readonly', s => s.get(id));
export const del = id => tx('readwrite', s => s.delete(id));
export async function update(id, patch) { const r = await get(id); if (r) { Object.assign(r, patch); await tx('readwrite', s => s.put(r)); } return r; }

export const kindOf = f => {
  const e = ext(f.name), t = f.type || '';
  if (t === 'application/pdf' || e === 'pdf') return 'pdf';
  if (t.startsWith('image/') || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif'].includes(e)) return 'image';
  if (t.includes('zip') || e === 'zip') return 'zip';
  if (t.startsWith('text/') || ['txt', 'md', 'csv', 'json', 'html', 'htm', 'xml', 'log'].includes(e)) return 'text';
  return 'other';
};

/** Quick look at a file: kind, thumbnail, pages, form fields. */
export async function inspect(f) {
  const info = { kind: kindOf(f) };
  try {
    if (info.kind === 'pdf') {
      const buf = await f.arrayBuffer();
      const js = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
      info.pages = js.numPages;
      const p = await js.getPage(1);
      info.fields = (await p.getAnnotations()).filter(a => a.subtype === 'Widget').length;
      for (let i = 2; i <= Math.min(js.numPages, 6) && !info.fields; i++) info.fields = (await (await js.getPage(i)).getAnnotations()).filter(a => a.subtype === 'Widget').length;
      const v = p.getViewport({ scale: 1 }), k = 240 / v.width, c = document.createElement('canvas');
      const vp = p.getViewport({ scale: k }); c.width = vp.width; c.height = vp.height;
      await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      info.thumb = c.toDataURL('image/jpeg', .7); js.destroy();
    } else if (info.kind === 'image') {
      const b = await createImageBitmap(f), k = 240 / Math.max(b.width, b.height), c = document.createElement('canvas');
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); info.thumb = c.toDataURL('image/jpeg', .7);
      info.w = b.width; info.h = b.height; b.close?.();
    }
  } catch (e) { /* thumbnail is optional */ }
  return info;
}

/** Keep a file. cat '' = recent files (pruned), otherwise a wallet category. */
export async function keep(f, cat = '', info) {
  info ||= await inspect(f);
  const rec = { id: crypto.randomUUID?.() || String(Date.now() + Math.random()), name: f.name, type: f.type, size: f.size, blob: f, cat, added: Date.now(), ...info };
  try {
    await tx('readwrite', s => s.put(rec));
    if (!cat) { const rec2 = (await all()).filter(r => !r.cat); for (const r of rec2.slice(MAX_RECENT)) await del(r.id); }
    else navigator.storage?.persist?.();
  } catch (e) { return null; }
  return rec;
}
export const fileOf = r => new File([r.blob], r.name, { type: r.type || r.blob.type });
