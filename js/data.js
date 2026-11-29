import { OVERPASS, setStatus } from './config.js';

// ================= Data loading =================
// 1. data/newtown-osm.json — baked into the repo by the "Bake map data" GitHub Action (fast, no live server)
// 2. a copy cached on this device from an earlier visit
// 3. the live Overpass API (slow: 10–60 s), which is then cached for next time
const CACHE = 'newtown-osm-v1', CACHE_KEY = new URL('data/live-osm.json', location.href).href;

export async function loadOSM() {
  try {
    const r = await fetch('data/newtown-osm.json', { cache: 'no-cache' });
    if (r.ok) return (await r.json()).elements;
  } catch (e) { console.warn('no baked map', e); }

  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(CACHE_KEY);
  if (hit) return (await hit.json()).elements;

  setStatus('Downloading the Newtown map (first visit can take up to a minute)…');
  const q = await (await fetch('data/query.overpassql')).text();
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q) });
      if (!r.ok) continue;
      const text = await r.text();
      cache?.put(CACHE_KEY, new Response(text, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
      return JSON.parse(text).elements;
    } catch (e) { console.warn(url, e); }
  }
  throw new Error('Could not reach the OpenStreetMap (Overpass) server');
}
