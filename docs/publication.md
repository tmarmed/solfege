# Mettre Solfège en ligne

L'application est un site statique : après `npm run build`, le dossier `dist/` (≈ 230 Mo,
à cause des modèles d'IA) peut être déposé sur n'importe quel hébergeur de fichiers.

## Sur Netlify (choisi pour la livraison)

Le code est dans le dépôt privé `tmarmed/solfege` ; Netlify le compile et publie le site.
- Fichier de réglages : `netlify.toml` (commande, dossier publié, identifiant client Google).
- Sur Netlify : dépôt `tmarmed/solfege`, branche `main`, **Base directory** vide.
- Les modèles d'IA sont découpés en morceaux de 9 Mo (le CDN de Netlify préfère les petits fichiers).
- Dans Google Cloud, ajouter l'adresse du site (ex. `https://solfeges.netlify.app`) aux « Origines JavaScript autorisées » de l'identifiant client Web.

## Sur GitHub Pages (ajouté le 23 déc. 2026)

Le fichier `.github/workflows/pages.yml` compile le site (toutes les applications, comme Netlify) et le publie
à chaque mise à jour de `main`. À faire une fois :
1. Sur GitHub : **Settings → Pages → Source : « GitHub Actions »**.
2. Dans Google Cloud : ajouter `https://tmarmed.github.io` aux « Origines JavaScript autorisées » de l'identifiant
   client Web (sinon la connexion Google est refusée sur cette adresse).

Adresse : `https://tmarmed.github.io/solfege/`. Avec un compte GitHub gratuit, le site n'existe que tant que le
dépôt est public : le repasser en privé le retire. Netlify, lui, fonctionne avec le dépôt privé.

## Balade (deuxième application, même dépôt)

1. Sur Netlify : « Add new site » → « Import an existing project » → dépôt `tmarmed/solfege`,
   branche `main` (mêmes réglages que Solfège).
2. Dans ce nouveau site : « Site configuration » → « Environment variables » → ajouter
   `VITE_APPLICATION` = `balade`.
3. Renommer le site (ex. `balade.netlify.app`) puis ajouter cette adresse aux « Origines JavaScript
   autorisées » de l'identifiant client Google (même identifiant que Solfège).
4. Artefact Claude : `VITE_APPLICATION=balade npm run build && VITE_APPLICATION=balade node scripts/artefact.mjs`.

## Ailleurs (Netlify, Cloudflare Pages, serveur personnel)

- Commande de compilation : `npm run build`, dossier de base `solfege`, dossier publié `dist`.
- Variable d'environnement : `VITE_GOOGLE_CLIENT_ID`.
- Vérifiez la taille maximale par fichier de l'hébergeur : le modèle `models/htdemucs.onnx` pèse 170 Mo.

## Installer sur iPhone / Android

Ouvrez l'adresse du site dans Safari (iPhone) ou Chrome (Android), puis « Sur l'écran d'accueil » /
« Installer l'application ». Une publication sur l'App Store / Play Store est possible plus tard en
emballant ce même site avec Capacitor.

## Sur un lien Claude (artefact)

La page est aussi publiée comme artefact Claude. Pour la mettre à jour :

```bash
npm run build && node scripts/artefact.mjs   # prépare dist-artefact/
```

puis republier les fichiers de `dist-artefact/` (les modèles y sont emballés en modules WebAssembly de
28 Mo, format accepté et sans surpoids ; l'envoi se fait en plusieurs lots de 64 Mo au plus, et une
version ne peut pas dépasser 256 Mo au total).
Dans un artefact : mode démo uniquement (la connexion Google y est impossible), les fichiers
MusicXML et MIDI sont enregistrés dans une archive ZIP, les PDF directement.

Les exemples de l'historique du mode démo (`public/exemples/`) se régénèrent avec `npx tsx tests/exemples.ts`.
