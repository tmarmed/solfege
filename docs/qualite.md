# Qualité mesurée (1er décembre 2026)

Les 18 morceaux de `tests/corpus/` sont joués par un synthétiseur à partir de partitions du domaine
public : on connaît donc la « bonne » partition et on peut compter les notes justes.
**Ce ne sont pas de vrais enregistrements** : sur un vrai piano ou une vraie guitare (résonance,
pédale, bruit de salle), attendez-vous à des résultats un peu inférieurs.

- **Notes justes** : part des notes écrites au bon endroit de la partition (bonne hauteur, bonne
  place dans la mesure), en tenant compte à la fois des notes oubliées et des notes en trop.
- **Tempo / tonalité / mesure / 1er temps** : comparés à la partition d'origine.

| # | Morceau | Notes justes | Tempo | Tonalité | Mesure | 1er temps |
|---|---|---|---|---|---|---|
| 1 | Ode à la joie — mélodie au piano | **99 %** | ✓ | ✓ | ✓ | ✓ |
| 2 | Mozart, sonate K. 545 — piano deux mains | **97 %** | ✓ | ✓ | ✓ | ✓ |
| 3 | Greensleeves — mélodie à la guitare | **95 %** | ✓ | Sol majeur au lieu de la mineur (un dièse à la clé : le fa♯ de la mélodie) | 6/8 au lieu de 3/4 (équivalent) | ✓ |
| 4 | Arpèges « House of the Rising Sun » — guitare | **93 %** | ✓ | ✓ | 3/4 au lieu de 6/8 (équivalent) | ✓ |
| 5 | Bach, choral à 4 voix — piano | **92 %** | ✓ | ✓ | ✓ | ✓ |
| 6 | Joplin, Maple Leaf Rag — piano | **83 %** | ✓ | ✓ | 4/4 au lieu de 2/4 (équivalent) | ✓ |
| 7 | Auld Lang Syne — duo guitare + piano | **92 %** (une seule partie) | ✓ | ✓ | ✓ | ✓ |
| 8 | When the Saints — piano, basse, batterie | **91 %** | ✓ | ✓ | ✓ | ✓ |
| 9 | Amazing Grace — voix, guitare, piano, basse, batterie | **74 %** | ✓ | ✓ | ✓ | ✓ |
| 10 | Mozart, quatuor à cordes | 35 % | ✓ | ✓ | ✓ | ✗ |
| 11 | Mozart K. 545 joué avec un tempo qui varie | **96 %** | ✓ | ✓ | ✓ | ✓ |
| 12 | Oh! Susanna — guitare folk, accords grattés | **80 %** | ✓ | ✓ | ✓ | ✓ |
| 13 | Chopin, mazurka entière (2 min 40) — piano | **85 %** | ✓ | ✓ | ✓ | ✓ |
| 14 | Maple Leaf Rag, mauvais son (bruit, désaccordé, MP3) | **81 %** | ✓ | ✓ | 4/4 au lieu de 2/4 | ✓ |
| 15 | Drunken Sailor — groupe rock (guitare saturée) | 66 % | ✓ | ✓ | ✓ | ✓ |
| 16 | Mozart K. 545, jeu irrégulier (notes décalées jusqu'à 35 ms) | **95 %** | ✓ | ✓ | ✓ | ✓ |
| 17 | Arpèges de guitare, jeu irrégulier | **88 %** | ✓ | ✓ | ✓ | ✓ |
| 18 | Choral de Bach, jeu irrégulier | **92 %** | ✓ | ✓ | ✓ | ✓ |

Autres mesures :

- **Mains du piano** (bonne portée) : 99 % sur Mozart, 91 % sur Chopin, 79 à 88 % sur le ragtime.
- **Reconnaissance des instruments** : batterie, basse et voix sont trouvées par la séparation
  (morceaux 8, 9, 15). Piano ou guitare : juste sur 10 des 11 morceaux à un instrument principal ;
  faux sur le choral de Bach (pris pour une guitare) — à corriger avec le réglage « Instrument ».
- **Détail des morceaux de groupe** (notes au bon instant, à 50 ms près) : batterie 77 à 95 %,
  basse 88 % (36 % quand elle est très en retrait dans le mixage), piano/guitare 58 à 89 %,
  voix 36 à 47 % — la voix reste le point faible.
- **Vitesse** (machine de test sans carte graphique) : un instrument seul, quelques secondes ;
  avec séparation, environ 1 fois la durée du morceau hors navigateur et 3 fois dans le navigateur
  sans WebGPU.

## Ce qui tire les résultats vers le bas

- Piano très dense (ragtime) : le modèle de transcription oublie environ une note sur quatre,
  surtout les notes aiguës très courtes.
- Cordes frottées, guitare saturée, voix : attaques floues, notes oubliées.
- Piano + guitare ensemble : la séparation ne sait pas les distinguer (même partie).
- Triolets isolés et ornements : écrits à la double croche la plus proche.

## Refaire les mesures

```bash
npm run test:corpus -- --mode solo 01_piano_melodie 02_piano_deux_mains   # etc.
npm run test:corpus -- --mode auto 08_trio_basse_batterie_piano 09_groupe_complet 15_groupe_rock
```
