// Unzip: list an archive's files and save one or all of them.
import { $, esc, fmtSize, ext, say, save, saveMany, dropzone, icon } from './core.js';
import { openPdfs } from './editor.js';

let files = [];
const M = () => $('zmsg');

export function initZip() {
  dropzone($('zdrop'), $('zin'), fs => unzip(fs[0]));
  $('zlist').addEventListener('click', async e => {
    const s = e.target.closest('[data-s]'), p = e.target.closest('[data-pe]');
    if (s) { const z = files[+s.dataset.s]; await save(z.name, z.blob, M()); }
    if (p) { const z = files[+p.dataset.pe]; await openPdfs([new File([z.blob], z.name)]); }
  });
  $('zall').addEventListener('click', () => saveMany(files.map(z => [z.name, z.blob]), M()));
}

export async function unzip(f) {
  say(M(), 'Lecture de ' + f.name + '…', 'busy');
  $('zlist').innerHTML = ''; $('zbar').hidden = true;
  files.forEach(z => z.url && URL.revokeObjectURL(z.url));
  try {
    const zip = await JSZip.loadAsync(f);
    files = [];
    zip.forEach((path, e) => { if (!e.dir && !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(path)) files.push({ path, e, name: path.split('/').pop() }); });
    files.sort((a, b) => a.path.localeCompare(b.path, 'fr'));
    for (const z of files) z.blob = await z.e.async('blob');
    let last = null, h = '';
    files.forEach((z, i) => {
      const dir = z.path.includes('/') ? z.path.slice(0, z.path.lastIndexOf('/')) : '';
      if (dir !== last) { if (dir) h += `<li class="dir">${icon('folder', 'i sm')}${esc(dir)}</li>`; last = dir; }
      const img = /^(png|jpe?g|gif|webp)$/.test(ext(z.name));
      z.url = img ? URL.createObjectURL(z.blob) : null;
      h += `<li class="row"><span class="thumb">${img ? `<img alt="" src="${z.url}">` : esc(ext(z.name).slice(0, 4).toUpperCase() || '—')}</span>
        <span class="nm">${esc(z.name)}<small>${fmtSize(z.blob.size)}</small></span>
        ${ext(z.name) === 'pdf' ? `<button class="btn sm" data-pe="${i}">Éditer</button>` : ''}
        <button class="btn sm" data-s="${i}" aria-label="Enregistrer ${esc(z.name)}">${icon('save', 'i sm')}</button></li>`;
    });
    $('zlist').innerHTML = h || '<li class="empty">Cette archive est vide.</li>';
    $('zsum').textContent = files.length + ' fichier' + (files.length > 1 ? 's' : '') + ' · ' + fmtSize(files.reduce((s, z) => s + z.blob.size, 0));
    $('zbar').hidden = !files.length; say(M(), '');
  } catch (e) {
    say(M(), /encrypt/i.test(e?.message) ? 'Cette archive est protégée par mot de passe : ce n’est pas encore pris en charge.' : 'Impossible de lire cette archive. Le fichier est peut-être abîmé, ou ce n’est pas un zip.', 'err');
  }
}
