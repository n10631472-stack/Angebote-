// Holt die aktuellen Wochenangebote für eine PLZ und schreibt sie nach data/offers.json.
// Läuft ohne Abhängigkeiten mit Node 18+:  node scripts/fetch-offers.mjs 73568
// Quelle: inoffizielle Marktguru-Schnittstelle (nur für private Nutzung, Grauzone).

import { writeFile, mkdir } from 'node:fs/promises';

const ZIP = process.argv[2] || process.env.ZIP_CODE || '73568';

// Marktguru-Kennungen der sechs Märkte -> Anzeigename in der App
const STORES = {
  'aldi-sued': 'Aldi Süd',
  'lidl': 'Lidl',
  'kaufland': 'Kaufland',
  'netto-marken-discount': 'Netto',
  'norma': 'Norma',
  'penny': 'Penny',
};

// Suchbegriffe, mit denen das Angebotssortiment abgedeckt wird.
const TERMS = [
  '', 'obst', 'gemüse', 'tomaten', 'gurke', 'paprika', 'zwiebeln', 'kartoffeln', 'karotten', 'salat',
  'äpfel', 'bananen', 'trauben', 'orangen', 'mandarinen', 'beeren', 'avocado', 'pilze',
  'milch', 'butter', 'käse', 'joghurt', 'quark', 'sahne', 'eier', 'margarine',
  'fleisch', 'hähnchen', 'hackfleisch', 'schwein', 'rind', 'wurst', 'schinken', 'salami', 'fisch', 'lachs',
  'brot', 'brötchen', 'toast', 'nudeln', 'reis', 'mehl', 'zucker', 'öl', 'kaffee', 'tee', 'müsli',
  'schokolade', 'kekse', 'chips', 'süßigkeiten', 'eis', 'pizza', 'tiefkühl',
  'wasser', 'saft', 'cola', 'bier', 'wein', 'limonade',
  'waschmittel', 'spülmittel', 'toilettenpapier', 'küchenrolle', 'shampoo', 'duschgel', 'zahnpasta',
  'windeln', 'katzenfutter', 'hundefutter', 'konserven', 'soße', 'gewürze', 'honig', 'marmelade',
];

async function getKeys() {
  const res = await fetch('https://www.marktguru.de/', { headers: { 'user-agent': 'Mozilla/5.0' } });
  const html = await res.text();
  const matches = [...html.matchAll(/<script\s+type="application\/json">(.*?)<\/script>/gs)];
  for (const m of matches.reverse()) {
    try {
      const cfg = JSON.parse(m[1]);
      if (cfg?.config?.apiKey) return { apiKey: cfg.config.apiKey, clientKey: cfg.config.clientKey };
    } catch { /* nächster Block */ }
  }
  throw new Error('Keine Zugangsschlüssel auf marktguru.de gefunden (Seite hat sich evtl. geändert).');
}

async function search(keys, q) {
  const url = new URL('https://api.marktguru.de/api/v1/offers/search');
  url.search = new URLSearchParams({ as: 'web', q, limit: '1000', offset: '0', zipCode: ZIP });
  const res = await fetch(url, {
    headers: { 'x-apikey': keys.apiKey, 'x-clientkey': keys.clientKey, 'user-agent': 'Mozilla/5.0' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} für "${q}"`);
  const data = await res.json();
  return data.results || [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const keys = await getKeys();
const byId = new Map();
const seenRetailers = new Set();
for (const term of TERMS) {
  try {
    const results = await search(keys, term);
    for (const o of results) {
      (o.advertisers || []).forEach((a) => seenRetailers.add(a.uniqueName));
      const adv = (o.advertisers || []).find((a) => STORES[a.uniqueName]);
      if (!adv || byId.has(o.id)) continue;
      const v = (o.validityDates || [])[0] || {};
      byId.set(o.id, {
        id: o.id,
        store: STORES[adv.uniqueName],
        name: o.product?.name || '',
        brand: o.brand?.name || '',
        description: o.description || '',
        category: (o.categories || []).map((c) => c.name).join(', '),
        price: o.price,
        oldPrice: o.oldPrice ?? null,
        referencePrice: o.referencePrice ?? null,
        unit: o.unit?.shortName || '',
        validFrom: v.from || null,
        validTo: v.to || null,
        image: `https://mg2de.b-cdn.net/api/v1/offers/${o.id}/images/default/0/small.jpg`,
        loyalty: !!o.requiresLoyalityMembership,
      });
    }
    console.log(`"${term}": ${results.length} Treffer, gesamt ${byId.size}`);
  } catch (e) {
    console.warn(e.message);
  }
  await sleep(800); // freundlich bleiben
}

await mkdir('data', { recursive: true });
const out = { zipCode: ZIP, fetchedAt: new Date().toISOString(), source: 'marktguru', offers: [...byId.values()] };
await writeFile('data/offers.json', JSON.stringify(out));
console.log('Gesehene Märkte:', [...seenRetailers].sort().join(', '));
console.log(`Fertig: ${out.offers.length} Angebote gespeichert.`);
