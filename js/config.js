
// ================= Config =================
export const BBOX = [-41.322, 174.770, -41.303, 174.788];   // S, W, N, E — Newtown, Wellington
export const ORIGIN = { lat: -41.3127, lon: 174.7790 };      // near Riddiford St
export const MARGIN = 900;                                   // terrain (hills) beyond the map area, metres
export const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export const isTouch = matchMedia('(pointer: coarse)').matches;
export const $ = id => document.getElementById(id);
export const setStatus = m => { const s = $('status'); if (s) s.textContent = m; };

// ================= Projection =================
export const EARTH_R = 6378137, D2R = Math.PI / 180, cosLat = Math.cos(ORIGIN.lat * D2R);
export const toXZ = (lat, lon) => [(lon - ORIGIN.lon) * D2R * EARTH_R * cosLat, -(lat - ORIGIN.lat) * D2R * EARTH_R];
export const toLatLon = (x, z) => [ORIGIN.lat - z / EARTH_R / D2R, ORIGIN.lon + x / (EARTH_R * cosLat) / D2R];
export const [bS, bW, bN, bE] = BBOX;
export const [inMinX, inMinZ] = toXZ(bN, bW), [inMaxX, inMaxZ] = toXZ(bS, bE);
export const IN = { minX: inMinX, maxX: inMaxX, minZ: inMinZ, maxZ: inMaxZ, w: inMaxX - inMinX, d: inMaxZ - inMinZ };
export const OUT = { minX: IN.minX - MARGIN, maxX: IN.maxX + MARGIN, minZ: IN.minZ - MARGIN, maxZ: IN.maxZ + MARGIN };
