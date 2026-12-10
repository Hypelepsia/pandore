// Entry point: wires every tool and the router.
import { $, route, startRouter, back } from './core.js';
import { initZip } from './zip.js';
import { initMake } from './make.js';
import { initEditor, docState } from './editor.js';
import { initSigs } from './sigs.js';
import { initCompress } from './compress.js';
import { initScan } from './scan.js';
import { initHome } from './home.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const openCopy = {
  editer: ['Éditer un PDF', 'Modifier le texte, surligner, masquer, dessiner, organiser les pages.'],
  remplir: ['Remplir un formulaire', 'Ouvre le PDF : les champs du formulaire apparaissent en bleu, touche-les pour les remplir.'],
  signer: ['Signer un document', 'Ouvre le PDF, choisis ta signature et touche l’endroit où la poser. Tampons « Lu et approuvé » et paraphe sur toutes les pages inclus.']
};
const enterOpen = k => () => { $('etitle').textContent = openCopy[k][0]; $('edesc').textContent = openCopy[k][1]; docState(); };

route('', { view: 'v-home', title: 'Pandore' });
route('scanner', { view: 'v-scan', title: 'Scanner' });
route('remplir', { view: 'v-open', title: 'Remplir', enter: enterOpen('remplir') });
route('signer', { view: 'v-open', title: 'Signer', enter: enterOpen('signer') });
route('editer', { view: 'v-open', title: 'Éditer', enter: enterOpen('editer') });
route('creer', { view: 'v-make', title: 'Créer un PDF' });
route('compresser', { view: 'v-compress', title: 'Compresser' });
route('dezipper', { view: 'v-zip', title: 'Dézipper' });
route('signatures', { view: 'v-sigs', title: 'Signatures et infos' });

$('back').addEventListener('click', back);
initZip(); initMake(); initEditor(); initSigs(); initCompress(); initScan(); initHome();
startRouter();

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
