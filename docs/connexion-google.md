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
En mode « Test », Google peut aussi redemander l'autorisation au bout de 7 jours.

### 3 bis. Sortir du mode « Test » (recommandé)

Solfège ne demande que des autorisations « non sensibles » (les fichiers qu'il crée lui-même dans le
Drive, l'adresse e-mail et le nom). Google n'exige donc pas de vérification pour publier l'application.

1. **Google Auth Platform** (ou « Écran de consentement OAuth ») → **Audience**.
2. Sous « État de publication : Test », cliquez sur **Publier l'application**, puis confirmez.
3. N'ajoutez **pas de logo** dans « Branding » : un logo déclenche une vérification par Google.

Effets : plus de limite de 7 jours, plus besoin d'ajouter chaque utilisateur dans « Utilisateurs tests ».

## 4. Créer l'identifiant client

1. Menu ☰ → **API et services** → **Identifiants** (ou « Clients »).
2. **Créer des identifiants** → **ID client OAuth**.
3. Type d'application : **Application Web**. Nom : `Solfège web`.
4. Dans **Origines JavaScript autorisées**, ajoutez ces deux adresses, exactement (sans barre oblique finale) :
   - `http://localhost:5173`
   - `https://solfeges.netlify.app`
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

**Pour le site publié (Netlify)** — l'identifiant est écrit dans `netlify.toml`
(`VITE_GOOGLE_CLIENT_ID`). Il est pris en compte à chaque publication.

## Rester connecté

- Une fois connecté sur un appareil, Solfège s'ouvre directement les fois suivantes, sans écran de
  connexion, même après avoir fermé l'onglet ou l'application.
- Par sécurité, Google limite chaque autorisation à **une heure**. Une application sans serveur ne peut
  pas la prolonger toute seule : le navigateur bloque toute fenêtre Google qui ne vient pas d'un toucher.
  Après une heure, Solfège affiche donc directement la page de connexion, par-dessus l'application :
  un toucher sur « Se connecter avec Google » (la fenêtre Google s'ouvre et se referme seule, sans
  mot de passe) et l'on reprend là où l'on en était. Pendant l'utilisation, ce renouvellement se fait
  aussi tout seul sur n'importe quel toucher.
- « Se déconnecter » efface la session de cet appareil.

## En cas de problème

- **« Erreur 400 : redirect_uri_mismatch » ou « origin_mismatch »** : l'adresse du site ne figure pas
  dans les « Origines JavaScript autorisées » (étape 4). La modification peut mettre quelques minutes à s'appliquer.
- **« Accès bloqué » / « access_denied »** : votre adresse n'est pas dans les utilisateurs tests (étape 3),
  ou publiez l'application (étape 3 bis).
- **Message parlant d'API à activer** : refaites l'étape 2.
- **La fenêtre de connexion ne s'ouvre pas** : autorisez les fenêtres pop-up pour le site.
- Pour essayer sans compte Google : ajoutez `?demo` à la fin de l'adresse du site.

## Ce que Solfège peut voir

Solfège demande l'autorisation « drive.file » : il ne peut lire et modifier **que les fichiers qu'il a
créés lui-même** (le dossier « Solfège » et son contenu), jamais le reste de votre Drive.
Conséquence : ne recréez pas le dossier ou le tableur à la main, Solfège ne les verrait pas.
