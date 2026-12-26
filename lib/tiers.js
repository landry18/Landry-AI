// lib/tiers.js
// Les deux onglets « Standard » / « Pro » que voient les invités ne sont PAS forcément
// deux services différents : si tu n'as qu'une seule base réelle (ex. inferway.ai),
// règle juste API_BASE + API_KEY dans Vercel et les deux onglets l'utiliseront tous
// les deux — la différence entre « standard » et « pro » se fera alors uniquement sur
// les MODÈLES autorisés par invitation (gratuits vs payants), choisis dans /admin.
// Si un jour tu as un vrai deuxième fournisseur pour le niveau « pro », ajoute
// PRO_API_BASE/PRO_API_KEY : ils prennent le dessus seulement pour cet onglet-là.
function tierConfig(id) {
  const fallbackBase = process.env.API_BASE || '';
  const fallbackKey = process.env.API_KEY || '';
  if (id === 'standard') {
    return {
      base: process.env.STANDARD_API_BASE || fallbackBase,
      key: process.env.STANDARD_API_KEY || fallbackKey,
    };
  }
  if (id === 'pro') {
    return {
      base: process.env.PRO_API_BASE || fallbackBase,
      key: process.env.PRO_API_KEY || fallbackKey,
    };
  }
  return null;
}
module.exports = { tierConfig };
