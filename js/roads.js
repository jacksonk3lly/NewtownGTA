import * as THREE from 'three';
import { IN, toXZ } from './config.js';
import { addToGrid, isClosed, nearby } from './geom.js';
import { canvasTex, scene } from './render.js';
import { heightAt } from './terrain.js';
import { Px, mix, ramp, rng } from './textures.js';

// ================= Ground: roads, footpaths, parks painted onto the terrain =================
export const ROAD_W = { primary: 13, secondary: 12, tertiary: 10.5, residential: 8.5, unclassified: 7.5, living_street: 6,
  service: 3.5, footway: 1.8, path: 1.6, steps: 1.6, pedestrian: 4, cycleway: 2 };
export const FOOT = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'track', 'bridleway']);
// ---- 256 px seeded ground patterns, painted per pixel and used as repeating canvas patterns ----
function turf(P, a, b, dirt, dirtCol = [126, 108, 78]) {
  const N = P.noise(96, 96, 4), F = P.noise(16, 16, 2);
  P.map(0, 0, P.w, P.h, (x, y, c) => {
    const p = y * P.w + x; let col = mix(a, b, ramp(N[p], 0.3, 0.72));
    col = mix(col, dirtCol, ramp(F[p] * 0.45 + N[p] * 0.55, 0.62, 0.76) * dirt);
    c[0] = col[0]; c[1] = col[1]; c[2] = col[2];
  });
  P.grain(0.16);
  for (let k = 0; k < 500; k++) P.rect(P.R(P.w), P.R(P.h), 2, 2, P.pick([[a[0] * 0.7, a[1] * 0.72, a[2] * 0.7], [b[0] * 1.1, b[1] * 1.08, b[2] * 1.05], dirtCol]), P.R(0.3, 0.7));
}
const GROUND = {
  grass: [[112, 140, 74], [142, 152, 88], 0.8, '#7d9856'],
  park: [[104, 146, 68], [140, 166, 88], 0.45, '#86a85c'],
  pitch: [[116, 158, 78], [140, 172, 92], 0.25, '#94bc66'],
  bush: [[46, 70, 40], [80, 102, 56], 0.3, '#4d6c37'],
};
function patternFor(g, kind, seed) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const P = new Px(256, 256, seed), G = GROUND[kind];
  if (G) {
    turf(P, G[0], G[1], G[2], kind === 'bush' ? [40, 46, 30] : undefined);
    if (kind === 'bush') for (let k = 0; k < 160; k++) P.blob(P.R(256), P.R(256), P.R(2, 6), P.pick([[30, 46, 28], [62, 86, 44], [96, 104, 60]]), P.R(0.4, 0.8), 0.5);
  } else if (kind === 'yard' || kind === 'parking') {                       // concrete / gravel yards, sealed car parks
    const N = P.noise(128, 128, 4), base = kind === 'yard' ? [168, 164, 154] : [118, 117, 113];
    P.fill(base).grime(N, 0.8, 1.08).grain(0.14);
    for (let k = 0; k < 8; k++) P.crack(P.R(256), P.R(256), P.R(6.3), P.R(20, 60), 2, [80, 78, 74], 0.6, 0.05);
    for (let k = 0; k < 10; k++) P.blob(P.R(256), P.R(256), P.R(3, 9), [40, 38, 36], P.R(0.15, 0.35), 0.2);
  } else {                                                                   // water
    const N = P.noise(64, 16, 3); P.fill([86, 124, 152]).grime(N, 0.84, 1.1);
  }
  P.put(c.getContext('2d'));
  return g.createPattern?.(c, 'repeat') || (G ? G[3] : kind === 'yard' ? '#a8a49a' : kind === 'parking' ? '#8e8d88' : '#5d86a6');
}
export function groundTexture(ways, size) {
  const S = size / Math.max(IN.w, IN.d), cw = Math.round(IN.w * S), ch = Math.round(IN.d * S);
  return canvasTex(cw, ch, g => {
    const R = rng(4242), blot = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
    g.fillStyle = patternFor(g, 'grass', 31); g.fillRect(0, 0, cw, ch);
    // large-scale breakup: worn dirt, dry yellowed patches, damp dark patches (hides the pattern repeat)
    for (let i = 0; i < cw * ch / (S * S * 800); i++) {
      const r = (2 + R() * 14) * S, t = R();
      blot(R() * cw, R() * ch, r, t < 0.3 ? `rgba(120,100,70,${0.1 + R() * 0.25})` : t < 0.6 ? `rgba(170,168,100,${0.08 + R() * 0.15})` : `rgba(40,62,34,${0.1 + R() * 0.2})`);
    }
    const path = (geom, close) => {
      g.beginPath();
      geom.forEach((p, i) => { const [x, z] = toXZ(p.lat, p.lon), X = (x - IN.minX) * S, Y = (z - IN.minZ) * S; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      if (close) g.closePath();
    };
    const FILLS = [
      [t => ['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery'].includes(t.landuse) || ['park', 'garden', 'playground'].includes(t.leisure), 'park'],
      [t => ['pitch', 'golf_course', 'sports_centre'].includes(t.leisure), 'pitch'],
      [t => t.landuse === 'forest' || ['wood', 'scrub', 'heath'].includes(t.natural), 'bush'],
      [t => ['commercial', 'retail', 'industrial'].includes(t.landuse), 'yard'],
      [t => t.amenity === 'parking', 'parking'],
      [t => t.natural === 'water', 'water'],
    ];
    FILLS.forEach(([test, kind], fi) => {
      const pat = patternFor(g, kind, 40 + fi);
      for (const w of ways) if (!w.tags.building && !w.tags.highway && isClosed(w) && test(w.tags)) {
        g.fillStyle = pat; path(w.geometry, true); g.fill();
        if (kind !== 'park' && kind !== 'bush') continue;
        // inside parks/bush: dark under-tree tones and worn dirt, clipped to the polygon
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of w.geometry) { const [x, z] = toXZ(p.lat, p.lon), X = (x - IN.minX) * S, Y = (z - IN.minZ) * S; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
        g.save(); path(w.geometry, true); g.clip();
        const n = Math.min(400, (x1 - x0) * (y1 - y0) / (60 * S * S));
        for (let i = 0; i < n; i++) {
          const t = R(), X = x0 + R() * (x1 - x0), Y = y0 + R() * (y1 - y0);
          if (t < 0.6) blot(X, Y, (3 + R() * 6) * S, kind === 'bush' ? `rgba(22,36,20,${0.2 + R() * 0.3})` : `rgba(44,70,36,${0.2 + R() * 0.3})`);
          else if (kind === 'park' && t < 0.8) blot(X, Y, (1 + R() * 4) * S, `rgba(130,108,76,${0.2 + R() * 0.3})`);
          else blot(X, Y, (1 + R() * 3) * S, `rgba(160,172,96,${0.1 + R() * 0.2})`);
        }
        g.restore();
      }
    });
    g.lineCap = g.lineJoin = 'round';
    const roads = ways.filter(w => w.tags.highway);
    const wOf = t => ROAD_W[t] ?? (FOOT.has(t) ? 1.6 : 5);
    for (const w of roads) {                                // footpaths either side of streets + footways
      const t = w.tags.highway, sw = FOOT.has(t) ? wOf(t) : t === 'service' ? 0 : wOf(t) + 5.5;
      if (!sw) continue; g.strokeStyle = '#b8b3a8'; g.lineWidth = sw * S; path(w.geometry); g.stroke();
    }
    for (const w of roads) { const t = w.tags.highway; if (FOOT.has(t)) continue; g.strokeStyle = '#86827a'; g.lineWidth = (wOf(t) + 0.5) * S; path(w.geometry); g.stroke(); }
    for (const w of roads) { const t = w.tags.highway; if (FOOT.has(t)) continue; g.strokeStyle = '#4a4c50'; g.lineWidth = wOf(t) * S; path(w.geometry); g.stroke(); }
    g.setLineDash([3 * S, 5 * S]); g.strokeStyle = '#ebe7da'; g.lineWidth = Math.max(1, 0.15 * S);
    for (const w of roads) if (wOf(w.tags.highway) >= 10) { path(w.geometry); g.stroke(); }
    g.setLineDash([]);
  });
}
export function terrainMesh(ext, step, yOff, material) {
  const w = ext.maxX - ext.minX, d = ext.maxZ - ext.minZ;
  const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / step), Math.ceil(d / step))
    .rotateX(-Math.PI / 2).translate(ext.minX + w / 2, 0, ext.minZ + d / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)) + yOff);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; scene.add(m);
}

// ================= Street names + spawn =================
export let spawn = null;
export function indexRoads(roads) {
  let bestD = Infinity;
  for (const w of roads) {
    const name = w.tags.name; if (!name || FOOT.has(w.tags.highway)) continue;
    const pts = w.geometry.map(p => toXZ(p.lat, p.lon)), bias = name === 'Riddiford Street' ? 0 : 1e6;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      addToGrid(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { type: 'r', ax, az, bx, bz, name, w: ROAD_W[w.tags.highway] ?? 5 });
      const d = Math.hypot((ax + bx) / 2, (az + bz) / 2) + bias;
      if (d < bestD) { bestD = d; spawn = { x: (ax + bx) / 2, z: (az + bz) / 2, heading: Math.atan2(-(bx - ax), -(bz - az)) }; }
    }
  }
}
export function roadInfo(x, z) {
  let best = { d: Infinity, w: 0, name: null };
  for (const it of nearby(x, z)) {
    if (it.type !== 'r') continue;
    const dx = it.bx - it.ax, dz = it.bz - it.az;
    const t = Math.max(0, Math.min(1, ((x - it.ax) * dx + (z - it.az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (it.ax + t * dx), z - (it.az + t * dz));
    if (d < best.d) best = { d, w: it.w, name: it.name };
  }
  return best;
}
export function nearestStreet(x, z) {
  let best = null, bd = 14;
  for (const it of nearby(x, z)) {
    if (it.type !== 'r') continue;
    const dx = it.bx - it.ax, dz = it.bz - it.az;
    const t = Math.max(0, Math.min(1, ((x - it.ax) * dx + (z - it.az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (it.ax + t * dx), z - (it.az + t * dz));
    if (d < bd) { bd = d; best = it.name; }
  }
  return best;
}
