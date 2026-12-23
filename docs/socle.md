# Le socle

Le socle est la partie commune à toutes les applications de ce dépôt. Une application ne refait
jamais ce que le socle fait déjà.

## Ce que le socle fournit

| Besoin | Où |
|---|---|
| Connexion Google, rester connecté, page de connexion | `src/socle/auth.ts`, `src/socle/ui/Connexion.tsx` |
| En-tête, logo, onglets Nouveau / Suivi, mode démo | `src/socle/App.tsx` |
| Historique (Google Sheet) et fichiers (compte Google), mode démo, exemples | `src/socle/storage/` |
| Versions d'un élément, textes de suppression | `src/socle/versions.ts` |
| Fenêtre du nom, confirmation, bouton double, navette, visionneuse plein écran, icônes | `src/socle/ui/` |
| Premier écran de « Nouveau » (importer — fichiers ou bouton —, « ou », gros bouton rond ; prise de photo ; ligne du nom) | `src/socle/ui/ChoixSource.tsx` |
| Onglet Suivi (liste, Actualiser, rafraîchissement, liste vide, en-tête de carte ; `useListe` pour une liste lue ailleurs) | `src/socle/ui/Historique.tsx` |
| Tunnel d'étapes, repris de Président : fenêtre `FenetreTunnel`, pastilles avec icône et nom, titre « Étape N/M », Retour / Suivant | `src/socle/ui/Tunnel.tsx` |
| Barre d'avancement, erreur détaillée copiable avec « Relancer » | `src/socle/ui/Travail.tsx` |
| Travaux en cours ou interrompus, texte d'erreur détaillé | `src/socle/navigateur/travaux.ts` |
| Résultats d'un élément : un bouton par sortie (voir ou écouter, télécharger si possible), visionneuse et téléchargement | `src/socle/ui/Resultats.tsx`, `useFichiers` dans `src/socle/ui/Fichiers.tsx` |
| « Refaire » sur chaque carte de l'historique : le travail est refait à partir de ce qui est déjà enregistré (rien à renvoyer), avec une confirmation quand des corrections seraient remplacées | `BoutonRefaire` dans `src/socle/ui/Actions.tsx` (Solfège : nouvelle version ; Balade : lieu refait en 3D ; À retenir : fiche et exercices relus) |
| Renommer et supprimer un élément (fenêtre du nom, confirmation) | `src/socle/ui/Actions.tsx` |
| Fenêtre plein écran du Suivi (« Modifier ») | `src/socle/ui/Fenetre.tsx` |
| Micro, lecture audio, enregistrement d'un fichier sur l'appareil, journal d'erreurs | `src/socle/navigateur/` |
| Enregistrer au micro : gros bouton rond (ou ce qui l'empêche), carte « Enregistrement en cours », logique | `src/socle/ui/Micro.tsx` (Solfège, Karaoké, Transcription, Mixage) |
| Lire le texte d'une photo (Tesseract : français, anglais, arabe) | `src/socle/navigateur/lecture.ts` (À retenir, Texte d'une photo) |
| Séparer un morceau en 4 pistes (Demucs) et interface ONNX commune | `src/socle/ia/` (Solfège, Karaoké) |
| Téléchargement d'un modèle d'IA avec progression | `src/socle/modeles.ts` |

## Les applications

| Application | Dossier | Ce qu'elle fait |
|---|---|---|
| Solfège | `src/solfege/` | un morceau → une partition par instrument |
| Balade | `src/balade/` | une photo → un lieu en 3D où l'on se promène |
| À l’école | `src/ecole/` | un PDF, une photo, un lien ou une saisie libre → l'IA découpe le cours en parties jusqu'à ce qu'il faut retenir ; avancement par partie |
| Recherche de travail | `src/recherche/` | les offres du tableau de suivi → tri, CV adapté par l'IA, candidature, préparation d'entretien |
| Karaoké, Transcription, Scanner, Texte d'une photo, Détourage, Livret photo, Mixage | `src/services/` | les services de l'ancien Atelier : des applications simples, décrites dans `catalogue.tsx` (entrées, réglages, textes), avec des écrans communs (`Ecrans.tsx`) et le travail de chacune dans `execution/<service>.ts` |

## Ajouter une application

1. Créer `src/<application>/` avec deux écrans : `Nouveau` (reçoit `PropsEcranNouveau`) et
   `Historique` (l'onglet « Suivi », reçoit `PropsEcranHistorique`), définis dans `src/socle/application.ts`.
2. L'ajouter dans `src/applications.tsx` : identifiant, nom, logo, textes de la page de connexion,
   nom du dossier et du tableur Google, dossier des exemples de la démo, ses deux écrans ; au besoin,
   des accès Google en plus (`scopes`).
3. Si elle a sa propre page d'accueil (titre, icônes) : l'ajouter dans `PAGES` de `vite.config.ts`.
4. La lancer : `?app=<identifiant>` en développement ; `VITE_APPLICATION=<identifiant>` pour publier.

## Ajouter un service simple (des fichiers en entrée, des fichiers en sortie)

1. Le décrire dans `src/services/catalogue.tsx` (entrées, gros bouton rond photo ou micro, réglages, textes).
2. Écrire son travail dans `src/services/execution/<service>.ts` : il reçoit les fichiers et les réglages,
   et rend ses fichiers (`nom`, `libelle`, `blob`) et ses informations. Les calculs d'IA vont dans le
   Web Worker `src/services/travailleur.ts`.
3. L'ajouter dans `src/applications.tsx` avec `applicationDe(SERVICES.<service>)`, et ses modèles
   dans `scripts/artefact.mjs`.

## Règles

- Le socle n'importe rien d'une application. Une application n'importe rien d'une autre.
- Ce qui sert à deux applications monte dans le socle, en un seul exemplaire.
- Après tout changement du socle : relancer les tests de **toutes** les applications (voir
  « Tests » dans `CLAUDE.md`).

## Ce que le socle donne en plus (17 déc. 2026)

- `ia: true` dans `src/applications.tsx` : l'application apparaît dans « Mon compte » → « IA par
  application ». Appeler l'IA avec `demanderJSON` (`src/socle/ia/appel.ts`) et `iaDeApplication('<id>')`.
- Composants de Président pour le web (`src/socle/ui/President.tsx`) : puces, segments, carte du Suivi,
  petit bouton, bouton « + », feuille du bas.
- Zone d'entrée commune `ChoixSource` : Importer | bouton rond, puis `lien`, puis `saisieLibre`.
- Versions d'un bloc : `VersionsBloc` (« Version X sur N », demande à l'IA, régénérer).
- Groupes et plusieurs sortes d'éléments : `ListeGroupes` / `EnteteGroupe` (`src/socle/ui/Groupes.tsx`) ;
  « L'IA a reconnu : … [Changer] » : `LigneReconnu` (`ChoixSource.tsx`). Une application à une seule sorte
  d'élément et sans groupes n'en a pas besoin.
