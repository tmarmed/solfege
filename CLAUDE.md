# Solfège — consignes pour Claude

Application web 100 % dans le navigateur (aucun serveur) : on lui donne un morceau (fichier audio ou
enregistrement au micro), elle reconnaît les instruments et écrit la partition de chacun (PDF, MusicXML,
MIDI). Fonctionne sur iPhone, Android et ordinateur. Historique dans un Google Sheet, fichiers dans
Google Drive.

## L'utilisateur

- Tout en **français** : interface, messages, explications. L'utilisateur **n'est pas développeur** :
  expliquer simplement, sans jargon.
- **Piano et guitare d'abord** : la qualité se juge en priorité sur ces instruments.
- **Maquette avant de coder** toute nouvelle interface (artefact Claude de type Design), puis attendre
  son « go ».
- **Règle de code** : tout ce qui sert à plusieurs endroits vient d'un seul composant ou module commun
  (ex. `Navette`, `Confirmation`, `ChampsReglages` / `FenetreReglages`, `ListeFichiers`, `LigneEcoute`,
  `InfosMorceau`, `Libelle`, règles des versions dans `src/socle/versions.ts`).
- Erreurs : toujours détaillées et copiables (étape atteinte, appareil). « Relancer » reprend à la
  dernière étape faite, sans renvoyer l'audio.
- Boutons : une ligne par instrument, boutons doubles PDF · MusicXML · MIDI (gauche = voir/écouter en
  plein écran, droite = télécharger) ; même bouton double pour le morceau original.
- **Le mot « Drive » (et « corbeille ») n'apparaît jamais dans l'interface** : ni écrans, ni
  fenêtres, ni messages d'erreur. Dire « vos partitions », « votre compte Google », « dossier en ligne ».
- **Toute suppression est définitive** : confirmation, puis suppression pour de bon (rien dans la
  corbeille, impossible à récupérer). Les textes de confirmation viennent de `src/socle/versions.ts`
  (`texteSuppressionPiece`, `texteSuppressionVersion`, `texteFinaliser`).
- Ne jamais demander ni utiliser le « code secret » du client Google : seul l'identifiant client
  (public, dans `netlify.toml`) sert.

## Le socle et ses applications (14 déc. 2026)

- **`src/socle/`** : tout ce qui est commun — connexion Google (`auth.ts`), coque avec l'en-tête et
  les onglets Nouveau / Historique (`App.tsx`), stockage (`storage/` : Google Sheet + fichiers du
  compte Google, mode démo, exemples), versions (`versions.ts`), composants communs (`ui/`), outils du
  navigateur (`navigateur/` : micro, lecture audio, enregistrement de fichiers, journal d'erreurs,
  affichage des partitions), téléchargement des modèles d'IA (`modeles.ts`).
- **Une application = un dossier** : `src/solfege/`, `src/balade/`, `src/aretenir/`. Elle fournit ses deux écrans
  (Nouveau, Historique) et se déclare dans **`src/applications.tsx`** (nom, logo, textes, dossiers,
  écrans). Le contrat est dans `src/socle/application.ts`.
- **Règles** : le socle n'importe jamais rien d'une application ; une application n'importe rien
  d'une autre application ; ce qui sert à deux applications monte dans le socle.
- Ajouter une application : voir `docs/socle.md`.

## Écrans (état actuel)

- Onglets **Nouveau** et **Historique**. L'écran après analyse et l'écran « Modifier » sont le **même
  écran** (`src/solfege/Nouveau.tsx`), ouvert en fenêtre depuis l'Historique.
- **Versions** : chaque analyse crée une version ; navette « Version N sur M » en haut. Par version :
  « Supprimer cette version » (ou « Supprimer la pièce » s'il n'en reste qu'une) et « Finaliser avec
  cette version » (les autres sont supprimées définitivement, la gardée redevient la version 1). 10 versions
  au plus. Historique : statut « À finaliser · N versions ».
- Trois boutons sous « Morceau original » (et « Dossier en ligne », masqué pour le moment :
  `AFFICHER_DOSSIER_DRIVE` dans `Fichiers.tsx`) : Réenregistrer · Changer de fichier ·
  Corriger si besoin (noms courts sur téléphone). « Corriger si besoin » ouvre une fenêtre de réglages
  avec Annuler / Appliquer ; « Appliquer » crée la version suivante.
- Tout nouvel audio (fichier, micro, réenregistrement) part des réglages **automatiques**.
- Informations écrites en texte séparé par des virgules (pas de pastilles).
- Nouveau morceau (fichier choisi ou enregistrement arrêté) : la fenêtre « Nom du morceau »
  (`FenetreNom`) propose le nom ; il devient le nom de l'Historique et du dossier de stockage. Sur l'écran
  « prêt », ligne « Nom : … [Renommer] ». Pas de fenêtre pour un réenregistrement d'un morceau existant.
  Renommer plus tard : bouton crayon à côté du titre dans « Modifier le morceau » (même fenêtre) ;
  renomme le titre, le dossier de stockage et les noms des partitions (`renameSong`, `renameFiles`,
  `renommagesPourTitre`). L'audio d'origine et `analyse.json` gardent leur nom.
- Après « Finaliser » ou « Supprimer la pièce » : retour à la liste.
- Boutons : jamais de texte qui sort du bouton ni de rangées collées, de 320 px à l'ordinateur, même
  avec le texte agrandi. Vérifier après tout changement d'interface (voir « Tests »).

## Connexion Google (rester connecté)

- Profil et jeton gardés dans `localStorage` (`src/socle/auth.ts`) : l'application s'ouvre sans écran de
  connexion pour un utilisateur déjà connecté sur l'appareil.
- Le jeton Google dure 1 h et aucune fenêtre Google ne peut s'ouvrir hors d'un toucher (application
  sans serveur, pas de jeton de rafraîchissement). Donc : renouvellement automatique pendant un toucher
  (`navigator.userActivation`), sinon **page de connexion affichée directement**, par-dessus
  l'application (même composant `Connexion`, rien n'est perdu dessous) ; les appels Google attendent,
  puis repartent seuls après « Se connecter avec Google ». Client Google préparé dès l'ouverture (`prechargerConnexion`) pour que sa fenêtre
  s'ouvre pendant le toucher.
- Ne jamais réessayer d'ouvrir la fenêtre Google sans toucher (elle serait bloquée).
- Côté Google Cloud : application à publier (« Publier l'application », voir
  `docs/connexion-google.md`, étape 3 bis), sinon limite de 7 jours en mode « Test ».

## Deuxième application : Balade (ajoutée le 13 déc. 2026)

- **Même socle** que Solfège (connexion Google, onglets Nouveau / Historique, stockage, composants
  communs). L'application est choisie à la compilation : `VITE_APPLICATION=balade` (sinon Solfège).
  En développement seulement : `?app=balade` dans l'adresse. Registre : `src/applications.tsx` (nom,
  logo, dossier et tableur Google propres : « Balade – Historique »).
- Une **photo** devient un **lieu en 3D** où l'on se déplace (comme le bonhomme de Google Maps).
  L'IA de profondeur (Depth Anything V2 Small, `public/models/profondeur.onnx`, licence Apache-2.0)
  donne la distance de chaque point, puis on construit des « Gaussian splats », enregistrés en
  `.spz` (format ouvert, lu par Spark, `@sparkjsdev/spark`). Code : `src/balade/`.
- Visite (`Visite.tsx`) : on regarde autour en tournant le téléphone ; **chaque pas réel fait avancer**
  (détection des pas, `deplacement.ts`) ; joystick, clavier, glisser du doigt ; lunettes VR/AR via
  WebXR.
- Qualité (13 déc. 2026, `scene.ts`) : distances = inverse de la disparité (le ciel est à l'infini,
  borné à 300 m) ; échelle mesurée sur le sol en bas de la photo (téléphone à 1,6 m) quand il y en a
  un ; taches posées à plat sur leur surface (le sol ne se déchire pas en avançant) ; bords nets
  seulement sur de vrais sauts ; fond inventé derrière les objets lissé ; bords de la photo prolongés
  dans le sens de la surface ; photo travaillée à 1024 px (896 sur iPhone).
- Contours fins (14 déc. 2026, `tuiles.ts`) : après la vue d'ensemble, l'IA de profondeur repasse sur
  4 morceaux de la photo (5 passages au lieu d'1) ; chaque morceau est calé sur l'ensemble, sans halo
  autour des objets. Sautés si l'appareil est lent (plus de 4 s par passage). Dans `scene.ts` : objets
  élargis de 2 points (plus de contour pointillé laissé sur le fond quand on bouge), fond derrière
  les objets rempli jusqu'au bout (moins de trous), pente régulière du sol non prise pour un bord.
- Plus de trou noir (14 déc. 2026, `scene.ts`) : le fond inventé derrière les objets va trois fois plus
  loin (au-delà de la bande proche du bord : une tache sur quatre) ; et un **décor de secours**
  (`decorSecours`) entoure tout le lieu à 390 m : une sphère aux couleurs floues du fond de la photo
  (le ciel continue en haut, le sol en bas, gauche et droite se rejoignent derrière). Dans les tests,
  un point couvert seulement par ce décor compte encore comme « trou » (mesure de la vraie matière).
- Essayé et **retiré** (14 déc. 2026) : IA de remplissage LaMa (93 Mo) pour peindre derrière les
  objets : bouillie grise dès que la zone est grande, fantôme de l'objet sinon ; pas mieux que le
  fond lissé. Super-résolution non faite : la limite est le nombre de taches (~1 million), pas la
  netteté de la photo d'un téléphone ; utile seulement pour de petites photos.
- Limites de marche (`limitesPour`) : selon la distance des obstacles devant (le sol n'en est pas un) :
  jusqu'à 3,5 m en avant (~10 pas de 35 cm) dans un lieu dégagé, ~0,6 m pour un gros plan.
- Banc d'essai rapide : `tests/balade/scene.test.ts` écrit les vues aux limites dans `tests/out/balade/`.
- Vidéo (lieu complet) : demandée, **pas encore faite** ; il faudra un serveur avec carte graphique.
- Dans l'artefact Claude, les capteurs de mouvement sont interdits : seul le site installé les utilise.
- Exemples du mode démo : les photos de test (dont la tour Eiffel, crédits dans `tests/balade/CREDITS.md`), déjà en 3D, dans l'Historique
  (`public/exemples-balade/`, même module que Solfège : `src/socle/storage/exemples.ts`). Les refaire :
  serveur `npx vite --port 5199` lancé, puis `node tests/balade/exemples.cjs`.
- Démo : artefact Claude « Balade » (slug `37bec61a-8670-4d5f-b1bf-80eec6a510da`). Construire avec
  `VITE_APPLICATION=balade npm run build && VITE_APPLICATION=balade node scripts/artefact.mjs`.

## Troisième application : À retenir (ajoutée le 14 déc. 2026)

- But : aider un élève à relier son cours aux exercices. Photo d'un cours → **points à retenir**
  (formule, théorème, définition, repère, chiffre… : toutes matières). Photo d'un exercice → pour
  chaque question, **d'abord les points du cours à utiliser** (seuls ou combinés), la réponse ensuite.
  On ne détaille pas les acquis des années précédentes.
- Lancer : `?app=aretenir` en développement, `VITE_APPLICATION=aretenir` pour publier. Code : `src/aretenir/`.
- **Tout sur l'appareil, sans Claude ni clé** (décision de l'utilisateur ; Claude viendra plus tard,
  comme amélioration de tout le socle) : lecture du texte par Tesseract (`lecture.ts`, fichiers servis
  depuis `public/ocr/`, copiés de npm par `scripts/copy-assets.mjs`), puis règles (`analyse.ts`) :
  reconnaître cours ou exercices et la matière, découper les points (« Théorème… : », « Définition : »,
  « À retenir : »…), découper les questions numérotées, relier chaque question aux points par les mots
  communs et le sens des mots (`vocabulaire.ts`, vecteurs français dans `public/models/aretenir/`,
  refaits par `scripts/vocabulaire.py`, crédits à côté).
- Limites connues (à dire franchement) : les liens question → points sont des **propositions** (sur les
  pages de test : 3 justes, 5 en partie justes, 0 faux sur 8), d'où le bouton « Corriger les points » ;
  **aucune réponse n'est rédigée** par l'application (seuls les exemples de la démo en ont, écrits à la
  main) ; les PDF ne sont pas lus ; l'écriture manuscrite et les photos floues ne sont pas testées.
- Stockage : un cours = un élément de l'historique ; photos « Cours - page N.jpg » et « Exercice N -
  page M.jpg », fiche dans `fiche.json` (type « analyse »), résumé dans la colonne des instruments.
- Exemples de la démo : `npx tsx tests/aretenir/exemples.ts` (écrit `public/exemples-aretenir/`).
- Démo : artefact Claude « À retenir » (slug `5b882d0d-be76-489b-921a-d587eb05a678`). Construire avec
  `VITE_APPLICATION=aretenir npm run build && VITE_APPLICATION=aretenir node scripts/artefact.mjs`, puis publier
  `dist-artefact/` (la langue de Tesseract et les vecteurs y sont emballés en `.wasm` ; la langue est déposée
  dans le cache de Tesseract, idb-keyval, avant de lancer l'outil : voir `src/aretenir/lecture.ts`).
- Maquette validée : artefact Design « À retenir — maquette » (slug `2a475947-9f9e-429e-8506-0f863dfbcc19`).

## Services de l'ancien Atelier (ajoutés le 14 déc. 2026)
- Karaoké, Transcription, Scanner, Texte d'une photo, Détourage, Livret photo, Mixage : l'ancien Atelier
  (session « Extracteur d'instruments et solfège », jamais poussé) a été reconstruit depuis son lien Claude,
  dans `src/services/` (voir `docs/socle.md`). Chaque service est une application du socle (page d'accueil,
  Nouveau, Historique avec Renommer · Refaire · Supprimer, dossier Google à son nom).
- Le fichier `traitement.json` de chaque élément garde ses entrées, ses réglages, ses sorties et ses infos
  (pour « Relancer » et « Refaire » sans rien renvoyer).
- Modèles : Détourage `public/models/u2netp.onnx` (rembg, versionné) ; Karaoké `htdemucs` (celui de Solfège) ;
  Texte : Tesseract fra/eng/ara (npm `@tesseract.js-data/*`) ; Transcription : Whisper base int8 de
  sherpa-onnx, téléchargé à la compilation depuis GitHub (`scripts/whisper.mjs`, trop gros pour git).
- Pas repris : « Lire une photo (IA) » (demandait la clé Claude de l'utilisateur).
- Test : `node tests/services/e2e.cjs [service…]` (serveur lancé ; la parole de test vient du modèle Whisper
  tiny, `WAV_PAROLE=…`).

## Lien Claude de l'Atelier (toutes les applications)
- Artefact « Atelier » (slug `fd36cfb6-5341-4020-8323-7da466ea0049`). Construire avec
  `npm run build && F16=htdemucs.onnx,u2netp.onnx WHISPER=aucun CHUNK_MB=9 node scripts/artefact.mjs`, puis publier `dist-artefact/`
  en plusieurs envois (64 Mo au plus par envoi ; le premier en mode « replace »).
- Limite d'un lien Claude : 256 Mo par version. Tout réuni pèse 300 Mo : `F16=htdemucs.onnx` fait voyager
  les poids du modèle de séparation en demi-précision (84 Mo au lieu de 167) ; le navigateur les remet sur
  4 octets (`src/socle/modeles.ts`). Vérifié : même résultat sur « 07_duo_guitare_piano » en mode groupe.
  Netlify garde le modèle entier (sans `F16`).
- `WHISPER=aucun` : le modèle de transcription (160 Mo) ne tient pas dans le lien Claude ; la Transcription
  y dit qu'elle fonctionne sur le site. Netlify a le modèle « base ».

## Livraison

- Dépôt `tmarmed/solfege`, branche `main`. Un push sur `main` publie tout seul sur Netlify
  (https://solfeges.netlify.app, sans mode démo : `VITE_DEMO=non`). Cette session ne peut pas ouvrir
  Netlify : demander à l'utilisateur de vérifier l'onglet « Deploys ».
- Balade : second site Netlify sur le même dépôt, avec la variable `VITE_APPLICATION=balade` réglée
  dans Netlify (pas dans `netlify.toml`, qui l'imposerait aussi à Solfège).
- **Démo** : seulement sur l'artefact Claude « Solfège — partitions à partir d'un morceau »
  (slug `4c64dc38-1b2f-4b6a-acd9-b69ca817135e`). Construire sans `.env.local` (sinon le mode démo
  disparaît) : `npm run build && node scripts/artefact.mjs`, puis republier `index.html` et
  `assets/*` de `dist-artefact/` (retirer les anciens `assets/*`). Voir `docs/publication.md`.
- Maquettes : artefact Design « Solfège — maquette de l'écran fiche »
  (slug `44f226bf-a65a-46aa-9ffb-e42e0b794356`).

## Tests

- `npm run test:stockage` : stockage Google simulé (Sheet + Drive), versions comprises.
- `npx tsx tests/session.ts` (serveur lancé, `.env.local` avec l'identifiant client) : rester connecté,
  jeton expiré (page de connexion directe), déconnexion — contre un faux Google (`tests/fauxGoogle.ts`).
- `npm run test:corpus` : qualité sur les 18 morceaux de `tests/corpus`.
- `node tests/e2e.cjs <morceau> solo <largeur>` : parcours complet dans Chromium (serveur
  `npx vite --port 5199` lancé avant, page `?demo`).
- Balade : `npx tsx tests/balade/scene.test.ts` (photo → 3D : fidélité, trous),
  `npx tsx tests/balade/deplacement.test.ts` (pas, bords, joystick), `node tests/balade/e2e.cjs
  [photo] [largeur]` et `node tests/balade/debords.cjs` (serveur `npx vite --port 5199` lancé).
- À retenir : `npx tsx tests/aretenir/analyse.test.ts` (découpage et liens, sur le texte lu des pages de
  test), `node tests/aretenir/e2e.cjs [maths|geo] [largeur]` et `node tests/aretenir/debords.cjs` (serveur
  lancé). Pages de test : `tests/aretenir/pages/*.html`, photographiées par `node tests/aretenir/photos.cjs`.
- `node tests/debords.cjs` (et `ZOOM=1.15 node tests/debords.cjs`) : boutons dont le texte sort ou
  est coupé, rangées collées, aux largeurs 320, 360, 375, 390, 430, 768 et 1200 px. Doit répondre
  « rien » partout.

## Reste à faire (demandé par l'utilisateur le 2 déc. 2026, pas encore commencé)

1. **Multilingue : arabe, français, anglais.**
   - Choix de la langue dans l'application ; tous les textes passent par un module de traduction
     commun.
   - L'arabe s'écrit de droite à gauche : mise en page `dir="rtl"` à vérifier sur tous les écrans
     (navette, boutons doubles, flèches).
   - Le décompte parlé en arabe est déjà reconnu par l'analyse.
   - Maquette d'abord.
2. **Corriger les notes à la main** quand l'analyse se trompe : déplacer une note (vers le haut ou le
   bas, ou dans le temps), en ajouter, en supprimer, changer sa durée, si possible directement au doigt
   ou à la souris sur la partition.
   - **Chercher d'abord une bibliothèque existante** et l'utiliser plutôt que tout coder.
   - Pistes à vérifier : abcjs (édition interactive, notes déplaçables), Verovio (rendu + édition
     MEI), VexFlow (rendu, édition à construire), alphaTab (tablatures), éditeurs web libres basés sur
     MusicXML. Comparer : licence, poids, tactile, import/export MusicXML, compatibilité avec le rendu
     actuel (OpenSheetMusicDisplay).
   - Une correction crée une nouvelle version (même logique que « Corriger si besoin »).
   - Maquette d'abord.
3. Toujours à tester par l'utilisateur, en vrai :
   - la connexion Google sur Netlify et l'écriture dans le Sheet et le Drive, renommage des fichiers
     à la finalisation compris ; rester connecté (rouvrir l'application ; page de connexion directe après 1 h) ;
   - le micro de l'iPhone ;
   - la qualité sur une vraie voix.
