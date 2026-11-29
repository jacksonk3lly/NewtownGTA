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

// ---- Spatial index of road pieces, used to keep footpaths off any asphalt ----
const GC = 12, gkey = (i, j) => i * 100003 + j;
function makeIndex() {
  const cells = new Map();
  return {
    add(item, x0, z0, x1, z1) {
      for (let i = Math.floor(x0 / GC); i <= Math.floor(x1 / GC); i++) for (let j = Math.floor(z0 / GC); j <= Math.floor(z1 / GC); j++) {
        const k = gkey(i, j); let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(item);
      }
    },
    at: (x, z) => cells.get(gkey(Math.floor(x / GC), Math.floor(z / GC))) ?? [],
  };
}
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
// Point strictly inside polygon pts by more than `m` metres
function insideBy(x, z, pts, m) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  if (!inside) return false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if (segDist(x, z, pts[j][0], pts[j][1], pts[i][0], pts[i][1]) < m) return false;
  return true;
}
const off2 = (smp, off) => [smp.x + smp.nx * off, smp.z + smp.nz * off];
const bbox = pts => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];

export function buildRoadMeshes(roads) {
  const B = { asphalt: { p: [], n: [], u: [], c: [] }, path: { p: [], n: [], u: [], c: [] }, kerb: { p: [], n: [], u: [], c: [] }, line: { p: [], n: [], u: [], c: [] } };
  const drive = roads.filter(w => !FOOT.has(w.tags.highway) && w.tags.highway !== 'track' && !w.tags.bridge && !w.tags.tunnel);
  const R = drive.map(w => {
    const t = w.tags.highway, pts = w.geometry.map(p => toXZ(p.lat, p.lon));
    return { w, t, hw: (ROAD_W[t] ?? 5) / 2, pts, sm: samples(pts) };
  });
  // Ways that simply continue each other (meet end-to-end, nearly straight) form one "street" group;
  // a junction is a node where 2+ different groups meet.
  const par = R.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  const key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7), at = new Map();
  R.forEach((r, i) => r.w.geometry.forEach((p, k) => {
    const kk = key(p); if (!at.has(kk)) at.set(kk, { p, list: [] });
    at.get(kk).list.push({ i, end: k === 0 ? 0 : k === r.pts.length - 1 ? 1 : -1 });
  }));
  const awayDir = (r, end) => {
    const n = r.pts.length, [a, b] = end === 0 ? [r.pts[0], r.pts[1]] : [r.pts[n - 1], r.pts[n - 2]];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L];
  };
  for (const { list } of at.values()) {
    const ends = list.filter(e => e.end >= 0);
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
      if (ends[a].i === ends[b].i) continue;
      const da = awayDir(R[ends[a].i], ends[a].end), db = awayDir(R[ends[b].i], ends[b].end);
      if (da[0] * db[0] + da[1] * db[1] < -0.85) par[find(ends[a].i)] = find(ends[b].i);
    }
  }
  R.forEach((r, i) => { r.g = find(i); });
  const junctions = [];
  for (const { p, list } of at.values()) {
    if (new Set(list.map(e => R[e.i].g)).size < 2) continue;
    const [x, z] = toXZ(p.lat, p.lon), r = Math.max(...list.map(e => R[e.i].hw)) + 0.5;
    junctions.push({ x, z, r });
  }
  const nearJunction = (x, z) => junctions.some(j => Math.abs(j.x - x) < j.r && Math.abs(j.z - z) < j.r && Math.hypot(j.x - x, j.z - z) < j.r);

  // Index: every drivable centreline segment (half-width + group) and every asphalt quad as drawn
  const idx = makeIndex(), placed = makeIndex();
  R.forEach((r, ri) => {
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], m = r.hw + 0.3;
      idx.add({ seg: [ax, az, bx, bz], hw: r.hw, g: r.g }, Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m);
    }
    for (let i = 1; i < r.sm.length; i++) {
      const q = [off2(r.sm[i - 1], -r.hw), off2(r.sm[i - 1], r.hw), off2(r.sm[i], r.hw), off2(r.sm[i], -r.hw)];
      idx.add({ quad: q, g: r.g, ri, i }, ...bbox(q));
    }
  });
  // Would this footpath point sit on any asphalt (or on a footpath already laid by another road)?
  const blocked = (x, z, r, ri, i) => {
    for (const it of idx.at(x, z)) {
      if (it.seg) { if (it.g !== r.g && segDist(x, z, ...it.seg) < it.hw + 0.3) return true; }
      else if (it.g === r.g && !(it.ri === ri && it.i === i) && insideBy(x, z, it.quad, 0.1)) return true;
    }
    for (const it of placed.at(x, z)) if ((it.ri !== ri || Math.abs(it.i - i) > 2) && insideBy(x, z, it.quad, 0.15)) return true;
    return false;
  };

  // Asphalt + centre lines
  for (const r of R) {
    const lined = r.hw * 2 >= 10;
    for (let i = 1; i < r.sm.length; i++) {
      const s0 = r.sm[i - 1], s1 = r.sm[i];
      strip(B.asphalt, s0, s1, -r.hw, r.hw, LIFT);
      if (lined && ((s0.s + s1.s) / 2) % DASH_CYCLE < DASH_ON) strip(B.line, s0, s1, -0.07, 0.07, LIFT + 0.01);
    }
  }
  // Footpaths + kerbs, widest roads first so main streets keep continuous footpaths at corners
  const order = R.map((r, ri) => ri).sort((a, b) => R[b].hw - R[a].hw || R[a].w.id - R[b].w.id);
  for (const ri of order) {
    const r = R[ri], hw = r.hw;
    if (r.t === 'service' || r.t === 'living_street') continue;
    for (let i = 1; i < r.sm.length; i++) {
      const s0 = r.sm[i - 1], s1 = r.sm[i];
      if (nearJunction((s0.x + s1.x) / 2, (s0.z + s1.z) / 2)) continue;
      const dx = s1.x - s0.x, dz = s1.z - s0.z, L2 = dx * dx + dz * dz || 1;
      for (const side of [1, -1]) {
        const e = hw * side, o = (hw + FOOTPATH) * side;
        // Inner side of a tight bend: the outer footpath edge folds back (radius < ~hw + FOOTPATH)
        const a = off2(s0, o), b = off2(s1, o);
        if (((b[0] - a[0]) * dx + (b[1] - a[1]) * dz) / L2 < 0.1) continue;
        let hit = false;
        for (const v of [hw + 0.1, hw + FOOTPATH / 3, hw + FOOTPATH * 2 / 3, hw + FOOTPATH - 0.05]) {
          const p0 = off2(s0, v * side), p1 = off2(s1, v * side);
          for (const u of [0, 0.25, 0.5, 0.75, 1]) if (blocked(p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, r, ri, i)) { hit = true; break; }
          if (hit) break;
        }
        if (hit) continue;
        const q = [off2(s0, e), off2(s0, o), off2(s1, o), off2(s1, e)];
        placed.add({ quad: q, ri, i }, ...bbox(q));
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
