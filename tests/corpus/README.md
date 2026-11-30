# Corpus de test — transcription automatique

Dix extraits audio classés par difficulté, chacun avec sa vérité terrain. Tout est généré par
`build_corpus.py` (MIDI → FluidSynth + soundfont FluidR3_GM → OGG Vorbis 44,1 kHz stéréo, pic ≈ −1 dBFS).

| # | Fichier | Œuvre | Instruments | bpm (noire) | Mesure | Tonalité | Durée |
|---|---------|-------|-------------|-------------|--------|----------|-------|
| 1 | `01_piano_melodie` | Ode à la joie (Beethoven) | piano, monodie | 100 | 4/4 | do majeur | 39,8 s |
| 2 | `02_piano_deux_mains` | Mozart, Sonate K. 545, I, mes. 1-12 | piano deux mains | 100 | 4/4 | do majeur | 29,7 s |
| 3 | `03_guitare_melodie` | Greensleeves (trad.) | guitare classique, monodie | 140 | 3/4 | la mineur | 43,1 s |
| 4 | `04_guitare_arpeges` | Arpèges sur la grille de « House of the Rising Sun » (trad.) | guitare classique | 120 (noire pointée = 80) | 6/8 | la mineur | 27,0 s |
| 5 | `05_piano_bach` | Bach, choral BWV 244/44 « O Haupt voll Blut und Wunden », 4 voix | piano | 72 | 4/4 | ré majeur | 41,4 s |
| 6 | `06_piano_ragtime` | Joplin, Maple Leaf Rag (début) | piano | 95 | 2/4 | la♭ majeur | 35,9 s |
| 7 | `07_duo_guitare_piano` | Auld Lang Syne (trad.) | guitare (mélodie) + piano | 96 | 4/4 | sol majeur | 41,5 s |
| 8 | `08_trio_basse_batterie_piano` | When the Saints Go Marching In (trad.) | piano + basse électrique + batterie | 116 | 4/4 | do majeur | 35,5 s |
| 9 | `09_groupe_complet` | Amazing Grace (trad.) | voix (GM 53), guitare folk, piano, basse, batterie | 84 | 3/4 | sol majeur | 40,1 s |
| 10 | `10_orchestre` | Mozart, Quatuor K. 458 « La Chasse », I, mes. 1-36 | 2 violons, alto, violoncelle | 180 (noire pointée = 120) | 6/8 | si♭ majeur | 37,7 s |

## Fichiers

Pour chaque pièce : `<nom>.mid` (MIDI exact rendu, après humanisation), `<nom>.ogg` (audio) et
`<nom>.json` (vérité terrain). `index.json` liste les noms dans l'ordre.

Champs du JSON :

- `bpm` : tempo **à la noire**, constant (`pulsation` précise le battement réel en 6/8).
- `anacrouse_temps` : longueur de la levée en noires ; l'audio commence à t = 0 sur la levée.
- `debut_temps` / `duree_temps` : position et durée idéales sur la partition, en noires, depuis le
  début de l'audio (la mesure 1 commence donc à `anacrouse_temps`).
- `debut_s` / `fin_s` : instants réellement joués (après humanisation), en secondes dans l'audio.
- `portee` (piano seulement, facultatif) : 1 = main droite, 2 = main gauche.
- `famille` : piano | guitare | basse | batterie | voix | cordes | autre.
- Batterie (canal 10) : 36 = grosse caisse, 38 = caisse claire, 42 = charleston fermée.

Humanisation : aucune pour 01 ; vélocités seules pour 02 ; à partir de 03, décalage aléatoire des
attaques (±8 à ±12 ms, borné à ±15 ms) et variation des vélocités. Graines fixes : résultat reproductible.

## Sources (domaine public)

- 02, 05, 06, 10 : partitions du corpus intégré à music21 (`mozart/k545`, `bach/bwv244.44`,
  `joplin/maple_leaf_rag`, `mozart/k458`). Trilles, petites notes et points d'orgue ne sont pas réalisés.
- 01, 03, 04, 07, 08, 09 : mélodies traditionnelles ou du domaine public, codées à la main dans le script,
  avec des accompagnements originaux simples.

## Reconstruire

```sh
apt-get install -y fluidsynth fluid-soundfont-gm ffmpeg
python -m venv venv && venv/bin/pip install music21 pretty_midi mido numpy soundfile
venv/bin/python build_corpus.py          # tout reconstruire puis vérifier
venv/bin/python build_corpus.py 06       # une seule pièce
venv/bin/python build_corpus.py --check  # vérifier seulement (durée, pic, 1re attaque, tessitures)
```
