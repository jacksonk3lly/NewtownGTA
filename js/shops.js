import * as THREE from 'three';
import { SIGN_BG, bucketGeo, hash } from './buildings.js';
import { isTouch } from './config.js';
import { canvasTex, scene } from './render.js';
import { roadInfo } from './roads.js';
import { heightAt } from './terrain.js';
import { flushLandmarkSigns } from './landmarks.js';
import { mkBucket, tri } from './textures.js';

// ---- Verandahs + shop signs (Riddiford St style) ----
export const verB = mkBucket(), signB = mkBucket(), posts = [];
export const ATLAS_W = isTouch ? 1024 : 2048, ATLAS_H = ATLAS_W * 2, SLOT_W = ATLAS_W / 4, SLOT_H = SLOT_W * 0.15625;
export const SLOTS = 4 * Math.floor(ATLAS_H / SLOT_H), signJobs = [];
export const VER_COLS = ['#2f3236', '#e8e4da', '#3e4a3f', '#5a2f2a', '#26384a'];
export const WHITE = new THREE.Color(1, 1, 1);
export function quad(b, A, B, C, D, col, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) { tri(b, A, B, C, uv[0], uv[1], uv[2], col); tri(b, A, C, D, uv[0], uv[2], uv[3], col); }
export function verandah(e, r) {
  const D = 2.6, ground = heightAt(e.mx + e.nx * 1.3, e.mz + e.nz * 1.3);
  const y0 = Math.max(ground + 3.0, r.gMin + 2.9), y1 = y0 + 0.6;
  e.vy = y0; e.depth = D;
  const off = (p, k) => [p[0] + e.nx * k, p[1] + e.nz * k], a1 = off(e.a, D), b1 = off(e.b, D);
  const col = new THREE.Color(r.verColor ?? VER_COLS[hash(r.id, 11) % VER_COLS.length]), under = new THREE.Color('#d9d6ce');
  const V = (p, y) => [p[0], y, p[1]];
  quad(verB, V(e.a, y1), V(e.b, y1), V(b1, y1), V(a1, y1), col);                 // top
  quad(verB, V(e.a, y0), V(a1, y0), V(b1, y0), V(e.b, y0), under);               // underside
  quad(verB, V(a1, y0), V(b1, y0), V(b1, y1), V(a1, y1), col);                   // fascia
  quad(verB, V(e.a, y0), V(a1, y0), V(a1, y1), V(e.a, y1), col);                 // ends
  quad(verB, V(e.b, y0), V(e.b, y1), V(b1, y1), V(b1, y0), col);
  if (r.verPosts || hash(r.id, 12) % 2) {                                                     // posts at the kerb
    const n = Math.max(1, Math.round(e.L / 3.5));
    for (let i = 0; i <= n; i++) {
      const s = 0.25 + (e.L - 0.5) * i / n, x = a1[0] + (e.b[0] - e.a[0]) / e.L * s - e.nx * 0.15, z = a1[1] + (e.b[1] - e.a[1]) / e.L * s - e.nz * 0.15;
      posts.push([x, z, heightAt(x, z), y0]);
    }
  }
}
export function sign(p, e, r) {
  if (signJobs.length >= SLOTS) return;
  const dx = (e.b[0] - e.a[0]) / e.L, dz = (e.b[1] - e.a[1]) / e.L;
  const proj = Math.max(0, Math.min(e.L, (p.x - e.a[0]) * dx + (p.z - e.a[1]) * dz));
  const onVer = e.vy !== undefined;
  const big = !onVer && p.big, H = onVer ? 0.6 : big ? 2.2 : 1.3;
  const W = Math.min(e.L - 0.4, big ? 4 + p.name.length * 0.95 : (onVer ? 3 : 5) + p.name.length * (onVer ? 0.32 : 0.6), onVer ? 9 : big ? 30 : 16);
  if (W < 1.5) return;
  const s = Math.max(W / 2 + 0.2, Math.min(e.L - W / 2 - 0.2, proj)), out = onVer ? e.depth + 0.03 : 0.08;
  const cx = e.a[0] + dx * s + e.nx * out, cz = e.a[1] + dz * s + e.nz * out;
  const y0 = onVer ? e.vy : r.top - H - (big ? 0.8 : 0.3), y1 = y0 + H;
  const rx = e.nz, rz = -e.nx;                                                 // viewer's right
  const L = [cx - rx * W / 2, cz - rz * W / 2], R = [cx + rx * W / 2, cz + rz * W / 2];
  const k = signJobs.length, col = k % 4, row = Math.floor(k / 4);
  const u0 = col / 4 + 0.002, u1 = (col + 1) / 4 - 0.002, v1 = 1 - (row * SLOT_H + 1) / ATLAS_H, v0 = 1 - ((row + 1) * SLOT_H - 1) / ATLAS_H;
  quad(signB, [L[0], y0, L[1]], [R[0], y0, R[1]], [R[0], y1, R[1]], [L[0], y1, L[1]], WHITE, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  const bg = p.brand?.sign ?? SIGN_BG[hash(r.id + p.name.length, 13) % SIGN_BG.length];
  signJobs.push({ text: p.name, num: p.tags['addr:housenumber'], bg, fg: p.brand?.text ?? (bg === '#f4f1ea' ? '#222' : '#fff'), stretch: (W / H) / (SLOT_W / SLOT_H) });
}
export function decorateShops(recs) {
  let count = 0;
  for (const r of recs) {
    const shopish = r.kind === 'shop' || (r.kind === 'big' && r.top - r.gMax <= 9.5);
    if (!shopish && !r.pois.length) continue;
    const edges = [], n = r.pts.length;
    for (let i = 0; i < n; i++) {
      const a = r.pts[i], b = r.pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 2.5) continue;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      let nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L;
      if ((mx - r.cx) * nx + (mz - r.cz) * nz < 0) { nx = -nx; nz = -nz; }
      edges.push({ a, b, L, mx, mz, nx, nz, ri: roadInfo(mx, mz) });
    }
    if (!edges.length) continue;
    const front = shopish ? edges.filter(e => e.ri.w >= 10 && e.ri.d < e.ri.w / 2 + 7) : [];
    for (const e of front) verandah(e, r);
    r.onVerandah?.(front);                                                       // landmark signs on the verandah fascia
    for (const p of r.pois) {
      const cands = front.length ? front : edges;
      let best = null, bd = Infinity;
      for (const c of cands) {
        const dx = (c.b[0] - c.a[0]) / c.L, dz = (c.b[1] - c.a[1]) / c.L;
        const t = Math.max(0, Math.min(c.L, (p.x - c.a[0]) * dx + (p.z - c.a[1]) * dz));
        const d = Math.hypot(p.x - (c.a[0] + dx * t), p.z - (c.a[1] + dz * t)) * 0.4 + Math.min(c.ri.d, 60);
        if (d < bd) { bd = d; best = c; }
      }
      if (best) { sign(p, best, r); count++; }
    }
  }
  if (verB.p.length) { const m = new THREE.Mesh(bucketGeo(verB), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; scene.add(m); }
  if (posts.length) {
    const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xe8e4da }), posts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    posts.forEach(([x, z, g, top], i) => pm.setMatrixAt(i, m.compose(new THREE.Vector3(x, g, z), q, new THREE.Vector3(1, top - g, 1))));
    pm.castShadow = true; scene.add(pm);
  }
  if (signJobs.length) {
    const atlas = canvasTex(ATLAS_W, ATLAS_H, g => {
      signJobs.forEach((j, k) => {
        const x = (k % 4) * SLOT_W, y = Math.floor(k / 4) * SLOT_H;
        g.fillStyle = j.bg; g.fillRect(x, y, SLOT_W, SLOT_H);
        g.fillStyle = j.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
        let fs = SLOT_H * 0.62;
        g.font = `700 ${fs}px "Helvetica Neue", Arial, sans-serif`;
        const wNeed = g.measureText(j.text).width / j.stretch;
        if (wNeed > SLOT_W * 0.9) { fs *= SLOT_W * 0.9 / wNeed; g.font = `700 ${fs}px "Helvetica Neue", Arial, sans-serif`; }
        if (j.num) { g.font = `600 ${SLOT_H * 0.2}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'left'; g.fillText(j.num, x + SLOT_W * 0.015, y + SLOT_H * 0.85); g.textAlign = 'center'; }   // street number (OSM addr:housenumber)
        g.save(); g.translate(x + SLOT_W / 2, y + SLOT_H / 2); g.scale(1 / j.stretch, 1); g.fillText(j.text, 0, 0); g.restore();
      });
    });
    atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
    const m = new THREE.Mesh(bucketGeo(signB), new THREE.MeshLambertMaterial({ map: atlas, emissiveMap: atlas, emissive: 0x444444, side: THREE.DoubleSide }));
    scene.add(m);
  }
  flushLandmarkSigns();
  return count;
}
