import * as THREE from 'three';
import { flatRoof as flatRoofFn, hipRoof, walls as wallsFn } from './buildings.js';
import { toXZ } from './config.js';
import { pointInPoly } from './geom.js';
import { scene } from './render.js';
import { roadInfo } from './roads.js';
import { heightAt } from './terrain.js';
import { MATS, asAttr, buckets, detUV, mkBucket, tri } from './textures.js';

// ================= Hand-tuned landmarks =================
// Keyed by OpenStreetMap way id. Three flavours:
//  * bands: the facade as horizontal bands (heights in metres above the highest ground under it), plus optional signs.
//    The total height comes from the LiDAR when baked, otherwise `height`.
//      band: [from, to, material, metres per texture repeat across, metres per repeat up, tint]; 'top' = full height.
//  * build(r, ctx): a custom builder that replaces the procedural building entirely; returns the roof height.
//  * after(r): the procedural building is generated as normal, then this adds extra geometry (e.g. one shop's
//    facade inside a long OSM block). `kind` / `wall` override the record's kind / wall colour beforehand.
// `anchor: [lat, lon]` is a fallback when the way id isn't in the data (re-mapped OSM): the building containing it.
const TERRA = '#ffffff', GLASS = '#ffffff', CONCRETE = '#e4e1da';
export const LANDMARKS = {
  // Wellington Regional Hospital (2009): terracotta rainscreen podium, glass curtain walls above
  1155346744: { name: 'Main Hospital Building', height: 27, bands: [[0, 8, 'terra', 3, 3, TERRA], [8, -1.2, 'glass', 3, 3.8, GLASS], [-1.2, 'top', 'terra', 3, 3, TERRA]],
    signs: [{ text: 'Wellington Regional Hospital', bg: '#f4f2ee', fg: '#1d4f7a', big: true }] },
  956058555: { name: 'Emergency Department', height: 9, bands: [[0, 4.5, 'terra', 3, 3, TERRA], [4.5, 'top', 'glass', 3, 3.8, GLASS]],
    signs: [{ text: 'Te Pae Tiaki Emergency Department', bg: '#c8102e', fg: '#ffffff', big: true }] },
  561924154: { name: 'Clinical Services Block', height: 40, bands: [[0, 'top', 'big', 4, 3.6, CONCRETE]] },
  956058589: { name: 'Ward Support Block', height: 36, bands: [[0, 'top', 'big', 4, 3.6, CONCRETE]] },
  1155361067: { name: 'Grace Neill Block', height: 36, bands: [[0, 'top', 'big', 4, 3.6, '#ede6d8']] },

  // MOON bar, 167 Riddiford St. OSM maps the whole 161–167 block as one way; the bar node (2588669924) sits in its
  // south end. The block keeps its normal shop treatment (verandah etc.); Moon's own two-storey facade is added on top.
  553203134: { name: 'Moon (167 Riddiford St)', anchor: [-41.3132459, 174.7798505], kind: 'shop', wall: '#d9a7a4', after: r => buildMoon(r) },
  553204227: { name: '169–171 Riddiford St (cream, green trim)', wall: '#efe7cc' },
  // 14 Constable St: two-storey Victorian villa with a double-height verandah (between Newday at 12 and the 2020s flats)
  553204452: { name: '14 Constable St villa', anchor: [-41.3137600, 174.7806744], maxArea: 250, build: (r, ctx) => buildVilla(r, ctx) },
  // Newtown Library, 11 Constable St (Wellington City Libraries): single-storey 1980s pavilion, glazed gable under a dark brown canopy
  553203247: { name: 'Newtown Library', street: 'Constable Street', build: (r, ctx) => buildLibrary(r, ctx) },
};

// Match table entries to building records (by id, else by anchor point). Call once before emitting.
export function matchLandmarks(recs) {
  const byId = new Map(recs.map(r => [r.id, r]));
  for (const [id, L] of Object.entries(LANDMARKS)) {
    let r = byId.get(+id);
    if (!r && L.anchor) {
      const [x, z] = toXZ(L.anchor[0], L.anchor[1]);
      r = recs.find(q => !q.lm && (!L.maxArea || q.area < L.maxArea) && pointInPoly(x, z, q.pts));
    }
    if (!r) { console.info('landmark not found:', L.name); continue; }
    r.lm = L;
    if (L.kind) r.kind = L.kind;
    if (L.wall) r.wallColor = L.wall;
  }
}

// Build a landmark that replaces the procedural building; returns the roof height (absolute) or null.
export function buildLandmark(r, lidarTop, walls, flatRoof) {
  const L = r.lm ?? LANDMARKS[r.id];
  if (!L || (!L.bands && !L.build)) return null;
  const g = r.gMax, H = lidarTop ? Math.max(4, lidarTop - g) : L.height, top = g + H;
  if (L.build) {
    try { const t = L.build(r, { lidarTop, walls, flatRoof }); if (t == null) return null; r.kind = 'landmark'; return t; }
    catch (e) { console.warn('landmark build failed', L.name, e); return null; }
  }
  const at = v => v === 'top' ? top : v < 0 ? top + v : g + v;
  L.bands.forEach(([a, b, mat, us, vs, tint], i) => {
    const y0 = i === 0 ? r.gMin - 0.6 : at(a), y1 = at(b);
    if (y1 > y0) walls(buckets[mat], r.pts, y0, g, y1, us, vs, new THREE.Color(tint));
  });
  flatRoof(buckets.flat, r.pts, top, new THREE.Color(L.roof || '#cfcbc3'));
  for (const s of L.signs || []) r.pois.push({ x: r.cx, z: r.cz, name: s.text, tags: {}, brand: { sign: s.bg, text: s.fg }, big: s.big });
  r.kind = 'landmark';
  return top;
}
// Extra geometry after the normal procedural building (r.top is known by now).
export function landmarkAfter(r) {
  if (!r.lm?.after) return;
  try { r.lm.after(r); } catch (e) { console.warn('landmark extra failed', r.lm.name, e); }
}

// ================= Geometry helpers =================
const C = hex => new THREE.Color(hex), WHITE = new THREE.Color(1, 1, 1);
// Signs placed after the verandahs exist (from shops.js) go here and are flushed by flushLandmarkSigns().
const lateB = mkBucket();
export function flushLandmarkSigns() {
  if (!lateB.p.length) return;
  const g = new THREE.BufferGeometry();
  for (const [k, n] of [['p', 'position'], ['n', 'normal'], ['u', 'uv'], ['c', 'color']]) g.setAttribute(n, asAttr(lateB[k], k === 'u' ? 2 : 3));
  const m = new THREE.Mesh(g, MATS.det); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  lateB.p = []; lateB.n = []; lateB.u = []; lateB.c = [];
}

// The street-facing edge: outward normal pointing at the nearest (preferably named) road.
export function frontEdge(r, street) {
  let best = null;
  const n = r.pts.length;
  for (let i = 0; i < n; i++) {
    const a = r.pts[i], b = r.pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 2) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    let nx = dz, nz = -dx;
    if ((mx - r.cx) * nx + (mz - r.cz) * nz < 0) { nx = -nx; nz = -nz; }
    const ri = roadInfo(mx + nx * 0.5, mz + nz * 0.5), ahead = roadInfo(mx + nx * 3, mz + nz * 3);
    if (!(ahead.d < ri.d)) continue;                                   // normal must point toward the road
    const score = ri.d + (street && ri.name !== street ? 25 : 0) - Math.min(L, 12) * 0.3;
    if (!best || score < best.score) best = { a, b, L, dx, dz, nx, nz, mx, mz, ri, score };
  }
  return best;
}
// A street-facing frame: u = viewer's right (looking at the facade from the street), o = outward from the facade, y up.
function frame(cx, cz, nx, nz) {
  const rx = nz, rz = -nx;
  const P = (u, o, y) => [cx + rx * u + nx * o, y, cz + rz * u + nz * o];
  return { P, cx, cz, nx, nz, rx, rz };
}
function quad(b, A, B, Cc, D, col, uv = [0, 0, 1, 1]) {
  const [u0, v0, u1, v1] = uv;
  tri(b, A, B, Cc, [u0, v0], [u1, v0], [u1, v1], col); tri(b, A, Cc, D, [u0, v0], [u1, v1], [u0, v1], col);
}
// Facade-parallel textured quad from the atlas.
function fq(b, F, u0, u1, y0, y1, o, reg, col = WHITE) {
  quad(b, F.P(u0, o, y0), F.P(u1, o, y0), F.P(u1, o, y1), F.P(u0, o, y1), col, detUV(reg));
}
// Same, but in the plane perpendicular to the facade at u (o0 -> o1 left to right as seen from +u side).
function sq(b, F, u, o0, o1, y0, y1, reg, col = WHITE) {
  quad(b, F.P(u, o0, y0), F.P(u, o1, y0), F.P(u, o1, y1), F.P(u, o0, y1), col, detUV(reg));
}
// Axis-aligned (in the frame) box, untextured.
function box(b, F, u0, u1, o0, o1, y0, y1, col, bottom = false) {
  const P = F.P;
  quad(b, P(u0, o1, y0), P(u1, o1, y0), P(u1, o1, y1), P(u0, o1, y1), col);   // front
  quad(b, P(u1, o0, y0), P(u0, o0, y0), P(u0, o0, y1), P(u1, o0, y1), col);   // back
  quad(b, P(u1, o1, y0), P(u1, o0, y0), P(u1, o0, y1), P(u1, o1, y1), col);   // right
  quad(b, P(u0, o0, y0), P(u0, o1, y0), P(u0, o1, y1), P(u0, o0, y1), col);   // left
  quad(b, P(u0, o1, y1), P(u1, o1, y1), P(u1, o0, y1), P(u0, o0, y1), col);   // top
  if (bottom) quad(b, P(u0, o0, y0), P(u1, o0, y0), P(u1, o1, y0), P(u0, o1, y0), col);
}
// Square-section beam between two world points (tree trunks, branches).
function beam(b, p, q, w, col) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d) || 1;
  const t = [d[0] / L, d[1] / L, d[2] / L];
  let s = Math.abs(t[1]) < 0.9 ? [t[2], 0, -t[0]] : [1, 0, 0]; const sl = Math.hypot(...s); s = s.map(v => v / sl);
  const k = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]];
  const h = w / 2, off = (c, i, j) => [c[0] + (s[0] * i + k[0] * j) * h, c[1] + (s[1] * i + k[1] * j) * h, c[2] + (s[2] * i + k[2] * j) * h];
  const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < 4; i++) {
    const [a1, b1] = ring[i], [a2, b2] = ring[(i + 1) % 4];
    quad(b, off(p, a1, b1), off(p, a2, b2), off(q, a2, b2), off(q, a1, b1), col);
  }
}
// Textured disc facing the street (MOON sign).
function disc(b, F, u, o, y, rad, reg, seg = 20) {
  const [u0, v0, u1, v1] = detUV(reg), cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2, hv = (v1 - v0) / 2;
  const c = F.P(u, o, y);
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    tri(b, c, F.P(u + Math.cos(a0) * rad, o, y + Math.sin(a0) * rad), F.P(u + Math.cos(a1) * rad, o, y + Math.sin(a1) * rad),
      [cu, cv], [cu + Math.cos(a0) * hu, cv + Math.sin(a0) * hv], [cu + Math.cos(a1) * hu, cv + Math.sin(a1) * hv], WHITE);
  }
}
// Repeat an atlas strip along a run (lace, balustrade, fence), each tile about `tile` metres wide.
function strip(b, F, u0, u1, y0, y1, o, reg, tile) {
  const n = Math.max(1, Math.round((u1 - u0) / tile));
  for (let i = 0; i < n; i++) fq(b, F, u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n, y0, y1, o, reg);
}
function sideStrip(b, F, u, o0, o1, y0, y1, reg, tile) {
  const n = Math.max(1, Math.round(Math.abs(o1 - o0) / tile));
  for (let i = 0; i < n; i++) sq(b, F, u, o0 + (o1 - o0) * i / n, o0 + (o1 - o0) * (i + 1) / n, y0, y1, reg);
}
const rectPts = (F, u0, u1, o0, o1) => [F.P(u0, o1, 0), F.P(u1, o1, 0), F.P(u1, o0, 0), F.P(u0, o0, 0)].map(p => [p[0], p[2]]);

// ================= MOON, 167 Riddiford St =================
// Dark red-brown weatherboards, white sashes in orange facings (double, single, double), white stepped false front,
// black gig-postered shopfront under the block's verandah, MOON disc + HEADQUARTERS / INTERGALACTIC COFFEE signs.
function buildMoon(r) {
  const fe = frontEdge(r, 'Riddiford Street');
  if (!fe) return;
  const [ax, az] = toXZ(...LANDMARKS[553203134].anchor);
  const W = Math.min(8.2, fe.L - 0.2);
  let s = (ax - fe.a[0]) * fe.dx + (az - fe.a[1]) * fe.dz;              // anchor along the front edge
  let s0 = Math.max(0.05, Math.min(fe.L - W - 0.05, s - W / 2));
  if (s0 < 1.5) s0 = 0.05; else if (fe.L - (s0 + W) < 1.5) s0 = fe.L - W - 0.05;   // snap to the block's end wall
  const sc = s0 + W / 2, F = frame(fe.a[0] + fe.dx * sc, fe.a[1] + fe.dz * sc, fe.nx, fe.nz), P = F.P, h = W / 2;
  const gAt = (u, o) => { const p = P(u, o, 0); return heightAt(p[0], p[2]); }, gF = Math.max(gAt(-h, 0), gAt(h, 0));
  const base = Math.min(r.gMin, gF) - 0.6, DEPTH = 10, F0 = 0.12;           // facade sits 12 cm proud of the block's wall
  const EAVE = gF + 6.55, CORN = gF + 6.85;
  const brown = C('#7c3a2b'), orange = C('#d8732c'), white = C('#f3f1ea');
  const B = buckets, rect = rectPts(F, -h, h, -DEPTH, F0);
  wallsFn(B.board, rect, base, gF, CORN, 1.5, 1.5, brown);
  flatRoofFn(B.flat, rect, CORN - 0.05, C('#9a9a96'));
  // ground floor shopfront + fascia band behind the verandah
  fq(B.det, F, -h + 0.18, h - 0.18, gF, gF + 3.05, F0 + 0.02, 'shopfront');
  box(B.plain, F, -h, h, F0, F0 + 0.04, gF + 3.05, gF + 3.6, C('#1b1b1b'));
  // orange corner boards
  for (const u of [-h + 0.09, h - 0.09]) box(B.plain, F, u - 0.09, u + 0.09, F0, F0 + 0.07, gF + 3.05, EAVE, orange);
  // upstairs windows (from the photo: double, single, double), with orange sills and heads
  const sill = gF + 4.05, top = gF + 5.75;
  for (const [u, w, reg] of [[-2.55, 1.45, 'win2'], [-0.85, 0.85, 'win1'], [1.2, 1.95, 'win2']]) {
    const uc = u * W / 8.2;
    fq(B.det, F, uc - w / 2, uc + w / 2, sill, top, F0 + 0.03, reg);
    box(B.plain, F, uc - w / 2 - 0.12, uc + w / 2 + 0.12, F0, F0 + 0.14, sill - 0.1, sill, orange);
    box(B.plain, F, uc - w / 2 - 0.12, uc + w / 2 + 0.12, F0, F0 + 0.12, top, top + 0.14, orange);
  }
  // cornice + white stepped false-front parapet
  box(B.plain, F, -h - 0.05, h + 0.05, F0, F0 + 0.32, EAVE, CORN, C('#c86a2e'));
  box(B.plain, F, -h, h, F0, F0 + 0.22, CORN, CORN + 0.75, white);
  box(B.plain, F, -h * 0.62, h * 0.62, F0, F0 + 0.22, CORN + 0.75, CORN + 1.0, white);
  box(B.plain, F, -h * 0.3, h * 0.3, F0, F0 + 0.22, CORN + 1.0, CORN + 1.25, white);
  box(B.plain, F, -h - 0.04, h + 0.04, F0 - 0.02, F0 + 0.26, CORN + 0.7, CORN + 0.78, C('#e2ded3'));   // moulding

  // Verandah: the block's own (shops.js) with thin posts; signs go on its fascia once it exists.
  r.verPosts = true; r.verColor = '#dcdad3';
  r.onVerandah = edges => {
    const e = edges.find(e => (e.a === fe.a && e.b === fe.b) || (e.a === fe.b && e.b === fe.a));
    const y0 = e ? e.vy : gF + 3.0, y1 = y0 + 0.6, D = e ? e.depth + 0.04 : F0 + 0.3;
    const b = lateB;
    fq(b, F, -0.15 * W / 8.2, h + 0.1, y0 - 0.05, y1 + 0.4, D, 'hq');                       // HEADQUARTERS
    disc(b, F, -2.45 * W / 8.2, D + 0.02, (y0 + y1) / 2 + 0.2, 0.72, 'moon');                 // the MOON disc
    fq(b, F, -h - 1.7, -h + 0.45, y0 - 0.15, y1 + 0.2, D, 'igc');                            // INTERGALACTIC COFFEE
    fq(b, F, -3.3 * W / 8.2, -2.6 * W / 8.2, y0 - 0.5, y0 - 0.18, F0 + 0.1, 'pizza');        // PIZZA (over the door)
    fq(b, F, -1.55 * W / 8.2, -1.0 * W / 8.2, y0 - 0.65, y0 - 0.1, Math.min(1.2, D - 0.3), 'music');   // MUSIC VENUE (hanging)
    box(b, F, -1.5 * W / 8.2, -1.48 * W / 8.2, Math.min(1.2, D - 0.3) - 0.01, Math.min(1.2, D - 0.3) + 0.01, y0 - 0.1, y0, C('#333'));
  };
  // Don't also give the bar a generic name sign.
  r.pois = r.pois.filter(p => !/^moon$/i.test(p.name));
}

// ================= 14 Constable St: Victorian villa =================
// White weatherboards, grey iron hip roof, double-height verandah (posts, lace frieze, balcony balustrade, brackets),
// red front door with leadlights, sash windows, charcoal picket fence with finial posts, cabbage tree in the garden.
function buildVilla(r) {
  const fe = frontEdge(r, 'Constable Street');
  if (!fe) return null;
  // frame on the front edge midpoint; t = depth into the lot (= -o)
  const F = frame(fe.mx, fe.mz, fe.nx, fe.nz), P = F.P;
  const pr = r.pts.map(([x, z]) => ({ u: (x - fe.mx) * F.rx + (z - fe.mz) * F.rz, t: -((x - fe.mx) * fe.nx + (z - fe.mz) * fe.nz) }));
  const tMax = Math.max(...pr.map(p => p.t)), Bd = Math.min(tMax, 11);
  const fr = pr.filter(p => p.t <= Bd + 0.5), uL = Math.min(...fr.map(p => p.u)), uR = Math.max(...fr.map(p => p.u));
  if (uR - uL < 4 || Bd < 6) return null;
  const mid0 = (uL + uR) / 2;                                 // footprint doesn't look like a villa: fall back
  const gAt = (u, o) => { const p = P(u, o, 0); return heightAt(p[0], p[2]); }, gF = Math.max(gAt(uL, 0), gAt(uR, 0), gAt(mid0, 0));
  const base = r.gMin - 0.6, Vd = 1.9, EAVE = gF + 6.0, GF2 = gF + 3.1;
  const white = C('#f6f5f0'), grey = C('#8d9296'), B = buckets, W = uR - uL, mid = (uL + uR) / 2;
  const U = x => mid + x * W / 6.2;                                          // photo positions on a ~6.2 m front

  // body (two storeys) behind the verandah, and a single-storey lean-to over the rest of the footprint
  wallsFn(B.board, rectPts(F, uL, uR, -Bd, -Vd), base, gF, EAVE, 1.5, 1.5, white);
  const back = pr.filter(p => p.t > Bd - 0.5);
  if (tMax > Bd + 1 && back.length) {
    const bL = Math.max(uL - 1, Math.min(...back.map(p => p.u))), bR = Math.min(uR + 1, Math.max(...back.map(p => p.u)));
    const lean = rectPts(F, bL, bR, -tMax, -Bd + 0.1);
    wallsFn(B.board, lean, base, gF, gF + 3.0, 1.5, 1.5, white);
    flatRoofFn(B.iron, lean, gF + 3.05, grey);
  }
  // hip roof over body + verandah
  const roofO = { cx: P(mid, -Bd / 2, 0)[0], cz: P(mid, -Bd / 2, 0)[2], U: [-fe.nx, -fe.nz], V: [F.rx, F.rz], a: Bd / 2, b: W / 2 };
  if (roofO.b > roofO.a) { [roofO.a, roofO.b] = [roofO.b, roofO.a]; [roofO.U, roofO.V] = [roofO.V, roofO.U]; }
  const ridge = hipRoof(B.iron, roofO, EAVE, grey, 2.3);
  box(B.plain, F, uL - 0.35, uR + 0.35, 0.33, 0.37, EAVE - 0.22, EAVE, white);           // front fascia
  box(B.plain, F, U(1.6) - 0.3, U(1.6) + 0.3, -Bd * 0.55, -Bd * 0.55 + 0.6, EAVE, ridge + 0.5, C('#8a4a3a'));  // chimney

  // front wall: red door + sash windows (ground), french door + sash (upstairs)
  const fw = -Vd + 0.03;
  fq(B.det, F, U(-1.95) - 0.5, U(-1.95) + 0.5, gF + 0.25, gF + 2.75, fw, 'door');
  fq(B.det, F, U(0.35) - 0.48, U(0.35) + 0.48, gF + 0.7, gF + 2.65, fw, 'vwin');
  fq(B.det, F, U(1.4) - 0.48, U(1.4) + 0.48, gF + 0.7, gF + 2.65, fw, 'vwin');
  fq(B.det, F, U(-1.2) - 0.5, U(-1.2) + 0.5, GF2 + 0.25, GF2 + 2.5, fw, 'vwin');
  fq(B.det, F, U(1.1) - 0.48, U(1.1) + 0.48, GF2 + 0.55, GF2 + 2.4, fw, 'vwin');
  // a window on each side wall per floor
  for (const [u, o] of [[uL - 0.03, -1], [uR + 0.03, 1]]) for (const y of [gF + 0.8, GF2 + 0.6]) {
    const t0 = -Vd - 2.4, t1 = t0 - 0.95;
    sq(B.det, F, u, o > 0 ? t0 : t1, o > 0 ? t1 : t0, y, y + 1.8, 'vwin');
  }

  // verandah: deck, posts, lace frieze + brackets (lower), balcony floor, balustrade, frieze (upper)
  box(B.plain, F, uL, uR, -Vd, 0, gF - 0.4, gF + 0.25, C('#9a9790'));
  const postsU = [uL + 0.08, mid - W * 0.18, mid + W * 0.18, uR - 0.08];
  for (const pu of postsU) {
    box(B.plain, F, pu - 0.07, pu + 0.07, -0.21, -0.07, gF + 0.25, GF2, white);
    box(B.plain, F, pu - 0.06, pu + 0.06, -0.2, -0.08, GF2 + 0.25, EAVE - 0.2, white);
  }
  box(B.plain, F, uL, uR, -Vd + 0.02, 0.02, GF2, GF2 + 0.25, white);                     // balcony floor / beam
  const oF = -0.14;
  strip(B.det, F, uL, uR, GF2 - 0.42, GF2, oF, 'lace', 1.0);
  strip(B.det, F, uL, uR, EAVE - 0.55, EAVE - 0.2, oF, 'lace', 1.0);
  strip(B.det, F, uL, uR, GF2 + 0.25, GF2 + 1.15, oF, 'balus', 1.1);
  for (const pu of postsU) for (const sgn of [-1, 1]) {
    if ((pu <= uL + 0.1 && sgn < 0) || (pu >= uR - 0.1 && sgn > 0)) continue;
    const [u0, u1] = sgn < 0 ? [pu - 0.45, pu - 0.07] : [pu + 0.07, pu + 0.45];
    const uv = detUV('bracket'), flip = sgn < 0 ? [uv[2], uv[1], uv[0], uv[3]] : uv;
    for (const yb of [GF2 - 0.42, EAVE - 0.55]) quad(B.det, P(u0, oF, yb - 0.38), P(u1, oF, yb - 0.38), P(u1, oF, yb), P(u0, oF, yb), WHITE, flip);
  }
  for (const u of [uL + 0.01, uR - 0.01]) {                                    // verandah ends
    sideStrip(B.det, F, u, -Vd, oF, GF2 - 0.42, GF2, 'lace', 1.0);
    sideStrip(B.det, F, u, -Vd, oF, GF2 + 0.25, GF2 + 1.15, 'balus', 1.1);
  }

  // picket fence on the boundary, set back from the kerb
  let k = 0.5;
  for (let kk = 2.6; kk >= 0.5; kk -= 0.2) { const q = P(mid, kk, 0), ri = roadInfo(q[0], q[2]); if (ri.d - ri.w / 2 >= 1.8) { k = kk; break; } }
  const fL = uL - 0.6, fR = uR + 0.6, nSeg = Math.max(2, Math.round((fR - fL) / 2.1));
  const char = C('#2c2f31');
  for (let i = 0; i <= nSeg; i++) {
    const u = fL + (fR - fL) * i / nSeg, p = P(u, k, 0), g = heightAt(p[0], p[2]);
    box(B.plain, F, u - 0.07, u + 0.07, k - 0.07, k + 0.07, g - 0.2, g + 1.25, char);
    box(B.plain, F, u - 0.045, u + 0.045, k - 0.045, k + 0.045, g + 1.25, g + 1.42, char);    // finial
    if (i < nSeg) {
      const u2 = fL + (fR - fL) * (i + 1) / nSeg, p2 = P(u2, k, 0), g2 = heightAt(p2[0], p2[2]);
      quad(B.det, P(u + 0.07, k, g), P(u2 - 0.07, k, g2), P(u2 - 0.07, k, g2 + 1.1), P(u + 0.07, k, g + 1.1), WHITE, detUV('fence'));
    }
  }

  // cabbage tree (tī kōuka) in the front garden: forked trunk, spiky leaf heads
  const tb = P(U(0.6), k * 0.45, 0), tg = heightAt(tb[0], tb[2]), bark = C('#7d7262');
  const fork = [tb[0], tg + 3.2, tb[2]];
  beam(B.plain, [tb[0], tg - 0.2, tb[2]], fork, 0.24, bark);
  const heads = [[-1.1, 0.3, 2.0], [0.9, 0.1, 2.6], [0.1, -0.5, 3.1], [1.6, 0.4, 1.6]];
  for (const [du, dout, dy] of heads) {
    const tip = P(U(0.6) + du, k * 0.45 + dout, 0); tip[1] = fork[1] + dy;
    beam(B.plain, fork, tip, 0.14, bark);
    const sz = 0.85;
    for (const a of [0, Math.PI / 3, 2 * Math.PI / 3]) {
      const ca = Math.cos(a) * sz, sa = Math.sin(a) * sz, uv = detUV('leaves');
      quad(B.det, [tip[0] - ca, tip[1] - sz * 0.8, tip[2] - sa], [tip[0] + ca, tip[1] - sz * 0.8, tip[2] + sa],
        [tip[0] + ca, tip[1] + sz * 1.0, tip[2] + sa], [tip[0] - ca, tip[1] + sz * 1.0, tip[2] - sa], WHITE, uv);
    }
  }
  return EAVE;
}

// ================= Newtown Library, 11 Constable St =================
// From the one usable photo (Commons, Tom Ackroyd) + OSM: the footprint's 18 m south edge faces Constable St. The entrance sits at the
// west (Riddiford) end under a deep dark-brown canopy with white serif LIBRARY + green roundel; red round columns and cream square
// columns carry the canopy and a shallow asymmetric glazed gable (apex near the west end, falling east); grey block dado; black-framed
// glazing. Rear 'hall' is a plain flat-roofed box (guessed: no photo of the back/east sides).
function buildLibrary(r) {
  const fe = frontEdge(r, 'Constable Street');
  if (!fe) return null;
  const F = frame(fe.mx, fe.mz, fe.nx, fe.nz), P = F.P;
  const pr = r.pts.map(([x, z]) => ({ u: (x - fe.mx) * F.rx + (z - fe.mz) * F.rz, t: -((x - fe.mx) * fe.nx + (z - fe.mz) * fe.nz) }));
  const tMax = Math.max(...pr.map(p => p.t)), Bd = Math.min(tMax, 14);
  const ua = (fe.a[0] - fe.mx) * F.rx + (fe.a[1] - fe.mz) * F.rz, ub = (fe.b[0] - fe.mx) * F.rx + (fe.b[1] - fe.mz) * F.rz;
  const uL = Math.min(ua, ub), uR = Math.max(ua, ub), W = uR - uL;
  if (W < 8 || Bd < 8) return null;
  const gAt = (u, o) => { const p = P(u, o, 0); return heightAt(p[0], p[2]); }, gF = Math.max(gAt(uL, 0), gAt(uR, 0), gAt((uL + uR) / 2, 0));
  const base = r.gMin - 0.6, B = buckets;
  const brown = C('#4a382d'), red = C('#b52a2d'), cream = C('#e6e2d6'), black = C('#1a1a1c'), dado = C('#b4b5b0');
  const EAVE = gF + 3.75, CAN = gF + 3.15, IN = -1.9;             // canopy underside, glazing plane inset 1.9 m under it
  const apexU = uL + Math.min(4.6, W * 0.26), yApex = gF + 7.3, yW = gF + 4.7, yE = gF + 3.9;
  const rake = u => u <= apexU ? yW + (yApex - yW) * (u - uL) / (apexU - uL) : yApex + (yE - yApex) * (u - apexU) / (uR - apexU);

  // rear + side walls: every footprint edge except the street front, as plain pale render under a flat roof
  const n = r.pts.length;
  for (let i = 0; i < n; i++) {
    const a = pr[i], b = pr[(i + 1) % n];
    if (Math.max(a.t, b.t) < 2.2) continue;
    const A = r.pts[i], Bp = r.pts[(i + 1) % n], L = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]); if (L < 0.05) continue;
    wallsFn(B.big, [A, Bp], base, gF, EAVE, 4, 3.2, C('#d7d2c4'));
  }
  flatRoofFn(B.flat, r.pts, EAVE, C('#8f918e'));

  // ---- glazing line, set back under the canopy ----
  const nCol = Math.max(5, Math.round(W / 1.5)), du = W / nCol, doorN = 2;      // door bays at the west (entrance) end
  for (let i = 0; i < nCol; i++) {
    const u0 = uL + du * i, u1 = u0 + du;
    if (i < doorN) fq(B.det, F, u0, u1, gF + 0.05, CAN, IN + 0.03, 'libdoor');
    else fq(B.det, F, u0, u1, gF + 0.95, CAN, IN + 0.03, 'libglass');
    box(B.plain, F, u0 - 0.04, u0 + 0.04, IN, IN + 0.1, gF, CAN, black);       // mullions
  }
  box(B.plain, F, uL, uR, IN, IN + 0.12, gF, gF + 0.95, dado);               // grey block dado
  box(B.plain, F, uL, uR, IN - 0.02, IN + 0.14, gF - 0.4, gF, C('#9a9a95'));
  // canopy slab and fascia (brown), soffit lit by downlights
  box(B.plain, F, uL - 0.1, uR + 0.1, IN, 0.12, CAN, CAN + 0.7, brown);
  fq(B.det, F, uL + 0.3, Math.min(uR - 0.3, apexU - 0.35), CAN + 0.02, CAN + 0.68, 0.14, 'libsign');   // LIBRARY sign on the west end of the fascia
  for (let u = uL + 1.5; u < uR - 0.5; u += 2.6) box(B.plain, F, u - 0.12, u + 0.12, -1.2, -1.0, CAN - 0.02, CAN, C('#f4efd8'));   // downlights

  // ---- clerestory gable above the canopy ----
  const cN = Math.max(6, Math.round(W / 1.4));
  for (let i = 0; i < cN; i++) {
    const u0 = uL + W * i / cN, u1 = uL + W * (i + 1) / cN, y0 = CAN + 0.7;
    const uv = detUV('libglass');
    quad(B.det, P(u0, IN + 0.5, y0), P(u1, IN + 0.5, y0), P(u1, IN + 0.5, rake(u1) - 0.35), P(u0, IN + 0.5, rake(u0) - 0.35), WHITE, uv);
    box(B.plain, F, u0 - 0.04, u0 + 0.04, IN + 0.45, IN + 0.6, y0, rake(u0) - 0.3, black);
  }
  box(B.plain, F, uL, uR, IN + 0.45, IN + 0.62, CAN + 1.9, CAN + 2.0, black);   // transom
  // rakes: dark brown fascia boards following the roof edge, plus the two roof planes (iron, brown) running back
  const rk = (u0, u1) => beam(B.plain, P(u0, 0.4, rake(u0) + 0.05), P(u1, 0.4, rake(u1) + 0.05), 0.4, brown);
  rk(uL, apexU); rk(apexU, uR);
  const roofC = C('#5a4a42'), top = (u, t) => P(u, t, rake(u));
  const quadUV = (A, Bq, Cc, D) => { tri(B.iron, A, Bq, Cc, [0, 0], [1, 0], [1, 2], roofC); tri(B.iron, A, Cc, D, [0, 0], [1, 2], [0, 2], roofC); };
  quadUV(top(uL - 0.3, 0.45), top(apexU, 0.45), top(apexU, -Bd), top(uL - 0.3, -Bd));
  quadUV(top(apexU, 0.45), top(uR + 0.3, 0.45), top(uR + 0.3, -Bd), top(apexU, -Bd));
  // soffit under the front rake and gable-end infill at the back
  for (const [u0, u1] of [[uL, apexU], [apexU, uR]]) quad(B.plain, P(u0, 0.4, rake(u0) - 0.3), P(u1, 0.4, rake(u1) - 0.3), P(u1, IN + 0.5, rake(u1) - 0.3), P(u0, IN + 0.5, rake(u0) - 0.3), brown);

  // ---- columns: red round (full height at the apex, shorter at the east), cream square between ----
  const cols = [[0.25, 'brown', 0.2], [apexU - uL, 'red', 0.3], [8.3, 'cream', 0.2], [11.9, 'cream', 0.2], [W - 2.2, 'red', 0.3], [W - 0.25, 'brown', 0.2]];
  for (const [d, kind, hw] of cols) {
    const u = Math.min(uR - 0.2, uL + d), top2 = kind === 'red' ? Math.max(CAN + 1.2, rake(u) - 0.5) : CAN;
    if (kind === 'red') {                                                          // round column: 8-sided prism
      const ring = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * hw, Math.sin(k * Math.PI / 4) * hw]);
      for (let k = 0; k < 8; k++) { const [a1, b1] = ring[k], [a2, b2] = ring[(k + 1) % 8];
        quad(B.plain, P(u + a1, -0.1 + b1, gF - 0.1), P(u + a2, -0.1 + b2, gF - 0.1), P(u + a2, -0.1 + b2, top2), P(u + a1, -0.1 + b1, top2), red); }
    } else box(B.plain, F, u - hw, u + hw, -0.3, -0.1, gF - 0.1, top2, kind === 'cream' ? cream : brown);
  }
  // red after-hours book return drawers + a P30/P10 parking sign pole at the west end of the kerb
  box(B.plain, F, uL + 3.2, uL + 4.8, IN + 0.1, IN + 0.3, gF + 0.1, gF + 0.7, red);
  const pole = P(uL + 1.4, 2.6, 0), pg = heightAt(pole[0], pole[2]);
  beam(B.plain, [pole[0], pg, pole[2]], [pole[0], pg + 3.1, pole[2]], 0.09, C('#555a5e'));
  box(B.plain, F, uL + 1.25, uL + 1.55, 2.55, 2.59, pg + 2.55, pg + 3.05, C('#1b5fa8'));
  box(B.plain, F, uL + 1.25, uL + 1.55, 2.55, 2.59, pg + 2.0, pg + 2.5, C('#1b5fa8'));
  r.pois = r.pois.filter(p => !/library/i.test(p.name));   // the building is its own sign
  return yApex;
}
