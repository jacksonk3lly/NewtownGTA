import * as THREE from 'three';
import { detailBucket, registerDetailMaterial, shellBucket } from './detail.js';
import { nearby, pointInPoly } from './geom.js';
import { roadInfo } from './roads.js';
import { BAND, BAND_M, DATE_SLOTS, GHOSTS, bandV, decUV, facUV, nameSlot, seeded, texDecor, texFac, texRoof, texWall } from './shoptex.js';
import { heightAt } from './terrain.js';
import { buckets, tri } from './textures.js';

// ================= Commercial / larger buildings =================
// buildCommercial(r, ctx) builds a shop/office/apartment/institutional building in full and returns
// its roof-line height (absolute y: the parapet line for flat roofs, the eave for pitched ones), or null
// to fall back to the simple generic version in buildings.js.
//
// Types: timber (Victorian/Edwardian two-storey timber shop), brick (1910s-30s brick/plaster), deco (1930s),
// single (single-storey shop), modern (1960s-80s commercial/office), mixed (modern mixed-use apartments),
// super (supermarket box), church, hall (community/scout/church halls), school, kinder, industrial,
// inst (university / medical / library / community / fire station), flats (walk-up / council flats).
//
// Geometry goes into two kinds of bucket (js/detail.js):
//  * shell (always visible, one shared chunk so it's a handful of draw calls): walls, shopfront glass,
//    windows, parapets, cornices, canopies, spires, roofs. ~<=250 tris per building.
//  * detail (per 120 m chunk, hidden when far): facings, sills, mullions, pilaster caps, mouldings,
//    balconies, fire escapes, roof plant, downpipes, signs, murals… ~<=800 tris per building.

// ---------- materials ----------
const lam = (map, extra = {}) => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, ...extra });
for (const t of [texFac, texDecor]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
texWall.wrapT = THREE.ClampToEdgeWrapping;
const MAT = { wall: lam(texWall), fac: lam(texFac, { alphaTest: 0.5 }), roof: lam(texRoof), solid: lam(null), dec: lam(texDecor, { alphaTest: 0.5 }) };
registerDetailMaterial('cmWall', MAT.wall, { always: true });
registerDetailMaterial('cmFac', MAT.fac, { always: true });
registerDetailMaterial('cmRoof', MAT.roof, { always: true });
registerDetailMaterial('cmSolid', MAT.solid, { always: true });
registerDetailMaterial('cmTrim', MAT.solid);
registerDetailMaterial('cmDec', MAT.dec);
registerDetailMaterial('cmDFac', MAT.fac);
const SHELL = new WeakSet();
const shellB = (k, x, z) => { const b = shellBucket(k, x, z); SHELL.add(b); return b; };   // coarse always-visible 400 m cells

// ---------- stats (triangles per type, shell vs detail) ----------
export const commercialStats = { types: {}, shell: 0, detail: 0, built: 0, failed: 0 };
let CNT = null;
function T(b, A, B, C, ua, ub, uc, col) {
  tri(b, A, B, C, ua, ub, uc, col);
  if (CNT) { if (SHELL.has(b) || b === buckets.iron) CNT.s++; else CNT.d++; }
}

// ---------- small utils ----------
const C = hex => new THREE.Color(hex);
const WHITE = C('#ffffff');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pickR = (R, arr) => arr[Math.floor(R() * arr.length) % arr.length];
const shade = (c, k) => new THREE.Color(clamp(c.r * k, 0, 1), clamp(c.g * k, 0, 1), clamp(c.b * k, 0, 1));
const mixC = (a, b, t) => new THREE.Color(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
const hexOf = c => '#' + [c.r, c.g, c.b].map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
const jitter = (c, R, k = 0.06) => shade(c, 1 - k + R() * 2 * k);
const PAL = {
  timber: ['#efe6cc', '#e9dcb8', '#d9c9a3', '#b5654a', '#7d7a4a', '#8a2f2a', '#4f6d83', '#3f5a45', '#f2efe6', '#9fb0b8', '#d4a83a', '#d9a7a4', '#c9b8d8', '#a7c4b5'],
  trim: ['#f4f1e8', '#efe2c0', '#2f4a3a', '#8c2a22', '#2a2a2a', '#c98a3a', '#f4f1e8', '#f4f1e8', '#26384a'],
  plaster: ['#e8dcc4', '#d9c7a7', '#c9b28f', '#e2d0b8', '#b9a58a', '#cdd3cc', '#e7c9a9', '#a8b8a0', '#efe9dd', '#d7a68f', '#c9a29a'],
  deco: ['#efe8d8', '#e8d5c0', '#d5e0dc', '#f0dcc8', '#c8d8e0', '#f2ead0', '#e8c8b8'],
  concrete: ['#f0ece4', '#e2ded6', '#e8e2d6', '#d8d2c6', '#dcd6c8'],
  apt: ['#3a3d40', '#5c5f60', '#8a8f93', '#b5a58c', '#ecebe6', '#7a4a3a', '#4f5d4a', '#c9c2b4'],
  brick: ['#ffffff', '#f4e6de', '#ead9d0', '#ddc8c0', '#f6eee2'],
  iron: ['#e8e8e4', '#a4aeb0', '#8a9a90', '#c4bcaa', '#9a5a48', '#6a88a0', '#ecE8de', '#4e5a5e'],
  kinder: ['#f2c230', '#7fc0a0', '#e8865a', '#88b8e0', '#f4f1ea', '#c8a0d8'],
  accent: ['#c4161c', '#f2c230', '#2c6fd0', '#3c9a4a', '#e87f2a', '#7a4aa0', '#1a8a8a'],
  roof: ['#8a8f93', '#6e7377', '#9e3b2e', '#3f5a45', '#5a5e62', '#b8bcbc'],
};

// ================= Geometry helpers =================
// Facade frame on an edge: u = viewer's right (looking at the face from outside), o = outwards, y up.
function frame(cx, cz, nx, nz) {
  const rx = nz, rz = -nx;
  return { cx, cz, nx, nz, rx, rz, P: (u, o, y) => [cx + rx * u + nx * o, y, cz + rz * u + nz * o] };
}
// quad A (bottom-left), B (bottom-right), C (top-right), D (top-left); uv = [u0, v0, u1, v1]
const DMAX = 900;                                          // per-building detail triangle cap (drops whole parts)
const overBudget = (b, n) => CNT && !SHELL.has(b) && b !== buckets.iron && CNT.d + n > DMAX;
function Q(b, A, B, Cc, D, col, uv = [0, 0, 1, 1]) {
  if (overBudget(b, 2)) return;
  const [u0, v0, u1, v1] = uv;
  T(b, A, B, Cc, [u0, v0], [u1, v0], [u1, v1], col); T(b, A, Cc, D, [u0, v0], [u1, v1], [u0, v1], col);
}
// facade-parallel quad at depth o
function fq(b, F, u0, u1, y0, y1, o, uv, col = WHITE) { Q(b, F.P(u0, o, y0), F.P(u1, o, y0), F.P(u1, o, y1), F.P(u0, o, y1), col, uv); }
// quad in the plane perpendicular to the facade at u, spanning o0..o1, facing +u (side=1) or -u (side=-1)
function sq(b, F, u, o0, o1, y0, y1, uv, col = WHITE, side = 1) {
  if (side > 0) Q(b, F.P(u, o1, y0), F.P(u, o0, y0), F.P(u, o0, y1), F.P(u, o1, y1), col, uv);
  else Q(b, F.P(u, o0, y0), F.P(u, o1, y0), F.P(u, o1, y1), F.P(u, o0, y1), col, uv);
}
// box in a frame; faces: f front(+o) k back l left(-u) r right(+u) t top m bottom
function box(b, F, u0, u1, o0, o1, y0, y1, col, faces = 'flrt') {
  if (overBudget(b, faces.length * 2)) return;
  const P = F.P;
  if (faces.includes('f')) Q(b, P(u0, o1, y0), P(u1, o1, y0), P(u1, o1, y1), P(u0, o1, y1), col);
  if (faces.includes('k')) Q(b, P(u1, o0, y0), P(u0, o0, y0), P(u0, o0, y1), P(u1, o0, y1), col);
  if (faces.includes('r')) Q(b, P(u1, o1, y0), P(u1, o0, y0), P(u1, o0, y1), P(u1, o1, y1), col);
  if (faces.includes('l')) Q(b, P(u0, o0, y0), P(u0, o1, y0), P(u0, o1, y1), P(u0, o0, y1), col);
  if (faces.includes('t')) Q(b, P(u0, o1, y1), P(u1, o1, y1), P(u1, o0, y1), P(u0, o0, y1), col);
  if (faces.includes('m')) Q(b, P(u0, o0, y0), P(u1, o0, y0), P(u1, o1, y0), P(u0, o1, y0), col);
}
// free-standing world box (axis = frame), all faces but bottom
const wbox = (b, F, u0, u1, o0, o1, y0, y1, col) => box(b, F, u0, u1, o0, o1, y0, y1, col, 'fklrt');
// triangle with a wanted normal direction (flips winding if needed)
function Tn(b, A, B, Cc, ua, ub, uc, col, n) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  if (cx * n[0] + cy * n[1] + cz * n[2] < 0) T(b, A, Cc, B, ua, uc, ub, col); else T(b, A, B, Cc, ua, ub, uc, col);
}
// polygon (x,z ring) as a horizontal face at y, facing up (or down)
function hpoly(b, pts, y, col, uvFn, down = false) {
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []); } catch { return; }
  const n = [0, down ? -1 : 1, 0];
  for (const [i, j, k] of tris) {
    const A = [pts[i][0], y, pts[i][1]], B = [pts[j][0], y, pts[j][1]], Cc = [pts[k][0], y, pts[k][1]];
    Tn(b, A, B, Cc, uvFn(pts[i]), uvFn(pts[j]), uvFn(pts[k]), col, n);
  }
}
// band texture uv for a wall piece: u in metres along the wall, h0..h1 metres above the band floor
const bandUV = (k, ua, ub, h0, h1) => { const [v0, v1] = bandV(k, h0, h1); return [ua / BAND_M, v0, ub / BAND_M, v1]; };
// wall piece on frame F from u0..u1, y0..y1, band k, texture u offset (metres), h0 = height of y0 above the band floor
function wallPiece(b, F, u0, u1, y0, y1, k, col, uOff, h0 = 0, o = 0) {
  let y = y0, h = h0;
  while (y < y1 - 0.01) {
    const room = BAND_M - h, step = Math.min(y1 - y, room > 0.05 ? room : BAND_M);
    if (room <= 0.05) h = 0;
    fq(b, F, u0, u1, y, y + step, o, bandUV(k, uOff + u0, uOff + u1, h, h + step), col);
    y += step; h += step; if (h >= BAND_M - 0.01) h = 0;
  }
}
// one storey (floor at y0) of wall; storeys taller than a band squash the plain lower part
function storeyPiece(b, F, u0, u1, y0, y1, k, col, uOff, o = 0) {
  const H = y1 - y0;
  if (H <= BAND_M) { fq(b, F, u0, u1, y0, y1, o, bandUV(k, uOff + u0, uOff + u1, 0, H), col); return; }
  const ym = y1 - BAND_M + 0.8;
  fq(b, F, u0, u1, y0, ym, o, bandUV(k, uOff + u0, uOff + u1, 0, 0.8), col);
  fq(b, F, u0, u1, ym, y1, o, bandUV(k, uOff + u0, uOff + u1, 0.8, BAND_M), col);
}
// extruded profile on a facade: pts [[u, y], …] CCW seen from the front, extruded o0..o1; bottom edge (last->first) left open
function profile(b, F, pts, o0, o1, col, k, uOff, yRef, bk = b) {
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(pts.map(([u, y]) => new THREE.Vector2(u, y)), []); } catch { return; }
  const nF = [F.nx, 0, F.nz], nB = [-F.nx, 0, -F.nz];
  const uv = ([u, y]) => { const [v0, v1] = bandV(k, 0, BAND_M); return [(uOff + u) / BAND_M, v0 + (v1 - v0) * clamp((y - yRef) / BAND_M, 0, 1)]; };
  for (const [i, j, m] of tris) {
    const a = pts[i], c = pts[j], d = pts[m];
    Tn(b, F.P(a[0], o1, a[1]), F.P(c[0], o1, c[1]), F.P(d[0], o1, d[1]), uv(a), uv(c), uv(d), col, nF);
    Tn(bk, F.P(a[0], o0, a[1]), F.P(c[0], o0, c[1]), F.P(d[0], o0, d[1]), uv(a), uv(c), uv(d), col, nB);
  }
  const cap = shade(col, 0.92);
  for (let i = 0; i < pts.length - 1; i++) {
    const [ua, ya] = pts[i], [ub, yb] = pts[i + 1], du = ub - ua, dy = yb - ya, L = Math.hypot(du, dy) || 1;
    // outward 2D normal of a CCW polygon edge is (dy, -du)
    const nu = dy / L, ny = -du / L, n = [F.rx * nu, ny, F.rz * nu];
    const A = F.P(ua, o1, ya), B = F.P(ub, o1, yb), Cc = F.P(ub, o0, yb), D = F.P(ua, o0, ya);
    Tn(b, A, B, Cc, [0, 0], [1, 0], [1, 1], cap, n); Tn(b, A, Cc, D, [0, 0], [1, 1], [0, 1], cap, n);
  }
}
// Sutherland–Hodgman: keep the part of ring pts where (p - p0)·n <= -d (i.e. at least d inside the line)
function clipHalf(pts, px, pz, nx, nz, d) {
  const f = ([x, z]) => (x - px) * nx + (z - pz) * nz + d, out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], fa = f(a), fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
const ringArea = pts => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return a / 2; };

// ================= Footprint analysis =================
// Visvalingam–Whyatt: drop the least important vertex (smallest triangle) until every corner matters
// (threshold grows with the footprint) and there are at most MAXV corners; keeps wall triangle counts sane.
const MAXV = 24;
function simplify(pts, area) {
  const p = pts.slice(), T = clamp(area / 400, 0.4, 3);
  const imp = i => { const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length]; return Math.abs((a[0] - c[0]) * (b[1] - a[1]) - (a[0] - b[0]) * (c[1] - a[1])) / 2; };
  while (p.length > 4) {
    let mi = 0, mv = Infinity;
    for (let i = 0; i < p.length; i++) { const v = imp(i); if (v < mv) { mv = v; mi = i; } }
    if (mv > T && p.length <= MAXV) break;
    p.splice(mi, 1);
  }
  return p;
}
function otherAt(r, x, z) {
  for (const it of nearby(x, z)) if (it.type === 'b' && it.rec !== r && pointInPoly(x, z, it.pts)) return it.rec || true;
  return null;
}
function analyse(r) {
  const pts = simplify(r.pts, r.area);
  if (pts.length < 3) return null;
  const s = ringArea(pts) > 0 ? 1 : -1, edges = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, nx = s < 0 ? dz : -dz, nz = s < 0 ? -dx : dx;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, F = frame(mx, mz, nx, nz);
    // u of endpoints in the frame (a is on the viewer's right or left?)
    const ua = (a[0] - mx) * F.rx + (a[1] - mz) * F.rz;
    let hits = 0, nb = null;
    for (const t of [0.2, 0.5, 0.8]) {
      const h = otherAt(r, a[0] + (b[0] - a[0]) * t + nx * 0.7, a[1] + (b[1] - a[1]) * t + nz * 0.7);
      if (h) { hits++; if (h !== true) nb = h; }
    }
    const ri = roadInfo(mx + nx * 0.5, mz + nz * 0.5), ahead = roadInfo(mx + nx * 4, mz + nz * 4);
    edges.push({ i, a, b, L, dx, dz, nx, nz, mx, mz, F, uL: Math.min(ua, -ua), uR: Math.max(ua, -ua), aLeft: ua < 0, u0: acc,
      party: hits >= 2, partial: hits === 1, nb, ri, toward: ahead.d < ri.d - 0.5, kerb: ri.d - ri.w / 2, main: ri.w >= 10 });
    acc += L;
  }
  if (edges.length < 3) return null;
  // primary front: a street-facing, exposed edge, close to a (preferably main) road and long enough
  let front = null, bs = Infinity;
  for (const e of edges) {
    if (e.party || e.L < 2.2 || !e.toward) continue;
    const sc = Math.max(0, e.kerb) - Math.min(e.L, 16) * 0.45 - (e.main ? 4 : 0) + (e.ri.name ? 0 : 6);
    if (sc < bs) { bs = sc; front = e; }
  }
  if (!front) for (const e of edges) if (!e.party && (!front || e.L > front.L)) front = e;
  if (!front) front = edges.reduce((m, e) => e.L > m.L ? e : m, edges[0]);
  front.cls = 'front';
  const fronts = [front];
  for (const e of edges) {
    if (e === front || e.party || e.L < 3 || !e.toward || e.kerb > 7) continue;
    if (Math.abs(e.nx * front.nx + e.nz * front.nz) > 0.8) continue;
    e.cls = 'front2'; fronts.push(e);
  }
  for (const e of edges) if (!e.cls) e.cls = e.party ? 'party' : 'side';
  return { pts, s, edges, front, fronts, perim: acc };
}
// oriented box of the simplified footprint + how well it fills it
function obbOf(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let mnU = Infinity, mxU = -Infinity, mnV = Infinity, mxV = -Infinity;
    for (const [x, z] of pts) { const u = x * ux + z * uz, v = -x * uz + z * ux; mnU = Math.min(mnU, u); mxU = Math.max(mxU, u); mnV = Math.min(mnV, v); mxV = Math.max(mxV, v); }
    const area = (mxU - mnU) * (mxV - mnV);
    if (!best || area < best.area) best = { area, ux, uz, cu: (mnU + mxU) / 2, cv: (mnV + mxV) / 2, a: (mxU - mnU) / 2, b: (mxV - mnV) / 2 };
  }
  if (!best) return null;
  const { ux, uz, cu, cv } = best;
  let a = best.a, b = best.b, U = [ux, uz], V = [-uz, ux];
  if (b > a) { [a, b] = [b, a]; [U, V] = [V, U]; }
  return { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, U, V, a, b, fill: Math.abs(ringArea(pts)) / Math.max(1e-6, best.area) };
}

// ================= Type choice =================
const IND_SHOP = new Set(['car_repair', 'tyres', 'car', 'motorcycle', 'trade', 'hardware', 'doityourself', 'storage_rental', 'car_parts', 'wholesale', 'building_materials', 'garden_centre']);
const INST_AM = new Set(['library', 'community_centre', 'townhall', 'theatre', 'social_facility', 'doctors', 'clinic', 'hospital', 'police', 'arts_centre', 'courthouse', 'dentist', 'fire_station', 'university', 'college', 'events_venue', 'social_centre', 'conference_centre']);
const GLASS_FOR = { cafe: 0, ice_cream: 0, deli: 1, convenience: 1, supermarket: 1, greengrocer: 1, butcher: 1, alcohol: 1, clothes: 2, shoes: 2, boutique: 2, fabric: 2, bar: 3, pub: 3, nightclub: 3, restaurant: 4, fast_food: 10,
  bakery: 12, tailor: 9, money_lender: 9, hearing_aids: 9, e_cigarette: 6, post_office: 9, charity: 6, second_hand: 6, books: 6, antiques: 6, gift: 6, art: 6, music: 6, hairdresser: 7, beauty: 7, tattoo: 7, laundry: 8, dry_cleaning: 8, estate_agent: 9, travel_agency: 9, bank: 9, pharmacy: 1, chemist: 1, florist: 4, mobile_phone: 9, electronics: 9 };
const shopishOf = r => r.kind === 'shop' || r.pois.length > 0;
function pickType(r, A, R, est) {
  const t = r.tags, b = t.building, am = t.amenity, area = r.area;
  const names = [t.name, t.brand, ...r.pois.map(p => p.name)].filter(Boolean).join(' | ');
  const pshop = r.pois.map(p => p.tags.shop).filter(Boolean), pam = r.pois.map(p => p.tags.amenity).filter(Boolean);
  const rect = A.o && A.o.fill > 0.72;
  if (am === 'place_of_worship' || ['church', 'chapel', 'cathedral', 'temple'].includes(b)) return rect && area < 1600 ? 'church' : 'inst';
  if (b === 'kindergarten' || am === 'kindergarten' || am === 'childcare' || pam.includes('kindergarten') || pam.includes('childcare')) return 'kinder';
  if (b === 'school' || am === 'school') return 'school';
  if (/woolworth|countdown|new world|pak.?n.?save|fresh choice/i.test(names) && area > 600) return 'super';
  if ((b === 'supermarket' || pshop.includes('supermarket') || t.shop === 'supermarket') && area > 900) return 'super';
  if (['university', 'hospital', 'government', 'civic', 'public', 'college', 'fire_station'].includes(b) || INST_AM.has(am) || pam.some(a => INST_AM.has(a)) || t.healthcare || t.telecom || t.office === 'government' || t.office === 'quango') {
    if (area < 300 && est.n <= 1) return 'hall';
    return 'inst';
  }
  if ((t.club || t.leisure === 'dance' || /\bhall\b|society|scout|club/i.test(t.name || '')) && area < 900 && est.n <= 2) return 'hall';
  if (['industrial', 'warehouse', 'service', 'manufacture', 'factory', 'hangar', 'sports_centre', 'stadium', 'transportation', 'garages'].includes(b) || t.craft || t.power || t.man_made || IND_SHOP.has(t.shop) || pshop.some(s => IND_SHOP.has(s)) || t.leisure === 'sports_centre')
    return 'industrial';
  if (['grandstand', 'pavilion'].includes(b)) return 'hall';
  if (t.historic && !shopishOf(r)) return 'inst';
  if (b === 'office' || t.office) return est.n >= 2 ? 'modern' : 'single';
  const resi = ['apartments', 'residential', 'dormitory', 'hotel', 'house', 'detached', 'terrace', 'semidetached_house'].includes(b) || ['hotel', 'motel', 'hostel', 'apartment', 'guest_house'].includes(t.tourism);
  const shopish = r.kind === 'shop' || r.pois.length > 0;
  if (resi && !(shopish && r.mainStreet)) return est.n >= 4 && R() < 0.55 ? 'mixed' : 'flats';
  if (shopish || r.mainStreet) {
    if (est.n >= 4) return R() < 0.6 ? 'mixed' : 'modern';
    if (est.n === 3) { const x = R(); return x < 0.45 ? 'brick' : x < 0.72 ? 'modern' : 'mixed'; }
    if (est.n === 2) { const x = R(); return x < 0.46 ? 'timber' : x < 0.74 ? 'brick' : x < 0.88 ? 'deco' : 'modern'; }
    return area > 1100 ? 'industrial' : 'single';
  }
  if (area > 1100 && est.n <= 2) return 'industrial';
  if (area > 1500) return 'inst';
  if (est.n <= 1 && !est.pitched && area > 150) return 'industrial';
  return 'flats';
}

// ================= Height model =================
// floors[0] = ground floor level at the facade; floors[n] = roof (eave) line; pTop = parapet line.
function heights(r, ctx, A, type, R) {
  const { lid, lv, ht } = ctx, gF = A.gF;
  const lidTop = lid ? ctx.gMid + lid[1] * 0.98 : null;
  const pitched = lid ? lid[1] - lid[0] > 1.3 : false;
  let H = lidTop != null ? lidTop - gF : ht || (lv ? lv * 3.2 + 1.2 : null);
  const shopG = A.shopG;                                    // tall shop ground floor
  const deflt = { single: 5.0, timber: 8.2, brick: 9.2, deco: 8.4, modern: 10.5, mixed: 16, super: 7.5, church: 9, hall: 6, school: 5.5, kinder: 4.2, industrial: 6, inst: 10.5, flats: 7.5 };
  if (!H || H < 2.6) H = deflt[type] ?? 7;
  return { H, lidTop, pitched, gF, shopG };
}
function storeysFor(H, ground, upper, para) {
  if (H < ground + para + 1.4) return 1;
  return 1 + Math.max(1, Math.round((H - ground - para) / upper));
}

// ================= Building pieces =================
// all walls, storey by storey; skip(e, i) -> true to leave a storey of an edge to a special builder
function massWalls(K, opt) {
  const { sb } = K, floors = K.floors, nS = floors.length - 1;
  for (const e of K.A.edges) {
    const F = e.F, col = opt.col(e), off = e.u0 + K.uShift;
    // plinth / foundations
    wallPiece(sb.wall, F, e.uL, e.uR, K.base, floors[0], BAND.plinth, mixC(shade(col, 0.95), WHITE, 0.5), off, Math.max(0, 4 - (floors[0] - K.base)));
    for (let i = 0; i < nS; i++) {
      if (opt.skip?.(e, i)) continue;
      storeyPiece(sb.wall, F, e.uL, e.uR, floors[i], floors[i + 1], opt.band(e, i), col, off);
    }
    const top = opt.top(e);
    if (top > floors[nS] + 0.02) wallPiece(sb.wall, F, e.uL, e.uR, floors[nS], top, opt.parapetBand?.(e) ?? opt.band(e, nS - 1, true), col, off, 2.9);
  }
}
function roofFlat(K, pts, y, col, iron = false) {
  if (iron) {
    const o = K.A.o, ax = o ? o.V : [1, 0], ay = o ? o.U : [0, 1];
    hpoly(buckets.iron, pts, y, col, ([x, z]) => [x * ax[0] + z * ax[1], (x * ay[0] + z * ay[1]) / 3]);
  } else hpoly(K.sb.roof, pts, y, col, ([x, z]) => [x / 4, z / 4]);
}
// gable roof over an obb, ridge along U; gable end triangles in wall band k; returns ridge height
function roofGable(K, o, y, rise, rc, wc, k, over = 0.35) {
  const a = o.a + over, b = o.b + over, slope = Math.hypot(b, rise);
  const P = (s, t, h) => [o.cx + o.U[0] * s + o.V[0] * t, h, o.cz + o.U[1] * s + o.V[1] * t];
  const e1 = P(a, b, y - over * rise / o.b), e2 = P(-a, b, y - over * rise / o.b), e3 = P(-a, -b, y - over * rise / o.b), e4 = P(a, -b, y - over * rise / o.b);
  const r1 = P(a, 0, y + rise), r2 = P(-a, 0, y + rise), up = [0, 1, 0];
  const L = (s, t) => [s, (b - Math.abs(t)) / b * slope];
  const ib = buckets.iron;
  Tn(ib, e1, e2, r2, L(a, b), L(-a, b), L(-a, 0), rc, [o.V[0], 1, o.V[1]]); Tn(ib, e1, r2, r1, L(a, b), L(-a, 0), L(a, 0), rc, [o.V[0], 1, o.V[1]]);
  Tn(ib, e3, e4, r1, L(-a, -b), L(a, -b), L(a, 0), rc, [-o.V[0], 1, -o.V[1]]); Tn(ib, e3, r1, r2, L(-a, -b), L(a, 0), L(-a, 0), rc, [-o.V[0], 1, -o.V[1]]);
  const [v0, v1] = bandV(k, 0, BAND_M);
  for (const sgn of [1, -1]) {
    const g1 = P(sgn * o.a, o.b, y), g2 = P(sgn * o.a, -o.b, y), gt = P(sgn * o.a, 0, y + rise);
    const vt = v0 + (v1 - v0) * clamp(rise / BAND_M, 0, 1);
    Tn(K.sb.wall, g1, g2, gt, [o.b / BAND_M, v0], [-o.b / BAND_M, v0], [0, vt], wc, [o.U[0] * sgn, 0, o.U[1] * sgn]);
  }
  void up;
  return y + rise;
}
// frame on an obb end (sgn = +1: the +U end) or side (+V)
const obbFrame = (o, axis, sgn) => {
  const n = axis === 'U' ? o.U : o.V, d = axis === 'U' ? o.a : o.b;
  return frame(o.cx + n[0] * d * sgn, o.cz + n[1] * d * sgn, n[0] * sgn, n[1] * sgn);
};
// a row of windows across u0..u1 on a storey
function windowRow(K, F, u0, u1, y0, spec) {
  const { sb, db } = K, W = u1 - u0;
  const n = spec.n ?? Math.max(1, Math.round(W / (spec.pitch ?? 2.6)));
  const ww = Math.min(spec.w, W / n - 0.35), uv = facUV(spec.cell), trim = spec.trim ?? K.trimCol;
  const out = [];
  for (let i = 0; i < n; i++) {
    const uc = u0 + W * (i + 0.5) / n, a = uc - ww / 2, b = uc + ww / 2, ys = y0 + spec.sill, yt = ys + spec.h;
    fq(sb.fac, F, a, b, ys, yt, 0.04, uv);
    out.push([a, b, ys, yt]);
    if (spec.style === 'facings') {                       // Victorian timber facings, sill and moulded head with hood
      box(db.trim, F, a - 0.12, b + 0.12, 0, 0.1, ys - 0.12, ys, trim, 'flrtm');
      box(db.trim, F, a - 0.12, a, 0, 0.06, ys, yt, trim); box(db.trim, F, b, b + 0.12, 0, 0.06, ys, yt, trim);
      box(db.trim, F, a - 0.16, b + 0.16, 0, 0.14, yt, yt + 0.18, trim, 'flrtm');
      if (spec.hood) box(db.trim, F, a - 0.22, b + 0.22, 0, 0.2, yt + 0.18, yt + 0.26, shade(trim, 0.9), 'flrtm');
    } else if (spec.style === 'surround') {               // plaster surround, keystone, projecting sill
      box(db.trim, F, a - 0.15, b + 0.15, 0, 0.12, ys - 0.14, ys, trim, 'flrtm');
      box(db.trim, F, a - 0.1, a, 0, 0.05, ys, yt, trim); box(db.trim, F, b, b + 0.1, 0, 0.05, ys, yt, trim);
      box(db.trim, F, a - 0.1, b + 0.1, 0, 0.06, yt, yt + 0.16, trim);
      if (spec.key) box(db.trim, F, uc - 0.12, uc + 0.12, 0, 0.09, yt - 0.04, yt + 0.24, shade(trim, 0.95));
    } else if (spec.style === 'deco') {                   // flush, thin sill, speed-line hood
      box(db.trim, F, a - 0.08, b + 0.08, 0, 0.08, ys - 0.08, ys, trim, 'flrtm');
      box(db.trim, F, a - 0.25, b + 0.25, 0, 0.18, yt + 0.08, yt + 0.14, trim, 'flrtm');
    } else if (spec.style === 'sill') {
      box(db.trim, F, a - 0.06, b + 0.06, 0, 0.08, ys - 0.06, ys, trim, 'flrtm');
    }
  }
  return out;
}
// Ground-floor shopfront(s) across the facade between u0..u1 (shell: glass, risers, transoms, recessed doors, piers;
// detail: mullions, pilasters, sills, frames). Leaves the rest of the ground storey wall above to the caller (fascia).
function shopfront(K, F, u0, u1, y0, yTop, st, uOff, band, wallCol) {
  const { sb, db, R } = K, W = u1 - u0;
  const frameC = st.frame, pier = 0.35;
  const units = Math.max(1, Math.round(W / (st.unitW ?? 6)));
  const uw = W / units, pois = K.r.pois.filter(p => p.tags);
  const riser = facUV(st.riser), trans = st.transom ? facUV(st.transom) : null, tH = trans ? 0.42 : 0, rH = 0.5;
  const yT = yTop - tH;
  const pierAt = (a, b) => { wallPiece(sb.wall, F, a, b, y0, yTop, band, wallCol, uOff, 0); if (st.pilaster) box(db.trim, F, a - 0.02, b + 0.02, 0, 0.12, y0, yTop + 0.05, st.pilaster, 'flrt'); };
  for (let k = 0; k < units; k++) {
    const a = u0 + k * uw, b = a + uw, p = pois[k % Math.max(1, pois.length)];
    const pt = p ? (p.tags.shop || p.tags.amenity || p.tags.craft || p.tags.office) : null;
    const cu = p?.tags.cuisine || '', nmP = p?.name || '';
    // Riddiford pass: shop type from OSM tags; Asian/halal grocers by name/cuisine (display choice is guessed, not observed)
    const gi = /halal|grocer|asian|traders|dairy/i.test(nmP) && !/fast_food/.test(pt || '') ? 11 : /pizza|kebab|fish_and_chips|chinese|asian|burger/.test(cu) ? 10 : pt && GLASS_FOR[pt] != null ? GLASS_FOR[pt] : p ? Math.floor(R() * 10) : (R() < 0.35 ? 5 : Math.floor(R() * 10));
    pierAt(a, a + pier);
    if (k === units - 1) pierAt(b - pier, b);
    const ia = a + pier, ib = b - (k === units - 1 ? pier : 0), iw = ib - ia;
    // door position: recessed in the middle (Victorian/brick/deco), flush at one end otherwise
    const dw = Math.min(1.7, Math.max(1.0, iw * 0.28));
    const recess = st.recess && iw > 3.2, dSide = R() < 0.5;
    const dc = recess ? (iw > 5 ? ia + iw / 2 : (dSide ? ia + iw * 0.3 : ib - iw * 0.3)) : (dSide ? ia + dw / 2 + 0.05 : ib - dw / 2 - 0.05);
    const da = dc - dw / 2, dbb = dc + dw / 2;
    const glassRun = (ga, gb) => {
      if (gb - ga < 0.25) return;
      fq(sb.fac, F, ga, gb, y0, y0 + rH, 0.03, riser);
      fq(sb.fac, F, ga, gb, y0 + rH, yT, 0.03, facUV('gl' + gi));
      if (trans) fq(sb.fac, F, ga, gb, yT, yTop, 0.03, trans);
      // detail: frame sill over the riser, head, mullions
      box(db.trim, F, ga, gb, 0.02, 0.1, y0 + rH - 0.03, y0 + rH + 0.05, frameC, 'flrtm');
      box(db.trim, F, ga, gb, 0.02, 0.08, yT - 0.05, yT + 0.03, frameC, 'fm');
      const nm = Math.max(0, Math.round((gb - ga) / 1.6) - 1);
      for (let m = 1; m <= nm; m++) { const mu = ga + (gb - ga) * m / (nm + 1); box(db.trim, F, mu - 0.04, mu + 0.04, 0.02, 0.09, y0 + rH, yT, frameC, 'flr'); }
      box(db.trim, F, ga, ga + 0.07, 0.02, 0.09, y0, yTop, frameC, 'flr'); box(db.trim, F, gb - 0.07, gb, 0.02, 0.09, y0, yTop, frameC, 'flr');
    };
    glassRun(ia, da); glassRun(dbb, ib);
    if (recess) {
      const D = 1.0 + R() * 0.4, sg = facUV('sideglass');
      fq(sb.fac, F, da, dbb, y0, yT, -D, facUV(st.door));                       // door at the back of the recess
      sq(sb.fac, F, da, -D, 0, y0, yT, sg, WHITE, 1);                            // splayed glass returns
      sq(sb.fac, F, dbb, -D, 0, y0, yT, sg, WHITE, -1);
      Q(sb.solid, F.P(da, 0, yT), F.P(dbb, 0, yT), F.P(dbb, -D, yT), F.P(da, -D, yT), shade(frameC, 0.7));   // soffit
      Q(sb.fac, F.P(da, -D, y0 + 0.02), F.P(dbb, -D, y0 + 0.02), F.P(dbb, 0, y0 + 0.02), F.P(da, 0, y0 + 0.02), WHITE, facUV('tiles'));
      if (trans) fq(sb.fac, F, da, dbb, yT, yTop, 0.03, trans);
      else wallPiece(sb.wall, F, da, dbb, yT, yTop, band, wallCol, uOff, 2.6);
      box(db.trim, F, da - 0.05, dbb + 0.05, 0.0, 0.08, yT - 0.06, yT + 0.02, frameC, 'fm');
    } else {
      fq(sb.fac, F, da, dbb, y0, yT, 0.03, facUV(st.door));
      if (trans) fq(sb.fac, F, da, dbb, yT, yTop, 0.03, trans);
      else wallPiece(sb.wall, F, da, dbb, yT, yTop, band, wallCol, uOff, 2.6);
      box(db.trim, F, da - 0.06, dbb + 0.06, 0.0, 0.08, y0, yT + 0.06, frameC, 'lrt');
    }
  }
}
// parapet decoration profile above the parapet line on a facade (u0..u1)
function parapetShape(style, u0, u1, y, R) {
  const W = u1 - u0, c = (u0 + u1) / 2, h = clamp(W * 0.09, 0.35, 1.1);
  switch (style) {
    case 'stepped': { const s1 = W * 0.3, s2 = W * 0.16; return [[u0, y], [u1, y], [u1, y + h * 0.35], [c + s1, y + h * 0.35], [c + s1, y + h * 0.7], [c + s2, y + h * 0.7], [c + s2, y + h], [c - s2, y + h], [c - s2, y + h * 0.7], [c - s1, y + h * 0.7], [c - s1, y + h * 0.35], [u0, y + h * 0.35]]; }
    case 'pediment': { const s = W * 0.22; return [[u0, y], [u1, y], [u1, y + 0.3], [c + s, y + 0.3], [c, y + 0.3 + h], [c - s, y + 0.3], [u0, y + 0.3]]; }
    case 'curved': { const s = W * 0.25, pts = [[u0, y], [u1, y], [u1, y + 0.3], [c + s, y + 0.3]]; for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI; pts.push([c + Math.cos(a) * s, y + 0.3 + Math.sin(a) * h]); } pts.push([c - s, y + 0.3], [u0, y + 0.3]); return pts; }
    case 'deco': { const s = [W * 0.12, W * 0.07, W * 0.03]; return [[u0, y], [u1, y], [u1, y + 0.25], [c + s[0], y + 0.25], [c + s[0], y + h * 0.6], [c + s[1], y + h * 0.6], [c + s[1], y + h * 0.95], [c + s[2], y + h * 0.95], [c + s[2], y + h * 1.3], [c - s[2], y + h * 1.3], [c - s[2], y + h * 0.95], [c - s[1], y + h * 0.95], [c - s[1], y + h * 0.6], [c - s[0], y + h * 0.6], [c - s[0], y + 0.25], [u0, y + 0.25]]; }
    case 'ends': { const s = 0.45; return [[u0, y], [u1, y], [u1, y + 0.55], [u1 - s, y + 0.55], [u1 - s, y + 0.25], [u0 + s, y + 0.25], [u0 + s, y + 0.55], [u0, y + 0.55]]; }
    default: return [[u0, y], [u1, y], [u1, y + 0.22], [u0, y + 0.22]];
  }
}
// side-wall extras: ghost signs, murals, posters, AC units, downpipes
function sideDecor(K, e, yLo, yHi, opts = {}) {
  const { db, R } = K, F = e.F;
  if (e.L < 3.5 || yHi - yLo < 2.2) return;
  const x = R();
  if (opts.ghost && x < 0.35 && yHi - yLo > 3) {
    const w = Math.min(e.L * 0.7, 6.5), h = w * 0.31, yc = yHi - 0.6 - h / 2;
    fq(db.dec, F, -w / 2, w / 2, yc - h / 2, yc + h / 2, 0.02, decUV('ghost' + Math.floor(R() * GHOSTS.length)), C('#ffffff'));
  } else if (opts.mural && x < 0.55) {
    const w = Math.min(e.L * 0.8, 9), h = Math.min(yHi - yLo - 0.4, w * 0.75);
    fq(db.dec, F, -w / 2, w / 2, yLo + 0.3, yLo + 0.3 + h, 0.02, decUV('mural' + Math.floor(R() * 3)));
  } else if (x < 0.75) {
    fq(db.dec, F, -0.9, 0.9, yLo + 0.4, yLo + 1.75, 0.02, decUV('poster'));
    if (R() < 0.5) fq(db.dec, F, 1.2, 2.4, yLo + 0.3, yLo + 0.9, 0.02, decUV('tag' + (R() < 0.5 ? 0 : 1)));
  }
  if (opts.ac && R() < 0.5) {                               // wall-mounted heat pump unit
    const u = (R() - 0.5) * (e.L - 2), y = yLo + 2.3;
    box(db.trim, F, u - 0.4, u + 0.4, 0, 0.3, y, y + 0.6, C('#e4e4e0'));
    fq(db.dec, F, u - 0.4, u + 0.4, y, y + 0.6, 0.31, decUV('ac'));
  }
}
function downpipe(K, F, u, y0, y1, col) {
  box(K.db.trim, F, u - 0.05, u + 0.05, 0.02, 0.12, y0, y1, col, 'flr');
  box(K.db.trim, F, u - 0.12, u + 0.12, 0.02, 0.22, y1 - 0.3, y1, col, 'flrt');       // rain head
}
// roof plant on a flat roof: AC units, vents, a lift overrun on tall blocks, maybe solar panels / skylights
function roofPlant(K, y, n) {
  const { db, sb, R } = K, o = K.A.o;
  if (!o || o.a < 2.5 || o.b < 2) return;
  const F = frame(o.cx, o.cz, o.U[0], o.U[1]);                // u along V, o along U
  for (let i = 0; i < n; i++) {
    const su = (R() - 0.5) * (o.b * 2 - 3), so = (R() - 0.5) * (o.a * 2 - 3);
    if (!pointInPoly(F.P(su, so, 0)[0], F.P(su, so, 0)[2], K.A.pts)) continue;
    const k = R();
    if (k < 0.45) { box(db.trim, F, su - 0.5, su + 0.5, so - 0.4, so + 0.4, y, y + 0.9, C('#d8d8d4'), 'fklrt'); fq(db.dec, F, su - 0.45, su + 0.45, y + 0.1, y + 0.8, so + 0.41, decUV('ac')); }
    else if (k < 0.7) box(db.trim, F, su - 0.2, su + 0.2, so - 0.2, so + 0.2, y, y + 0.7 + R() * 0.6, C('#9a9c98'), 'fklrt');
    else if (k < 0.85) Q(db.dec, F.P(su - 0.8, so - 0.5, y + 0.12), F.P(su + 0.8, so - 0.5, y + 0.12), F.P(su + 0.8, so + 0.5, y + 0.12), F.P(su - 0.8, so + 0.5, y + 0.12), WHITE, decUV('skylight'));
    else Q(db.dec, F.P(su - 1.6, so - 0.8, y + 0.15), F.P(su + 1.6, so - 0.8, y + 0.15), F.P(su + 1.6, so + 0.8, y + 0.55), F.P(su - 1.6, so + 0.8, y + 0.55), WHITE, decUV('solar'));
  }
  if (K.floors.length > 4) {                                  // lift / stair overrun (shell: shapes the skyline)
    const su = (R() - 0.5) * o.b * 0.6, so = (R() - 0.5) * o.a * 0.6;
    wbox(sb.solid, F, su - 1.2, su + 1.2, so - 1.4, so + 1.4, y, y + 2.4, mixC(K.wallCol, C('#d0ccc4'), 0.6));
  }
}
// thin capping along the parapet top of every non-party edge (detail)
function capping(K, top, col, depth = 0.08, skip = () => false) {
  for (const e of K.A.edges) if (e.cls !== 'party' && !skip(e)) box(K.db.trim, e.F, e.uL - 0.04, e.uR + 0.04, -0.25, depth, top(e) - 0.08, top(e) + 0.04, col, 'ftk');
}
function fireEscape(K, e, floors) {
  if (floors.length < 4 || e.L < 6) return;
  const { db } = K, F = e.F, u0 = e.uL + 1, u1 = Math.min(e.uR - 0.5, u0 + 3.2), black = C('#2b2d2e');
  for (let i = 1; i < floors.length - 1; i++) {
    const y = floors[i];
    box(db.trim, F, u0, u1, 0, 1.1, y - 0.08, y, black, 'flrtm');
    fq(db.dec, F, u0, u1, y, y + 1.0, 1.08, decUV('balRail'));
    if (i % 2) fq(db.dec, F, u0, u1, y - (floors[i] - floors[i - 1]), y, 0.6, decUV('fire'));
  }
}
// raised name/date panel on a parapet (detail)
function namePanel(K, F, uc, w, y0, y1, text, col) {
  const slot = text ? nameSlot(text) : null, s = slot ?? pickR(K.R, DATE_SLOTS).slot;
  box(K.db.trim, F, uc - w / 2 - 0.08, uc + w / 2 + 0.08, 0, 0.06, y0 - 0.08, y1 + 0.08, shade(K.wallCol, 1.05), 'flrtm');
  fq(K.db.dec, F, uc - w / 2, uc + w / 2, y0, y1, 0.075, decUV(s), K.trimCol);
}

// ================= Facade builders =================
const SHOP_STYLES = {
  vic: { riser: 'riser_timber', transom: 'tr_lead', door: 'door_shop', recess: true, unitW: 6 },
  brick: { riser: 'riser_tile', transom: 'tr_plain', door: 'door_shop', recess: true, unitW: 6 },
  deco: { riser: 'riser_green', transom: 'tr_deco', door: 'door_alu', recess: true, unitW: 6.5 },
  modern: { riser: 'riser_alu', transom: null, door: 'door_alu', recess: false, unitW: 7 },
};
// The heritage / commercial shop types share one routine: ground-floor shopfront, upper storeys, cornice, parapet.
function buildShopRow(K, type) {
  const { R, sb, db, A, r } = K, e0 = A.front, F = e0.F;
  const wallCol = K.wallCol, trim = K.trimCol;
  const BF = { timber: BAND.board, brick: R() < 0.5 ? BAND.brick : BAND.plaster, deco: BAND.plaster, single: R() < 0.4 ? BAND.board : BAND.plaster, modern: BAND.ribbon }[type];
  const BS = { [BAND.board]: BAND.boardWin, [BAND.brick]: BAND.brickWin, [BAND.plaster]: BAND.plasterWin, [BAND.ribbon]: BAND.ribbon }[BF];
  const partyB = BF === BAND.board ? BAND.iron : BF === BAND.ribbon ? BAND.concrete : BF === BAND.brick ? BAND.brick : BAND.plaster;
  const plainFront = BF === BAND.ribbon ? BAND.concrete : BF;
  const nS = K.floors.length - 1, fronts = A.fronts, sfTop = K.sfTop;
  const brickTint = BF === BAND.brick ? C(pickR(R, PAL.brick)) : null;
  const colOf = e => e.cls === 'party' ? (partyB === BAND.iron ? C(pickR(R, ['#b8b8b2', '#9aa4a6', '#c4bcaa'])) : brickTint ?? shade(wallCol, 0.95)) : brickTint ?? wallCol;
  const partyCol = colOf({ cls: 'party' });
  // parapet heights: full false front on the street fronts, lower behind
  const roofY = K.roofY, pTop = K.pTop, sideTop = roofY + (type === 'timber' ? 0.35 : 0.6);
  massWalls(K, {
    col: e => e.cls === 'party' ? partyCol : colOf(e),
    band: (e, i, para) => e.cls === 'party' ? partyB : e.cls.startsWith('front') ? (para || i > 0 || BF !== BAND.ribbon ? plainFront : BF) : (para ? plainFront : (i === 0 && type !== 'modern' ? plainFront : BS)),
    skip: (e, i) => (i === 0 && e.cls.startsWith('front') && K.sfFront(e)) || (e.cls.startsWith('front') && i > 0 && BF === BAND.ribbon ? false : false),
    top: e => e.cls.startsWith('front') ? pTop : e.cls === 'party' ? roofY + 0.15 : sideTop,
  });
  roofFlat(K, A.pts, roofY, K.roofCol ?? C(pickR(R, PAL.roof)), type === 'timber' || (type === 'single' && BF === BAND.board) || type === 'brick' && R() < 0.5);
  const st = SHOP_STYLES[type === 'timber' || type === 'single' && BF === BAND.board ? 'vic' : type === 'brick' ? 'brick' : type === 'deco' ? 'deco' : type === 'single' ? (R() < 0.5 ? 'brick' : 'modern') : 'modern'];
  const frameC = st === SHOP_STYLES.vic ? trim : st === SHOP_STYLES.modern ? C('#9fa3a3') : st === SHOP_STYLES.deco ? C('#c8ccc8') : shade(trim, 0.9);
  for (const e of fronts) {
    const F = e.F, W = e.L, off = e.u0 + K.uShift, isMain = e === e0;
    if (K.sfFront(e)) {
      shopfront(K, F, e.uL, e.uR, K.floors[0], sfTop, { ...st, frame: frameC, pilaster: type === 'modern' ? null : shade(wallCol, 1.06) }, off, plainFront, colOf(e));
      // fascia between the shopfront head and the first floor (behind the verandah)
      wallPiece(sb.wall, F, e.uL, e.uR, sfTop, K.floors[1] ?? roofY, plainFront, colOf(e), off, 2.7);
      if (!K.verEdge(e) && nS >= 1) {                       // no main-road verandah: a fascia board / small canopy
        if (type === 'single' || type === 'modern' || R() < 0.5) box(sb.solid, F, e.uL + 0.2, e.uR - 0.2, 0, 1.4, sfTop + 0.05, sfTop + 0.35, K.canopyCol, 'flrtm');
        else box(db.trim, F, e.uL, e.uR, 0, 0.12, sfTop, sfTop + 0.45, shade(trim, 0.9), 'flrtm');
      }
    }
    // upper storeys
    const upW = W > 14 ? Math.round(W / 6.5) : 1, uw = W / upW;
    for (let i = 1; i < nS; i++) {
      const y0 = K.floors[i], h = K.floors[i + 1] - y0;
      for (let k = 0; k < upW; k++) {
        const a = e.uL + k * uw + 0.4, b = a + uw - 0.8;
        if (type === 'timber') {
          const bay = isMain && i === 1 && uw >= 5.5 && K.bayWin;
          if (bay) { bayWindow(K, F, (a + b) / 2, y0 + 0.75, Math.min(2.6, uw * 0.42), h - 1.1); const side = (b - a) / 2 - 1.6; if (side > 1.1) { windowRow(K, F, a, a + side, y0, { n: 1, w: 0.9, h: h - 1.25, sill: 0.8, cell: K.winCell1, style: 'facings', hood: true }); windowRow(K, F, b - side, b, y0, { n: 1, w: 0.9, h: h - 1.25, sill: 0.8, cell: K.winCell1, style: 'facings', hood: true }); } }
          else windowRow(K, F, a, b, y0, { pitch: 2.3, w: K.winCell === 'sash2' || K.winCell === 'sash2b' ? 1.5 : 0.95, h: h - 1.25, sill: 0.8, cell: K.winCell, style: 'facings', hood: K.hood });
        } else if (type === 'brick') windowRow(K, F, a, b, y0, { pitch: 2.4, w: 1.4, h: h - 1.3, sill: 0.85, cell: K.winCell, style: 'surround', key: K.hood, trim: shade(wallCol, 1.08) });
        else if (type === 'deco') windowRow(K, F, a, b, y0, { pitch: 2.8, w: 1.9, h: Math.min(1.5, h - 1.4), sill: 0.95, cell: 'deco', style: 'deco', trim: shade(wallCol, 1.06) });
        else if (type === 'modern') { /* ribbon band carries the windows */ }
      }
      if (type === 'brick' || type === 'deco') box(db.trim, F, e.uL - 0.03, e.uR + 0.03, 0, 0.1, y0 - 0.15, y0 + 0.05, shade(wallCol, 1.07), 'flrtm');   // string course
      if (type === 'modern') {
        wallPiece(sb.wall, F, e.uL, e.uR, y0, y0 + 0.01, BAND.ribbon, wallCol, off);   // (keeps uv continuity on narrow storeys)
        for (let u = e.uL + 1.6; u < e.uR - 1; u += 3.2) box(db.trim, F, u - 0.08, u + 0.08, 0, 0.35, y0, K.floors[i + 1], shade(wallCol, 1.04));   // vertical fins
      }
    }
    // upper-storey front walls for modern use ribbon band (redo the band: massWalls drew plain concrete)
    if (type === 'modern') for (let i = 1; i < nS; i++) storeyPiece(sb.wall, F, e.uL, e.uR, K.floors[i], K.floors[i + 1], BAND.ribbon, wallCol, off, 0.02);
    // cornice + parapet
    const cy = nS >= 2 ? roofY : Math.min(roofY, pTop - 0.55);
    if (type === 'timber' || type === 'single' && BF === BAND.board) {
      box(sb.solid, F, e.uL - 0.05, e.uR + 0.05, 0, 0.32, cy - 0.12, cy + 0.2, trim, 'flrtm');
      for (let u = e.uL + 0.4; u < e.uR - 0.2; u += 0.8) box(db.trim, F, u - 0.06, u + 0.06, 0, 0.28, cy - 0.38, cy - 0.12, trim, 'flrm');   // brackets
      box(db.trim, F, e.uL - 0.02, e.uL + 0.16, 0, 0.07, K.floors[nS >= 2 ? 1 : 0] + (nS >= 2 ? 0 : sfTop - K.floors[0]), pTop, trim);       // corner boards
      box(db.trim, F, e.uR - 0.16, e.uR + 0.02, 0, 0.07, K.floors[nS >= 2 ? 1 : 0] + (nS >= 2 ? 0 : sfTop - K.floors[0]), pTop, trim);
    } else if (type === 'modern') {
      box(db.trim, F, e.uL - 0.04, e.uR + 0.04, -0.2, 0.1, pTop - 0.1, pTop + 0.04, C('#8a8c88'), 'flrtk');
    } else {
      box(sb.solid, F, e.uL - 0.06, e.uR + 0.06, 0, 0.35, cy - 0.15, cy + 0.15, shade(wallCol, 1.08), 'flrtm');
      box(db.trim, F, e.uL - 0.03, e.uR + 0.03, 0, 0.22, cy - 0.3, cy - 0.15, shade(wallCol, 1.02), 'fm');
      fq(db.dec, F, e.uL, e.uR, cy - 0.38, cy - 0.3, 0.2, decUV('dentil'), shade(wallCol, 1.1));
      // pilasters up the facade
      const npl = Math.max(2, Math.round(W / 3.5) + 1);
      for (let k = 0; k < npl; k++) {
        const u = e.uL + 0.2 + (W - 0.4) * k / (npl - 1);
        box(npl <= 5 ? sb.solid : db.trim, F, u - 0.18, u + 0.18, 0, 0.12, K.floors[nS >= 2 ? 1 : 0] + (nS >= 2 ? 0 : sfTop - K.floors[0]), cy - 0.15, shade(wallCol, 1.06), 'flr');
        box(db.trim, F, u - 0.24, u + 0.24, 0, 0.18, cy - 0.5, cy - 0.3, shade(wallCol, 1.1), 'flrtm');   // capital
        if (type === 'deco') box(sb.solid, F, u - 0.1, u + 0.1, 0, 0.18, pTop - 0.2, pTop + 0.5 + (k % 2 ? 0 : 0.4), shade(wallCol, 1.05), 'flrt');   // fins
      }
      if (type === 'deco') for (const dy of [0.35, 0.55, 0.75]) box(db.trim, F, e.uL + 0.3, e.uR - 0.3, 0, 0.05, pTop - dy, pTop - dy + 0.06, shade(wallCol, 0.9), 'ft');   // speed lines
    }
    if (type !== 'modern') {
      const style = isMain ? K.parapet : (K.parapet === 'flat' ? 'flat' : 'ends');
      const shape = parapetShape(style, e.uL, e.uR, pTop, R);
      profile(sb.wall, F, shape, -0.15, 0.06, colOf(e), plainFront, off, pTop - 1);
      box(db.trim, F, e.uL - 0.05, e.uR + 0.05, -0.18, 0.12, pTop - 0.05, pTop + 0.06, shade(type === 'timber' ? trim : wallCol, 1.05), 'flrtm');   // capping moulding
      if (isMain && (style === 'stepped' || style === 'pediment' || style === 'curved' || style === 'deco')) {
        if (type !== 'deco') for (const u of [e.uL + 0.15, e.uR - 0.15]) wbox(db.trim, F, u - 0.12, u + 0.12, -0.08, 0.16, pTop + 0.3, pTop + 0.75, shade(trim, 1.0));   // end finials
      }
      const blocked = !K.verEdge(e) && r.pois.length;             // shops.js hangs a name sign here
      if (isMain && !blocked && W > 3.5 && (K.panelText || R() < 0.65)) namePanel(K, F, 0, Math.min(W * 0.45, 3.4), pTop - 0.72, pTop - 0.22, K.panelText, type === 'timber' ? trim : shade(wallCol, 0.55));
    }
    if (isMain) { downpipe(K, F, e.uL + 0.12, K.floors[0], roofY, shade(type === 'timber' ? trim : wallCol, 0.85)); }
  }
  // side walls: ghost signs, murals, posters; party walls exposed above the neighbour
  for (const e of A.edges) {
    if (e.cls === 'side') sideDecor(K, e, K.floors[0], roofY, { ghost: type !== 'modern' && nS >= 2, mural: nS <= 2, ac: true });
    else if (e.cls === 'party' && nS >= 2 && e.nb?.top && e.nb.top < K.floors[1] + 0.5 && R() < 0.4) {
      const w = Math.min(e.L * 0.7, 6.5), h = w * 0.31, yc = roofY - 0.5 - h / 2;
      if (yc - h / 2 > e.nb.top + 0.3) fq(db.dec, e.F, -w / 2, w / 2, yc - h / 2, yc + h / 2, 0.02, decUV('ghost' + Math.floor(R() * GHOSTS.length)));
    }
  }
  if (type === 'modern' || type === 'brick' && nS >= 3) { roofPlant(K, roofY, 3); const side = A.edges.find(e => e.cls === 'side' && e.L > 6); if (side && nS >= 3) fireEscape(K, side, K.floors); }
  else if (R() < 0.5) roofPlant(K, roofY, 1);
  if (type === 'timber') { r.verPosts = R() < 0.75; if (R() < 0.4) r.verColor = hexOf(trim); }
  return pTop;
}
// projecting three-sided bay window (Victorian), shell faces + detail hood/apron
function bayWindow(K, F, uc, y0, w, h) {
  const { sb, db } = K, d = 0.55, s = 0.35, a = uc - w / 2, b = uc + w / 2;
  fq(sb.fac, F, a + s, b - s, y0, y0 + h, d, facUV(K.winCell === 'sash2b' ? 'sash2b' : 'sash2'));
  Q(sb.fac, F.P(a, 0, y0), F.P(a + s, d, y0), F.P(a + s, d, y0 + h), F.P(a, 0, y0 + h), WHITE, facUV('sash1'));
  Q(sb.fac, F.P(b - s, d, y0), F.P(b, 0, y0), F.P(b, 0, y0 + h), F.P(b - s, d, y0 + h), WHITE, facUV('sash1'));
  const tc = K.trimCol;
  // roof hood + apron (trapezoid boxes approximated by the bounding box)
  box(sb.solid, F, a - 0.05, b + 0.05, 0, d + 0.12, y0 + h, y0 + h + 0.3, tc, 'flrtm');
  box(db.trim, F, a, b, 0, d, y0 - 0.35, y0, tc, 'flrm');
  for (const u of [a + s, b - s]) box(db.trim, F, u - 0.05, u + 0.05, d - 0.03, d + 0.05, y0, y0 + h, tc, 'flr');
}

// ---- modern mixed-use apartments over shops ----
function buildMixed(K) {
  const { R, sb, db, A } = K, e0 = A.front, F = e0.F, floors = K.floors, nS = floors.length - 1;
  const clad = [C(pickR(R, PAL.apt)), C(pickR(R, PAL.apt)), C(pickR(R, ['#3a3d40', '#2f3134', '#5c5f60']))];
  const lowerBand = R() < 0.4 ? BAND.brick : BAND.aptGlass, setback = nS >= 4 && e0.L >= 8;
  const topF = setback ? nS - 1 : nS;                       // storeys built on the full footprint
  const colOf = (e, i) => e.cls === 'party' ? C('#d8d4cc') : i >= topF ? clad[2] : (lowerBand === BAND.brick && i <= 2 ? C(pickR(R, PAL.brick)) : (i % 2 ? clad[0] : clad[1]));
  const fullTop = floors[topF];
  for (const e of A.edges) {
    const off = e.u0 + K.uShift;
    wallPiece(sb.wall, e.F, e.uL, e.uR, K.base, floors[0], BAND.plinth, C('#d8d4cc'), off, Math.max(0, 4 - (floors[0] - K.base)));
    for (let i = 0; i < topF; i++) {
      if (i === 0 && K.sfFront(e)) continue;
      const band = e.cls === 'party' ? BAND.concrete : i === 0 ? BAND.panel : (i <= 2 && lowerBand === BAND.brick ? (e.cls.startsWith('front') ? BAND.brick : BAND.brickWin) : (i % 2 ? BAND.aptGlass : BAND.blockWin));
      storeyPiece(sb.wall, e.F, e.uL, e.uR, floors[i], floors[i + 1], band, colOf(e, i), off);
    }
    wallPiece(sb.wall, e.F, e.uL, e.uR, fullTop, fullTop + 1.05, BAND.panel, e.cls === 'party' ? C('#d8d4cc') : clad[1], off, 2.9);
  }
  roofFlat(K, A.pts, fullTop + 0.05, C('#a8a49c'));
  // setback top storey: clip the footprint 2 m back from the street front
  let topPts = null;
  if (setback) {
    topPts = clipHalf(A.pts, e0.mx, e0.mz, e0.nx, e0.nz, 2.2);
    if (topPts.length >= 3 && Math.abs(ringArea(topPts)) > 25) {
      const s = ringArea(topPts) > 0 ? 1 : -1;
      for (let i = 0; i < topPts.length; i++) {
        const a = topPts[i], b = topPts[(i + 1) % topPts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.1) continue;
        const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, Fe = frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, s < 0 ? dz : -dz, s < 0 ? -dx : dx);
        storeyPiece(sb.wall, Fe, -L / 2, L / 2, fullTop, floors[nS], BAND.aptGlass, clad[2], i * 3.7);
        wallPiece(sb.wall, Fe, -L / 2, L / 2, floors[nS], floors[nS] + 0.5, BAND.panel, clad[2], i * 3.7, 3);
      }
      roofFlat(K, topPts, floors[nS] + 0.5, C('#9a968e'));
      // terrace glass balustrade along the street edge
      fq(db.dec, F, e0.uL + 0.2, e0.uR - 0.2, fullTop + 1.05, fullTop + 1.25, 0.0, decUV('balGlass'));
    } else topPts = null;
  }
  // shops on the ground floor
  for (const e of A.fronts) if (K.sfFront(e)) {
    shopfront(K, e.F, e.uL, e.uR, floors[0], K.sfTop, { ...SHOP_STYLES.modern, frame: C('#3a3d40'), pilaster: null, unitW: 6 }, e.u0 + K.uShift, BAND.panel, C('#d8d4cc'));
    wallPiece(sb.wall, e.F, e.uL, e.uR, K.sfTop, floors[1], BAND.panel, clad[2], e.u0 + K.uShift, 2.8);
    if (!K.verEdge(e)) box(sb.solid, e.F, e.uL + 0.3, e.uR - 0.3, 0, 1.8, K.sfTop + 0.1, K.sfTop + 0.35, C('#2f3134'), 'flrtm');
  }
  // balconies on the street fronts: slab + glass balustrade, alternate bays
  for (const e of A.fronts) {
    const nb = Math.max(1, Math.floor(e.L / 4.2)), bw = e.L / nb;
    for (let i = 1; i < topF; i++) for (let k = 0; k < nb; k++) {
      if ((k + i) % 2 && nb > 1) continue;
      const a = e.uL + k * bw + 0.3, b = a + bw - 0.6, y = floors[i], d = 1.4;
      box(db.trim, e.F, a, b, 0, d, y - 0.2, y, C('#d8d6d0'), 'flrtm');
      fq(db.dec, e.F, a, b, y, y + 1.05, d, decUV('balGlass'));
      sq(db.dec, e.F, a, 0, d, y, y + 1.05, decUV('balGlass'), WHITE, -1); sq(db.dec, e.F, b, 0, d, y, y + 1.05, decUV('balGlass'), WHITE, 1);
    }
  }
  capping(K, () => fullTop + 1.05, C('#5c5f60'));
  roofPlant(K, topPts ? floors[nS] + 0.5 : fullTop + 0.05, 3);
  for (const e of A.edges) if (e.cls === 'side') sideDecor(K, e, floors[0], floors[1], { ac: true });
  K.r.verColor = '#2f3236';
  return setback && topPts ? fullTop + 1.05 : fullTop + 1.05;
}

// ---- supermarket box ----
function buildSuper(K) {
  const { R, sb, db, A, r } = K, e0 = A.front;
  const brand = r.pois.find(p => p.brand?.sign)?.brand;
  const nm = [r.tags.name, ...r.pois.map(p => p.name)].join(' ');
  const signCol = C(brand?.sign ?? (/woolworth|countdown/i.test(nm) ? '#178841' : /new world/i.test(nm) ? '#d52b1e' : pickR(R, PAL.accent)));
  const wallCol = K.wallCol, floors = K.floors, roofY = K.roofY;
  // entrance facade on the longest exposed street-facing edge
  let fe = e0;
  for (const e of A.edges) if (e.cls !== 'party' && e.toward && e.L > fe.L * 1.4 && e.kerb < 45) fe = e;
  massWalls(K, {
    col: e => e.cls === 'party' ? shade(wallCol, 0.95) : wallCol,
    band: (e, i) => e === fe && i === 0 ? BAND.glazing : BAND.panel,
    skip: (e, i) => e === fe && i === 0,
    top: () => roofY + 0.9,
  });
  roofFlat(K, A.pts, roofY, K.roofCol ?? C('#c8c8c4'));
  const F = fe.F, W = fe.L, ew = clamp(W * 0.45, 8, 24), ec = clamp(0, fe.uL + ew / 2 + 1, fe.uR - ew / 2 - 1);
  const y0 = floors[0], gh = Math.min(3.6, roofY - y0 - 0.6), off = fe.u0 + K.uShift;
  // ground storey along the entrance front: glazing near the entry, panels elsewhere
  wallPiece(sb.wall, F, fe.uL, ec - ew / 2, y0, roofY, BAND.panel, wallCol, off);
  wallPiece(sb.wall, F, ec + ew / 2, fe.uR, y0, roofY, BAND.panel, wallCol, off);
  wallPiece(sb.wall, F, ec - ew / 2, ec + ew / 2, y0 + gh, roofY, BAND.panel, wallCol, off, 1);
  const nd = Math.max(1, Math.round(ew / 9));
  for (let k = 0; k < nd * 2 + 1; k++) {
    const a = ec - ew / 2 + ew * k / (nd * 2 + 1), b = a + ew / (nd * 2 + 1);
    if (k % 2) fq(sb.fac, F, a, b, y0, y0 + gh, 0.03, facUV('door_super'));
    else wallPiece(sb.wall, F, a, b, y0, y0 + gh, BAND.glazing, WHITE, off, 0.4, 0.02);
  }
  // tall branded facade panel over the entry, rising above the roof
  const pTop = roofY + 2.6;
  wbox(sb.solid, F, ec - ew / 2 - 0.5, ec + ew / 2 + 0.5, 0, 0.6, y0 + gh + 0.3, pTop, signCol);
  box(db.trim, F, ec - ew / 2 - 0.55, ec + ew / 2 + 0.55, 0, 0.66, pTop - 0.25, pTop + 0.05, C('#f4f4f2'), 'flrtm');
  box(db.trim, F, ec - ew / 2 - 0.55, ec + ew / 2 + 0.55, 0, 0.66, y0 + gh + 0.3, y0 + gh + 0.55, C('#f4f4f2'), 'flrm');
  fq(db.fac, F, ec - ew / 2 - 0.4, ec + ew / 2 + 0.4, y0 + gh + 0.6, pTop - 0.3, 0.62, facUV('brand'), shade(signCol, 1.0));
  // entrance canopy with columns
  const cd = 3.2;
  box(sb.solid, F, ec - ew / 2, ec + ew / 2, 0, cd, y0 + gh, y0 + gh + 0.3, signCol, 'flrtm');
  for (let k = 0; k <= nd * 2; k += 2) { const u = ec - ew / 2 + 0.3 + (ew - 0.6) * k / (nd * 2); box(db.trim, F, u - 0.12, u + 0.12, cd - 0.4, cd - 0.16, y0, y0 + gh, C('#d8d8d4'), 'fklr'); }
  // trolley bay shelter beside the entry
  const tu = ec + ew / 2 + 2.5;
  if (tu + 3 < fe.uR) { box(db.trim, F, tu, tu + 4, 3, 5.5, y0 + 2.2, y0 + 2.35, C('#d8d8d4'), 'flrtkm'); for (const u of [tu + 0.1, tu + 3.9]) box(db.trim, F, u - 0.05, u + 0.05, 5.3, 5.4, y0, y0 + 2.2, C('#8a8c88'), 'fklr'); }
  // loading dock: roller doors on a back/side edge
  const dock = A.edges.filter(e => e !== fe && e.cls !== 'party' && e.L > 8).sort((a, b) => (b.L - a.L))[0];
  if (dock) {
    const nr = Math.min(3, Math.floor(dock.L / 7));
    for (let k = 0; k < nr; k++) {
      const u = dock.uL + 3 + k * 5;
      fq(sb.fac, dock.F, u, u + 3.4, floors[0], floors[0] + 3.8, 0.03, facUV('roller'), C('#c8c8c4'));
      box(db.trim, dock.F, u - 0.2, u + 3.6, 0, 0.4, floors[0] + 3.8, floors[0] + 4.3, C('#9a9c98'), 'flrtm');
      box(db.trim, dock.F, u + 0.2, u + 0.6, 0, 0.2, floors[0] + 0.6, floors[0] + 1.2, C('#1a1a1a')); box(db.trim, dock.F, u + 2.8, u + 3.2, 0, 0.2, floors[0] + 0.6, floors[0] + 1.2, C('#1a1a1a'));
      fq(db.dec, dock.F, u, u + 3.4, floors[0] + 0.05, floors[0] + 0.3, 0.21, decUV('stripes'));
    }
    sideDecor(K, dock, floors[0], roofY, { ac: false });
  }
  capping(K, () => roofY + 0.9, C('#9a9c98'));
  roofPlant(K, roofY, 8);
  r.verColor = hexOf(signCol);
  return roofY + 0.9;
}

// ---- churches and halls (gable nave) ----
function buildChurch(K, hall) {
  const { R, sb, db, A, r } = K, o = A.o, floors = K.floors;
  const yr = parseInt(r.tags.start_date) || 0, modern = yr >= 1950;
  const band = hall ? (R() < 0.7 ? BAND.board : BAND.plaster) : modern ? BAND.block : yr && yr < 1905 && R() < 0.5 ? BAND.board : (R() < 0.6 ? BAND.brick : BAND.plaster);
  const wc = band === BAND.brick ? C(pickR(R, PAL.brick)) : K.own ?? (band === BAND.board ? C(pickR(R, ['#f2efe6', '#efe6cc', '#e9dcb8', '#f4f1ea'])) : C(pickR(R, PAL.plaster)));
  const e0 = A.front, rc = K.roofCol ?? C(pickR(R, ['#5a5e62', '#9e3b2e', '#3f5a45', '#6e7377']));
  const y0 = floors[0], H = K.hm.H;
  // eave / ridge from the LiDAR: p95 is near the ridge
  const rise = clamp(hall ? o.b * 0.55 : o.b * (modern ? 0.7 : 1.05), 1.2, 9);
  const eave = clamp(y0 + H - rise, y0 + (hall ? 3 : 3.8), y0 + (hall ? 6 : 9));
  // street end: which gable faces the front edge?
  const endS = Math.sign(e0.nx * o.U[0] + e0.nz * o.U[1]) || 1, gableFront = Math.abs(e0.nx * o.U[0] + e0.nz * o.U[1]) > 0.7;
  const rect = [[o.a, o.b], [-o.a, o.b], [-o.a, -o.b], [o.a, -o.b]].map(([s, t]) => [o.cx + o.U[0] * s + o.V[0] * t, o.cz + o.U[1] * s + o.V[1] * t]);
  const K2 = { ...K, A: { ...A, pts: rect, edges: [] } };
  // walls of the nave rectangle
  const sides = [['U', 1], ['U', -1], ['V', 1], ['V', -1]];
  for (const [ax, sg] of sides) {
    const F = obbFrame(o, ax, sg), half = ax === 'U' ? o.b : o.a;
    wallPiece(sb.wall, F, -half, half, K.base, y0, BAND.plinth, mixC(shade(wc, 0.9), WHITE, 0.4), 0, Math.max(0, 4 - (y0 - K.base)));
    wallPiece(sb.wall, F, -half, half, y0, eave, band, wc, ax === 'U' ? 0 : 1.3);
    if (ax === 'V') {                                         // long sides: lancets / sash windows
      const n = Math.max(1, Math.floor((o.a * 2 - 2) / (hall ? 2.6 : 3.2)));
      for (let k = 0; k < n; k++) {
        const u = -o.a + 1 + (o.a * 2 - 2) * (k + 0.5) / n, wh = hall ? Math.min(1.7, eave - y0 - 1.4) : Math.min(3.4, eave - y0 - 1.6), ww = hall ? 0.9 : 0.8;
        fq(sb.fac, F, u - ww / 2, u + ww / 2, y0 + 1.1, y0 + 1.1 + wh, 0.04, facUV(hall ? 'sash1' : modern ? 'steel' : 'lancet'));
        box(db.trim, F, u - ww / 2 - 0.1, u + ww / 2 + 0.1, 0, 0.12, y0 + 0.98, y0 + 1.1, shade(wc, 1.1), 'flrtm');
        if (!hall && !modern && band !== BAND.board) box(db.trim, F, u - 0.2, u + 0.2, 0, 0.35, y0 + 0.2, y0 + 0.2 + (eave - y0) * 0.7, shade(wc, 0.95), 'flrt');   // buttress
      }
      if (hall && R() < 0.5) sideDecor(K, { ...A.front, F, L: o.a * 2 }, y0, eave, { ac: true });
    }
  }
  const ridge = roofGable(K2, o, eave, rise, rc, wc, band, 0.3);
  // gable front: door, porch, rose / triple lancet / name panel
  const GF = obbFrame(o, 'U', gableFront ? endS : 1), gb = o.b;
  if (!hall && !modern) fq(sb.fac, GF, -0.9, 0.9, eave + 0.2, eave + 0.2 + Math.min(1.8, rise * 0.5), 0.05, facUV('rose'));
  else if (modern) wbox(db.trim, GF, -0.12, 0.12, 0, 0.15, eave, eave + rise * 0.8, C('#f2efe6'));
  if (!hall) for (const u of [-gb * 0.55, gb * 0.55]) fq(sb.fac, GF, u - 0.4, u + 0.4, y0 + 1.2, y0 + 1.2 + Math.min(3, eave - y0 - 1.5), 0.04, facUV(modern ? 'steel' : 'lancet'));
  else for (const u of [-gb * 0.55, gb * 0.55]) fq(sb.fac, GF, u - 0.45, u + 0.45, y0 + 1.0, y0 + 2.7, 0.04, facUV('sash1'));
  // porch
  const pw = Math.min(3.2, gb * 1.1), pd = 2.2, ph = 3.0;
  wallPiece(sb.wall, GF, -pw / 2, pw / 2, K.base, y0 + ph, band, wc, 0, 0, pd);
  sq(sb.wall, GF, -pw / 2, 0, pd, y0, y0 + ph, bandUV(band, 0, pd, 0, ph), wc, -1); sq(sb.wall, GF, pw / 2, 0, pd, y0, y0 + ph, bandUV(band, 0, pd, 0, ph), wc, 1);
  fq(sb.fac, GF, -0.8, 0.8, y0, y0 + 2.5, pd + 0.03, facUV(hall ? 'door_panel' : 'door_church'));
  const pr = 1.0, pP = GF.P;
  for (const sgn of [-1, 1]) Tn(buckets.iron, pP(sgn * (pw / 2 + 0.2), pd + 0.2, y0 + ph), pP(sgn * (pw / 2 + 0.2), -0.1, y0 + ph), pP(0, -0.1, y0 + ph + pr), [0, 0], [1, 0], [0.5, 1], rc, [GF.rx * sgn, 1, GF.rz * sgn]),
    Tn(buckets.iron, pP(sgn * (pw / 2 + 0.2), pd + 0.2, y0 + ph), pP(0, pd + 0.2, y0 + ph + pr), pP(0, -0.1, y0 + ph + pr), [0, 0], [1, 0], [0.5, 1], rc, [GF.rx * sgn, 1, GF.rz * sgn]);
  Tn(sb.wall, pP(-pw / 2, pd, y0 + ph), pP(pw / 2, pd, y0 + ph), pP(0, pd, y0 + ph + pr), ...[[0, 0.9], [0.7, 0.9], [0.35, 1]].map(([u, v]) => [u, bandV(band, 2.9, 3.9)[0] + (v - 0.9) * 0]), wc, [GF.nx, 0, GF.nz]);
  box(db.trim, GF, -pw / 2 - 0.2, pw / 2 + 0.2, -0.1, pd + 0.25, y0 + ph - 0.15, y0 + ph, shade(wc, 1.1), 'flrm');
  if (hall && r.tags.name) namePanel({ ...K, wallCol: wc }, GF, 0, Math.min(gb * 1.4, 4), eave - 0.05, eave + 0.5, r.tags.name, C('#2a2a2a'));
  // bell tower + spire at a front corner (older churches)
  if (!hall && !modern && (o.a * o.b > 50) && R() < 0.75) {
    const ts = clamp(o.b * 0.5, 2.4, 4), cs = R() < 0.5 ? 1 : -1;
    const TF = frame(GF.cx + GF.rx * cs * (gb + ts / 2 - 0.3) + GF.nx * (ts / 2 - 0.2), GF.cz + GF.rz * cs * (gb + ts / 2 - 0.3) + GF.nz * (ts / 2 - 0.2), GF.nx, GF.nz);
    const tTop = Math.max(ridge + 1.5, eave + 4), sp = ts * (R() < 0.6 ? 2.4 : 0.9);
    for (const [u0, u1, o0, o1, s] of [[-ts / 2, ts / 2, ts / 2, ts / 2, 'f'], [ts / 2, -ts / 2, -ts / 2, -ts / 2, 'k']]) {
      fq(sb.wall, TF, Math.min(u0, u1), Math.max(u0, u1), K.base, tTop, o0, bandUV(band, 0, ts, 0, 4), wc); void o1; void s;
    }
    for (const u of [-ts / 2, ts / 2]) sq(sb.wall, TF, u, -ts / 2, ts / 2, K.base, tTop, bandUV(band, 0, ts, 0, 4), wc, u > 0 ? 1 : -1);
    // re-do the front face with proper outward orientation and band rows
    wallPiece(sb.wall, TF, -ts / 2, ts / 2, y0, tTop, band, wc, 0, 0, ts / 2 + 0.01);
    for (const [ax, sg] of [['f', 1], ['r', 1], ['l', -1]]) {      // belfry louvres
      if (ax === 'f') fq(sb.fac, TF, -0.5, 0.5, tTop - 2.2, tTop - 0.6, ts / 2 + 0.03, facUV('vent'));
      else sq(sb.fac, TF, sg * (ts / 2 + 0.03), -0.5, 0.5, tTop - 2.2, tTop - 0.6, facUV('vent'), WHITE, sg);
    }
    fq(sb.fac, TF, -0.5, 0.5, y0, y0 + 2.3, ts / 2 + 0.03, facUV('door_church'));
    box(db.trim, TF, -ts / 2 - 0.1, ts / 2 + 0.1, -ts / 2 - 0.1, ts / 2 + 0.1, tTop - 0.2, tTop, shade(wc, 1.1), 'fklrt');
    const apex = TF.P(0, 0, tTop + sp), cn = [TF.P(-ts / 2, ts / 2, tTop), TF.P(ts / 2, ts / 2, tTop), TF.P(ts / 2, -ts / 2, tTop), TF.P(-ts / 2, -ts / 2, tTop)];
    for (let i = 0; i < 4; i++) { const a = cn[i], b = cn[(i + 1) % 4], m = [(a[0] + b[0]) / 2 - TF.cx, 0, (a[2] + b[2]) / 2 - TF.cz]; Tn(buckets.iron, a, b, apex, [0, 0], [1, 0], [0.5, sp], rc, [m[0], 0.5, m[2]]); }
    const cr = decUV('cross');
    for (const [rx, rz] of [[TF.rx, TF.rz], [TF.nx, TF.nz]]) Q(db.dec, [apex[0] - rx * 0.35, apex[1] - 0.1, apex[2] - rz * 0.35], [apex[0] + rx * 0.35, apex[1] - 0.1, apex[2] + rz * 0.35], [apex[0] + rx * 0.35, apex[1] + 0.95, apex[2] + rz * 0.35], [apex[0] - rx * 0.35, apex[1] + 0.95, apex[2] - rz * 0.35], WHITE, cr);
  } else if (!hall) {
    const cr = decUV('cross'), ap = GF.P(0, 0.05, ridge);
    Q(db.dec, [ap[0] - GF.rx * 0.4, ap[1], ap[2] - GF.rz * 0.4], [ap[0] + GF.rx * 0.4, ap[1], ap[2] + GF.rz * 0.4], [ap[0] + GF.rx * 0.4, ap[1] + 1.2, ap[2] + GF.rz * 0.4], [ap[0] - GF.rx * 0.4, ap[1] + 1.2, ap[2] - GF.rz * 0.4], WHITE, cr);
  }
  // the parts of the OSM footprint outside the nave rectangle are rarely large (fill > 0.72): skip.
  for (const u of [-gb + 0.1, gb - 0.1]) downpipe(K, GF, u, y0, eave, C('#6a6c68'));
  return eave;
}

// ---- schools and kindergartens ----
function buildSchool(K, kinder) {
  const { R, sb, db, A } = K, o = A.o, floors = K.floors, nS = floors.length - 1, y0 = floors[0], eave = floors[nS];
  const wc = K.own ?? C(pickR(R, kinder ? PAL.kinder : ['#efe6cc', '#e8e2d6', '#d9c9a3', '#c9d3cc', '#e9dcb8', '#b8c8d0']));
  const acc = C(pickR(R, PAL.accent)), rc = K.roofCol ?? C(pickR(R, PAL.roof));
  const block = !kinder && R() < 0.35;
  const rect = o && o.fill > 0.78;
  massWalls(K, {
    col: e => e.cls === 'party' ? shade(wc, 0.95) : wc,
    band: (e, i) => e.cls === 'party' ? (block ? BAND.block : BAND.board) : e.L > 5 ? BAND.classroom : block ? BAND.blockWin : BAND.boardWin,
    top: () => eave,
  });
  let top = eave;
  if (rect) top = roofGable(K, o, eave, clamp(o.b * 0.25, 0.8, 2.2), rc, wc, block ? BAND.block : BAND.board, 0.6);
  else roofFlat(K, A.pts, eave, rc, true);
  // verandah corridor along the sunniest (north-ish) long side
  let ve = null;
  for (const e of A.edges) if (e.cls !== 'party' && e.L > 6 && (!ve || (-e.nz) * e.L > (-ve.nz) * ve.L)) ve = e;
  if (ve) {
    const d = 2.4, y = floors[1] ?? eave;
    box(sb.solid, ve.F, ve.uL + 0.2, ve.uR - 0.2, 0, d, y - 0.25, y, shade(rc, 1.1), 'flrtm');
    const np = Math.max(2, Math.round(ve.L / 3));
    for (let k = 0; k <= np; k++) { const u = ve.uL + 0.4 + (ve.L - 0.8) * k / np; box(db.trim, ve.F, u - 0.06, u + 0.06, d - 0.25, d - 0.13, y0, y - 0.25, C('#f2efe6'), 'fklr'); }
    // doors + colourful panels on the verandah wall
    const nd = Math.max(1, Math.round(ve.L / 8));
    for (let k = 0; k < nd; k++) {
      const u = ve.uL + ve.L * (k + 0.5) / nd;
      fq(sb.fac, ve.F, u - 0.5, u + 0.5, y0, y0 + 2.2, 0.04, facUV('door_panel'), C(pickR(R, PAL.accent)));
      fq(db.fac, ve.F, u + 0.7, u + 1.9, y0 + 0.2, y0 + 0.9, 0.05, facUV('brand'), C(pickR(R, PAL.accent)));
    }
    if (nS >= 2) { box(db.trim, ve.F, ve.uL + 0.2, ve.uR - 0.2, 0, d, eave - 0.2, eave, shade(rc, 1.1), 'flrtm'); fq(db.dec, ve.F, ve.uL + 0.3, ve.uR - 0.3, y, y + 1.0, d - 0.1, decUV('balRail')); }
  }
  // gable/end walls: colourful panels, a mural, downpipes
  for (const e of A.edges) {
    if (e === ve || e.cls === 'party') continue;
    if (e.L <= 6 && e.L > 2.5) { fq(db.fac, e.F, -e.L * 0.3, e.L * 0.3, y0 + 0.3, y0 + 1.1, 0.04, facUV('brand'), acc); if (R() < 0.4) sideDecor(K, e, y0, eave, { mural: true }); }
    if (e.L > 4) downpipe(K, e.F, e.uR - 0.15, y0, eave, shade(wc, 0.8));
  }
  if (kinder && ve) {                                           // shade sail over the play area
    const P = ve.F.P, s = Math.min(ve.L * 0.4, 5), col = C(pickR(R, ['#f2c230', '#e8452c', '#2c6fd0', '#3c9a4a']));
    Tn(db.trim, P(-s, 4, y0 + 2.8), P(s, 3.5, y0 + 3.2), P(0, 8, y0 + 2.5), [0, 0], [1, 0], [0.5, 1], col, [0, 1, 0]);
    for (const [u, ob, h] of [[-s, 4, 2.8], [s, 3.5, 3.2], [0, 8, 2.5]]) box(db.trim, ve.F, u - 0.05, u + 0.05, ob - 0.05, ob + 0.05, y0, y0 + h, C('#8a8c88'), 'fklr');
  }
  return top > eave ? eave : eave;
}

// ---- industrial / warehouses / workshops / sports sheds ----
function buildIndustrial(K) {
  const { R, sb, db, A, r } = K, o = A.o, floors = K.floors, y0 = floors[0], eave = floors[floors.length - 1];
  const wc = K.own ?? C(pickR(R, PAL.iron)), rc = K.roofCol ?? C(pickR(R, ['#b8bcbc', '#8a8f93', '#6e7377', '#9aa4a6']));
  const twoTone = R() < 0.55, lowCol = C(pickR(R, ['#d8d4cb', '#c9c5bb', '#e0dbd0', '#b8b2a6']));
  const lowH = Math.min(2.4, (eave - y0) * 0.45);
  for (const e of A.edges) {
    const off = e.u0 + K.uShift, F = e.F;
    wallPiece(sb.wall, F, e.uL, e.uR, K.base, y0, BAND.plinth, C('#c8c4ba'), off, Math.max(0, 4 - (y0 - K.base)));
    if (twoTone) { wallPiece(sb.wall, F, e.uL, e.uR, y0, y0 + lowH, BAND.block, lowCol, off); wallPiece(sb.wall, F, e.uL, e.uR, y0 + lowH, eave, BAND.iron, wc, off); }
    else wallPiece(sb.wall, F, e.uL, e.uR, y0, eave, e.cls === 'party' ? BAND.block : BAND.iron, e.cls === 'party' ? lowCol : wc, off);
  }
  const rect = o && o.fill > 0.8 && o.b > 3;
  let top = eave;
  if (rect && o.a * o.b * 4 > 450 && o.b > 6 && R() < 0.4) top = sawtooth(K, o, eave, rc, wc);
  else if (rect) top = roofGable(K, o, eave, clamp(o.b * 0.18, 0.6, 2.5), rc, wc, BAND.iron, 0.3);
  else { roofFlat(K, A.pts, eave, rc, true); capping(K, () => eave + 0.05, shade(wc, 0.8), 0.1); }
  // street front: roller doors (open on workshops), personnel door, sign board, high windows
  const repair = /car_repair|tyres|car|motorcycle/.test([r.tags.shop, ...r.pois.map(p => p.tags.shop)].join(' '));
  for (const e of A.fronts) {
    const F = e.F, nr = Math.min(4, Math.max(e === A.front ? 1 : 0, Math.floor((e.L - 2) / 5.5))), dh = Math.min(4.2, eave - y0 - 0.6), dw = 3.6;
    for (let k = 0; k < nr; k++) {
      const u = e.uL + (e.L) * (k + 0.5) / (nr + 0.6) - dw / 2;
      if (repair && R() < 0.6) {                               // open door: dark workshop interior
        fq(sb.solid, F, u, u + dw, y0, y0 + dh * 0.95, -0.6, undefined, C('#1d1c1a'));
        sq(sb.solid, F, u, -0.6, 0, y0, y0 + dh, undefined, C('#3a3834'), 1); sq(sb.solid, F, u + dw, -0.6, 0, y0, y0 + dh, undefined, C('#3a3834'), -1);
        fq(sb.fac, F, u, u + dw, y0 + dh * 0.95, y0 + dh, 0.03, facUV('roller'), C('#c8c8c4'));
      } else fq(sb.fac, F, u, u + dw, y0, y0 + dh, 0.03, facUV('roller'), C(pickR(R, ['#d8d8d4', '#c8c8c4', '#9aa4a6', '#e6e2da', '#b5654a'])));
      box(db.trim, F, u - 0.15, u + dw + 0.15, 0, 0.35, y0 + dh, y0 + dh + 0.45, C('#9a9c98'), 'flrtm');
      box(db.trim, F, u - 0.12, u, 0, 0.12, y0, y0 + dh, C('#8a8c88')); box(db.trim, F, u + dw, u + dw + 0.12, 0, 0.12, y0, y0 + dh, C('#8a8c88'));
    }
    const du = e.uR - 1.2;
    if (e.L > 4) { fq(sb.fac, F, du - 0.45, du + 0.45, y0, y0 + 2.1, 0.03, facUV('door_steel')); box(db.trim, F, du - 0.7, du + 0.7, 0, 0.9, y0 + 2.3, y0 + 2.42, C('#8a8c88'), 'flrtm'); }
    if (eave - y0 > 4.5 && e.L > 6) fq(sb.fac, F, e.uL + 1, e.uR - 1, eave - 1.0, eave - 0.4, 0.03, facUV('clere'));
    if (e === A.front && e.L > 5) box(db.trim, F, -Math.min(3, e.L * 0.3), Math.min(3, e.L * 0.3), 0, 0.08, eave - (eave - y0 > 4.5 ? 2.3 : 1.2), eave - (eave - y0 > 4.5 ? 1.3 : 0.4), C(pickR(R, ['#f4f1ea', '#1d3557', '#7a1f1f', '#2f5d50', '#f2c230'])), 'flrtm');
    downpipe(K, F, e.uL + 0.15, y0, eave, shade(wc, 0.8));
  }
  for (const e of A.edges) if (e.cls === 'side') {
    if (e.L > 10) fq(sb.fac, e.F, e.uL + 1.5, e.uR - 1.5, eave - 1.0, eave - 0.4, 0.03, facUV('clere'));
    sideDecor(K, e, y0, eave, { mural: R() < 0.5 });
  }
  // roof vents
  if (o) { const F = frame(o.cx, o.cz, o.U[0], o.U[1]); for (let k = 0; k < Math.min(4, Math.floor(o.a / 4)); k++) { const so = -o.a + (k + 1) * (2 * o.a) / (Math.min(4, Math.floor(o.a / 4)) + 1); wbox(db.trim, F, -0.25, 0.25, so - 0.25, so + 0.25, top - 0.1, top + 0.6, C('#b8bcbc')); } }
  return eave;
}
// sawtooth roof over an obb: teeth along U, glazed vertical faces facing -V (south-ish when it can)
function sawtooth(K, o, y, rc, wc) {
  const n = Math.max(2, Math.round(o.a * 2 / 7)), w = o.a * 2 / n, h = clamp(w * 0.32, 1.2, 2.6), b = o.b, ib = buckets.iron;
  const P = (s, t, hh) => [o.cx + o.U[0] * s + o.V[0] * t, hh, o.cz + o.U[1] * s + o.V[1] * t];
  const gl = facUV('clere'), [v0, v1] = bandV(BAND.iron, 0, BAND_M);
  for (let i = 0; i < n; i++) {
    const s0 = -o.a + i * w, s1 = s0 + w;
    // slope from (s0, y) up to (s1, y+h)
    Tn(ib, P(s0, -b, y), P(s0, b, y), P(s1, b, y + h), [0, 0], [b * 2, 0], [b * 2, w], rc, [-o.U[0], 1, -o.U[1]]);
    Tn(ib, P(s0, -b, y), P(s1, b, y + h), P(s1, -b, y + h), [0, 0], [b * 2, w], [0, w], rc, [-o.U[0], 1, -o.U[1]]);
    // glazed vertical face at s1
    Q(K.sb.fac, P(s1, b, y), P(s1, -b, y), P(s1, -b, y + h), P(s1, b, y + h), WHITE, gl);
    for (const t of [b, -b]) Tn(K.sb.wall, P(s0, t, y), P(s1, t, y), P(s1, t, y + h), [0, v0], [w / 4, v0], [w / 4, v0 + (v1 - v0) * h / 4], wc, [o.V[0] * Math.sign(t), 0, o.V[1] * Math.sign(t)]);
  }
  return y + h;
}

// ---- institutional: university / medical / library / community / fire station / government ----
function buildInst(K) {
  const { R, sb, db, A, r } = K, floors = K.floors, nS = floors.length - 1, y0 = floors[0], roofY = K.roofY;
  const era = R(), brickB = era < 0.4, glassy = era > 0.75;
  const wc = K.own ?? (brickB ? C(pickR(R, PAL.brick)) : C(pickR(R, PAL.concrete)));
  const sideBand = brickB ? BAND.brickWin : glassy ? BAND.glazing : BAND.ribbon, plainB = brickB ? BAND.brick : BAND.concrete;
  const fire = r.tags.amenity === 'fire_station';
  massWalls(K, {
    col: e => e.cls === 'party' ? shade(wc, 0.95) : wc,
    band: (e, i, para) => para || e.cls === 'party' ? plainB : (i === 0 && e === A.front ? plainB : sideBand),
    skip: (e, i) => i === 0 && e === A.front,
    top: () => roofY + 0.7,
  });
  roofFlat(K, A.pts, roofY, K.roofCol ?? C('#b8b4ac'));
  const e0 = A.front, F = e0.F, off = e0.u0 + K.uShift, g1 = floors[1] ?? roofY;
  // ground floor front: entrance with canopy, glazing / punched windows; fire station: appliance bay doors
  const ew = Math.min(6, e0.L * 0.4), ec = fire ? e0.uR - ew / 2 - 0.5 : clamp((R() - 0.5) * e0.L * 0.4, e0.uL + ew / 2, e0.uR - ew / 2);
  if (fire) {
    const nb = Math.max(1, Math.min(3, Math.floor((e0.L - ew - 1) / 4.6))), bh = Math.min(4.3, g1 - y0 - 0.3);
    let u = e0.uL + 0.5;
    wallPiece(sb.wall, F, e0.uL, e0.uR, y0, g1, plainB, wc, off);
    for (let k = 0; k < nb; k++, u += 4.6) { fq(sb.fac, F, u, u + 4.0, y0, y0 + bh, 0.03, facUV('roller'), C('#c4161c')); box(db.trim, F, u - 0.15, u + 4.15, 0, 0.2, y0, y0 + bh + 0.2, C('#f4f1ea'), 'lrtf'); }
  } else {
    wallPiece(sb.wall, F, e0.uL, ec - ew / 2, y0, g1, glassy ? BAND.glazing : sideBand, wc, off);
    wallPiece(sb.wall, F, ec + ew / 2, e0.uR, y0, g1, glassy ? BAND.glazing : sideBand, wc, off);
    wallPiece(sb.wall, F, ec - ew / 2, ec + ew / 2, y0 + 3.2, g1, plainB, wc, off, 3.2);
    fq(sb.fac, F, ec - ew / 2, ec + ew / 2, y0, y0 + 3.2, 0.0, facUV('door_inst'));
  }
  const cd = 3.0, cc = shade(wc, brickB ? 0.6 : 0.75);
  box(sb.solid, F, ec - ew / 2 - 0.6, ec + ew / 2 + 0.6, 0, cd, y0 + 3.2, y0 + 3.55, cc, 'flrtm');
  for (const u of [ec - ew / 2 - 0.3, ec + ew / 2 + 0.3]) box(db.trim, F, u - 0.15, u + 0.15, cd - 0.45, cd - 0.15, y0, y0 + 3.2, C('#d8d8d4'), 'fklr');
  // name panel on the canopy fascia (only when shops.js won't sign it)
  if (r.tags.name && !r.pois.length) namePanel(K, F, ec, Math.min(ew + 0.8, 6), y0 + 3.6, y0 + 4.15, r.tags.name, brickB ? C('#f4f1ea') : C('#2a2a2a'));
  // floor bands on the street fronts
  for (const e of A.fronts) for (let i = 1; i < nS; i++) box(db.trim, e.F, e.uL - 0.02, e.uR + 0.02, 0, brickB ? 0.08 : 0.18, floors[i] - 0.2, floors[i] + 0.05, shade(wc, brickB ? 1.15 : 1.05), 'flrtm');
  capping(K, () => roofY + 0.7, shade(wc, 0.85));
  for (const e of A.edges) if (e.cls === 'side') { sideDecor(K, e, y0, g1, { ac: true }); if (e.L > 4) downpipe(K, e.F, e.uL + 0.2, y0, roofY + 0.6, C('#7a7c78')); }
  roofPlant(K, roofY, 4 + (nS > 2 ? 2 : 0));
  const side = A.edges.find(e => e.cls === 'side' && e.L > 7);
  if (side && nS >= 3) fireEscape(K, side, floors);
  return roofY + 0.7;
}

// ---- walk-up / council / modern flats ----
function buildFlats(K) {
  const { R, sb, db, A } = K, o = A.o, floors = K.floors, nS = floors.length - 1, y0 = floors[0], eave = floors[nS];
  const pal = R();
  const band = pal < 0.35 ? BAND.blockWin : pal < 0.55 ? BAND.brickWin : pal < 0.75 ? BAND.plasterWin : pal < 0.88 ? BAND.boardWin : BAND.aptGlass;
  const plainB = { [BAND.blockWin]: BAND.block, [BAND.brickWin]: BAND.brick, [BAND.plasterWin]: BAND.plaster, [BAND.boardWin]: BAND.board, [BAND.aptGlass]: BAND.panel }[band];
  const wc = K.own ?? (band === BAND.brickWin ? C(pickR(R, PAL.brick)) : band === BAND.aptGlass ? C(pickR(R, PAL.apt)) : band === BAND.boardWin ? C(pickR(R, PAL.timber)) : C(pickR(R, PAL.plaster)));
  const pitched = K.hm.pitched && o && o.fill > 0.75 && o.b < 14;
  const top = pitched ? eave : eave + 0.6;
  massWalls(K, {
    col: e => e.cls === 'party' ? shade(wc, 0.95) : wc,
    band: e => e.cls === 'party' ? plainB : band,
    top: () => top,
  });
  if (pitched) {
    const rc = K.roofCol ?? C(pickR(R, PAL.roof)), rise = clamp((K.hm.lidTop ?? eave + 2) - eave, 0.8, o.b * 0.8);
    if (R() < 0.6) { // hip
      const a = o.a + 0.35, b = o.b + 0.35, ra = a - b, P = (s, t, h) => [o.cx + o.U[0] * s + o.V[0] * t, h, o.cz + o.U[1] * s + o.V[1] * t];
      const p1 = P(a, b, eave), p2 = P(-a, b, eave), p3 = P(-a, -b, eave), p4 = P(a, -b, eave), r1 = P(ra, 0, eave + rise), r2 = P(-ra, 0, eave + rise), ib = buckets.iron, up = (x, z) => [x, 1, z];
      Tn(ib, p1, p2, r2, [a, 0], [-a, 0], [-ra, b], rc, up(o.V[0], o.V[1])); Tn(ib, p1, r2, r1, [a, 0], [-ra, b], [ra, b], rc, up(o.V[0], o.V[1]));
      Tn(ib, p3, p4, r1, [-a, 0], [a, 0], [ra, b], rc, up(-o.V[0], -o.V[1])); Tn(ib, p3, r1, r2, [-a, 0], [ra, b], [-ra, b], rc, up(-o.V[0], -o.V[1]));
      Tn(ib, p4, p1, r1, [-b, 0], [b, 0], [0, b], rc, up(o.U[0], o.U[1])); Tn(ib, p2, p3, r2, [b, 0], [-b, 0], [0, b], rc, up(-o.U[0], -o.U[1]));
    } else roofGable(K, o, eave, rise, rc, wc, plainB, 0.4);
  } else { roofFlat(K, A.pts, eave, K.roofCol ?? C('#b0aca4')); capping(K, () => top, shade(wc, 0.8)); roofPlant(K, eave, nS >= 3 ? 3 : 1); }
  // entry: door + canopy on the front; walkway balconies on 2-4 storey blocks
  const e0 = A.front, F = e0.F;
  fq(sb.fac, F, -0.55, 0.55, y0, y0 + 2.2, 0.05, facUV(band === BAND.aptGlass ? 'door_alu' : 'door_panel'));
  box(sb.solid, F, -1.0, 1.0, 0, 1.2, y0 + 2.4, y0 + 2.6, shade(wc, 0.7), 'flrtm');
  fq(db.dec, F, 0.75, 1.05, y0 + 1.2, y0 + 1.5, 0.05, decUV('mailbox'));
  if (nS >= 2 && nS <= 4 && e0.L > 9 && R() < 0.55) {
    const walk = A.edges.filter(e => e.cls === 'side' && e.L > 9).sort((a, b) => b.L - a.L)[0] ?? e0;
    for (let i = 1; i < nS; i++) {
      box(db.trim, walk.F, walk.uL + 0.3, walk.uR - 0.3, 0, 1.3, floors[i] - 0.18, floors[i], C('#d8d4cc'), 'flrtm');
      fq(db.dec, walk.F, walk.uL + 0.3, walk.uR - 0.3, floors[i], floors[i] + 1.0, 1.3, decUV('balRail'));
      for (let u = walk.uL + 0.5; u < walk.uR - 0.3; u += 3.5) box(db.trim, walk.F, u - 0.07, u + 0.07, 1.15, 1.29, floors[i - 1], floors[i] - 0.18, C('#d8d4cc'), 'fklr');
    }
  } else if (nS >= 2 && band === BAND.aptGlass) {
    for (let i = 1; i < nS; i++) for (let u = e0.uL + 1.5; u < e0.uR - 2; u += 5) {
      box(db.trim, F, u, u + 2.6, 0, 1.2, floors[i] - 0.18, floors[i], C('#d8d6d0'), 'flrtm');
      fq(db.dec, F, u, u + 2.6, floors[i], floors[i] + 1.0, 1.2, decUV('balGlass'));
    }
  }
  for (const e of A.edges) if (e.cls !== 'party' && e.L > 5) { downpipe(K, e.F, e.uR - 0.15, y0, eave, shade(wc, 0.8)); if (e.cls === 'side' && R() < 0.4) sideDecor(K, e, y0, Math.min(eave, y0 + 3), { ac: true }); }
  if (nS >= 4) { const side = A.edges.find(e => e.cls === 'side' && e.L > 7); if (side && R() < 0.5) fireEscape(K, side, floors); }
  return top;
}

// ================= Entry point =================
const ROW_TYPES = new Set(['timber', 'brick', 'deco', 'single', 'modern']);
export function buildCommercial(r, ctx) {
  if (r.kind !== 'shop' && r.kind !== 'big') return null;
  const R = seeded((r.id % 2147483647) ^ 0x5bd1e995);
  const A = analyse(r);
  if (!A) return null;
  A.o = obbOf(A.pts);
  const e0 = A.front;
  // floor level at the street facade (sloping sites: the front's ground, not the top of the lot)
  const gs = [heightAt(...e0.a), heightAt(...e0.b), heightAt(e0.mx + e0.nx * 0.8, e0.mz + e0.nz * 0.8)];
  A.gF = clamp(Math.max(...gs), r.gMin, ctx.gMax);
  const lidH = ctx.lid ? ctx.gMid + ctx.lid[1] * 0.98 - A.gF : null;
  const est = { n: lidH ? storeysFor(lidH, 3.9, 3.1, 1.0) : ctx.lv || (r.kind === 'shop' ? 1 : 2), pitched: ctx.lid ? ctx.lid[1] - ctx.lid[0] > 1.3 : false };
  if (!ctx.lid && ctx.ht) est.n = storeysFor(ctx.ht, 3.9, 3.1, 1.0);
  let type = pickType(r, A, R, est);
  // shops.js will hang a verandah on this front: give it shops underneath
  const estH = lidH ?? est.n * 3.2 + 1;
  const willVer = A.fronts.some(e => e.L >= 2.5 && e.ri.w >= 10 && e.ri.d < e.ri.w / 2 + 7) && (r.kind === 'shop' || estH <= 9.5);
  if (willVer && type === 'flats') type = est.n >= 3 ? 'mixed' : est.n === 2 ? (R() < 0.5 ? 'timber' : 'brick') : 'single';
  else if (willVer && type === 'industrial' && r.area < 1100) type = 'single';
  const hm = heights(r, ctx, A, type, R);
  const stats = commercialStats.types[type] ??= { n: 0, s: 0, d: 0 };
  const cnt = { s: 0, d: 0 };
  CNT = cnt;
  const K = {
    r, ctx, R, A, type, hm, base: ctx.base, uShift: R() * 4,
    sb: { wall: shellB('cmWall', r.cx, r.cz), fac: shellB('cmFac', r.cx, r.cz), roof: shellB('cmRoof', r.cx, r.cz), solid: shellB('cmSolid', r.cx, r.cz) },
    db: { trim: detailBucket('cmTrim', r.cx, r.cz), dec: detailBucket('cmDec', r.cx, r.cz), fac: detailBucket('cmDFac', r.cx, r.cz) },
    own: ctx.own,
    roofCol: ctx.roofCol,
  };
  try {
    let top = null;
    const gF = A.gF;
    if (ROW_TYPES.has(type)) {
      const H = hm.H;
      let n = clamp(type === 'single' ? 1 : storeysFor(H, 3.9, 3.1, 1.0), 1, 12);
      if (type === 'timber' || type === 'deco') n = clamp(n, 2, 2); else if (type === 'brick') n = clamp(n, 2, 4); else if (type === 'modern') n = clamp(n, 2, 12);
      const sfTop = setupShopHeights(K, gF, n, H, type);
      K.sfTop = sfTop;
      K.wallCol = K.own ?? C(pickR(R, type === 'timber' ? PAL.timber : type === 'brick' ? PAL.plaster : type === 'deco' ? PAL.deco : type === 'modern' ? PAL.concrete : [...PAL.timber, ...PAL.plaster]));
      K.trimCol = C(pickR(R, PAL.trim));
      if (K.trimCol.r + K.trimCol.g + K.trimCol.b > 2.6 && K.wallCol.r + K.wallCol.g + K.wallCol.b > 2.6) K.trimCol = C(pickR(R, ['#2f4a3a', '#8c2a22', '#26384a', '#c98a3a']));
      K.canopyCol = C(pickR(R, ['#2f3236', '#e8e4da', '#3e4a3f', '#5a2f2a', '#26384a', '#c4161c', '#1a6a5a']));
      K.parapet = type === 'deco' ? 'deco' : type === 'single' ? pickR(R, ['flat', 'flat', 'stepped', 'pediment', 'curved']) : type === 'brick' ? pickR(R, ['flat', 'pediment', 'curved', 'stepped']) : pickR(R, ['stepped', 'pediment', 'curved', 'flat', 'stepped']);
      K.winCell = pickR(R, type === 'brick' ? ['sash2', 'steel', 'arch', 'casement'] : ['sash2', 'sash1', 'sash1b', 'sash2b', 'sash1']);
      K.winCell1 = pickR(R, ['sash1', 'sash1b']);
      K.hood = R() < 0.6; K.bayWin = R() < 0.4;
      K.panelText = r.tags.name && !r.tags.shop && !r.tags.amenity && !r.pois.length ? r.tags.name : null;
      top = buildShopRow(K, type);
    } else {
      setupGenericHeights(K, gF, type);
      K.wallCol = K.own ?? C(pickR(R, type === 'super' ? ['#eef1ec', '#e6e4de'] : PAL.concrete));
      K.trimCol = C(pickR(R, PAL.trim));
      if (type === 'mixed') top = buildMixed(K);
      else if (type === 'super') top = buildSuper(K);
      else if (type === 'church' || type === 'hall') top = A.o && A.o.fill > 0.6 ? buildChurch(K, type === 'hall') : buildInst(K);
      else if (type === 'school' || type === 'kinder') top = buildSchool(K, type === 'kinder');
      else if (type === 'industrial') top = buildIndustrial(K);
      else if (type === 'inst') top = buildInst(K);
      else top = buildFlats(K);
    }
    stats.n++; stats.s += cnt.s; stats.d += cnt.d;
    if (cnt.s > (stats.maxS ?? 0)) { stats.maxS = cnt.s; stats.maxSid = r.id; }
    if (cnt.d > (stats.maxD ?? 0)) { stats.maxD = cnt.d; stats.maxDid = r.id; }
    (commercialStats.list ??= []).push([r.id, type, cnt.s, cnt.d]);
    commercialStats.shell += cnt.s; commercialStats.detail += cnt.d; commercialStats.built++;
    r.commercialType = type;
    return top;
  } catch (err) {
    commercialStats.failed++;
    if (commercialStats.failed < 4) console.warn('commercial build failed', r.id, type, err);
    return null;
  } finally { CNT = null; }
}
// shop rows: floors[], sfTop (shopfront head), roofY, pTop; verandah awareness
function setupShopHeights(K, gF, n, H, type) {
  const { r, A } = K;
  const shopish = r.kind === 'shop' || r.kind === 'big';
  // edges that shops.js will give a verandah (same test as decorateShops), and where we put shopfronts
  const verTest = e => e.L >= 2.5 && e.ri.w >= 10 && e.ri.d < e.ri.w / 2 + 7;
  const verY = Math.max(heightAt(A.front.mx + A.front.nx * 1.3, A.front.mz + A.front.nz * 1.3) + 3.0, r.gMin + 2.9);
  const hasVer = A.fronts.some(verTest);
  const sfTop = hasVer ? Math.min(verY - 0.02, gF + 3.4) : gF + 3.05;
  const g1 = Math.max(sfTop + 0.75, hasVer ? verY + 0.75 : gF + 3.8);
  const floors = [gF];
  if (n === 1) {
    const roofY = Math.max(g1 + 0.1, Math.min(gF + H - 0.9, gF + 5.2));
    floors.push(roofY);
    K.roofY = roofY; K.pTop = Math.max(roofY + 0.7, Math.min(gF + H, roofY + 1.6));
  } else {
    floors.push(g1);
    const up = clamp((gF + H - 1.0 - g1) / (n - 1), type === 'modern' ? 3.0 : 2.8, type === 'modern' ? 3.6 : 3.5);
    for (let i = 2; i <= n; i++) floors.push(g1 + up * (i - 1));
    K.roofY = floors[n]; K.pTop = clamp(gF + H, K.roofY + 0.7, K.roofY + 1.5);
  }
  K.floors = floors;
  K.verEdge = e => hasVer && verTest(e) && e.cls?.startsWith('front');
  K.sfFront = e => e.cls?.startsWith('front') && (e === A.front || verTest(e) || e.kerb < 4);
  void shopish;
  return sfTop;
}
function setupGenericHeights(K, gF, type) {
  const { A, hm, r } = K, H = hm.H;
  const sty = { mixed: [4.2, 3.1, 1.1], super: [H, 4, 0.9], church: [H, 4, 0], hall: [H, 4, 0], school: [3.4, 3.3, 0.2], kinder: [3.2, 3.2, 0.2], industrial: [H, 4, 0], inst: [4.0, 3.6, 0.7], flats: [2.9, 2.8, 0.6] }[type] ?? [3.2, 3.0, 0.6];
  const [g, up, para] = sty, floors = [gF];
  if (['super', 'church', 'hall', 'industrial'].includes(type)) {
    const roofH = clamp(H - (hm.pitched ? Math.min(2.5, H * 0.25) : para), 3.0, 14);
    floors.push(gF + roofH);
  } else {
    let n = clamp(storeysFor(H, g, up, para), 1, 14);
    if (type === 'mixed') n = Math.max(3, n);
    if (type === 'kinder') n = 1;
    if (type === 'school') n = Math.min(n, 3);
    if (hm.pitched && type === 'flats') n = Math.max(1, Math.round((H - 1.8) / up));
    floors.push(gF + g);
    for (let i = 2; i <= n; i++) floors.push(gF + g + up * (i - 1));
  }
  K.floors = floors; K.roofY = floors[floors.length - 1]; K.pTop = K.roofY + 0.7;
  // mixed-use: ground-floor shops
  const verTest = e => e.L >= 2.5 && e.ri.w >= 10 && e.ri.d < e.ri.w / 2 + 7;
  const verY = Math.max(heightAt(A.front.mx + A.front.nx * 1.3, A.front.mz + A.front.nz * 1.3) + 3.0, r.gMin + 2.9);
  const hasVer = (r.kind === 'shop' || K.roofY - r.gMax <= 9.5) && A.fronts.some(verTest);
  K.sfTop = hasVer ? Math.min(verY - 0.02, gF + 3.4) : gF + 3.05;
  K.verEdge = e => hasVer && verTest(e) && e.cls?.startsWith('front');
  K.sfFront = e => type === 'mixed' && e.cls?.startsWith('front') && (e === A.front || verTest(e));
  if (type === 'mixed' && floors[1] < K.sfTop + 0.8) for (let i = 1; i < floors.length; i++) floors[i] += K.sfTop + 0.8 - floors[1];
  K.roofY = floors[floors.length - 1];
}
