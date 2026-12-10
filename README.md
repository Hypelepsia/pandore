# Pandore

PDF editor, archives extractor. Une app web qui tourne entièrement sur l'appareil : aucun fichier n'est envoyé en ligne.

## Fonctions

- **Dézipper** : ouvrir un `.zip`, voir son contenu par dossier, enregistrer un fichier ou tout d'un coup.
- **Créer un PDF** : assembler images (dont HEIC), textes (`.txt`, `.md`, `.csv`, `.html`) et PDF en un seul document. Format A4, Lettre US ou taille de l'image.
- **Éditer un PDF** : plein écran avec zoom (pincement), modification ou suppression du texte existant, ajout de texte, surligneur, masquage, dessin et signature, gomme, annuler et rétablir. Organisation des pages : réordonner, pivoter, supprimer, extraire.

## Installer sur iPhone

1. Ouvrir https://hypelepsia.github.io/pandore/ dans Safari.
2. Partager → « Sur l'écran d'accueil ».

L'app s'ouvre alors en plein écran et marche hors ligne. Pour garder un fichier : « Enregistrer » → « Enregistrer dans Fichiers » → choisir le dossier.

## Limites

- Modifier un texte existant le recouvre d'un cache puis réécrit par-dessus : l'original reste dans le fichier (ne pas s'en servir pour caviarder une information confidentielle).
- Le texte ajouté utilise Helvetica, Times ou Courier ; les emoji ne sont pas pris en charge.
- Pas encore de zip protégés par mot de passe, ni de rar/7z.

## Technique

Une seule page `index.html`, sans build. Bibliothèques : [pdf-lib](https://pdf-lib.js.org), [pdf.js](https://mozilla.github.io/pdf.js/), [JSZip](https://stuk.github.io/jszip/). `sw.js` met l'app en cache pour l'usage hors ligne ; changer `CACHE` dans `sw.js` à chaque version.

Tester en local : `python3 -m http.server` puis ouvrir http://localhost:8000.
