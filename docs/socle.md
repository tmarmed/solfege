# Le socle

Le socle est la partie commune à toutes les applications de ce dépôt. Une application ne refait
jamais ce que le socle fait déjà.

## Ce que le socle fournit

| Besoin | Où |
|---|---|
| Connexion Google, rester connecté, page de connexion | `src/socle/auth.ts`, `src/socle/ui/Connexion.tsx` |
| En-tête, logo, onglets Nouveau / Historique, mode démo | `src/socle/App.tsx` |
| Historique (Google Sheet) et fichiers (compte Google), mode démo, exemples | `src/socle/storage/` |
| Versions d'un élément, textes de suppression | `src/socle/versions.ts` |
| Fenêtre du nom, confirmation, bouton double, navette, visionneuse plein écran, icônes | `src/socle/ui/` |
| Micro, lecture audio, enregistrement d'un fichier sur l'appareil, journal d'erreurs | `src/socle/navigateur/` |
| Téléchargement d'un modèle d'IA avec progression | `src/socle/modeles.ts` |

## Les applications

| Application | Dossier | Ce qu'elle fait |
|---|---|---|
| Solfège | `src/solfege/` | un morceau → une partition par instrument |
| Balade | `src/balade/` | une photo → un lieu en 3D où l'on se promène |

## Ajouter une application

1. Créer `src/<application>/` avec deux écrans : `Nouveau` (reçoit `PropsEcranNouveau`) et
   `Historique` (reçoit `PropsEcranHistorique`), définis dans `src/socle/application.ts`.
2. L'ajouter dans `src/applications.tsx` : identifiant, nom, logo, textes de la page de connexion,
   nom du dossier et du tableur Google, dossier des exemples de la démo, ses deux écrans.
3. Si elle a sa propre page d'accueil (titre, icônes) : l'ajouter dans `PAGES` de `vite.config.ts`.
4. La lancer : `?app=<identifiant>` en développement ; `VITE_APPLICATION=<identifiant>` pour publier.

## Règles

- Le socle n'importe rien d'une application. Une application n'importe rien d'une autre.
- Ce qui sert à deux applications monte dans le socle, en un seul exemplaire.
- Après tout changement du socle : relancer les tests de **toutes** les applications (voir
  « Tests » dans `CLAUDE.md`).
