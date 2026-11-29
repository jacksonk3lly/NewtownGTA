import * as THREE from 'three';
import { toXZ } from './config.js';
import { detailBucket, registerDetailMaterial } from './detail.js';
import { hitsBuilding } from './geom.js';
import { canvasTex } from './render.js';
import { FOOT, ROAD_W, roadInfo } from './roads.js';
import { heightAt } from './terrain.js';
import { lamTex, tri } from './textures.js';

// ================= NZ street name signs =================
// Reference (Wikimedia Commons: Bates St Intersection, Leet St): blue blade, white Arial-style
// text in mixed case with abbreviations ("Leet St", "Somme Pde"), on a white square post, blades
// bolted on horizontally, one per street, with each blade's long axis along the street it names so
// it reads face-on to traffic on the cross street. Suburb line under the name is our addition.
// Built from the OSM junctions: one post at (up to) two opposite corners of every junction, blades
// for the streets bordering that corner. Everything goes into the chunked 'stsign' detail buckets.
const SUBURB = 'NEWTOWN';
const ABBR = { Street: 'St', Road: 'Rd', Avenue: 'Ave', Terrace: 'Tce', Crescent: 'Cres', Parade: 'Pde', Place: 'Pl', Drive: 'Dr', Grove: 'Gr', Highway: 'Hwy', Esplanade: 'Esp' };
const short = n => n.replace(/\b(\w+)$/, (m, w) => ABBR[w] || m);
const SW = 256, SH = 72, COLS = 4, BW = 1.7, BH = BW * SH / SW, HP = 3.0;

export function decorateStreetSigns(roads) {
  // 1. arms of every junction node
  const nodes = new Map();
  for (const w of roads) {
    const t = w.tags.highway, name = w.tags.name;
    if (!name || FOOT.has(t) || t === 'service' || w.tags.junction) continue;
    const g = w.geometry, W = ROAD_W[t] ?? 5, pts = g.map(p => toXZ(p.lat, p.lon));
    for (let i = 0; i < g.length; i++) {
      const k = g[i].lat + ',' + g[i].lon;
      let n = nodes.get(k); if (!n) nodes.set(k, n = { x: pts[i][0], z: pts[i][1], arms: [] });
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= g.length) continue;
        let q = j; while (q >= 0 && q < g.length && Math.hypot(pts[q][0] - pts[i][0], pts[q][1] - pts[i][1]) < 3) q += j - i;   // skip tiny segments
        if (q < 0 || q >= g.length) continue;
        const dx = pts[q][0] - pts[i][0], dz = pts[q][1] - pts[i][1], L = Math.hypot(dx, dz);
        n.arms.push({ name, W, dx: dx / L, dz: dz / L, a: Math.atan2(dz, dx) });
      }
    }
  }
  // 2. posts at corners
  const posts = [], seen = new Map(), names = new Map();
  const near = (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of seen.get((Math.floor(x / 6) + i) + ',' + (Math.floor(z / 6) + j)) || []) if (Math.hypot(p.x - x, p.z - z) < 6) return true; return false; };
  for (const n of nodes.values()) {
    if (new Set(n.arms.map(a => a.name)).size < 2) continue;
    const arms = n.arms.sort((a, b) => a.a - b.a), corners = [];
    for (let i = 0; i < arms.length; i++) {
      const A = arms[i], B = arms[(i + 1) % arms.length];
      if (A.name === B.name) continue;
      const s = A.dx * B.dz - A.dz * B.dx, sin = Math.abs(s);
      if (sin < 0.35) continue;
      const al = Math.min(12, (B.W / 2 + 0.9) / sin), be = Math.min(12, (A.W / 2 + 0.9) / sin);   // keep outside both carriageways
      corners.push({ x: n.x + A.dx * al + B.dx * be, z: n.z + A.dz * al + B.dz * be, A, B });
    }
    let pick = corners;
    if (corners.length > 2) {
      let best = corners[0], d = -1;
      for (const c of corners) { const e = Math.hypot(c.x - corners[0].x, c.z - corners[0].z); if (e > d) { d = e; best = c; } }
      pick = [corners[0], best];
    }
    for (const c of pick) {
      if (near(c.x, c.z) || hitsBuilding(c.x, c.z)) continue;
      const ri = roadInfo(c.x, c.z); if (ri.d < ri.w / 2 + 0.35) continue;                       // never in the carriageway
      const k = Math.floor(c.x / 6) + ',' + Math.floor(c.z / 6); (seen.get(k) || seen.set(k, []).get(k)).push(c);
      posts.push(c);
      for (const a of [c.A, c.B]) if (!names.has(a.name)) names.set(a.name, names.size + 1);
    }
  }
  if (!posts.length) return;
  // 3. atlas: slot 0 plain white (posts), one slot per street name
  const rows = Math.ceil((names.size + 1) / COLS), AW = SW * COLS, AH = SH * rows;
  const tex = canvasTex(AW, AH, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, SW, SH);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [name, i] of names) {
      const x = (i % COLS) * SW, y = Math.floor(i / COLS) * SH;
      g.fillStyle = '#12449a'; g.fillRect(x, y, SW, SH);
      g.strokeStyle = 'rgba(235,238,244,0.85)'; g.lineWidth = 1.5; g.strokeRect(x + 2.5, y + 2.5, SW - 5, SH - 5);
      const t = short(name); let f = 40;
      g.font = `bold ${f}px Arial, Helvetica, sans-serif`;
      const wd = g.measureText(t).width; if (wd > SW - 20) { f = Math.floor(f * (SW - 20) / wd); g.font = `bold ${f}px Arial, Helvetica, sans-serif`; }
      g.fillStyle = '#f6f6f0'; g.fillText(t, x + SW / 2, y + SH * 0.4);
      g.font = 'bold 11px Arial, Helvetica, sans-serif'; g.fillStyle = '#cfd8ea'; g.fillText(SUBURB.split('').join(' '), x + SW / 2, y + SH * 0.8);
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  registerDetailMaterial('stsign', lamTex(tex));
  const uvOf = i => { const u0 = (i % COLS) * SW + 1, v1 = AH - Math.floor(i / COLS) * SH - 1; return [u0 / AW, (u0 + SW - 2) / AW, (v1 - SH + 2) / AH, v1 / AH]; };
  const white = new THREE.Color(0.8, 0.8, 0.78), one = new THREE.Color(1, 1, 1);
  const W0 = uvOf(0), pu = [(W0[0] + W0[1]) / 2, (W0[2] + W0[3]) / 2];
  const quad = (b, A, B, C, D, col, uv) => { tri(b, A, B, C, uv[0], uv[1], uv[2], col); tri(b, A, C, D, uv[0], uv[2], uv[3], col); };
  // 4. geometry
  for (const c of posts) {
    const b = detailBucket('stsign', c.x, c.z), y0 = heightAt(c.x, c.z) - 0.15, y1 = y0 + HP + 0.15, h = 0.05;
    const P = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, z]) => [c.x + a, c.z + z]), uvp = [pu, pu, pu, pu];
    for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4]; quad(b, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], white, uvp); }
    quad(b, [P[0][0], y1, P[0][1]], [P[3][0], y1, P[3][1]], [P[2][0], y1, P[2][1]], [P[1][0], y1, P[1][1]], white, uvp);
    [c.A, c.B].forEach((arm, bi) => {
      const [u0, u1, v0, v1] = uvOf(names.get(arm.name)), yc = y0 + HP - 0.3 - bi * (BH + 0.08) - BH / 2;
      const cx = c.x + arm.dx * (BW / 2 + 0.06), cz = c.z + arm.dz * (BW / 2 + 0.06);        // blade points down its own street
      for (const sgn of [1, -1]) {
        const nx = -arm.dz * sgn, nz = arm.dx * sgn, rx = nz, rz = -nx, ox = cx + nx * 0.03, oz = cz + nz * 0.03;
        quad(b, [ox - rx * BW / 2, yc - BH / 2, oz - rz * BW / 2], [ox + rx * BW / 2, yc - BH / 2, oz + rz * BW / 2], [ox + rx * BW / 2, yc + BH / 2, oz + rz * BW / 2], [ox - rx * BW / 2, yc + BH / 2, oz - rz * BW / 2],
          one, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      }
    });
  }
}
