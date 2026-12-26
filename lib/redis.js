// lib/redis.js
// Client Upstash Redis (API REST) — fonctionne dans les fonctions serverless Vercel
// (pas de connexion TCP persistante nécessaire). Variables d'env à définir dans
// le projet Vercel : UPSTASH_REDIS_REST_URL et UPSTASH_REDIS_REST_TOKEN
// (visibles dans ton dashboard Upstash → onglet REST API).
const { Redis } = require('@upstash/redis');

let client = null;
function redis() {
  if (!client) client = Redis.fromEnv();
  return client;
}
module.exports = { redis };
