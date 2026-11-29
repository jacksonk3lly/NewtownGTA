import * as THREE from 'three';
import { isTouch, toXZ } from './config.js';
import { canvasTex, scene } from './render.js';
import { heightAt } from './terrain.js';
import { pxTex, tri } from './textures.js';
import { bucketGeo } from './buildings.js';
import { FOOT, ROAD_W } from './roads.js';

// ================= Roads as real geometry: asphalt, kerbs, raised footpaths, centre lines =================
// Everything is draped on the terrain with world-space UVs, so textures stay sharp up close.
const LIFT = 0.1, KERB = 0.14, FOOTPATH = 2.6, STEP = isTouch ? 4 : 3;
const DASH_ON = 3, DASH_CYCLE = 8;

// Road surfaces are 512 px tiles stretched over more ground than the 3 m world UVs (texture.repeat), so the
// cracks, patches and stains don't visibly repeat: asphalt 512 px = 8 m, footpath 512 px = 6 m (1.5 m slabs).
const texAsphalt = pxTex(512, 512, 1201, (P, w, h) => {
  const N = P.noise(256, 256, 5), M = P.noise(48, 48, 3);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {                 // chip aggregate in binder, 2 px stones
    const r = P.r(), v = r < 0.03 ? 104 + P.R(22) : r < 0.25 ? 62 + P.R(10) : 76 + P.R(18);
    P.rect(x, y, 2, 2, [v, v, v + 3]);
  }
  P.grime(N, 0.78, 1.12).grime(M, 0.93, 1.05);
  // patch repairs: newer, darker, finer mix, with a tar-sealed seam
  for (const [x, y, pw, ph] of [[60, 300, 150, 90], [330, 60, 96, 140]]) {
    P.map(x, y, pw, ph, (i, j, c) => { const v = (c[0] - 80) * 0.4 + 62 + P.R(6); c[0] = v; c[1] = v; c[2] = v + 3; });
    for (let i = 0; i < pw; i += 2) { P.rect(x + i, y - 1 + P.R(-1, 1), 2, 3, [32, 32, 34], 0.7); P.rect(x + i, y + ph - 2 + P.R(-1, 1), 2, 3, [32, 32, 34], 0.7); }
    for (let j = 0; j < ph; j += 2) { P.rect(x - 1 + P.R(-1, 1), y + j, 3, 2, [32, 32, 34], 0.7); P.rect(x + pw - 2 + P.R(-1, 1), y + j, 3, 2, [32, 32, 34], 0.7); }
  }
  for (let k = 0; k < 7; k++) P.crack(P.R(w), P.R(h), P.R(Math.PI * 2), P.R(60, 200), 2, [34, 34, 36], 0.8, 0.05);   // cracks
  { const cx = 380, cy = 380;                                                            // a patch of crocodile cracking
    for (let k = 0; k < 14; k++) P.crack(cx + P.R(-40, 40), cy + P.R(-30, 30), P.R(Math.PI * 2), P.R(12, 30), 2, [36, 36, 38], 0.7, 0); }
  for (let k = 0; k < 5; k++) P.blob(P.R(w), P.R(h), P.R(10, 26), [22, 21, 20], P.R(0.4, 0.6), 0.3, M);   // oil stains
  for (let k = 0; k < 4; k++) P.blob(P.R(w), P.R(h), P.R(30, 60), [70, 68, 64], 0.12, 0);                    // damp / dust patches
  for (let t = 0; t < 2; t++) {                                                          // faded skid marks (tyre pair)
    const y0 = P.R(h), a0 = P.R(-0.3, 0.3), bend = P.R(-0.002, 0.002), x0 = P.R(w), len = P.R(160, 300);
    for (const off of [0, 96]) for (let s = 0; s < len; s += 1) {
      const x = x0 + s, y = y0 + off + s * a0 + s * s * bend, f = Math.sin(Math.PI * s / len);
      if (P.r() < 0.85) P.rect(x, y, 2, 6, [26, 26, 26], 0.16 * f);
    }
  }
  for (let k = 0; k < 600; k++) P.rect(P.R(w), P.R(h), 2, 2, P.pick([[150, 148, 140], [40, 40, 42], [104, 98, 90]]), P.R(0.3, 0.7));   // loose grit
});
texAsphalt.repeat.set(3 / 8, 3 / 8);
const texPath = pxTex(512, 512, 1202, (P, w, h) => {
  const N = P.noise(256, 256, 5), S = 128, slab = [];
  for (let k = 0; k < 16; k++) slab.push(P.R(0.9, 1.05));
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {                 // broom-finished concrete, 2 px grain
    const v = P.R(0.92, 1.06), f = slab[((y / S) | 0) * 4 + ((x / S) | 0)] * v;
    P.rect(x, y, 2, 2, [198 * f, 193 * f, 183 * f]);
  }
  P.grime(N, 0.78, 1.06);
  P.map(0, 0, w, h, (x, y, c) => {                                                  // dirt collects toward the joints
    const e = Math.min(x % S, S - 1 - x % S, y % S, S - 1 - y % S), f = e < 10 ? 0.84 + e * 0.016 : 1;
    c[0] *= f; c[1] *= f; c[2] *= f;
  });
  for (let k = 0; k < 4; k++) { P.rect(0, k * S, w, 2, [104, 100, 92]); P.rect(0, k * S + 2, w, 1, [214, 210, 200], 0.6); P.rect(k * S, 0, 2, h, [104, 100, 92]); P.rect(k * S + 2, 0, 1, h, [214, 210, 200], 0.6); }
  for (let k = 0; k < 5; k++) {                                                          // cracked slabs
    const sx = (P.R(4) | 0) * S, sy = (P.R(4) | 0) * S;
    P.crack(sx + P.R(10, S - 10), sy + 2, P.R(1.2, 1.9), P.R(60, 140), 2, [92, 88, 80], 0.85, 0.03);
  }
  for (let k = 0; k < 4; k++) {                                                          // chipped slab corners
    const cx = (P.R(4) | 0) * S, cy = (P.R(4) | 0) * S; P.blob(cx + 2, cy + 2, P.R(4, 8), [120, 116, 106], 0.8, 0.7);
  }
  for (let k = 0; k < 10; k++) P.blob(P.R(w), P.R(h), P.R(8, 28), P.pick([[96, 90, 78], [110, 92, 70], [70, 70, 68]]), P.R(0.12, 0.3), 0.1, N);   // spills, leaf tannin, damp
  for (let k = 0; k < 70; k++) {                                                         // flattened chewing gum
    const x = P.R(w), y = P.R(h), r = P.R(1.6, 3), c = P.pick([[150, 148, 142], [212, 210, 202], [120, 118, 112]]);
    P.blob(x, y, r + 1, [70, 68, 64], 0.5, 0.6); P.blob(x, y, r, c, 0.95, 0.7);
  }
  for (let k = 0; k < 400; k++) P.rect(P.R(w), P.R(h), 2, 2, P.pick([[150, 146, 136], [228, 224, 214], [90, 86, 80]]), P.R(0.2, 0.5));
});
texPath.repeat.set(0.5, 0.5);
const MAT = {
  asphalt: new THREE.MeshLambertMaterial({ map: texAsphalt }),
  path: new THREE.MeshLambertMaterial({ map: texPath }),
  kerb: new THREE.MeshLambertMaterial({ color: 0xa8a398 }),
  line: new THREE.MeshLambertMaterial({ color: 0xe4e0d4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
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
