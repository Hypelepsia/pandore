// Home (import first), the file screen (actions in a pyramid) and the wallet.
import { $, esc, fmtSize, icon, say, saveMany, onSave, dropzone, goto, go, route, back } from './core.js';
import { CATS, catOf, all, get, del, update, keep, inspect, fileOf } from './vault.js';
import { detectExpiry, expLabel, expLevel, daysLeft } from './expiry.js';
import { lockOn, isOpen, lockNow, lockAvailable, enableLock, unlock, disableLock } from './lock.js';
import { openPdfs } from './editor.js';
import { addFiles } from './make.js';
import { pick } from './compress.js';
import { unzip } from './zip.js';
import { addShots } from './scan.js';

const CAPS = [
  ['scan', 'Scanner', 'Une photo de feuille devient un PDF net. Les bords sont trouvés tout seuls.', 'scanner'],
  ['form', 'Remplir', 'Les champs d’un formulaire (Cerfa…) deviennent des cases à toucher.', 'remplir'],
  ['sign', 'Signer', 'Ta signature, ton paraphe, « Lu et approuvé » et la date, posés en un geste.', 'signer'],
  ['edit', 'Modifier', 'Changer un texte, surligner, masquer, dessiner, réorganiser les pages.', 'editer'],
  ['compress', 'Compresser', 'Passer sous la taille maximale d’un site (par exemple 2 Mo).', 'compresser'],
  ['newdoc', 'Créer un PDF', 'Assembler photos, textes et PDF en un seul fichier.', 'creer'],
  ['zip', 'Dézipper', 'Ouvrir un .zip et récupérer ses fichiers.', 'dezipper'],
  ['wallet', 'Portefeuille', 'Tes papiers importants rangés au même endroit, à partager en deux touches.', 'portefeuille']
];
const KIND = { pdf: 'PDF', image: 'Photo', zip: 'Archive zip', text: 'Texte', other: 'Fichier' };
const ago = t => { const d = (Date.now() - t) / 864e5; return d < 1 ? 'aujourd’hui' : d < 2 ? 'hier' : d < 7 ? 'il y a ' + Math.floor(d) + ' jours' : new Date(t).toLocaleDateString('fr-FR'); };

let lot = null;          // { files, infos, recs }
let wcat = '';           // wallet filter
let quiet = false;       // do not keep a copy of what is only shared

/* ---------- bottom sheet ---------- */
const bs = () => $('bs');
function sheet(html, bind) {
  $('bsc').innerHTML = html; bind?.($('bsc'));
  if (!bs().open) bs().showModal();
}
const closeSheet = () => bs().open && bs().close();

/* ---------- import ---------- */
async function importFiles(fs) {
  if (!fs.length) return;
  say($('hmsg'), 'Analyse…', 'busy');
  const infos = await Promise.all(fs.map(inspect));
  const recs = await Promise.all(fs.map((f, i) => keep(f, '', infos[i])));
  say($('hmsg'), '');
  lot = { files: fs, infos, recs };
  await goto('fichier');
}
function openRec(r) { if (r.cat && !isOpen()) { wcat = r.cat; return go('portefeuille'); } lot = { files: [fileOf(r)], infos: [r], recs: [r] }; goto('fichier'); }

/* ---------- file screen ---------- */
const run = (to, fn) => async () => { closeSheet(); await goto(to); fn(); };
function actionsFor(l) {
  const fs = l.files, n = fs.length, ks = l.infos.map(i => i.kind), only = k => ks.every(x => x === k), f = fs[0], i = l.infos[0], r = l.recs[0];
  const A = {
    fill: ['form', 'Remplir le formulaire', (i.fields || 0) + ' champ' + (i.fields > 1 ? 's' : '') + ' détecté' + (i.fields > 1 ? 's' : ''), run('remplir', () => openPdfs(fs, { tool: 'pan' }))],
    sign: ['sign', 'Signer', 'Signature, paraphe, « Lu et approuvé »', run('signer', () => openPdfs(fs, { tool: 'sign' }))],
    edit: ['edit', n > 1 ? 'Ouvrir ensemble' : 'Modifier', 'Texte, surlignage, pages', run('editer', () => openPdfs(fs))],
    compress: ['compress', 'Compresser', 'Actuellement ' + fmtSize(f.size), run('compresser', () => pick(f))],
    topdf: ['newdoc', n > 1 ? 'Assembler en un PDF' : 'Convertir en PDF', n > 1 ? n + ' fichiers, dans l’ordre' : 'Page A4 prête à envoyer', run('creer', () => addFiles(fs))],
    scan: ['scan', n > 1 ? 'Scanner les ' + n + ' photos' : 'Recadrer comme un scan', 'Bords détectés, rendu net', run('scanner', () => addShots(fs))],
    unzip: ['zip', 'Extraire', 'Voir et récupérer les fichiers', run('dezipper', () => unzip(f))],
    share: ['share', 'Partager', 'Mail, Messages, Fichiers…', shareLot],
    wallet: ['wallet', r?.cat ? 'Changer de catégorie' : 'Ranger dans le portefeuille', r?.cat ? catOf(r.cat)?.[1] : 'Identité, véhicule, impôts…', chooseCat],
    remove: ['trash', 'Retirer de Pandore', 'Le fichier d’origine n’est pas touché', removeLot]
  };
  let P, M;
  if (n > 1) {
    if (only('image')) P = [A.topdf, A.scan]; else if (only('pdf')) P = [A.topdf, A.edit]; else P = [A.topdf];
    M = [A.wallet, A.share];
  } else if (i.kind === 'pdf') { P = i.fields ? [A.fill, A.sign, A.edit] : [A.sign, A.edit, A.compress]; M = [i.fields && A.compress, A.wallet, A.share, A.remove]; }
  else if (i.kind === 'image') { P = [A.scan, A.topdf, A.compress]; M = [A.wallet, A.share, A.remove]; }
  else if (i.kind === 'zip') { P = [A.unzip]; M = [A.wallet, A.share, A.remove]; }
  else if (i.kind === 'text') { P = [A.topdf]; M = [A.wallet, A.share, A.remove]; }
  else { P = [A.wallet, A.share]; M = [A.remove]; }
  if (r?.cat) { P = [A.share, ...P.filter(a => a !== A.share)].slice(0, 3); M = [...M.filter(a => a && a !== A.share)]; }
  return [P, M.filter(Boolean).filter(a => !P.includes(a))];
}
function renderFile() {
  if (!lot) return go('');
  const n = lot.files.length, i = lot.infos[0], r = lot.recs[0];
  $('fthumbs').innerHTML = lot.infos.slice(0, 4).map((x, k) => `<span class="thumb" style="--k:${k}">${x.thumb ? `<img src="${x.thumb}" alt="">` : icon(x.kind === 'zip' ? 'zip' : 'doc')}</span>`).join('');
  $('fname').textContent = n > 1 ? n + ' fichiers' : lot.files[0].name;
  const meta = n > 1 ? [...new Set(lot.infos.map(x => KIND[x.kind]))].join(', ') + ' · ' + fmtSize(lot.files.reduce((s, f) => s + f.size, 0))
    : [KIND[i.kind], i.pages && i.pages + ' page' + (i.pages > 1 ? 's' : ''), fmtSize(lot.files[0].size)].filter(Boolean).join(' · ');
  $('fmeta').innerHTML = esc(meta) + (i.fields && n === 1 ? ' <span class="tag">Formulaire</span>' : '') + (r?.cat ? ` <span class="tag gold">${esc(catOf(r.cat)[1])}</span>` : '');
  const [P, M] = actionsFor(lot);
  $('fprim').innerHTML = P.map(([ic, t, s], k) => `<button class="act${k ? '' : ' pri'}" data-k="p${k}" style="--k:${k}"><span class="acti">${icon(ic)}</span><span><b>${esc(t)}</b><small>${esc(s || '')}</small></span>${icon('chev', 'i chev')}</button>`).join('');
  $('fmore').innerHTML = M.map(([ic, t], k) => `<button class="mini" data-k="m${k}" style="--k:${k + P.length}">${icon(ic)}<span>${esc(t)}</span></button>`).join('');
  $('fmoreh').hidden = !M.length;
  $('fprim').onclick = e => { const b = e.target.closest('[data-k]'); b && P[+b.dataset.k.slice(1)][3](); };
  $('fmore').onclick = e => { const b = e.target.closest('[data-k]'); b && M[+b.dataset.k.slice(1)][3](); };
  renderExp(); say($('fmsg'), '');
}
async function shareLot() { quiet = true; try { await saveMany(lot.files.map(f => [f.name, f]), $('fmsg')); } finally { quiet = false; } }
async function removeLot() {
  for (const r of lot.recs) r && await del(r.id);
  lot = null; say($('hmsg'), 'Retiré.', 'ok'); back();
}
function chooseCat() {
  sheet(`<h2 class="bsh">Ranger dans…</h2><div class="catgrid">${CATS.map(([k, n, ic]) => `<button class="catb" data-c="${k}">${icon(ic)}<span>${n}</span></button>`).join('')}</div>`, el => {
    el.querySelector('.catgrid').onclick = async e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      const c = b.dataset.c;
      for (let k = 0; k < lot.files.length; k++) lot.recs[k] = lot.recs[k] ? await update(lot.recs[k].id, { cat: c }) : await keep(lot.files[k], c, lot.infos[k]);
      closeSheet(); lot.recs.forEach(r => r && !r.expScanned && scanExp(r)); renderFile(); say($('fmsg'), 'Rangé dans ' + catOf(c)[1] + '.', 'ok');
    };
  });
}

/* ---------- expiry date: read on the document, editable ---------- */
const pending = new Set(); let pumping = false;
function scanExp(r) { if (pending.has(r.id)) return; pending.add(r.id); pump(); }
async function pump() {
  if (pumping) return; pumping = true;
  for (const id of pending) {
    const r = await get(id).catch(() => null);
    if (r?.cat) { try { const d = await detectExpiry(r); await update(id, { exp: d || '', expAuto: !!d, expScanned: true, expErr: false }); } catch (e) { await update(id, { expErr: true }); } }
    pending.delete(id); refresh();
  }
  pumping = false;
}
function refresh() {
  const h = location.hash.slice(1);
  if (h === 'portefeuille') renderWallet();
  else if (h === 'fichier' && lot?.recs[0]?.cat) get(lot.recs[0].id).then(r => { if (r) { lot.recs[0] = r; renderExp(); } });
  else if (!h) renderHome();
}
function renderExp() {
  const el = $('fexp'), r = lot?.recs[0];
  if (!r?.cat || lot.files.length > 1) { el.hidden = true; return; }
  if (!r.exp && !r.expScanned && !r.expErr) scanExp(r);
  el.hidden = false;
  el.innerHTML = r.exp ? `<span class="dot ${expLevel(r.exp)}"></span><span class="et"><b>${esc(expLabel(r.exp))}</b>${r.expAuto ? '<small>Lue sur le document : vérifie-la.</small>' : ''}</span><button class="btn sm" data-x="edit">Modifier</button>`
    : pending.has(r.id) ? `<span class="spin" aria-hidden="true"></span><span class="et"><b>Recherche de la date d’expiration…</b><small>Lecture du document, sur le téléphone.</small></span>`
    : r.expErr ? `<span class="dot"></span><span class="et"><b>Lecture impossible</b><small>Il faut Internet la première fois.</small></span><button class="btn sm" data-x="retry">Réessayer</button><button class="btn sm" data-x="edit">Saisir</button>`
    : `<span class="dot"></span><span class="et"><b>Pas de date d’expiration trouvée</b></span><button class="btn sm" data-x="edit">Ajouter</button>`;
  el.onclick = e => { const x = e.target.closest('[data-x]')?.dataset.x; if (x === 'edit') editExp(r); if (x === 'retry') { r.expErr = false; scanExp(r); renderExp(); } };
}
function editExp(r) {
  sheet(`<h2 class="bsh">Date d’expiration</h2><label class="field">${esc(r.name)}<input type="date" id="expd" value="${r.exp || ''}"></label><div class="actions"><button class="btn" id="expnone">Pas de date</button><button class="btn pri" id="expok">Enregistrer</button></div>`, el => {
    const done = async v => { lot.recs[0] = await update(r.id, { exp: v, expAuto: false, expScanned: true, expErr: false }); closeSheet(); renderExp(); };
    el.querySelector('#expok').onclick = () => done(el.querySelector('#expd').value);
    el.querySelector('#expnone').onclick = () => done('');
  });
}

/* ---------- home ---------- */
const row = r => `<li><button class="frow" data-id="${r.id}"><span class="thumb sm">${r.thumb ? `<img src="${r.thumb}" alt="">` : icon(r.kind === 'zip' ? 'zip' : 'doc')}</span><span class="fr"><b>${esc(r.name)}</b><small>${r.exp ? `<span class="dot ${expLevel(r.exp)}"></span>${esc(expLabel(r.exp))}` : esc((r.cat ? catOf(r.cat)[1] + ' · ' : '') + ago(r.added) + ' · ' + fmtSize(r.size))}</small></span></button>${r.cat ? `<button class="iconbtn" data-share="${r.id}" aria-label="Partager ${esc(r.name)}">${icon('share')}</button>` : ''}</li>`;
let cache = [];
async function bindList(ul) {
  ul.onclick = async e => {
    const s = e.target.closest('[data-share]'), b = e.target.closest('[data-id]');
    if (s) { const r = cache.find(x => x.id === s.dataset.share); quiet = true; try { await saveMany([[r.name, r.blob]], $(ul.id === 'wlist' ? 'wmsg' : 'hmsg')); } finally { quiet = false; } }
    else if (b) openRec(cache.find(x => x.id === b.dataset.id));
  };
}
async function renderHome() {
  cache = await all().catch(() => []);
  const rec = cache.filter(r => !r.cat).slice(0, 5), cnt = k => cache.filter(r => r.cat === k).length;
  $('hrec').hidden = !rec.length; $('hrecl').innerHTML = rec.map(row).join('');
  const soon = cache.filter(r => r.cat && r.exp && daysLeft(r.exp) <= 60).sort((a, b) => a.exp < b.exp ? -1 : 1);
  $('halert').innerHTML = !soon.length ? '' : isOpen()
    ? soon.slice(0, 3).map(r => `<button class="alert ${expLevel(r.exp)}" data-id="${r.id}">${icon('clock')}<span><b>${esc(r.name)}</b><small>${esc(expLabel(r.exp))}</small></span></button>`).join('')
    : `<a class="alert warn" href="#portefeuille">${icon('clock')}<span><b>${soon.length} document${soon.length > 1 ? 's' : ''} à renouveler</b><small>Déverrouille le portefeuille pour voir</small></span></a>`;
  const total = cache.filter(r => r.cat).length;
  $('hwsum').textContent = total ? total + ' document' + (total > 1 ? 's' : '') : 'Vide pour l’instant';
  $('hcats').innerHTML = CATS.map(([k, n, ic], j) => `<button class="cat${cnt(k) ? ' has' : ''}" data-c="${k}" style="--k:${j}">${icon(ic)}<span>${n}</span><em>${cnt(k) || ''}</em></button>`).join('');
}
function renderWallet() {
  const locked = !isOpen();
  $('wlock').hidden = !locked; $('wbody').hidden = locked;
  if (locked) return;
  lockAvailable().then(ok => { $('wlockrow').hidden = !ok; $('wlockset').textContent = lockOn() ? 'Retirer le verrou Face ID' : 'Protéger avec Face ID'; $('wlocknow').hidden = !lockOn(); });
  all().then(l => {
    cache = l; const docs = l.filter(r => r.cat), cnt = k => docs.filter(r => r.cat === k).length;
    $('wcats').innerHTML = [['', 'Tout', 'wallet'], ...CATS].map(([k, n]) => `<button class="chip" aria-pressed="${k === wcat}" data-c="${k}">${n}${(k ? cnt(k) : docs.length) ? ` <em>${k ? cnt(k) : docs.length}</em>` : ''}</button>`).join('');
    const sel = docs.filter(r => !wcat || r.cat === wcat);
    $('wlist').innerHTML = sel.map(row).join('');
    $('wempty').hidden = !!sel.length;
    $('wempty').innerHTML = wcat ? `<b>${esc(catOf(wcat)[1])}</b> est vide.<br><small>${esc(catOf(wcat)[3])}</small>` : '<b>Ton portefeuille est vide.</b><br><small>Ajoute ta carte d’identité, ta carte Vitale, ta carte grise… Tout reste sur ce téléphone.</small>';
    $('waddl').textContent = wcat ? 'Ajouter dans ' + catOf(wcat)[1] : 'Ajouter un document';
  });
}
async function walletAdd(fs) {
  if (!wcat) { lot = { files: fs, infos: await Promise.all(fs.map(inspect)), recs: fs.map(() => null) }; return chooseCatThen(); }
  say($('wmsg'), 'Rangement…', 'busy');
  for (const f of fs) { const r = await keep(f, wcat); r && scanExp(r); }
  say($('wmsg'), fs.length > 1 ? fs.length + ' documents ajoutés.' : 'Ajouté.', 'ok'); renderWallet();
}
function chooseCatThen() {
  sheet(`<h2 class="bsh">Quelle catégorie ?</h2><div class="catgrid">${CATS.map(([k, n, ic]) => `<button class="catb" data-c="${k}">${icon(ic)}<span>${n}</span></button>`).join('')}</div>`, el => {
    el.querySelector('.catgrid').onclick = async e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      for (let k = 0; k < lot.files.length; k++) { const r = await keep(lot.files[k], b.dataset.c, lot.infos[k]); r && scanExp(r); }
      closeSheet(); wcat = b.dataset.c; renderWallet(); say($('wmsg'), 'Ajouté dans ' + catOf(wcat)[1] + '.', 'ok');
    };
  });
}

export function initHome() {
  route('fichier', { view: 'v-file', title: 'Que faire ?', enter: renderFile });
  route('portefeuille', { view: 'v-wallet', title: 'Mon portefeuille', enter: renderWallet });
  onSave(fs => { if (!quiet) fs.forEach(f => keep(f)); });
  dropzone($('hdrop'), $('hin'), importFiles);
  $('hcam').addEventListener('change', async e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) { await goto('scanner'); addShots(fs); } });
  $('hcaps').innerHTML = CAPS.map(([ic, t], k) => `<button class="cap" data-i="${k}" style="--k:${k}">${icon(ic)}<span>${t}</span></button>`).join('');
  $('hcaps').onclick = e => {
    const b = e.target.closest('[data-i]'); if (!b) return; const [ic, t, d, to] = CAPS[+b.dataset.i];
    sheet(`<div class="capsheet"><span class="acti big">${icon(ic)}</span><h2 class="bsh">${t}</h2><p>${d}</p><button class="btn pri big" id="capgo">Y aller</button></div>`, el => { el.querySelector('#capgo').onclick = () => { closeSheet(); go(to); }; });
  };
  $('hcats').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { wcat = b.dataset.c; go('portefeuille'); } };
  $('hwall').onclick = () => { wcat = ''; };
  $('wcats').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { wcat = b.dataset.c; renderWallet(); } };
  const win = $('win'); win.addEventListener('change', () => { const fs = [...win.files]; win.value = ''; fs.length && walletAdd(fs); });
  bindList($('hrecl')); bindList($('wlist'));
  $('halert').onclick = e => { const b = e.target.closest('[data-id]'); if (b) get(b.dataset.id).then(r => r && openRec(r)); };
  $('wunlock').onclick = () => unlock().then(() => { say($('wlmsg'), ''); renderWallet(); }).catch(() => say($('wlmsg'), 'Pas déverrouillé. Réessaie.', 'err'));
  $('wlocknow').onclick = () => { lockNow(); renderWallet(); };
  $('wlockset').onclick = async () => {
    try {
      if (lockOn()) { disableLock(); say($('wmsg'), 'Verrou retiré.', 'ok'); }
      else { await enableLock(); say($('wmsg'), 'Portefeuille protégé par Face ID.', 'ok'); }
    } catch (e) { say($('wmsg'), 'Face ID n’a pas été activé.', 'err'); }
    renderWallet();
  };
  addEventListener('pandore:locked', () => { const h = location.hash.slice(1); if (h === 'portefeuille') renderWallet(); else if (h === 'fichier' && lot?.recs[0]?.cat) { lot = null; go('portefeuille'); } else if (!h) renderHome(); });
  bs().addEventListener('click', e => { if (e.target === bs()) closeSheet(); });
  $('bsx').onclick = closeSheet;
  addEventListener('hashchange', () => { closeSheet(); if (!location.hash.slice(1)) renderHome(); });
  renderHome();
}
