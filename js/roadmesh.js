import * as THREE from 'three';
import { isTouch, toXZ } from './config.js';
import { canvasTex, scene } from './render.js';
import { heightAt } from './terrain.js';
import { tri } from './textures.js';
import { bucketGeo } from './buildings.js';
import { FOOT, ROAD_W } from './roads.js';

// ================= Roads as real geometry: asphalt, kerbs, raised footpaths, centre lines =================
// Everything is draped on the terrain with world-space UVs, so textures stay sharp up close.
const LIFT = 0.1, KERB = 0.14, FOOTPATH = 2.6, STEP = isTouch ? 4 : 3;
const DASH_ON = 3, DASH_CYCLE = 8;

const texAsphalt = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#56585c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const c = 70 + Math.random() * 40 | 0;
    g.fillStyle = `rgba(${c},${c},${c + 3},${0.35 + Math.random() * 0.4})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
  }
});
const texPath = canvasTex(256, 256, (g, w, h) => {                 // 256px = 3 m of concrete footpath
  g.fillStyle = '#c9c4b9'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5000; i++) { const c = 175 + Math.random() * 50 | 0; g.fillStyle = `rgba(${c},${c - 3},${c - 8},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.fillStyle = '#a8a397'; g.fillRect(0, 0, w, 2); g.fillRect(0, h / 2, w, 2); g.fillRect(0, 0, 2, h); g.fillRect(w / 2, 0, 2, h);
});
const MAT = {
  asphalt: new THREE.MeshLambertMaterial({ map: texAsphalt }),
  path: new THREE.MeshLambertMaterial({ map: texPath }),
  kerb: new THREE.MeshLambertMaterial({ color: 0xb9b4a9 }),
  line: new THREE.MeshLambertMaterial({ color: 0xf2efe6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
};
const W1 = new THREE.Color(1, 1, 1);
const uvW = (x, z) => [x / 3, z / 3];

// Resample a polyline every ~STEP metres; each sample gets a smoothed normal for clean joins
function samples(pts) {
  const out = [];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) continue;
    const n = Math.max(1, Math.ceil(L / STEP));
    for (let k = out.length ? 1 : 0; k <= n; k++) out.push({ x: ax + (bx - ax) * k / n, z: az + (bz - az) * k / n, s: s + L * k / n });
    s += L;
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    out[i].nx = dz / L; out[i].nz = -dx / L;
  }
  return out;
}
const P = (smp, off, lift) => { const x = smp.x + smp.nx * off, z = smp.z + smp.nz * off; return [x, heightAt(x, z) + lift, z]; };
function strip(b, s0, s1, offA, offB, liftA, liftB = liftA) {
  const A = P(s0, offA, liftA), B = P(s0, offB, liftB), C = P(s1, offB, liftB), D = P(s1, offA, liftA);
  tri(b, A, B, C, uvW(A[0], A[2]), uvW(B[0], B[2]), uvW(C[0], C[2]), W1);
  tri(b, A, C, D, uvW(A[0], A[2]), uvW(C[0], C[2]), uvW(D[0], D[2]), W1);
}

export function buildRoadMeshes(roads) {
  const B = { asphalt: { p: [], n: [], u: [], c: [] }, path: { p: [], n: [], u: [], c: [] }, kerb: { p: [], n: [], u: [], c: [] }, line: { p: [], n: [], u: [], c: [] } };
  const drive = roads.filter(w => !FOOT.has(w.tags.highway) && w.tags.highway !== 'track' && !w.tags.bridge && !w.tags.tunnel);
  // Junctions: nodes shared by 2+ drivable roads. Footpaths and kerbs stop short of them.
  const key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7), at = new Map();
  for (const w of drive) for (const p of w.geometry) {
    const k = key(p); if (!at.has(k)) at.set(k, { ids: new Set(), w: 0, p });
    const j = at.get(k); j.ids.add(w.id); j.w = Math.max(j.w, ROAD_W[w.tags.highway] ?? 5);
  }
  const junctions = [...at.values()].filter(j => j.ids.size > 1).map(j => { const [x, z] = toXZ(j.p.lat, j.p.lon); return { x, z, r: j.w / 2 + FOOTPATH + 1 }; });
  const nearJunction = (x, z) => junctions.some(j => Math.abs(j.x - x) < j.r && Math.abs(j.z - z) < j.r && Math.hypot(j.x - x, j.z - z) < j.r);

  for (const w of drive) {
    const t = w.tags.highway, hw = (ROAD_W[t] ?? 5) / 2, sm = samples(w.geometry.map(p => toXZ(p.lat, p.lon)));
    const hasPath = t !== 'service' && t !== 'living_street', lined = hw * 2 >= 10;
    for (let i = 1; i < sm.length; i++) {
      const s0 = sm[i - 1], s1 = sm[i];
      strip(B.asphalt, s0, s1, -hw, hw, LIFT);
      if (lined && ((s0.s + s1.s) / 2) % DASH_CYCLE < DASH_ON) strip(B.line, s0, s1, -0.07, 0.07, LIFT + 0.01);
      if (!hasPath || nearJunction((s0.x + s1.x) / 2, (s0.z + s1.z) / 2)) continue;
      for (const side of [1, -1]) {
        const e = hw * side, o = (hw + FOOTPATH) * side;
        strip(B.path, s0, s1, side > 0 ? e : o, side > 0 ? o : e, LIFT + KERB);       // raised footpath
        const k0 = P(s0, e, LIFT), k1 = P(s1, e, LIFT);                                 // kerb face
        const k2 = [k1[0], k1[1] + KERB, k1[2]], k3 = [k0[0], k0[1] + KERB, k0[2]];
        tri(B.kerb, k0, k1, k2, [0, 0], [1, 0], [1, 1], W1); tri(B.kerb, k0, k2, k3, [0, 0], [1, 1], [0, 1], W1);
      }
    }
  }
  // Footways, steps and paths: flat concrete strips
  for (const w of roads.filter(w => FOOT.has(w.tags.highway) && w.tags.highway !== 'track')) {
    const sm = samples(w.geometry.map(p => toXZ(p.lat, p.lon))), hw = (ROAD_W[w.tags.highway] ?? 1.6) / 2;
    for (let i = 1; i < sm.length; i++) strip(B.path, sm[i - 1], sm[i], -hw, hw, LIFT * 0.8);
  }
  let tris = 0;
  for (const k in B) {
    if (!B[k].p.length) continue;
    tris += B[k].p.length / 9;
    const m = new THREE.Mesh(bucketGeo(B[k]), MAT[k]);
    m.material.side = THREE.DoubleSide; m.receiveShadow = true; m.castShadow = k === 'kerb';
    scene.add(m);
  }
  return tris;
}
