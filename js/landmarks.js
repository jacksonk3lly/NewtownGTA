import * as THREE from 'three';
import { buckets } from './textures.js';

// ================= Hand-tuned landmarks =================
// Keyed by OpenStreetMap way id. Each entry describes a building's facade as horizontal bands
// (heights in metres above the highest ground under it), plus optional signs.
// The total height comes from the LiDAR when baked, otherwise `height`.
//   band: [from, to, material, metres per texture repeat across, metres per repeat up, tint]
//   'top' in a band means the building's full height.
const TERRA = '#ffffff', GLASS = '#ffffff', CONCRETE = '#e4e1da';
export const LANDMARKS = {
  // Wellington Regional Hospital (2009): terracotta rainscreen podium, glass curtain walls above
  1155346744: { name: 'Main Hospital Building', height: 27, bands: [[0, 8, 'terra', 3, 3, TERRA], [8, -1.2, 'glass', 3, 3.8, GLASS], [-1.2, 'top', 'terra', 3, 3, TERRA]],
    signs: [{ text: 'Wellington Regional Hospital', bg: '#f4f2ee', fg: '#1d4f7a', big: true }] },
  956058555: { name: 'Emergency Department', height: 9, bands: [[0, 4.5, 'terra', 3, 3, TERRA], [4.5, 'top', 'glass', 3, 3.8, GLASS]],
    signs: [{ text: 'Te Pae Tiaki Emergency Department', bg: '#c8102e', fg: '#ffffff', big: true }] },
  561924154: { name: 'Clinical Services Block', height: 40, bands: [[0, 'top', 'big', 4, 3.6, CONCRETE]] },
  956058589: { name: 'Ward Support Block', height: 36, bands: [[0, 'top', 'big', 4, 3.6, CONCRETE]] },
  1155361067: { name: 'Grace Neill Block', height: 36, bands: [[0, 'top', 'big', 4, 3.6, '#ede6d8']] },
};

// Build a landmark's walls; returns the roof height (absolute) or null if this id isn't a landmark.
export function buildLandmark(r, lidarTop, walls, flatRoof) {
  const L = LANDMARKS[r.id];
  if (!L) return null;
  const g = r.gMax, H = lidarTop ? Math.max(4, lidarTop - g) : L.height, top = g + H;
  const at = v => v === 'top' ? top : v < 0 ? top + v : g + v;
  L.bands.forEach(([a, b, mat, us, vs, tint], i) => {
    const y0 = i === 0 ? r.gMin - 0.6 : at(a), y1 = at(b);
    if (y1 > y0) walls(buckets[mat], r.pts, y0, g, y1, us, vs, new THREE.Color(tint));
  });
  flatRoof(buckets.flat, r.pts, top, new THREE.Color(L.roof || '#cfcbc3'));
  for (const s of L.signs || []) r.pois.push({ x: r.cx, z: r.cz, name: s.text, tags: {}, brand: { sign: s.bg, text: s.fg }, big: s.big });
  r.kind = 'landmark';
  return top;
}
