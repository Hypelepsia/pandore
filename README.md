# Pandore

PDF editor, archives extractor. Une app web qui tourne entièrement sur l'appareil : aucun fichier n'est envoyé en ligne.

## Fonctions

- **Scanner** : photo → détection des bords (ajustables) → correction de perspective → rendu « Document » net, « Couleur » ou « Original » → PDF multipage.
- **Remplir un formulaire** : les champs des PDF à formulaire (Cerfa…) deviennent modifiables ; le formulaire est figé à l'enregistrement.
- **Signer** : signature et paraphe enregistrés sur l'appareil (dessinés ou importés d'une photo), paraphe sur toutes les pages, tampons « Lu et approuvé », « Bon pour accord », « Fait à …, le … ».
- **Compresser** : PDF ou photo sous une taille donnée (500 Ko à 10 Mo), sans perte d'abord, puis en réduisant la résolution.
- **Éditer un PDF** : plein écran avec zoom, modification du texte existant, ajout de texte, surligneur, masquage, dessin, gomme, annuler/rétablir, organisation des pages.
- **Créer un PDF** : assembler photos (dont HEIC), textes et PDF.
- **Dézipper** : contenu d'un `.zip`, enregistrement d'un fichier ou de tous.

## Design

Thème sombre uniquement, pages PDF atténuées sans inversion. 60 / 30 / 10 : nuit `#0f141b` (60 %), bleu nuit `#1b2638` (30 %), or `#f2b705` (10 %). Police Atkinson Hyperlegible Next, conçue pour la lisibilité. Propositions de logo : `brand/logos.html`.

## Installer sur iPhone

1. Ouvrir https://hypelepsia.github.io/pandore/ dans Safari.
2. Partager → « Sur l'écran d'accueil ».

L'app s'ouvre alors en plein écran et marche hors ligne. Pour garder un fichier : « Enregistrer » → « Enregistrer dans Fichiers » → choisir le dossier.

## Limites

- Modifier un texte existant le recouvre d'un cache puis réécrit par-dessus : l'original reste dans le fichier (ne pas s'en servir pour caviarder une information confidentielle).
- Le texte ajouté utilise Helvetica, Times ou Courier ; les emoji ne sont pas pris en charge.
- Pas encore de zip protégés par mot de passe, ni de rar/7z.

## Technique

`index.html` + `css/app.css` + modules `js/*.js`, sans build. Bibliothèques : [pdf-lib](https://pdf-lib.js.org), [pdf.js](https://mozilla.github.io/pdf.js/), [JSZip](https://stuk.github.io/jszip/). `sw.js` met l'app en cache pour l'usage hors ligne ; changer `CACHE` dans `sw.js` à chaque version.

Tester en local : `python3 -m http.server` puis ouvrir http://localhost:8000.
