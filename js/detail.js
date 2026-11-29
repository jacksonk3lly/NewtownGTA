import * as THREE from 'three';
import { isTouch } from './config.js';
import { scene } from './render.js';

// ================= Chunked close-up detail =================
// Small architectural parts (fretwork, sills, fences, steps, gutters, signs…) are put into
// per-chunk buckets so whole chunks can be hidden when far from the camera. That keeps
// thousands of detailed buildings affordable on phones.
//   const b = detailBucket('lace', x, z);   // bucket for the chunk containing (x, z)
//   tri(b, A, B, C, uvA, uvB, uvC, color);  // from textures.js (or quad helpers)
//   registerDetailMaterial('lace', material) once per key.
export const DCELL = 120;
const RANGE = isTouch ? 230 : 420;
const chunks = new Map(), mats = new Map();

const always = new Set();
// opts.always: never hide (use for building shells/walls that must be visible from afar)
export function registerDetailMaterial(key, material, opts = {}) { if (!mats.has(key)) mats.set(key, material); if (opts.always) always.add(key); return key; }
export function detailBucket(key, x, z) {
  const i = Math.floor(x / DCELL), j = Math.floor(z / DCELL), ck = i + ',' + j;
  let c = chunks.get(ck);
  if (!c) chunks.set(ck, c = { i, j, b: {}, group: null });
  return c.b[key] || (c.b[key] = { p: [], n: [], u: [], c: [] });
}
// Coarse always-visible buckets for building shells (walls/roofs/windows): one mesh per key per SCELL
// cell, so thousands of houses cost few draw calls but are still frustum-culled. Same material keys
// as detailBucket (registerDetailMaterial). Flushed by flushDetail().
export const SCELL = 400;
const shells = new Map();
export function shellBucket(key, x, z) {
  const ck = Math.floor(x / SCELL) + ',' + Math.floor(z / SCELL);
  let c = shells.get(ck);
  if (!c) shells.set(ck, c = {});
  return c[key] || (c[key] = { p: [], n: [], u: [], c: [] });
}
function flushShells() {
  let tris = 0;
  for (const c of shells.values()) for (const key in c) {
    const b = c[key], mat = mats.get(key);
    if (!b.p.length || !mat) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; scene.add(m);
    tris += b.p.length / 9;
  }
  shells.clear();
  return tris;
}
let groups = [];
export function flushDetail() {
  let tris = flushShells();
  for (const c of chunks.values()) {
    const g = new THREE.Group();
    g.userData.cx = (c.i + 0.5) * DCELL; g.userData.cz = (c.j + 0.5) * DCELL;
    for (const key in c.b) {
      const b = c.b[key], mat = mats.get(key);
      if (!b.p.length || !mat) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      const m = new THREE.Mesh(geo, mat); m.castShadow = always.has(key) || !isTouch; m.receiveShadow = true;
      if (always.has(key)) scene.add(m); else g.add(m);
      tris += b.p.length / 9;
    }
    c.b = null;
    if (g.children.length) { scene.add(g); groups.push(g); }
  }
  chunks.clear();
  return tris;
}
let last = -1e9;
export function updateDetail(x, z) {
  if (Math.abs(x - last) < 8 && Math.abs(z - (updateDetail.lz ?? 0)) < 8) return;   // only when the camera has moved a bit
  last = x; updateDetail.lz = z;
  const r = RANGE + DCELL * 0.71;
  for (const g of groups) g.visible = Math.hypot(g.userData.cx - x, g.userData.cz - z) < r;
}
