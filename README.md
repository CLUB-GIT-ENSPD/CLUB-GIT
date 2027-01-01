# Club GIT · ENSPD

Application web du Club Génie Informatique & Télécommunications de l'ENSPD.
Le serveur local fournit l'interface React et l'API Express.

## Prérequis

- Node.js 24.x (requis par la bibliothèque de signature aveugle)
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

En production sur Vercel, l'API Express est exposée par les fonctions Vercel
dans `api/`. Configurez `DATABASE_URL` dans les variables d'environnement du
projet CLUB-GIT (Production et Preview si nécessaire), avec la même base Neon
que `Club-GIT-Website`. Les deux projets Vercel ne partagent pas leurs variables
d'environnement automatiquement. `POSTGRES_URL` et les autres variables Neon
reconnues sont également acceptées. Redéployez après avoir ajouté ou modifié les
variables. La connexion reste exclusivement côté serveur. L'API enregistre son
état dans `club_git_app_state` et lit les candidatures du site public dans
`audition_submissions`.

Lors du premier démarrage sur une base sans administrateur actif, configurez
`ADMIN_EMAIL` et `ADMIN_PASSWORD` dans les variables d'environnement du projet
Vercel. Le mot de passe doit contenir au moins 16 caractères. `ADMIN_NAME` et
`ADMIN_MATRICULE` sont facultatifs. Les mots de passe sont stockés avec scrypt.
Ne placez jamais de vraies valeurs dans `.env.example` ni dans le dépôt.

La configuration Vercel construit l'interface avec `npm run build` et route
les requêtes `/api/*` vers des fonctions Node.js. Chaque requête recharge l'état
PostgreSQL courant. Les écritures utilisent une révision atomique ; si deux
écritures concurrentes entrent en conflit, l'API renvoie `409` pour éviter
d'écraser silencieusement des données. L'état métier reste stocké dans un seul
document JSONB ; pour un usage fortement concurrent, il faudra migrer vers des
tables relationnelles.

Les candidatures ne créent pas automatiquement de compte. Depuis l'espace
administrateur, vous pouvez lier une candidature à un compte déjà existant,
créer un compte à partir d'une candidature ou créer un membre manuellement.
Le matricule et le pôle sont confirmés par l'administrateur. Le membre reçoit
un lien à usage unique valable 48 heures pour choisir son propre mot de passe.
L'inscription publique directe et les comptes de démonstration visibles sont
désactivés.

Les projets, tâches et événements ne sont plus préchargés avec des exemples.
Le président ou les membres qui disposent des autorisations correspondantes les
gèrent dans « Gestion des contenus ». Une demande pour
rejoindre un projet reste en attente jusqu'à son approbation ; seuls les membres
approuvés et le responsable du projet peuvent être choisis pour ses tâches.
Un événement lié à un projet est réservable uniquement par ses membres approuvés
et son responsable. Les événements généraux restent ouverts aux membres actifs.

## Notifications Web Push

Le centre de notifications conserve les alertes dans l’application. Les membres
peuvent régler séparément les alertes de nouveaux projets et d’événements,
personnaliser leur titre et leur message avec `{title}` et `{date}`, et choisir
de recevoir des notifications push sur leurs appareils.

Pour activer l’envoi push, générez une paire VAPID avec
`npx web-push generate-vapid-keys`, puis configurez les variables suivantes dans
`.env.local` en développement ou dans les paramètres d’environnement Vercel :

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` (à garder secrète)
- `VAPID_SUBJECT` (par exemple `mailto:admin@votre-domaine.cm`)

Les notifications push nécessitent HTTPS et l’autorisation du navigateur.
Sur iPhone/iPad, l’application doit être ajoutée à l’écran d’accueil et la
version d’iOS doit prendre en charge les notifications Web Push.

Les points débloquent les cinq niveaux existants et leurs avantages non
monétaires. Le seuil d'assiduité de chaque niveau est conservé ; les montants
en FCFA ont été retirés. La validation du compte attribue les 50 points de
bienvenue. Les points d'une tâche ne sont attribués qu'une seule fois, à sa
première transition vers « terminé », même si son statut est ensuite réouvert.

## Scrutins anonymes

Configurez également `ELECTION_KEY_ENCRYPTION_KEY` dans les variables
d’environnement Vercel. Générez-la une seule fois avec
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`,
stockez-la dans Vercel et conservez une copie sécurisée : les clés privées des
scrutins sont chiffrées en AES-256-GCM dans PostgreSQL et ne peuvent pas être
récupérées si cette variable est perdue.

Les membres actifs se connectent pour obtenir un droit de vote à usage unique.
Une signature aveugle (RFC 9474) sépare l’émission de ce droit du dépôt du
bulletin : PostgreSQL conserve séparément l’éligibilité du membre et le choix
anonyme, sans identifiant de membre ni horodatage dans la table des bulletins.
Les résultats ne sont affichés qu’après la clôture du scrutin. La gestion des
scrutins est réservée aux comptes autorisés avec `manage_elections`.

L’application n’associe pas l’identité au bulletin, mais l’hébergeur peut
traiter des métadonnées réseau comme l’adresse IP et l’heure des requêtes. Le
vote n’est donc pas une garantie d’anonymat contre l’infrastructure
d’hébergement elle-même. La bibliothèque cryptographique est chargée à la
demande, uniquement lors de l’émission ou du dépôt d’un vote.

## Rôles et autorisations

Les quatre rôles servent de profils initiaux : membre (aucun droit de gestion),
chef de projet (gestion des tâches de ses propres projets), censeur (présences,
discipline et annuaire) et président (`admin`, accès complet). Le président peut
ajuster, pour chaque compte non-admin, les autorisations relatives aux comptes,
projets, tâches, événements, scrutins, présences, discipline, points,
statistiques et annuaire, lors de sa création ou depuis « Utilisateurs & Rôles ». Les autorisations
personnalisées remplacent le profil par défaut du rôle. Le rôle `admin` est
réservé au compte président provisionné ; il ne peut pas être créé depuis le
formulaire des membres ni limité par la checklist. Les vérifications sont faites
par l'API en plus des restrictions d'interface.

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
