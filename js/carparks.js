import * as THREE from 'three';
import { models } from './models.js';
import { isTouch, toXZ } from './config.js';
import { addToGrid, hitsBuilding, isClosed, pointInPoly, polyArea, ring } from './geom.js';
import { scene } from './render.js';
import { FOOT, ROAD_W, spawn } from './roads.js';
import { CAR_PAINT } from './streets.js';
import { heightAt } from './terrain.js';
import { tri } from './textures.js';
import { bucketGeo, obb } from './buildings.js';

// ================= Surface car parks: painted stalls + parked cars =================
// Call after buildings and street parking are on the grid (hitsBuilding sees both).
const STALL_W = 2.5, STALL_D = 5, AISLE = 6.5, FILL = 0.75, LINE_W = 0.1, LINE_Y = 0.03;
const SKIP = new Set(['underground', 'multi-storey', 'rooftop', 'street_side']);   // street_side: streets.js already parks there
const W1 = new THREE.Color(1, 1, 1);

function rng(seed) {                                  // mulberry32: same cars every load
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

// Drivable road centrelines (incl. service aisles) so stalls never sit on a road
function roadIndex(ways) {
  const C = 20, cells = new Map(), k = (i, j) => i * 100003 + j;
  for (const w of ways) {
    const t = w.tags.highway; if (!t || FOOT.has(t) || t === 'track' || w.tags.tunnel) continue;
    const hw = (ROAD_W[t] ?? 5) / 2, p = w.geometry.map(q => toXZ(q.lat, q.lon));
    for (let i = 1; i < p.length; i++) {
      const s = [...p[i - 1], ...p[i], hw], m = hw + 0.5;
      for (let a = Math.floor((Math.min(s[0], s[2]) - m) / C); a <= Math.floor((Math.max(s[0], s[2]) + m) / C); a++)
        for (let b = Math.floor((Math.min(s[1], s[3]) - m) / C); b <= Math.floor((Math.max(s[1], s[3]) + m) / C); b++) {
          const kk = k(a, b); let c = cells.get(kk); if (!c) cells.set(kk, c = []); c.push(s);
        }
    }
  }
  return (x, z) => (cells.get(k(Math.floor(x / C), Math.floor(z / C))) ?? []).some(s => segDist(x, z, s[0], s[1], s[2], s[3]) < s[4] + 0.3);
}

// Convex quads overlap? (separating axis test)
function quadsOverlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % 4], nx = z0 - z1, nz = x1 - x0;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of A) { const d = x * nx + z * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const [x, z] of B) { const d = x * nx + z * nz; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
  }
  return true;
}
// A stall: c = [front-left, front-right, back-right, back-left] (front = aisle side), m = centre, d = into the stall
function stall(ox, oz, ux, uz, dx, dz) {
  const C = (a, b) => [ox + ux * a + dx * b, oz + uz * a + dz * b];
  return { c: [C(0, 0), C(STALL_W, 0), C(STALL_W, STALL_D), C(0, STALL_D)], m: C(STALL_W / 2, STALL_D / 2), d: [dx, dz] };
}
// Stalls either side of the car park's own aisles (OSM service ways), every 2.5 m
function aisleStalls(segs) {
  const out = [];
  for (const [ax, az, bx, bz, hw] of segs) {
    const L = Math.hypot(bx - ax, bz - az); if (L < STALL_W + 1) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, off = hw + 0.35;
    for (let s = 0.5; s + STALL_W <= L - 0.5; s += STALL_W) for (const side of [1, -1]) {
      const nx = -uz * side, nz = ux * side, x = ax + ux * s + nx * off, z = az + uz * s + nz * off;
      out.push(side > 0 ? stall(x, z, ux, uz, nx, nz) : stall(x + ux * STALL_W, z + uz * STALL_W, -ux, -uz, nx, nz));
    }
  }
  return out;
}
// Back-to-back rows of stalls with aisles between, in the car park's oriented box (U along rows, V across)
function gridStalls(o, U, V, a, b, phaseV, phaseU) {
  const out = [];
  for (let v = -b + 0.3 + phaseV, k = 0; v + STALL_D <= b - 0.3; k++) {
    const aisleAbove = k % 2 === 0;                  // rows go: row, aisle, row, row, aisle, row, row...
    for (let u = -a + 0.3 + phaseU; u + STALL_W <= a - 0.3; u += STALL_W) {
      const fv = aisleAbove ? v + STALL_D : v, d = aisleAbove ? -1 : 1;
      out.push(stall(o[0] + U[0] * u + V[0] * fv, o[1] + U[1] * u + V[1] * fv, U[0], U[1], V[0] * d, V[1] * d));
    }
    v += STALL_D; if (aisleAbove) v += AISLE;
  }
  return out;
}

export const carparkStats = { lots: 0, stalls: 0, cars: 0, perLot: {} };
export function fillCarparks(ways) {
  const MAX = isTouch ? 600 : 1500, onRoad = roadIndex(ways);
  const lots = ways.filter(w => w.tags.amenity === 'parking' && !w.tags.building && !SKIP.has(w.tags.parking) && w.tags.access !== 'no' && isClosed(w))
    .map(w => ({ w, pts: ring(w) })).map(l => ({ ...l, area: polyArea(l.pts) })).filter(l => l.area > 40)
    .sort((p, q) => q.area - p.area);                  // biggest first, so the cap never starves the hospital car park
  const service = [];
  for (const w of ways) if (w.tags.highway === 'service' && !w.tags.tunnel) {
    const p = w.geometry.map(q => toXZ(q.lat, q.lon));
    for (let i = 1; i < p.length; i++) service.push([...p[i - 1], ...p[i], (ROAD_W.service ?? 3.5) / 2]);
  }
  const clear = (x, z) => !hitsBuilding(x, z) && !onRoad(x, z) && !(spawn && Math.hypot(x - spawn.x, z - spawn.z) < 25);
  const parked = [], lines = { p: [], n: [], u: [], c: [] };
  // Stalls already laid (all lots: some OSM car parks overlap), hashed by centre on a 6 m grid
  const taken = new Map(), ck = (x, z) => Math.floor(x / 6) * 100003 + Math.floor(z / 6);
  const free = st => {
    const i = Math.floor(st.m[0] / 6), j = Math.floor(st.m[1] / 6);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const o of taken.get(a * 100003 + b) ?? []) if (quadsOverlap(o.c, st.c)) return false;
    return true;
  };
  const quad = (ax, az, bx, bz) => {                  // thin white line from A to B, split so it hugs the ground
    const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L * LINE_W / 2, nz = (bx - ax) / L * LINE_W / 2, n = Math.ceil(L / 2.5);
    for (let i = 0; i < n; i++) {
      const x0 = ax + (bx - ax) * i / n, z0 = az + (bz - az) * i / n, x1 = ax + (bx - ax) * (i + 1) / n, z1 = az + (bz - az) * (i + 1) / n;
      const P = (x, z) => [x, heightAt(x, z) + LINE_Y, z];
      const A = P(x0 + nx, z0 + nz), B = P(x1 + nx, z1 + nz), C = P(x1 - nx, z1 - nz), D = P(x0 - nx, z0 - nz);
      tri(lines, A, C, B, [0, 0], [0, 0], [0, 0], W1); tri(lines, A, D, C, [0, 0], [0, 0], [0, 0], W1);
    }
  };
  for (const { w, pts } of lots) {
    if (parked.length >= MAX) break;
    const box = obb(pts); if (!box || Math.min(box.a, box.b) < STALL_D / 2 + 0.3) continue;
    const [x0, z0, x1, z1] = [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
    const inLot = st => st.c.every(([x, z]) => pointInPoly(x, z, pts)), valid = st => inLot(st) && [...st.c, st.m].every(([x, z]) => clear(x, z));
    // 1) along the lot's own mapped aisles
    const segs = service.filter(s => Math.max(s[0], s[2]) > x0 && Math.min(s[0], s[2]) < x1 && Math.max(s[1], s[3]) > z0 && Math.min(s[1], s[3]) < z1);
    const chosen = [], take = st => { chosen.push(st); const k = ck(st.m[0], st.m[1]); if (!taken.has(k)) taken.set(k, []); taken.get(k).push(st); };
    for (const st of aisleStalls(segs)) if (valid(st) && free(st)) take(st);
    // 2) fill what's left with the best-fitting grid of rows (both axes, a few offsets)
    let best = [];
    const o = [box.cx, box.cz];
    for (const [U, V, a, b] of [[box.U, box.V, box.a, box.b], [box.V, box.U, box.b, box.a]])
      for (const pv of [0, 1.5, 3, 4.5]) for (const pu of [0, STALL_W / 2]) {
        const g = gridStalls(o, U, V, a, b, pv, pu).filter(st => inLot(st) && free(st) && valid(st));
        if (g.length > best.length) best = g;
      }
    for (const st of best) if (free(st)) take(st);
    if (!chosen.length) continue;
    carparkStats.lots++; carparkStats.stalls += chosen.length;
    const before = parked.length, r = rng(Math.imul(w.id, 0x9e3779b1) ^ Math.floor(w.id / 4294967296));
    for (const { c, m, d } of chosen) {
      quad(c[0][0], c[0][1], c[3][0], c[3][1]); quad(c[1][0], c[1][1], c[2][0], c[2][1]); quad(c[3][0], c[3][1], c[2][0], c[2][1]);
      if (r() > FILL || parked.length >= MAX) continue;
      // Mostly nose-in (facing into the stall), some reversed in; small jitter
      const dir = r() < 0.8 ? 1 : -1, fx = d[0] * dir, fz = d[1] * dir, ju = (r() - 0.5) * 0.3, jv = (r() - 0.5) * 0.5;
      parked.push([m[0] - fz * ju + fx * jv, m[1] + fx * ju + fz * jv, Math.atan2(-fx, -fz)]);
    }
    carparkStats.perLot[w.id] = [chosen.length, parked.length - before];
  }
  carparkStats.cars = parked.length;
  if (lines.p.length) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xf2efe6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(bucketGeo(lines), mat); m.receiveShadow = true; scene.add(m);
  }
  placeCars(parked);
  return parked.length;
}

function placeCars(parked) {
  if (!parked.length) return;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  if (models.cars.length) {                             // real (Kenney) car models, one InstancedMesh per variant
    const V = models.cars, per = V.map(() => []);
    parked.forEach((p, i) => per[(i * 5 + 1) % V.length].push(p));
    V.forEach((v, k) => {
      if (!per[k].length) return;
      const im = new THREE.InstancedMesh(v.geometry, v.materials, per[k].length);
      per[k].forEach(([x, z, h], i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(x, heightAt(x, z) + 0.02, z), q.setFromAxisAngle(up, h), one)));
      im.castShadow = im.receiveShadow = true; scene.add(im);
    });
  } else {                                              // built-in box cars
    const lam = new THREE.MeshLambertMaterial();
    const body = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.62, 4.2), lam, parked.length);
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(1.58, 0.52, 2.1), new THREE.MeshLambertMaterial({ color: 0x1f2a33 }), parked.length);
    const tyres = new THREE.InstancedMesh(new THREE.BoxGeometry(1.84, 0.5, 3.0), new THREE.MeshLambertMaterial({ color: 0x151515 }), parked.length);
    parked.forEach(([x, z, h], i) => {
      const y = heightAt(x, z) + 0.02, sx = Math.sin(h), sz = Math.cos(h);
      q.setFromAxisAngle(up, h);
      body.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.66, z), q, one)); body.setColorAt(i, CAR_PAINT[(i * 7 + 3) % CAR_PAINT.length]);
      cab.setMatrixAt(i, m.compose(new THREE.Vector3(x + sx * 0.2, y + 1.22, z + sz * 0.2), q, one));
      tyres.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.3, z), q, one));
    });
    for (const im of [body, cab, tyres]) { im.castShadow = true; im.receiveShadow = true; scene.add(im); }
  }
  parked.forEach(([x, z, h]) => addCarBox(x, z, h));
}
function addCarBox(x, z, h) {
  const sx = Math.sin(h), sz = Math.cos(h);
  const c = [[-0.95, -2.15], [0.95, -2.15], [0.95, 2.15], [-0.95, 2.15]].map(([u, v]) => [x + Math.cos(h) * u + sx * v, z - Math.sin(h) * u + sz * v]);
  addToGrid(Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1])), { type: 'b', pts: c, rec: null });
}
