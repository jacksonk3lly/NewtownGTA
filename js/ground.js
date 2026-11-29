import * as THREE from 'three';
import { toXZ } from './config.js';
import { scene } from './render.js';
import { heightAt } from './terrain.js';
import { FOOT, ROAD_W } from './roads.js';

// ================= Terrain mesh that never pokes through roads =================
// The grass mesh is sampled every few metres, but the LiDAR ground (and the road meshes draped on it)
// has finer detail, so grass could rise above the asphalt. Terrain vertices on or near any road,
// footpath or path are pushed down so the road surface always wins.
const CELL = 8;
let segGrid = null;
export function indexRoadAreas(roads) {
  segGrid = new Map();
  for (const w of roads) {
    const t = w.tags.highway, foot = FOOT.has(t);
    const reach = (ROAD_W[t] ?? (foot ? 1.6 : 5)) / 2 + (foot || t === 'service' ? 0.8 : 2.6 + 0.6);
    const pts = w.geometry.map(p => toXZ(p.lat, p.lon));
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], seg = { ax, az, bx, bz, r: reach, hw: foot ? 0 : (ROAD_W[t] ?? 5) / 2 };
      for (let gx = Math.floor((Math.min(ax, bx) - reach) / CELL); gx <= Math.floor((Math.max(ax, bx) + reach) / CELL); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - reach) / CELL); gz <= Math.floor((Math.max(az, bz) + reach) / CELL); gz++) {
          const k = gx + ',' + gz; if (!segGrid.has(k)) segGrid.set(k, []); segGrid.get(k).push(seg);
        }
    }
  }
}
function nearRoad(x, z) {
  const c = segGrid?.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
  if (!c) return false;
  for (const s of c) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz)) < s.r) return true;
  }
  return false;
}
// true if (x, z) is on the drivable carriageway (used to keep tree trunks off the road)
export function onCarriageway(x, z, margin = 0.6) {
  const c = segGrid?.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
  if (!c) return false;
  for (const s of c) {
    if (!s.hw) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz)) < s.hw + margin) return true;
  }
  return false;
}
export function groundMesh(ext, step, yOff, material, sink = 0.3) {
  const w = ext.maxX - ext.minX, d = ext.maxZ - ext.minZ;
  const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / step), Math.ceil(d / step))
    .rotateX(-Math.PI / 2).translate(ext.minX + w / 2, 0, ext.minZ + d / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightAt(x, z) + yOff - (sink && nearRoad(x, z) ? sink : 0));
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; scene.add(m);
  return m;
}
