# Connecter Solfège à Google

Solfège range vos partitions dans **votre Google Drive** (dossier « Solfège ») et tient l'historique
dans un **Google Sheet** (« Solfège – Historique »). Pour cela, il faut créer une fois un
« identifiant client » Google. C'est gratuit et cela prend une dizaine de minutes.

Sans cet identifiant, l'application fonctionne quand même, en **mode démo** : tout reste dans le navigateur.

## 1. Créer le projet Google Cloud

1. Ouvrez <https://console.cloud.google.com/> et connectez-vous avec votre compte Google.
2. En haut de la page, cliquez sur le sélecteur de projet, puis **Nouveau projet**.
3. Nom du projet : `Solfege`. Cliquez sur **Créer**, puis sélectionnez ce projet.

## 2. Activer les deux API

1. Menu ☰ → **API et services** → **Bibliothèque**.
2. Cherchez **Google Drive API**, ouvrez-la, cliquez sur **Activer**.
3. Revenez à la bibliothèque, cherchez **Google Sheets API**, cliquez sur **Activer**.

## 3. Écran de consentement OAuth

1. Menu ☰ → **API et services** → **Écran de consentement OAuth** (parfois appelé « Google Auth Platform »).
2. Cliquez sur **Premiers pas** (ou **Configurer**).
3. Nom de l'application : `Solfège`. Adresse e-mail d'assistance : la vôtre.
4. Type d'utilisateurs (« Audience ») : **Externe**.
5. Coordonnées : votre adresse e-mail. Acceptez les conditions, puis **Créer**.
6. Dans **Audience** → **Utilisateurs tests**, cliquez sur **Ajouter des utilisateurs** et saisissez
   l'adresse Gmail de chaque personne qui utilisera Solfège (la vôtre au minimum).

Tant que l'application reste en mode « Test », seuls ces utilisateurs peuvent se connecter, et Google
affiche un avertissement « Google n'a pas validé cette application » : cliquez sur **Continuer**.
En mode « Test », Google peut aussi redemander la connexion tous les 7 jours : c'est normal.

## 4. Créer l'identifiant client

1. Menu ☰ → **API et services** → **Identifiants** (ou « Clients »).
2. **Créer des identifiants** → **ID client OAuth**.
3. Type d'application : **Application Web**. Nom : `Solfège web`.
4. Dans **Origines JavaScript autorisées**, ajoutez ces deux adresses, exactement (sans barre oblique finale) :
   - `http://localhost:5173`
   - `https://tmarmed.github.io`
5. Laissez « URI de redirection autorisés » vide. Cliquez sur **Créer**.
6. Copiez l'**ID client** : il ressemble à `123456789-abcdef.apps.googleusercontent.com`.

Cet identifiant **n'est pas un secret** : il peut figurer dans le code publié. (Le « code secret du client »
affiché à côté n'est pas utilisé par Solfège : ne le copiez nulle part.)

## 5. Donner l'identifiant à Solfège

**Sur votre ordinateur** — créez le fichier `.env.local` (à la racine du dépôt) contenant une seule ligne :

```
VITE_GOOGLE_CLIENT_ID=123456789-abcdef.apps.googleusercontent.com
```

Puis relancez `npm run dev`.

**Pour le site publié (GitHub Pages)** — dans le dépôt GitHub : **Settings** → **Secrets and variables**
→ **Actions** → onglet **Variables** → **New repository variable** :

- Name : `VITE_GOOGLE_CLIENT_ID`
- Value : votre ID client

La variable sera prise en compte à la prochaine publication du site.

## En cas de problème

- **« Erreur 400 : redirect_uri_mismatch » ou « origin_mismatch »** : l'adresse du site ne figure pas
  dans les « Origines JavaScript autorisées » (étape 4). La modification peut mettre quelques minutes à s'appliquer.
- **« Accès bloqué » / « access_denied »** : votre adresse n'est pas dans les utilisateurs tests (étape 3).
- **Message parlant d'API à activer** : refaites l'étape 2.
- **La fenêtre de connexion ne s'ouvre pas** : autorisez les fenêtres pop-up pour le site.
- Pour essayer sans compte Google : ajoutez `?demo` à la fin de l'adresse du site.

## Ce que Solfège peut voir

Solfège demande l'autorisation « drive.file » : il ne peut lire et modifier **que les fichiers qu'il a
créés lui-même** (le dossier « Solfège » et son contenu), jamais le reste de votre Drive.
Conséquence : ne recréez pas le dossier ou le tableur à la main, Solfège ne les verrait pas.
