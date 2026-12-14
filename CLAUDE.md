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
- **Une application = un dossier** : `src/solfege/`, `src/balade/`. Elle fournit ses deux écrans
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
