import * as THREE from 'three';
import { buildHouse } from './houses.js';
import { buildCommercial } from './commercial.js';
import { buildLandmark, landmarkAfter, matchLandmarks } from './landmarks.js';
import { toXZ } from './config.js';
import { roadInfo } from './roads.js';
import { addToGrid, isClosed, nearby, pointInPoly, polyArea, ring } from './geom.js';
import { scene } from './render.js';
import { heightAt } from './terrain.js';
import { MATS, asAttr, buckets, tri } from './textures.js';

// ================= Buildings =================
export const HOUSE_WALL = ['#f3efe6', '#efe4cc', '#cddce3', '#bccbaa', '#e2c2a8', '#f1dc96', '#a9c0d2', '#7f9c84', '#c96a55', '#ffffff', '#e9e1d3', '#d8c7e0'];
export const ROOFS = ['#9e3b2e', '#3f5a45', '#3a3d40', '#8a8f93', '#7a2a24', '#4a6b6a', '#b8bcbc', '#5c4a3a', '#2f4a5e'];
export const SHOP_WALL = ['#efe9dd', '#d9c7a7', '#c4d1d8', '#e7d2b8', '#f4f1ea', '#b9a58a', '#d7a68f', '#9fb7a6'];
export const BIG_WALL = ['#e8e6e0', '#d8d4cb', '#cfd6da', '#e6dccb'];
export const pick = (arr, id, salt) => new THREE.Color(arr[((id % 1000003) * 9301 + salt * 49297) % 233280 % arr.length]);

export function classify(t, area) {
  const b = t.building, lv = parseFloat(t['building:levels']) || 0;
  if (['garage', 'garages', 'shed', 'carport', 'roof', 'hut', 'greenhouse'].includes(b)) return 'shed';
  if (['commercial', 'retail', 'shop', 'supermarket', 'office'].includes(b) || t.shop || t.amenity) return 'shop';
  if (['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'residential'].includes(b) && lv <= 2) return area < 400 ? 'house' : 'big';
  if (b === 'yes' && area < 200 && lv <= 2) return 'house';
  return 'big';
}
export function walls(b, pts, base, ground, top, us, vs, col) {
  let acc = 0;
  const vb = (base - ground) / vs, vt = (top - ground) / vs;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) continue;
    const u0 = acc / us, u1 = (acc + L) / us; acc += L;
    const A = [ax, base, az], B = [bx, base, bz], C = [bx, top, bz], D = [ax, top, az];
    tri(b, A, B, C, [u0, vb], [u1, vb], [u1, vt], col);
    tri(b, A, C, D, [u0, vb], [u1, vt], [u0, vt], col);
  }
}
export function flatRoof(b, pts, y, col) {
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []); } catch { return; }
  for (const [i, j, k] of tris) {
    const P = [pts[i], pts[j], pts[k]];
    tri(b, [P[0][0], y, P[0][1]], [P[1][0], y, P[1][1]], [P[2][0], y, P[2][1]],
      [P[0][0] / 6, P[0][1] / 6], [P[1][0] / 6, P[1][1] / 6], [P[2][0] / 6, P[2][1] / 6], col);
  }
}
export function obb(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let mnU = Infinity, mxU = -Infinity, mnV = Infinity, mxV = -Infinity;
    for (const [x, z] of pts) {
      const u = x * ux + z * uz, v = -x * uz + z * ux;
      if (u < mnU) mnU = u; if (u > mxU) mxU = u; if (v < mnV) mnV = v; if (v > mxV) mxV = v;
    }
    const area = (mxU - mnU) * (mxV - mnV);
    if (!best || area < best.area) best = { area, ux, uz, cu: (mnU + mxU) / 2, cv: (mnV + mxV) / 2, a: (mxU - mnU) / 2, b: (mxV - mnV) / 2 };
  }
  if (!best) return null;
  const { ux, uz, cu, cv } = best;
  let a = best.a, b = best.b, U = [ux, uz], V = [-uz, ux];
  if (b > a) { [a, b] = [b, a]; [U, V] = [V, U]; }
  return { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, U, V, a, b };
}
export function hipRoof(bk, o, y, col, rise) {
  const a = o.a + 0.35, b = o.b + 0.35, r = rise ?? b * 0.55, ra = a - b, slope = Math.hypot(b, r);
  const P = (s, t, h) => [o.cx + o.U[0] * s + o.V[0] * t, h, o.cz + o.U[1] * s + o.V[1] * t];
  const p1 = P(a, b, y), p2 = P(-a, b, y), p3 = P(-a, -b, y), p4 = P(a, -b, y), r1 = P(ra, 0, y + r), r2 = P(-ra, 0, y + r);
  const L = (s, t) => [s, (b - Math.abs(t)) / b * slope];          // long faces
  const E = (s, t) => [t, (a - Math.abs(s)) / b * slope];          // hip ends
  tri(bk, p1, p2, r2, L(a, b), L(-a, b), L(-ra, 0), col); tri(bk, p1, r2, r1, L(a, b), L(-ra, 0), L(ra, 0), col);
  tri(bk, p3, p4, r1, L(-a, -b), L(a, -b), L(ra, 0), col); tri(bk, p3, r1, r2, L(-a, -b), L(ra, 0), L(-ra, 0), col);
  tri(bk, p4, p1, r1, E(a, -b), E(a, b), E(ra, 0), col); tri(bk, p2, p3, r2, E(-a, b), E(-a, -b), E(-ra, 0), col);
  return y + r;
}
export const hash = (id, salt) => ((id % 1000003) * 9301 + salt * 49297) % 233280;
export function gableRoof(o, y, ground, rc, wc, rise) {
  const a = o.a + 0.35, b = o.b + 0.4, r = rise ?? b * 0.62, slope = Math.hypot(b, r);
  const P = (s, t, h) => [o.cx + o.U[0] * s + o.V[0] * t, h, o.cz + o.U[1] * s + o.V[1] * t];
  const e1 = P(a, b, y - 0.1), e2 = P(-a, b, y - 0.1), e3 = P(-a, -b, y - 0.1), e4 = P(a, -b, y - 0.1), r1 = P(a, 0, y + r), r2 = P(-a, 0, y + r);
  const L = (s, t) => [s, (b - Math.abs(t)) / b * slope];
  tri(buckets.iron, e1, e2, r2, L(a, b), L(-a, b), L(-a, 0), rc); tri(buckets.iron, e1, r2, r1, L(a, b), L(-a, 0), L(a, 0), rc);
  tri(buckets.iron, e3, e4, r1, L(-a, -b), L(a, -b), L(a, 0), rc); tri(buckets.iron, e3, r1, r2, L(-a, -b), L(a, 0), L(-a, 0), rc);
  for (const s of [o.a, -o.a]) {                              // weatherboard gable ends
    const g1 = P(s, o.b, y), g2 = P(s, -o.b, y), gt = P(s, 0, y + r - 0.05);
    tri(buckets.house, g1, g2, gt, [o.b / 3, (y - ground) / 3], [-o.b / 3, (y - ground) / 3], [0, (y + r - ground) / 3], wc);
  }
  return y + r;
}
export const chimneys = [];
export function addChimney(o, top, ridge, id) {
  const s = (hash(id, 9) % 2 ? 1 : -1) * o.a * 0.4, t = ((hash(id, 10) % 3) - 1) * o.b * 0.25;
  chimneys.push([o.cx + o.U[0] * s + o.V[0] * t, o.cz + o.U[1] * s + o.V[1] * t, top, ridge + 0.8 - top, Math.atan2(-o.U[1], o.U[0])]);
}

// ---- Real shops: names, brands ----
export const SKIP_AMENITY = new Set(['bench', 'parking', 'bicycle_parking', 'motorcycle_parking', 'waste_basket', 'post_box', 'toilets',
  'drinking_water', 'recycling', 'vending_machine', 'telephone', 'parking_entrance', 'shelter', 'clock', 'charging_station',
  'atm', 'grit_bin', 'bbq', 'waste_disposal', 'loading_dock', 'fountain', 'car_sharing', 'parking_space', 'bus_station']);
// Colours are a best guess at each place's look — tweak freely. No logos, just names.
export function brandStyle(name, t) {
  if (/countdown|woolworth/i.test(name)) return { wall: '#eef1ec', sign: '#178841', text: '#ffffff' };
  if (/new world/i.test(name)) return { wall: '#f2ede5', sign: '#d52b1e', text: '#ffffff' };
  if (/mcdonald/i.test(name)) return { sign: '#d52b1e', text: '#ffc72c' };
  if (/mexic|taco|burrito/i.test(name) || /mexican/.test(t.cuisine || '')) return { wall: '#f3c13a', sign: '#2f7d4a', text: '#fff4cc' };
  if (/new ?day/i.test(name)) return { sign: '#1f1f1f', text: '#f5efe2' };
  // Riddiford St pass: names/types are from OSM; colours are GUESSED from the businesses' usual branding (not observed on site).
  if (/flight centre/i.test(name)) return { sign: '#00a3e0', text: '#ffffff' };       // sky blue + white (national branding, from memory)
  if (/nz post/i.test(name)) return { sign: '#e4002b', text: '#ffffff' };             // NZ Post red
  if (/sal'?s pizza/i.test(name)) return { sign: '#c8102e', text: '#ffffff' };        // guess
  if (/french cancan/i.test(name)) return { sign: '#1c2b4a', text: '#f3e3b8' };       // guess
  if (/friendly bakery/i.test(name)) return { sign: '#e9b83a', text: '#3a2410' };     // guess
  if (/curry pot|indian sweets/i.test(name)) return { sign: '#e07a10', text: '#fff6dc' };  // guess
  if (/pho viet|chan'?s eatery/i.test(name)) return { sign: '#b3212b', text: '#ffe27a' };  // guess
  if (/kebab|laz/i.test(name)) return { sign: '#7a1f1f', text: '#ffe9b0' };           // guess
  if (/rainbow fish/i.test(name)) return { sign: '#0f6aa8', text: '#ffffff' };        // guess
  if (/halal meats/i.test(name)) return { sign: '#1f6b3a', text: '#ffffff' };         // guess
  if (/habib/i.test(name) || t?.shop === 'hairdresser') return { sign: '#1a1a1a', text: '#f4f1ea' };  // barber: black/cream (guess)
  if (/vape/i.test(name)) return { sign: '#2b1a4a', text: '#9ef0ff' };                // guess
  if (/opportunity for animals|freedom shop|book haven/i.test(name)) return { sign: '#f4f1ea', text: '#7a1f1f' };  // op shops/books: light sign (guess)
  if (/baobab|coffee|pr[aá]n[aá]h/i.test(name)) return { sign: '#3a2a1c', text: '#f1e2c4' };  // cafes: brown/cream (guess)
  return null;
}
export const SIGN_BG = ['#1d3557', '#2a2a2a', '#7a1f1f', '#2f5d50', '#f4f1ea', '#5a3d7a', '#8a5a12', '#0f5c6e'];

export function prepBuildings(ways) {
  const recs = [];
  for (const w of ways) {
    if (!isClosed(w) || w.tags.building === 'no') continue;
    const pts = ring(w), area = polyArea(pts);
    if (area < 4) continue;
    const hs = pts.map(([x, z]) => heightAt(x, z)), xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    const rec = { id: w.id, tags: w.tags, pts, area, gMin: Math.min(...hs), gMax: Math.max(...hs),
      cx: xs.reduce((a, b) => a + b) / xs.length, cz: zs.reduce((a, b) => a + b) / zs.length, kind: classify(w.tags, area), pois: [] };
    // Fronts a main road (Riddiford St, Adelaide Rd, Constable St…) with little or no setback?
    for (let i = 0; i < pts.length && !rec.mainStreet; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3) continue;
      const ri = roadInfo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      if (ri.w >= 10 && ri.d < ri.w / 2 + 4.5) rec.mainStreet = true;
    }
    if (rec.kind === 'house' && rec.mainStreet && area > 45) rec.kind = 'shop';   // houses right on the main street are shops
    recs.push(rec);
    addToGrid(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), { type: 'b', pts, rec });
  }
  return recs;
}
export function assignPOIs(recs, els) {
  const pois = [];
  for (const e of els) {
    const t = e.tags;
    if (e.type === 'node' && t?.name && (t.shop || t.craft || (t.amenity && !SKIP_AMENITY.has(t.amenity)))) {
      const [x, z] = toXZ(e.lat, e.lon); pois.push({ x, z, name: t.name, tags: t });
    }
  }
  for (const r of recs) if (r.tags.name && (r.tags.shop || r.tags.amenity)) pois.push({ x: r.cx, z: r.cz, name: r.tags.name, tags: r.tags, rec: r });
  for (const p of pois) {
    if (!p.rec) {
      for (const it of nearby(p.x, p.z)) if (it.type === 'b' && it.rec && pointInPoly(p.x, p.z, it.pts)) { p.rec = it.rec; break; }
      if (!p.rec) {
        let bd = 18;
        for (const it of nearby(p.x, p.z)) if (it.type === 'b' && it.rec) { const d = Math.hypot(it.rec.cx - p.x, it.rec.cz - p.z); if (d < bd) { bd = d; p.rec = it.rec; } }
      }
    }
    if (!p.rec) continue;
    p.rec.pois.push(p);
    if (p.rec.kind === 'house' || p.rec.kind === 'shed') p.rec.kind = 'shop';
    p.brand = brandStyle(p.name, p.tags);
    if (p.brand?.wall) p.rec.wallColor = p.brand.wall;
  }
  return pois.filter(p => p.rec);
}
// Real heights + roof colours from the LiDAR/aerial bake: { id: [medianHeight, p95Height, "rrggbb"] }
let lidarB = null;
export async function loadLidarBuildings() {
  try { const r = await fetch('data/lidar-buildings.json'); if (r.ok) lidarB = (await r.json()).b; } catch (e) { console.warn('no LiDAR buildings', e); }
  return !!lidarB;
}
const roofFromAerial = hex => { const c = new THREE.Color('#' + hex); c.multiplyScalar(1.25); c.r = Math.min(1, c.r); c.g = Math.min(1, c.g); c.b = Math.min(1, c.b); return c; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function emitBuildings(recs) {
  matchLandmarks(recs);
  for (const r of recs) {
    const { pts, gMax, id, tags: t } = r, base = r.gMin - 0.6;
    const lv = parseFloat(t['building:levels']) || 0, ht = parseFloat(t.height) || 0;
    const L = lidarB?.[id], lid = L && L[1] >= 2 ? L : null;       // ignore near-zero readings (demolished / mis-mapped)
    const gMid = (r.gMin + gMax) / 2, roofCol = L?.[2] ? roofFromAerial(L[2]) : null;
    const lmTop = buildLandmark(r, lid ? gMid + lid[1] : null, walls, flatRoof);
    if (lmTop !== null) { r.top = lmTop; continue; }
    const own = r.wallColor ? new THREE.Color(r.wallColor) : null;
    // Detailed builders (houses.js / commercial.js) get first go; they return the wall-top height or null.
    const ctx = { base, gMin: r.gMin, gMax, gMid, lid, lv, ht, own, roofCol, area: r.area };
    const built = r.kind === 'house' ? buildHouse(r, ctx) : r.kind === 'shed' ? null : buildCommercial(r, ctx);
    if (built != null) { r.top = built; landmarkAfter(r); continue; }
    if (r.kind === 'house') {
      let top = gMax + (lv ? lv * 2.8 : 3.1), rise;
      if (lid) {                                                   // split measured height into walls + roof
        const [M, P] = lid, eave = clamp((M - 0.45 * P) / 0.55, 2.3, P - 0.6);
        top = Math.max(gMax + 2.2, gMid + eave); rise = clamp(gMid + P - top, 0.6, 6);
      }
      const wc = own || pick(HOUSE_WALL, id, 1), rc = roofCol || pick(ROOFS, id, 2);
      walls(buckets.house, pts, base, gMax, top, 3, 3, wc);
      const o = obb(pts);
      if (!o) flatRoof(buckets.iron, pts, top, rc);
      else {
        const ridge = hash(id, 7) % 100 < 45 ? gableRoof(o, top, gMax, rc, wc, rise) : hipRoof(buckets.iron, o, top, rc, rise);
        if (hash(id, 8) % 100 < 60) addChimney(o, top, ridge, id);
      }
      r.top = top;
    } else if (r.kind === 'shed') {
      const top = lid ? Math.max(gMax + 1.8, gMid + clamp(lid[1], 1.8, 5)) : gMax + 2.4;
      walls(buckets.house, pts, base, gMax, top, 3, 3, own || pick(BIG_WALL, id, 3));
      flatRoof(buckets.iron, pts, top, roofCol || pick(ROOFS, id, 2));
      r.top = top;
    } else {
      const h = lid ? Math.max(2.5, gMid + lid[1] * 0.97 - gMax) : ht || (lv ? lv * 3.3 + 0.5 : r.kind === 'shop' ? 6.5 : 8), top = gMax + h;
      if (r.kind === 'shop' || h <= 9) walls(buckets.shop, pts, base, gMax, top, 5, 6, own || pick(SHOP_WALL, id, 4));
      else walls(buckets.big, pts, base, gMax, top, 4, 3.2, own || pick(BIG_WALL, id, 5));
      flatRoof(buckets.flat, pts, top, roofCol || pick(BIG_WALL, id, 6));
      r.top = top;
    }
    landmarkAfter(r);
  }
  for (const k in buckets) {
    const b = buckets[k]; if (!b.p.length) continue;
    const m = new THREE.Mesh(bucketGeo(b), MATS[k]); m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  if (chimneys.length) {
    const cm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 1, 0.7).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x8a4a3a }), chimneys.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    chimneys.forEach(([x, z, y, h, rot], i) => cm.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, rot), new THREE.Vector3(1, h, 1))));
    cm.castShadow = true; scene.add(cm);
  }
}
export function bucketGeo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', asAttr(b.p, 3));
  g.setAttribute('normal', asAttr(b.n, 3));
  g.setAttribute('uv', asAttr(b.u, 2));
  g.setAttribute('color', asAttr(b.c, 3));
  return g;
}
