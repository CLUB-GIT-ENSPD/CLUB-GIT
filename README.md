# Club GIT · ENSPD

Application web du Club Génie Informatique & Télécommunications de l'ENSPD.
Le serveur local fournit l'interface React et l'API Express.

## Prérequis

- Node.js 22.12 ou plus récent
- npm

## Installation et démarrage

Depuis la racine du dépôt :

```powershell
npm ci
npm run dev
```

Ouvrir ensuite [http://localhost:3000](http://localhost:3000). Aucune clé Gemini
ni configuration `.env.local` n'est nécessaire pour lancer l'application locale.

## Backend PostgreSQL et accès membre

En production, l'API Express utilise PostgreSQL et refuse de démarrer sans
`DATABASE_URL`. Configurez cette variable sur l'hébergeur du service Node avec
la même base que `Club-GIT-Website`. La connexion reste exclusivement côté
serveur. L'API enregistre son état dans `club_git_app_state` et lit les
candidatures du site public dans `audition_submissions`.

Lors du premier démarrage sur une base sans administrateur actif, configurez
`ADMIN_EMAIL` et `ADMIN_PASSWORD` dans les secrets de l'hébergeur. Le mot de
passe doit contenir au moins 16 caractères. `ADMIN_NAME` et `ADMIN_MATRICULE`
sont facultatifs. Les mots de passe sont stockés avec scrypt. Ne placez jamais
de vraies valeurs dans `.env.example` ni dans le dépôt.

Déployez l'API comme un service Node.js (Node 22 ou supérieur), avec
`npm run build` pour construire l'interface et `npm start` pour démarrer
l'API et le site. Gardez une seule instance Express active : l'état historique
de l'application est stocké dans un document PostgreSQL unique afin de garder
les mises à jour atomiques.

Les candidatures ne créent pas automatiquement de compte. Depuis l'espace
administrateur, vous pouvez lier une candidature à un compte déjà existant,
créer un compte à partir d'une candidature ou créer un membre manuellement.
Le matricule et le pôle sont confirmés par l'administrateur. Le membre reçoit
un lien à usage unique valable 48 heures pour choisir son propre mot de passe.
L'inscription publique directe et les comptes de démonstration visibles sont
désactivés.

Les points débloquent les cinq niveaux existants et leurs avantages non
monétaires. Le seuil d'assiduité de chaque niveau est conservé ; les montants
en FCFA ont été retirés. La validation du compte attribue les 50 points de
bienvenue.

Sans `DATABASE_URL`, le mode développement existant continue d'utiliser
`.data/club_git_db.json`. Ces données locales ne sont pas importées
automatiquement dans PostgreSQL. Pour ouvrir l'espace admin en local, définissez
aussi `ADMIN_EMAIL` et `ADMIN_PASSWORD` dans un fichier `.env.local` ignoré par
Git ; aucun identifiant de démonstration n'est fourni.

## Vérifications

```powershell
npm run lint
npm run build
npm test
```
