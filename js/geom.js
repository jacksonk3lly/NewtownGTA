import { toXZ } from './config.js';

// ================= Spatial grid =================
export const CELL = 25, grid = new Map();
export function addToGrid(x0, z0, x1, z1, item) {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item);
    }
}
export function nearby(x, z) {
  const out = [], ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) { const c = grid.get(i + ',' + j); if (c) out.push(...c); }
  return out;
}
export function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export const hitsBuilding = (x, z) => nearby(x, z).some(it => it.type === 'b' && pointInPoly(x, z, it.pts));
export const isClosed = w => { const g = w.geometry; if (!g || g.length < 4) return false; const a = g[0], b = g[g.length - 1]; return a.lat === b.lat && a.lon === b.lon; };
export const ring = w => w.geometry.slice(0, -1).map(p => toXZ(p.lat, p.lon));
export const polyArea = pts => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(a / 2); };
