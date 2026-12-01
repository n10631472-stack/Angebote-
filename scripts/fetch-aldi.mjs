// Holt die Normalpreise des festen ALDI-SÜD-Sortiments von aldi-sued.de und schreibt sie nach data/regular.json.
// Läuft mit Node 18+:  node scripts/fetch-aldi.mjs   (mit DEBUG=1 werden Details zur Seitenstruktur ausgegeben)
// Nur private Nutzung. Langsam und freundlich: eine Seite nach der anderen mit Pause.

import { writeFile, mkdir } from 'node:fs/promises';

const BASE = 'https://www.aldi-sued.de';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DEBUG = !!process.env.DEBUG;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const toPrice = (s) => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));

// Kategorie-Seiten aus der Sitemap (nur Lebensmittel, Drogerie, Haushalt)
async function categories() {
  const xml = await get(`${BASE}/sitemap_categories.xml`);
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1].trim()));
  const keep = urls.filter((u) => /\/produkte\/[^/]+\/k\/\d+$/.test(new URL(u).pathname));
  return keep.length ? keep : urls.filter((u) => u.includes('/produkte/'));
}

// Produktkacheln aus einer Kategorieseite lesen.
// Versuch 1: JSON-LD (schema.org Product / ItemList). Versuch 2: Links auf /produkt/ mit Preis im Kacheltext.
function parseTiles(html, catName) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const list = [].concat(j['@graph'] || j).flatMap((x) => x.itemListElement ? x.itemListElement.map((e) => e.item || e) : [x]);
      for (const p of list) {
        if (p['@type'] !== 'Product') continue;
        const offer = [].concat(p.offers || [])[0] || {};
        if (offer.price) out.push({ name: p.name, brand: p.brand?.name || p.brand || '', price: toPrice(offer.price), url: p.url || offer.url || '', description: '' });
      }
    } catch { /* weiter */ }
  }
  if (out.length) return out;

  // Kacheln: alles zwischen zwei Produktlinks gilt als eine Kachel
  const links = [...html.matchAll(/href="(\/produkt\/[^"#?]+)"/g)];
  const seen = new Set();
  for (let i = 0; i < links.length; i++) {
    const url = links[i][1];
    if (seen.has(url)) continue;
    seen.add(url);
    let j = i + 1;
    while (j < links.length && links[j][1] === url) j++;
    const chunk = html.slice(links[i].index, j < links.length ? links[j].index : links[i].index + 6000);
    const t = text(chunk);
    if (/Verfügbar ab|Aktion|€\s*¹|€¹/.test(t)) continue; // Aktionsartikel überspringen, die kommen über Marktguru
    const prices = [...t.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*€(?!\s*\/)/g)].filter((m) => !/\(\s*$/.test(t.slice(0, m.index)));
    if (!prices.length) continue;
    const last = prices[prices.length - 1];
    const unit = (t.match(/\(([\d.,]+\s*€\s*\/\s*[^)]+)\)/) || [])[1] || '';
    // Name: Teil des Slugs ohne Produktnummer, schöner aus dem Text falls möglich
    const slugName = url.split('/').pop().replace(/-\d{6,}$/, '').replace(/-/g, ' ');
    const before = t.slice(0, last.index).replace(/\([^)]*€[^)]*\)/g, '').replace(/^(Kühlung|Tiefkühlung|Regional verfügbar|Neu)\s+/g, '').trim();
    out.push({ name: before.slice(0, 120) || slugName, brand: '', price: toPrice(last[1]), url: BASE + url, description: unit });
  }
  return out;
}

const cats = await categories();
console.log(`${cats.length} Kategorien gefunden`);
if (DEBUG) console.log(cats.slice(0, 15).join('\n'));

const items = new Map();
let pages = 0;
for (const cat of cats) {
  const catName = decodeURIComponent(new URL(cat).pathname.split('/')[2] || '').replace(/-/g, ' ');
  for (let page = 1; page <= 40; page++) {
    let html;
    try { html = await get(page === 1 ? cat : `${cat}?page=${page}`); } catch (e) { console.warn(e.message); break; }
    pages++;
    if (DEBUG && pages === 1) {
      console.log('--- DEBUG Seitenlänge', html.length);
      console.log('--- script-Typen:', [...new Set([...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1].trim()))].slice(0, 15));
      const k = html.indexOf('/produkt/');
      console.log('--- Ausschnitt um ersten Produktlink:\n', html.slice(Math.max(0, k - 500), k + 2500));
    }
    const tiles = parseTiles(html, catName);
    let added = 0;
    for (const t of tiles) {
      const key = t.url || t.name;
      if (!items.has(key)) { items.set(key, { store: 'Aldi Süd', category: catName, ...t }); added++; }
    }
    if (DEBUG && page === 1) console.log(`${catName}: ${tiles.length} Kacheln, Beispiel:`, tiles[0]);
    await sleep(700);
    if (!added || !html.includes(`page=${page + 1}`)) break;
  }
  if (DEBUG && pages > 25) break;
}

await mkdir('data', { recursive: true });
const out = { store: 'Aldi Süd', fetchedAt: new Date().toISOString(), source: 'aldi-sued.de', items: [...items.values()] };
if (out.items.length < 50) {
  console.error(`Nur ${out.items.length} Produkte gefunden, data/regular.json wird nicht überschrieben.`);
  process.exit(DEBUG ? 0 : 1);
}
await writeFile('data/regular.json', JSON.stringify(out));
console.log(`Fertig: ${out.items.length} Normalpreise aus ${pages} Seiten gespeichert.`);
