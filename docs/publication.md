# Mettre Solfège en ligne

L'application est un site statique : après `npm run build`, le dossier `solfege/dist/` (≈ 230 Mo,
à cause des modèles d'IA) peut être déposé sur n'importe quel hébergeur de fichiers.

## Sur GitHub Pages, à côté de « Mes tâches »

Le dépôt publie déjà l'autre application avec `.github/workflows/publier-web.yml`
(adresse `https://tmarmed.github.io/Default/safe/`). GitHub Pages ne garde **qu'un seul site par dépôt** :
il faut donc ajouter Solfège dans ce même site, par exemple à l'adresse
`https://tmarmed.github.io/Default/solfege/`.

À ajouter dans le travail `compiler` de `publier-web.yml` (sur la branche qui publie) :

```yaml
      - uses: actions/checkout@v4
        with:
          ref: claude/zealous-ptolemy-mgighp   # la branche qui contient solfege/
          path: solfege-src
      - name: Compiler Solfège
        working-directory: solfege-src/solfege
        run: npm ci && npm run build
        env:
          VITE_GOOGLE_CLIENT_ID: ${{ vars.VITE_GOOGLE_CLIENT_ID }}
```

et, dans l'étape « Assembler le site » :

```bash
mkdir -p site/solfege && cp -r solfege-src/solfege/dist/. site/solfege/
```

Puis, dans GitHub › Settings › Secrets and variables › Actions › **Variables**, créez
`VITE_GOOGLE_CLIENT_ID` avec l'identifiant client Google (voir `connexion-google.md`), et ajoutez
`https://tmarmed.github.io` aux « Origines JavaScript autorisées » de cet identifiant.

## Sur Netlify (choisi pour la livraison)

Le code reste privé dans `tmarmed/default` ; Netlify le compile et publie le site.
- Fichier de réglages : `solfege/netlify.toml` (commande, dossier publié, identifiant client Google).
- Sur Netlify : dépôt `tmarmed/default`, branche `claude/zealous-ptolemy-mgighp`, **Base directory** `solfege`.
- Les modèles d'IA sont découpés en morceaux de 9 Mo (le CDN de Netlify préfère les petits fichiers).
- Dans Google Cloud, ajouter l'adresse du site (ex. `https://solfege.netlify.app`) aux « Origines JavaScript autorisées » de l'identifiant client Web.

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
