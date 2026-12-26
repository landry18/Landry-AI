# Landry AI — déploiement GitHub + Vercel + Upstash

## 1. Structure
```
/                index.html, app.js, sw.js, manifest.webmanifest, icon.svg  (l'app, servie à / et /invite)
/admin           tableau de bord (servi à /admin)
/api/guest/*     routes du mode invité (login, heartbeat, models, chat…)
/api/proxy/*     passerelle CORS pour le mode normal (clé perso)
/api/admin/*     routes protégées du tableau de bord
/lib             code partagé par les routes /api
```

## 2. Préparer Upstash
1. Sur https://console.upstash.com → crée une base **Redis** (région proche de tes utilisateurs).
2. Onglet **REST API** de cette base → note `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`.

## 3. Variables d'environnement à mettre dans Vercel
Project Settings → Environment Variables (voir aussi `.env.example`) :

| Variable | Rôle |
|---|---|
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | connexion à ta base Upstash |
| `SESSION_SECRET` | chaîne aléatoire longue (ex. `openssl rand -hex 32`) pour signer les cookies |
| `ADMIN_PASSWORD` | mot de passe pour ouvrir `/admin` |
| `API_BASE`, `API_KEY` | ton accès réel (jamais vu par les invités) — ex. `https://api.inferway.ai/v1` |
| `PRO_API_BASE`, `PRO_API_KEY` *(optionnel)* | seulement si tu as un **vrai second fournisseur** pour l'onglet « Pro » ; sinon laisse vide, `API_BASE`/`API_KEY` servent aux deux onglets |
| `GUEST_MAX_DEVICES` *(optionnel)* | plafond global d'appareils invités actifs (défaut 10) |

La base doit pointer vers une API compatible OpenAI (elle doit répondre sur `<base>/models`
et `<base>/chat/completions`). Avec une seule base réelle, les onglets « Standard » et
« Pro » que voient les invités pointent vers **le même** fournisseur : c'est la liste de
modèles autorisés par invitation (dans `/admin`) qui fait la différence — par exemple
limiter un code à des modèles gratuits plutôt qu'aux modèles payants.

## 4. Déployer
1. Pousse ce dossier dans un repo GitHub.
2. Sur vercel.com → **Add New → Project** → importe le repo.
3. Renseigne les variables ci-dessus → **Deploy**.
4. Une fois en ligne :
   - l'app normale est sur `https://<ton-projet>.vercel.app/`
   - le mode invité est sur `.../invite` (ou un lien `.../invite?code=XXXX` généré depuis le dashboard)
   - le tableau de bord est sur `.../admin`

## 5. Premiers pas dans le dashboard
Va sur `/admin`, entre `ADMIN_PASSWORD`, puis dans « Créer un lien / code d'invitation » :
- **Code commun** = un seul code que tu partages à plusieurs personnes (pas de quota perso, juste un plafond d'appareils).
- **Nommé** = un code pour une seule personne, avec un quota de tokens dédié.

Le bouton « Lien » copie `https://.../invite?code=XXXX` : la personne qui l'ouvre est connectée
automatiquement, sans taper le code.

## 6. Limites connues (à garder en tête)
- Un « appareil » invité = un cookie navigateur. Si la personne efface ses cookies ou se
  déconnecte puis se reconnecte, un nouvel appareil est compté (le quota, lui, reste attaché
  au code, pas à l'appareil — seul le total `tokensUsedTotal` par appareil sert à l'affichage
  de la barre de quota côté invité).
- Les badges de quota par modèle (`gratuit · quota X/jour`) dépendent du format exact renvoyé
  par `STANDARD_API_BASE`/`PRO_API_BASE` sur `/models`. Si rien ne s'affiche pour un modèle
  pourtant gratuit, regarde `lib/normalizeModel.js` : ajoute le nom de champ que ton
  fournisseur utilise réellement dans la liste `pickNum(...)`.
- Le pack gratuit de Vercel coupe une fonction après 60 s (`vercel.json` fixe `maxDuration: 60`
  pour les routes de chat en streaming) ; passe en plan Pro et augmente cette valeur si tes
  réponses dépassent cette durée.
