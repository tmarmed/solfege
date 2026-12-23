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
  les onglets Nouveau / Suivi (`App.tsx`), stockage (`storage/` : Google Sheet + fichiers du
  compte Google, mode démo, exemples), versions (`versions.ts`), composants communs (`ui/`), outils du
  navigateur (`navigateur/` : micro, lecture audio, enregistrement de fichiers, journal d'erreurs,
  affichage des partitions), téléchargement des modèles d'IA (`modeles.ts`).
- **Une application = un dossier** : `src/solfege/`, `src/balade/`, `src/ecole/`, `src/recherche/`. Elle fournit
  ses deux écrans (Nouveau, Suivi — nommé `Historique` dans le code) et se déclare dans **`src/applications.tsx`** (nom, logo, textes, dossiers,
  écrans). Le contrat est dans `src/socle/application.ts`.
- **Règles** : le socle n'importe jamais rien d'une application ; une application n'importe rien
  d'une autre application ; ce qui sert à deux applications monte dans le socle.
- Ajouter une application : voir `docs/socle.md`.
- **« Historique » s'appelle « Suivi »** dans toute l'interface (demandé le 15 déc. 2026 : « suivi de ce
  qu'on est en train de faire »), pour toutes les applications. Dans le code, les noms restent
  (`Historique`, `useHistorique`, `PropsEcranHistorique`) ; le nom du tableur Google aussi.
- **Tunnel d'étapes** commun (`src/socle/ui/Tunnel.tsx`), repris de l'assistant de l'application Président
  (demandé par l'utilisateur : « le même composant ») : `FenetreTunnel` s'ouvre en fenêtre (plein écran
  sur téléphone, feuille centrée sur fond assombri dès 760 px : `Fenetre feuille`), avec en-tête, rangée
  de pastilles fixe, puis le contenu qui défile. **Chaque pastille porte l'icône et le NOM de son étape**
  (faites ✓ vert, ouverte bleu plein, en cours bleu clair, suivantes grises) ; titre « Étape 2/6 · CV »,
  « ‹ Retour » / bouton principal ; mêmes pastilles en petit sur les cartes du Suivi.
- `ChoixSource` (zone d'entrée commune, 17 déc. 2026) : une grande zone **coupée en deux** — « Importer »
  | le gros bouton rond de l'application (« Enregistrer » au micro dans Solfège, « Prendre une photo » dans
  École…) —, puis « ou » un **lien** (`lien`), puis « ou » une **Saisie libre** (`saisieLibre` : sujet,
  matière, texte collé). Chaque application ne montre que ce qui lui sert. La zone « Importer » peut aussi
  être un bouton (`onClic`, `ouvert`).
- **Composants de Président** (17 déc. 2026, demandé : « vraiment les mêmes composants ») : l'application
  Président (dépôt tmarmed/default, `mobile/`, React Native) est reprise pour le web dans
  `src/socle/ui/President.tsx`, mêmes couleurs : `Puces` (Chips), `Segments` (Segmented), `CarteSuivi`
  (TaskItem : bande de couleur, rond ✓, titre, infos, actions), `PetitBouton`, `BoutonDiscret` (petite icône seule, ex. crayon), `Rond` (✓), `BoutonFlottant` (+),
  `FeuilleBas` (bottom sheet), `TitreSection`. La coque l'utilise : grand titre, barre d'onglets en bas,
  ⚙︎ « Mon compte » en haut à droite. À utiliser pour tout nouvel écran.
- **Mon compte** (`src/socle/ui/MonCompte.tsx`, ⚙︎ en haut) : le profil et « Se déconnecter », puis **le
  choix de l'IA**, commun à toutes les applications (`src/socle/ia/`) : « Mes IA » (Claude, DeepSeek,
  Gemini, chacune avec sa clé), « + Ajouter une IA » (toute IA compatible OpenAI : nom, adresse, modèle,
  clé ; testée avant d'être ajoutée), « IA par application » (applications avec `ia: true`). Les clés
  restent sur l'appareil (localStorage `socle.ia.cle.<id>`), aucun serveur. Appels : `demanderJSON` (réponse
  JSON selon un schéma ; Claude : sorties structurées, PDF et photos lus directement ; les autres : JSON
  demandé dans la consigne, PDF lus par pdf.js, photos par Tesseract si l'IA ne lit pas les images),
  `lirePageWeb` (Claude, outil web fetch). DeepSeek et Gemini n'ont pas encore été essayés avec une vraie clé.
- **Versions d'un bloc** (`src/socle/versionsBloc.ts` + `src/socle/ui/VersionsBloc.tsx`) : le composant
  commun « Version X sur N » pour UN bloc (un résultat entier ou une seule partie) : demande libre à l'IA
  pour ce bloc, « Régénérer » (nouvelle version), « Garder cette version », « Supprimer cette version »
  (confirmations, définitif). 10 versions au plus.
- **Regrouper, plusieurs sortes d'éléments** (17 déc. 2026, « c'est un changement qui touche le socle, fais-le
  partout ») : `src/socle/ui/Groupes.tsx` — `ListeGroupes` (une carte par groupe : nom, une ligne par sorte
  d'élément « 📘 2 cours », « ✏️ 1 série d'exercices », barre d'avancement) et `EnteteGroupe` (page d'un
  groupe, retour « Toutes les … »). D'habitude une application n'a qu'une sorte d'élément et pas de
  groupes : elle ne s'en sert pas et rien ne change. À l'école en a deux (cours, exercices), groupés par
  matière. Dans `ChoixSource.tsx` : `LigneReconnu` (« L'IA a reconnu : … [Changer] ») pour l'écran « prêt ».
- **Suivi, règle commune** : toucher l'icône (le rond) d'une carte montre le résultat de l'IA (lecture) ;
  le bouton « Modifier » ouvre directement la modification ; « Affiner » = une demande à l'IA → nouvelle version.
- Accès Google propres à une application : champ `scopes` de `src/applications.tsx` (ajouté aux accès du
  socle ; un jeton qui ne les a pas n'est pas gardé).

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

## Troisième application : À l’école (17 déc. 2026, remplace « À retenir »)

- **Nom affiché : « À l’école »** (choisi par l'utilisateur le 17 déc. 2026). Dans le code, l'identifiant reste `ecole`.

- But : importer un cours (PDF, photos, photo prise, **lien**, ou **Saisie libre** : un sujet, une matière ou
  un texte collé — l'IA rédige alors le cours) ; l'IA choisie dans « Mon compte » le **découpe en blocs**,
  parties → sous-parties → … (profondeur illimitée), jusqu'aux éléments à retenir. Chaque élément : un
  **type** (Formule, Définition, Théorème, Propriété, Méthode, Date, Chiffre, Exemple, À retenir), ce qu'il
  faut retenir, et le **texte d'origine**. « À retenir » (ancienne application, sans IA) est supprimée :
  l'utilisateur ne tient pas aux anciens cours.
- Lancer : `?app=ecole` en développement, `VITE_APPLICATION=ecole` pour publier. Code : `src/ecole/`.
- **Matière** (affichée « Matière » ; dans le code et la colonne : spécialité/`tonalite`), jamais « Domaine »
  (déjà pris par l'application Président).
- **Deux sortes de documents** (17 déc. 2026, repris de l'ancienne « À retenir ») : les **cours** (`cours.json`)
  et les **séries d'exercices** (`exercices.json`). Une seule zone d'import : l'IA reconnaît cours ou
  exercices, et la matière (« L'IA a reconnu : … [Changer] »). Pour une série : exercices (titre, énoncé)
  → questions ; pour chaque question, l'IA cherche **les points à utiliser dans tous les cours de la
  matière** (P1, P2… → `PointCours` : cours, élément, chemin), et rédige une réponse, cachée derrière « Voir
  la réponse ». « Corriger les points » (✕ / « + Ajouter un point du cours… »). Dans un cours, chaque
  élément montre « ✏️ Où il sert (n) ». L'avancement d'une série se compte par question.
- **Avancement par cours ET par partie** : À lire / En cours / Finalisé (toucher la pastille d'une partie
  la fait avancer) ; celui du cours se déduit de ses parties. Le plan de l'année (ou sur 5 ans) est dans la
  feuille de route de Président, pas ici : École montre seulement ce qui est fait, en cours, finalisé.
- **« Retenu » et fiche mémoire** (18 déc. 2026) : deux étapes distinctes. La pastille d'une partie dit si
  elle est **lue** (Finalisé) ; « Retenu » se met sur **chaque point** (su par cœur), jamais sur une partie
  (elle affiche « 2/4 retenus », calculé). En haut du cours : « Retenus : x sur y » et « 🗂️ Fiche
  mémoire » (seulement ce qu'il faut retenir, une ligne par point rangée par partie, rond ✓ = le même
  « Retenu », segments Tout / À revoir / Retenus). Les points retenus sont gardés dans `Cours.retenus`,
  repérés par titre + texte (pas par numéro : ils restent retenus d'une version à l'autre).
- **« Modifier » dans un cours** = un petit crayon discret (`BoutonDiscret`), pas un bouton écrit : on
  s'en sert peu. Même crayon pour chaque bloc en mode Modifier.
- Suivi **par matière** : segments Tous / À lire / En cours / Finalisé, « Mes matières » (`ListeGroupes`) ;
  la page d'une matière : segments Tout / Cours / Exercices, sections « Cours (n) » et « Séries
  d'exercices (n) », une `CarteSuivi` par document, « + ». « 🔍 Chercher » (texte + **types cochés**, ex.
  seulement les formules ; dans les cours de la matière ouverte, sinon dans tous).
- Fiche d'un cours (`FicheCours.tsx`, la même dans Nouveau et dans le Suivi) : « Résultat » | « Modifier ».
  En modification : spécialité et versions du cours entier ; **chaque partie ou sous-partie se modifie
  seule** (feuille du bas : titre, éléments, ajout/suppression, et ses propres versions avec sa demande à
  l'IA). Les changements faits à la main s'appliquent à la version affichée.
- Code : `modele.ts` (arbre, renumérotation, avancement, recherche, versions de bloc, points, questions),
  `ia.ts` (reconnaissance cours/exercices, découpage, exercices,
  régénération d'un bloc ou du cours ; l'IA répond à plat — blocs puis éléments — puis l'arbre est
  construit), `cours.ts` (stockage : la source — PDF/photos, ou « Source.txt » / « Saisie libre.txt » —
  et `cours.json` ou `exercices.json` ; la ligne du Suivi garde la spécialité, l'avancement et « x/n parties finalisées · m à
  retenir »), `demo.ts` (réponses préparées du mode démo), `lecture.ts` (photos, Tesseract en secours).
- Exemples de la démo : `npx tsx tests/ecole/exemples.ts` (écrit `public/exemples-ecole/`). Y figurent aussi quatre
  cours demandés par l'utilisateur, « Forward Deployed Engineer », « Architecte IA », « Ingénieur IA » et
  « Specification Driven Development » (SDD, 23 déc. 2026), chacun avec une série
  d'exercices du simple à l'avancé (`tests/ecole/metiers.ts`).
  Et neuf cours ajoutés le 23 déc. 2026, un fichier chacun dans `tests/ecole/cours/` (exports `COURS` et `SERIE`,
  déclarés dans `tests/ecole/exemples.ts`) : modélisation dimensionnelle, culture d'entreprise, SQL pour l'analyse,
  architecture des données, évaluation des systèmes d'IA, agents et MCP, IA responsable et réglementation, cadrer un
  projet IA, communication professionnelle. Ajouter un cours = un fichier de ce modèle + une ligne dans `exemples.ts`
  (un titre de point cité dans une question mais absent du cours fait échouer la génération) ; puis mettre à jour les
  deux nombres attendus dans `tests/ecole/e2e.cjs` (matières, résultats « Formule »).
- **Version Google (site livré)** : à la connexion, les cours préparés (`public/exemples-ecole/bibliotheque.json`, tout sauf
  les exemples scolaires de la démo) sont déposés dans le compte de l'utilisateur (`src/ecole/bibliotheque.ts`, branché par
  `premiereConnexion`) : ils deviennent des documents ordinaires, dont l'avancement est gardé dans son tableur. Un cours
  ajouté plus tard est déposé à la connexion suivante ; un cours supprimé ne revient pas sur cet appareil. Dépôt ralenti
  (2,5 s par document) à cause de la limite d'écritures du tableur Google. Test : `npx tsx tests/ecole/bibliotheque.test.ts`.
- Maquette validée : artefact Design « À l'école — maquette » (tableaux 7 à 10 : matières, exercices) (slug `a5c5c17a-1e6b-4f32-adab-542a7d3e1c5e`).

## Quatrième application : Recherche de travail (ajoutée le 15 déc. 2026)

- Suivi des candidatures. Lancer : `?app=recherche` ; publier : `VITE_APPLICATION=recherche`. Code : `src/recherche/`.
- **Source des offres : le tableau Google Sheets existant** « Suivi candidatures CDI », rempli chaque
  matin par la tâche planifiée Claude « Sourcing CDI » (Décision « À décider »). Son lien est donné une
  fois dans « Réglages » (onglet Nouveau), gardé sur l'appareil — jamais dans le dépôt. Onglets lus :
  ceux dont la 1re ligne a « Entreprise », « Poste », « Décision » (« Client direct », « ESN »).
  Colonnes lues par leur titre ; l'application n'écrit que Décision, Date d'envoi, Réponse, Entretien
  (jamais Relance S+1/S+2, qui sont calculées), et vérifie la ligne avant d'écrire.
- Pour lire ce tableau (créé hors de l'application), l'accès Google `spreadsheets` est demandé en plus
  (`scopes`). Google peut afficher « application non validée » tant qu'elle n'est pas vérifiée.
- **Tunnel** (6 étapes) et colonne Décision : Offre (« À décider ») → CV (« Retenue ») → Candidature
  (« CV validé ») → Réponse (« Envoyé » + date, « Relancé ») → Préparation (« Entretien » + date) →
  Résultat (« Refus », « Offre reçue », « Abandonnée »). Écartée : « Non retenu pour l'instant ».
  Correspondance dans `src/recherche/offres.ts` (`etapeDe`).
- **Onglet Nouveau, de haut en bas** : « Mes CV modèles », « Ajouter des offres » (ChoixSource : « Importer
  une offre » = lien ou texte lu par l'IA / ou / rond « Chercher maintenant »), « À trier », « Réglages »
  (lien du tableau, clé Claude, critères de recherche `recherche.criteres`, gardés sur l'appareil).
- **Jamais de doublon** (`doublonDe` dans `offres.ts`) : même lien (sans https, www, suivi publicitaire,
  « / » final) ou même entreprise + poste (sans accents ni ponctuation), contre TOUTES les offres du
  tableau (à trier, suivies, terminées, écartées). Vérifié avant et après la lecture par l'IA, juste avant
  d'écrire, et pour chaque résultat de « Chercher maintenant » ; l'utilisateur est prévenu de où est l'offre.
- **CV** : le CV modèle se choisit à tout moment dans l'étape CV (« Adapter avec ce CV » = nouvelle version),
  même après validation (le CV se revalide, la candidature garde son étape).
- **IA (Claude, `src/recherche/ia.ts`)** : chercher de nouvelles offres (outil web search, puis tri en JSON
  imposé ; source « Recherche IA » dans le tableau), lire une offre (outil web fetch, ou texte collé), adapter le CV
  modèle (PDF) expérience par expérience (Valider / Demander une modification, une version par tour,
  navette), préparer l'entretien (À retenir / Exercices). Appel direct depuis le navigateur avec la clé
  Claude de l'utilisateur (Réglages, gardée sur l'appareil), modèle `claude-opus-5-5`, réponses en JSON
  imposé, modèle de secours en cas de refus (`fallbacks`). L'IA ne doit rien inventer. Tout le reste est
  du code simple (tableau, tunnel, PDF du CV avec jsPDF).
- Rangé par l'application (stockage du socle) : « Mes CV modèles » et un dossier par offre suivie (texte de
  l'offre, versions du CV adapté, « CV adapté.pdf », « Préparation.json ») ; lien par le champ `mesure`.
- Mode démo : offres et réponses de l'IA inventées (`src/recherche/demo.ts`), CV d'exemple fictif.
- Test : `node tests/recherche/e2e.cjs` (serveur lancé) — ordre de l'onglet, import par lien, doublons
  refusés, « Chercher maintenant », tri, pastilles nommées, changement de CV, tout le tunnel, débordements 320/390/1280.
- Maquette validée : artefact Design « Recherche de travail — maquette » (slug `d35b70b9-6da7-4a85-ba47-85276a961315`).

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
- **Démo Atelier (toutes les applications)** : artefact Claude « Atelier » (slug `fedafaf9-45bf-448d-8899-145536bd91f6`,
  https://claude.ai/artifact/YUJCd7KsXCENVNqyZ14YhK). Tout ensemble dépasse 256 Mo : construire sans le modèle de
  séparation de Solfège, `VITE_SEPARATION=non npm run build && VITE_SEPARATION=non node scripts/artefact.mjs`
  (Solfège y transcrit sans séparer les instruments, et le dit), puis publier `dist-artefact/` en lots de 60 Mo.
- Maquettes : artefact Design « Solfège — maquette de l'écran fiche »
  (slug `44f226bf-a65a-46aa-9ffb-e42e0b794356`).

## Tests

- `npm run test:stockage` : stockage Google simulé (Sheet + Drive), versions comprises.
- `npx tsx tests/session.ts` (serveur lancé, `.env.local` avec l'identifiant client) : rester connecté,
  jeton expiré (page de connexion directe), déconnexion (dans « Mon compte ») — contre un faux Google (`tests/fauxGoogle.ts`).
- `npx tsx tests/connexion-commune.ts` (serveur lancé avec `VITE_GOOGLE_CLIENT_ID=essai`) : une seule connexion Google pour
  toutes les applications, case « Google Drive » non cochée refusée avec un message clair, accès de plus pour Recherche.
- `npm run test:corpus` : qualité sur les 18 morceaux de `tests/corpus`.
- `node tests/e2e.cjs <morceau> solo <largeur>` : parcours complet dans Chromium (serveur
  `npx vite --port 5199` lancé avant, page `?demo`).
- Balade : `npx tsx tests/balade/scene.test.ts` (photo → 3D : fidélité, trous),
  `npx tsx tests/balade/deplacement.test.ts` (pas, bords, joystick), `node tests/balade/e2e.cjs
  [photo] [largeur]` et `node tests/balade/debords.cjs` (serveur `npx vite --port 5199` lancé).
- École : `npx tsx tests/ecole/modele.test.ts` (arbre, avancement, recherche, versions) et
  `node tests/ecole/e2e.cjs [largeur]` (serveur lancé ; débordements vérifiés à chaque écran ; aussi
  `ZOOM=1.15`).
- Atelier : `node tests/atelier/e2e.cjs` (page d'accueil, toutes les applications).
- Recherche de travail : `node tests/recherche/e2e.cjs` (serveur lancé).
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
