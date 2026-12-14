# Solfège — d'un morceau audio aux partitions par instrument

Application web (React + TypeScript, installable comme une app sur iPhone et Android) :
on lui donne un morceau (MP3, WAV, M4A, OGG, FLAC…), elle reconnaît les instruments et écrit
la partition de chacun. **Tout le calcul se fait dans le navigateur** : aucun serveur, le morceau
ne quitte pas l'appareil (sauf pour être rangé dans *votre* Google Drive).

## Ce que fait l'application

- **Onglet « Nouveau »** : import du fichier → analyse → partitions affichées, avec le tempo,
  la mesure, la tonalité et les instruments trouvés. Des réglages permettent de corriger
  sans relancer l'analyse : instrument (piano / guitare), tablature, mesure (2, 3 ou 4 temps), place du
  premier temps. Le bouton « Écouter la partition » rejoue les notes écrites, pour comparer à l'oreille.
- **Piano** : deux portées (main droite / main gauche). **Guitare** : portée + **tablature**.
  **Basse**, **voix**, **batterie** : une portée chacune.
- **Onglet « Historique »** : tous les morceaux, leur statut (en attente, analyse en cours, terminé, erreur)
  et les fichiers produits. Pour chaque instrument : voir la partition (MusicXML) ou les pages du PDF,
  écouter le MIDI et le morceau d'origine directement dans l'application, ou télécharger les fichiers.
  En mode démo, les 18 morceaux de test y figurent comme exemples.
- **Fichiers produits**, par instrument et pour le conducteur : **PDF**, **MusicXML** (modifiable dans
  MuseScore, Finale, Sibelius…) et **MIDI**.
- **Connexion Google** : l'historique est un Google Sheet (« Solfège – Historique ») et les fichiers
  sont rangés dans un dossier Google Drive « Solfège » (un sous-dossier par morceau). L'application
  n'a accès qu'aux fichiers qu'elle a créés. Voir [`docs/connexion-google.md`](docs/connexion-google.md).
- **Mode démo** (sans compte Google) : tout reste dans le navigateur. Il n’existe que sur le lien Claude de démonstration et sur l’ordinateur de développement ; le site livré (Netlify, `VITE_DEMO=non`) ne le propose pas.

## Comment ça marche

| Étape | Outil |
|---|---|
| Lecture du fichier audio | Web Audio API du navigateur |
| Y a-t-il plusieurs instruments ? | sondage rapide d'un extrait avec Demucs |
| Séparation batterie / basse / voix / reste | **Demucs** (Hybrid Transformer, ONNX Runtime Web, WebGPU si disponible) |
| Audio → notes | **Basic Pitch** (Spotify, ONNX) + filtres maison (harmoniques, notes redéclenchées) |
| Batterie | détection des frappes (grosse caisse, caisse claire, charleston) |
| Tempo, temps, mesure, premier temps, binaire / ternaire | code maison (`src/solfege/core/rhythm.ts`) |
| Tonalité et altérations | Krumhansl-Schmuckler (`src/solfege/core/key.ts`) |
| Mise en mesures, mains du piano, liaisons, silences | `src/solfege/core/score.ts` |
| Partition | MusicXML (`src/solfege/core/musicxml.ts`) affiché par OpenSheetMusicDisplay, PDF par jsPDF |

## Lancer en local

```bash
npm install
npm run dev        # http://localhost:5173  (ajoutez ?demo pour le mode démo)
npm run build      # version à publier, dans dist/
```

`npm run dev` et `npm run build` copient d'abord dans `public/` les fichiers lourds fournis par npm
(moteur ONNX Runtime et modèle Demucs, 170 Mo) : ils ne sont pas dans git.

Pour la connexion Google : créez `.env.local` avec `VITE_GOOGLE_CLIENT_ID=…`
(voir [`docs/connexion-google.md`](docs/connexion-google.md)).

## Mesure de la qualité

`tests/corpus/` contient 10 morceaux de difficulté croissante (du piano seul au groupe complet),
fabriqués à partir d'œuvres du domaine public, avec la « bonne » partition de chacun.

```bash
npm run test:corpus -- --mode solo 01_piano_melodie 02_piano_deux_mains   # un instrument
npm run test:corpus -- --mode auto                                        # tout le corpus (long)
npm run test:stockage                                                     # Google Sheet / Drive simulés
node tests/e2e.cjs 02_piano_deux_mains solo                               # essai complet dans Chromium
```

Résultats actuels : voir [`docs/qualite.md`](docs/qualite.md).

## Limites connues

- Le modèle de séparation distingue **batterie, basse, voix et « le reste »** : un piano et une guitare
  qui jouent ensemble sortent dans une même partie.
- Piano ou guitare ? Le choix automatique se fait sur le registre et l'étendue ; il se corrige d'un clic.
- Les cordes frottées, les vents et les musiques très denses sont nettement moins bien transcrits.
- Les triolets isolés dans une mesure binaire ne sont pas écrits (les mesures ternaires 6/8, 9/8, 12/8 le sont).
- Sans WebGPU, la séparation d'un morceau complet est lente (plusieurs fois la durée du morceau).
- **Licence du modèle Demucs** : le code est sous licence MIT, mais le paquet npm qui fournit les poids
  indique qu'ils sont dérivés de ceux de Meta, « pour un usage personnel et de recherche ». À vérifier
  avant un usage commercial.
