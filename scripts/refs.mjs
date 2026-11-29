#!/usr/bin/env node
// Gather real-world reference material for a place: photos with licence + attribution, and OSM tags.
//   node scripts/refs.mjs --name newtown-library --lat -41.31340 --lon 174.78057 --radius 120 [--q "Newtown Library"] [--osm 553203247] [--max 25] [--width 1280]
// Writes refs/<name>/ (images + refs.json manifest). Sources, in order:
//   1. Wikimedia Commons geosearch (+ optional text search --q)   no key needed
//   2. Mapillary street-level images (graph.mapillary.com)          needs MAPILLARY_TOKEN env var, skipped without it
//   3. OSM tags of the building (Overpass; wikidata / wikimedia_commons tags pull in their images too)
// Google Street View is deliberately NOT used (terms of service forbid scraping it).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const a = Object.fromEntries(process.argv.slice(2).reduce((o, s, i, all) => { if (s.startsWith('--')) o.push([s.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]); return o; }, []));
if (!a.name || !a.lat || !a.lon) { console.error('usage: refs.mjs --name <dir> --lat <n> --lon <n> [--radius m] [--q text] [--osm wayId] [--max n] [--width px]'); process.exit(1); }
const lat = +a.lat, lon = +a.lon, radius = Math.min(+a.radius || 150, 10000), max = +a.max || 25, width = +a.width || 1280;
const dir = path.join(root, 'refs', a.name); fs.mkdirSync(dir, { recursive: true });
const UA = { 'user-agent': 'NewtownGTA-refs/1.0 (https://github.com/jacksonk3lly/NewtownGTA; reference gathering)' };
const j = async (url, opt) => { const r = await fetch(url, { headers: UA, ...opt }); if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 90)}`); return r.json(); };
const strip = s => (s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
const manifest = { name: a.name, lat, lon, radius, gathered: new Date().toISOString(), sources: {}, osm: null, images: [] };
const slug = s => s.replace(/^File:/, '').replace(/\.(jpe?g|png)$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 80);
async function save(url, file) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(r.status); fs.writeFileSync(path.join(dir, file), Buffer.from(await r.arrayBuffer())); }

// ---- 1. Wikimedia Commons ----
async function commons() {
  const api = 'https://commons.wikimedia.org/w/api.php', titles = new Map();
  const geo = await j(`${api}?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=${Math.min(radius, 10000)}&gsnamespace=6&gslimit=50&format=json&origin=*`);
  for (const g of geo.query.geosearch) titles.set(g.title, { dist: Math.round(g.dist), via: 'geosearch' });
  if (a.q) {
    const s = await j(`${api}?action=query&list=search&srsearch=${encodeURIComponent(a.q)}&srnamespace=6&srlimit=30&format=json&origin=*`);
    for (const g of s.query.search) if (!titles.has(g.title)) titles.set(g.title, { via: 'search' });
    const cat = await j(`${api}?action=query&list=categorymembers&cmtitle=${encodeURIComponent('Category:' + a.q)}&cmtype=file&cmlimit=30&format=json&origin=*`).catch(() => null);
    for (const g of cat?.query?.categorymembers || []) if (!titles.has(g.title)) titles.set(g.title, { via: 'category' });
  }
  manifest.sources.commons = { candidates: titles.size };
  const list = [...titles.keys()].slice(0, 50), out = [];
  for (let i = 0; i < list.length; i += 25) {
    const r = await j(`${api}?action=query&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=${width}&titles=${encodeURIComponent(list.slice(i, i + 25).join('|'))}&format=json&origin=*`);
    for (const p of Object.values(r.query.pages)) {
      const ii = p.imageinfo?.[0]; if (!ii || !/^image\/(jpeg|png)/.test(ii.mime)) continue;
      const m = ii.extmetadata || {};
      out.push({ title: p.title, ...titles.get(p.title), url: ii.thumburl || ii.url, page: ii.descriptionurl, w: ii.thumbwidth || ii.width, h: ii.thumbheight || ii.height,
        licence: strip(m.LicenseShortName?.value), licenceUrl: m.LicenseUrl?.value || '', author: strip(m.Artist?.value), credit: strip(m.Credit?.value),
        description: strip(m.ImageDescription?.value).slice(0, 300), date: strip(m.DateTimeOriginal?.value) });
    }
  }
  return out.sort((x, y) => (x.dist ?? 1e9) - (y.dist ?? 1e9)).slice(0, max).map(x => ({ source: 'wikimedia-commons', ...x }));
}

// ---- 2. Mapillary ----
async function mapillary() {
  const tok = process.env.MAPILLARY_TOKEN;
  if (!tok) { manifest.sources.mapillary = { skipped: 'MAPILLARY_TOKEN not set' }; return []; }
  const d = radius / 111320, dl = d / Math.cos(lat * Math.PI / 180);
  const r = await j(`https://graph.mapillary.com/images?access_token=${tok}&fields=id,captured_at,compass_angle,geometry,thumb_2048_url,creator&bbox=${lon - dl},${lat - d},${lon + dl},${lat + d}&limit=${max}`);
  return (r.data || []).filter(i => i.thumb_2048_url).map(i => ({ source: 'mapillary', title: 'mapillary-' + i.id, url: i.thumb_2048_url, page: `https://www.mapillary.com/app/?pKey=${i.id}`,
    licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', author: i.creator?.username || 'Mapillary contributor', compass: Math.round(i.compass_angle), date: new Date(i.captured_at).toISOString().slice(0, 10) }));
}

// ---- 3. OSM tags ----
async function osm() {
  const sel = a.osm ? `way(${+a.osm});` : `way(around:${Math.min(radius, 60)},${lat},${lon})[building];`;
  const q = `[out:json][timeout:25];(${sel});out tags center;`;
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const r = await j(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { ...UA, 'content-type': 'application/x-www-form-urlencoded' } }); return r.elements.map(e => ({ id: e.id, tags: e.tags })); }
    catch (e) { manifest.sources.osm = { error: String(e) }; }
  }
  return [];
}

const step = async (k, f) => { try { const r = await f(); manifest.sources[k] = { ...manifest.sources[k], ok: true, images: r?.length }; return r; } catch (e) { manifest.sources[k] = { ok: false, error: String(e.message || e) }; console.log(`${k}: FAILED ${e.message || e}`); return []; } };
const imgs = [...await step('commons', commons), ...await step('mapillary', mapillary)];
manifest.osm = await step('osm', osm);
const wc = (manifest.osm || []).map(e => e.tags?.wikimedia_commons).filter(Boolean);
if (wc.length) console.log('OSM wikimedia_commons tag(s):', wc.join(', '), '(add via --q if not already found)');
let n = 0;
for (const im of imgs) {
  const file = String(++n).padStart(2, '0') + '-' + slug(im.title) + (/\.png$/i.test(im.title) ? '.png' : '.jpg');
  try { await save(im.url, file); manifest.images.push({ file, ...im }); console.log(file, '|', im.licence, '|', im.author); } catch (e) { console.log('skip', im.title, e.message); }
}
fs.writeFileSync(path.join(dir, 'refs.json'), JSON.stringify(manifest, null, 1));
console.log(`refs/${a.name}/refs.json: ${manifest.images.length} images; sources:`, JSON.stringify(manifest.sources));
