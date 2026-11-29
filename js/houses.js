import * as THREE from 'three';
import { isTouch } from './config.js';
import { detailBucket, registerDetailMaterial, shellBucket } from './detail.js';
import { nearby, pointInPoly } from './geom.js';
import { HMAT, TILE, hUV } from './housetex.js';
import { roadInfo } from './roads.js';
import { heightAt } from './terrain.js';
import { tri } from './textures.js';

// ================= Houses (detailed residential types) =================
// buildHouse(r, ctx) builds a residential building in full and returns its eave/wall-top height
// (absolute y), or null to fall back to the simple generic house in buildings.js.
//
// Every house is read off its real footprint: oriented box, the face that looks at its street,
// a split into 1–3 rectangles (main body, projecting front bay / wing, lean-to), LiDAR ridge and
// median heights, the aerial roof colour and its neighbours (party walls, side clearances). From that
// a Newtown type is chosen (workers' cottage, bay villa, square villa, two-storey villa, transitional
// villa, California bungalow, state house, terrace, 1960s–80s flats, modern townhouse, shed/garage)
// and built with real parts: verandahs, bays, sash windows, fretwork, steps, chimneys, fences.
// Shell (walls, roofs, glass) goes in coarse always-visible buckets; small parts in detail chunks.

// ---------- small utils ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const seedOf = (id, salt = 0) => (Math.imul((id % 2147483647) | 0, 2654435761) ^ Math.imul(salt + 7, 40503)) >>> 0;
const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const HEXC = new Map();
function col(h) {
  let c = HEXC.get(h);
  if (!c) { const n = parseInt(h.slice(1), 16); c = { r: lin((n >> 16 & 255) / 255), g: lin((n >> 8 & 255) / 255), b: lin((n & 255) / 255) }; HEXC.set(h, c); }
  return c;
}
const mul = (c, k) => ({ r: Math.min(1, c.r * k), g: Math.min(1, c.g * k), b: Math.min(1, c.b * k) });
const mixc = (a, b, t) => ({ r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) });
const WHITE = { r: 1, g: 1, b: 1 };
const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
function pickW(R, list) { let s = 0; for (const it of list) s += it[1]; let x = R() * s; for (const it of list) { if ((x -= it[1]) < 0) return it[0]; } return list[list.length - 1][0]; }
const pick = (R, arr) => arr[R() * arr.length | 0];
const rr = (R, [a, b]) => lerp(a, b, R());
const LITE = isTouch;                                   // phones: skip the smallest garnish

// ---------- palettes (era-appropriate paint) ----------
const PAL = {
  villa: [['#f2f0e9', 8], ['#ece3cc', 4], ['#e4dac0', 2], ['#c5ccb4', 2], ['#9bb09a', 2], ['#62806b', 1.5], ['#a9bfcf', 2], ['#6f889e', 1.2], ['#cbc5b8', 2],
    ['#9fa5a8', 1.5], ['#dcc28e', 1.2], ['#b86a55', 1], ['#d8b8b3', 1], ['#40484c', 2.5], ['#2c3134', 1.2], ['#e7da9f', 1], ['#c3d6d0', 1]],
  bung: [['#e4d8bd', 3], ['#cdb894', 2], ['#b59e7a', 2], ['#8f7a5a', 1], ['#d9cfb8', 2], ['#7f8c6a', 1], ['#6d523d', 1], ['#efe8d6', 2], ['#a3a89a', 1], ['#c9b28a', 1]],
  state: [['#efe9d8', 3], ['#ddd5bf', 2], ['#c8d3c8', 1.5], ['#e0cda4', 1.5], ['#b9c7cf', 1], ['#f4f1ea', 2], ['#c9b9a0', 1]],
  modern: [['#34393c', 3], ['#26292b', 2], ['#eeeeea', 2.5], ['#8c9296', 1.5], ['#5a6266', 1], ['#a0714a', 1.2], ['#c8c3b8', 1]],
  modern2: [['#eeeeea', 3], ['#d8d6d0', 2], ['#b9bcbc', 1.5], ['#e6dccb', 1], ['#7d8589', 1]],
  flats: [['#ddd6c6', 2], ['#c9c0ac', 2], ['#b7b9b4', 1.5], ['#e8e2d4', 2], ['#a4a9a8', 1], ['#cdbfa4', 1]],
  shed: [['#c9c6bc', 2], ['#9da59a', 1], ['#7f8a7a', 1], ['#b54a3a', 0.7], ['#e9e6dc', 1.5], ['#5c6a5e', 1], ['#8a7a62', 1]],
};
const TRIM = [['#f6f4ee', 10], ['#ece4cc', 3], ['#ffffff', 2]];
const DOORS = ['#9e231b', '#2e5a3a', '#24364f', '#1e1e1e', '#7a4b28', '#c9952a', '#2f6f73', '#f2f0ea', '#6b2a3a', '#3d5f8a'];
const ROOF_IRON = ['#8a8f93', '#9a3a2e', '#3f5a45', '#5d6366', '#2f4a5e', '#b8bcbc', '#4a4f52', '#7a2a24'];
const ROOF_TILE = ['#9e4a35', '#7c3a2c', '#5a4a44', '#3e3a38', '#8a5a3a'];
const CONCRETE = col('#a9a69e'), DECK = col('#857a6c'), DARK = col('#2a2c2d'), BRICKC = col('#8e4632'), POT = col('#a8553a'), GREEN = col('#4c6b34');

// ---------- materials / buckets ----------
const SHELL = ['wb', 'wb2', 'rc', 'brick', 'block', 'vboard', 'panel', 'iron', 'tile', 'memb', 'atlas', 'plain'];
for (const k of SHELL) registerDetailMaterial('hs_' + k, HMAT[k], { always: true });
registerDetailMaterial('hd_atlas', HMAT.atlas); registerDetailMaterial('hd_plain', HMAT.plain);

export const houseStats = { nulls: 0, n: 0, types: {}, shell: {}, detail: {}, modes: {}, fail: 0 };

// ---------- geometry primitives ----------
function quad4(b, A, B, C, D, a, bb, c, d, cl) { tri(b, A, B, C, a, bb, c, cl); tri(b, A, C, D, a, c, d, cl); }
function q(b, A, B, C, D, cl, uv) {
  const [u0, v0, u1, v1] = uv || Z4;
  tri(b, A, B, C, [u0, v0], [u1, v0], [u1, v1], cl); tri(b, A, C, D, [u0, v0], [u1, v1], [u0, v1], cl);
}
const Z4 = [0, 0, 1, 1];
// Face: a vertical plane in the house frame. Origin (u, t), along (du, dt), outward normal (dt, -du).
const face = (u, t, du, dt, L, side) => ({ u, t, du, dt, nu: dt, nt: -du, L, side });
const FR = 1, BK = 2, LF = 4, RT = 8, TP = 16, BT = 32;

// The per-house context: frame (street-facing), buckets, rng.
function mkH(r, ctx, S, R) {
  const { fx, fz, Nx, Nz } = S, Rx = Nz, Rz = -Nx, cx = r.cx, cz = r.cz;
  const H = { r, ctx, S, R, Rx, Rz, Nx, Nz };
  H.P = (u, t, y) => [fx + Rx * u - Nx * t, y, fz + Rz * u - Nz * t];
  H.dir = (du, dt) => [Rx * du - Nx * dt, Rz * du - Nz * dt];
  H.FP = (f, s, o, y) => H.P(f.u + f.du * s + f.nu * o, f.t + f.dt * s + f.nt * o, y);
  H.gAt = (u, t) => { const p = H.P(u, t, 0); return heightAt(p[0], p[2]); };
  H.s = {}; H.d = {};
  for (const k of SHELL) H.s[k] = shellBucket('hs_' + k, cx, cz);
  H.d.atlas = detailBucket('hd_atlas', cx, cz); H.d.plain = detailBucket('hd_plain', cx, cz);
  return H;
}
function boxF(H, b, f, s0, s1, o0, o1, y0, y1, cl, mask = FR | LF | RT | TP) {
  const p = (s, o, y) => H.FP(f, s, o, y);
  if (mask & FR) q(b, p(s0, o1, y0), p(s1, o1, y0), p(s1, o1, y1), p(s0, o1, y1), cl);
  if (mask & BK) q(b, p(s1, o0, y0), p(s0, o0, y0), p(s0, o0, y1), p(s1, o0, y1), cl);
  if (mask & LF) q(b, p(s0, o0, y0), p(s0, o1, y0), p(s0, o1, y1), p(s0, o0, y1), cl);
  if (mask & RT) q(b, p(s1, o1, y0), p(s1, o0, y0), p(s1, o0, y1), p(s1, o1, y1), cl);
  if (mask & TP) q(b, p(s0, o1, y1), p(s1, o1, y1), p(s1, o0, y1), p(s0, o0, y1), cl);
  if (mask & BT) q(b, p(s0, o0, y0), p(s1, o0, y0), p(s1, o1, y0), p(s0, o1, y0), cl);
}
const FF = face(0, 0, 1, 0, 1, 'F');                  // frame-aligned pseudo face: s = u, o = -t
const boxU = (H, b, u0, u1, t0, t1, y0, y1, cl, mask) => boxF(H, b, FF, u0, u1, -t1, -t0, y0, y1, cl, mask);
// Textured wall quad on a face; tops can differ at each end (lean-tos, mono-pitch).
function wallQ(H, b, f, s0, s1, y0, yt0, yt1, cl, tile, yRef, o = 0) {
  const [tu, tv] = tile, so = (f.u * 0.37 + f.t * 0.61);
  quad4(b, H.FP(f, s0, o, y0), H.FP(f, s1, o, y0), H.FP(f, s1, o, yt1), H.FP(f, s0, o, yt0),
    [(s0 + so) / tu, (y0 - yRef) / tv], [(s1 + so) / tu, (y0 - yRef) / tv], [(s1 + so) / tu, (yt1 - yRef) / tv], [(s0 + so) / tu, (yt0 - yRef) / tv], cl);
}
function atQ(H, b, f, s0, s1, y0, y1, o, reg, cl = WHITE, flip = false) {
  const uv = hUV(reg), u = flip ? [uv[2], uv[1], uv[0], uv[3]] : uv;
  q(b, H.FP(f, s0, o, y0), H.FP(f, s1, o, y0), H.FP(f, s1, o, y1), H.FP(f, s0, o, y1), cl, u);
}
// Atlas strip repeated along a run (lace, balustrade, fences), about `tile` m per repeat; follows ground if gfn.
function strip(H, b, f, s0, s1, y0, y1, o, reg, tile, cl = WHITE) {
  const n = Math.max(1, Math.round((s1 - s0) / tile));
  for (let i = 0; i < n; i++) atQ(H, b, f, s0 + (s1 - s0) * i / n, s0 + (s1 - s0) * (i + 1) / n, y0, y1, o, reg, cl);
}
// Square-section beam between world points (barge boards, rafters, braces).
function beam(b, p, qq, w, cl, faces = 4) {
  const d = [qq[0] - p[0], qq[1] - p[1], qq[2] - p[2]], L = Math.hypot(d[0], d[1], d[2]) || 1, t = [d[0] / L, d[1] / L, d[2] / L];
  let s = Math.abs(t[1]) < 0.9 ? [t[2], 0, -t[0]] : [1, 0, 0]; const sl = Math.hypot(s[0], s[1], s[2]); s = [s[0] / sl, s[1] / sl, s[2] / sl];
  const k = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]], h = w / 2;
  const off = (c, i, j) => [c[0] + (s[0] * i + k[0] * j) * h, c[1] + (s[1] * i + k[1] * j) * h, c[2] + (s[2] * i + k[2] * j) * h];
  const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < faces; i++) { const [a1, b1] = ring[i], [a2, b2] = ring[(i + 1) % 4]; q(b, off(p, a1, b1), off(p, a2, b2), off(qq, a2, b2), off(qq, a1, b1), cl); }
}
// Gutter + fascia along an eave edge A->B (world), n = outward horizontal (x, z).
function gutter(b, A, B, n, cl, h = 0.17, w = 0.11) {
  const o = (P, k, dy) => [P[0] + n[0] * k, P[1] + dy, P[2] + n[1] * k];
  q(b, o(A, w, -h), o(B, w, -h), o(B, w, 0.03), o(A, w, 0.03), cl);
  q(b, o(A, 0, -h), o(B, 0, -h), o(B, w, -h), o(A, w, -h), cl);
}
function downpipe(H, P, yTop, cl) {
  const g = heightAt(P[0], P[2]), h = 0.045, b = H.d.plain;
  const c = (dx, dz, y) => [P[0] + dx, y, P[2] + dz], a = [H.Rx * h, H.Rz * h], n = [H.Nx * h, H.Nz * h];
  const C1 = (y) => c(-a[0] - n[0], -a[1] - n[1], y), C2 = (y) => c(a[0] - n[0], a[1] - n[1], y), C3 = (y) => c(a[0] + n[0], a[1] + n[1], y), C4 = (y) => c(-a[0] + n[0], -a[1] + n[1], y);
  const y0 = g - 0.1, y1 = yTop;
  q(b, C1(y0), C2(y0), C2(y1), C1(y1), cl); q(b, C2(y0), C3(y0), C3(y1), C2(y1), cl); q(b, C3(y0), C4(y0), C4(y1), C3(y1), cl); q(b, C4(y0), C1(y0), C1(y1), C4(y1), cl);
}
const rectFaces = W => [face(W.u0, W.t0, 1, 0, W.u1 - W.u0, 'F'), face(W.u1, W.t0, 0, 1, W.t1 - W.t0, 'R'), face(W.u1, W.t1, -1, 0, W.u1 - W.u0, 'B'), face(W.u0, W.t1, 0, -1, W.t1 - W.t0, 'L')];

// ---------- roofs (all in the house frame; R = wall rectangle, top = wall-plate height) ----------
function roofFrame(Rc, axis) {
  const cu = (Rc.u0 + Rc.u1) / 2, ct = (Rc.t0 + Rc.t1) / 2, W = Rc.u1 - Rc.u0, D = Rc.t1 - Rc.t0;
  axis = axis || (W >= D ? 'u' : 't');
  return { cu, ct, axis, aw: (axis === 'u' ? W : D) / 2, bw: (axis === 'u' ? D : W) / 2,
    ut: axis === 'u' ? (p, qq) => [cu + p, ct + qq] : (p, qq) => [cu + qq, ct + p],
    pd: axis === 'u' ? [1, 0] : [0, 1], qd: axis === 'u' ? [0, 1] : [1, 0] };
}
function roofHip(H, b, Rc, top, tanP, over, cl, tk, axis) {
  const f = roofFrame(Rc, axis), a = f.aw + over, bh = f.bw + over, yE = top - over * tanP, yR = top + f.bw * tanP, ra = Math.max(0, a - bh);
  const P = (p, qq, y) => { const [u, t] = f.ut(p, qq); return H.P(u, t, y); };
  const [tu, tv] = TILE[tk], sl = Math.hypot(bh, yR - yE), se = Math.hypot(a - ra, yR - yE);
  const L = (p, qq) => [p / tu, (bh - Math.abs(qq)) / bh * sl / tv], E = (p, qq) => [qq / tu, (a - Math.abs(p)) / Math.max(0.01, a - ra) * se / tv];
  const p1 = P(a, bh, yE), p2 = P(-a, bh, yE), p3 = P(-a, -bh, yE), p4 = P(a, -bh, yE), r1 = P(ra, 0, yR), r2 = P(-ra, 0, yR);
  quad4(b, p1, p2, r2, r1, L(a, bh), L(-a, bh), L(-ra, 0), L(ra, 0), cl);
  quad4(b, p3, p4, r1, r2, L(-a, -bh), L(a, -bh), L(ra, 0), L(-ra, 0), cl);
  tri(b, p4, p1, r1, E(a, -bh), E(a, bh), E(ra, 0), cl); tri(b, p2, p3, r2, E(-a, bh), E(-a, -bh), E(-ra, 0), cl);
  const qn = H.dir(f.qd[0], f.qd[1]), pn = H.dir(f.pd[0], f.pd[1]);
  return { f, yE, yR, a, bh, ridge: [r1, r2], ridgeUT: [f.ut(ra, 0), f.ut(-ra, 0)],
    eaves: [[p2, p1, qn], [p4, p3, [-qn[0], -qn[1]]], [p1, p4, pn], [p3, p2, [-pn[0], -pn[1]]]] };
}
// Gable roof, ridge along `axis`. ends[i] false = no gable triangle at that end (p = +aw, -aw).
function roofGable(H, b, Rc, top, tanP, over, overG, cl, tk, axis, wall, ends = [true, true], extend = [0, 0]) {
  const f = roofFrame(Rc, axis), aP = f.aw + overG + extend[0], aN = f.aw + overG + extend[1], bh = f.bw + over, yE = top - over * tanP, yR = top + f.bw * tanP;
  const P = (p, qq, y) => { const [u, t] = f.ut(p, qq); return H.P(u, t, y); };
  const [tu, tv] = TILE[tk], sl = Math.hypot(bh, yR - yE);
  const L = (p, qq) => [p / tu, (bh - Math.abs(qq)) / bh * sl / tv];
  quad4(b, P(aP, bh, yE), P(-aN, bh, yE), P(-aN, 0, yR), P(aP, 0, yR), L(aP, bh), L(-aN, bh), L(-aN, 0), L(aP, 0), cl);
  quad4(b, P(-aN, -bh, yE), P(aP, -bh, yE), P(aP, 0, yR), P(-aN, 0, yR), L(-aN, -bh), L(aP, -bh), L(aP, 0), L(-aN, 0), cl);
  const gables = [];
  [[f.aw, 1, aP], [-f.aw, -1, aN]].forEach(([pw, sg, ae], i) => {
    const g = { pw, sg, apex: P(pw, 0, yR - 0.04), b0: P(pw, -f.bw, top), b1: P(pw, f.bw, top),
      rake: [[P(sg * ae, -bh, yE), P(sg * ae, 0, yR)], [P(sg * ae, bh, yE), P(sg * ae, 0, yR)]], apexOut: P(sg * ae, 0, yR), on: ends[i], n: H.dir(f.pd[0] * sg, f.pd[1] * sg), f };
    if (ends[i] && wall) {
      const [wu, wv] = TILE[wall.mat];
      tri(H.s[wall.mat], g.b0, g.b1, g.apex, [-f.bw / wu, (top - wall.yRef) / wv], [f.bw / wu, (top - wall.yRef) / wv], [0, (yR - wall.yRef) / wv], wall.col);
    }
    gables.push(g);
  });
  const qn = H.dir(f.qd[0], f.qd[1]);
  return { f, yE, yR, bh, gables, eaves: [[P(-aN, bh, yE), P(aP, bh, yE), qn], [P(-aN, -bh, yE), P(aP, -bh, yE), [-qn[0], -qn[1]]]] };
}
// Lean-to / verandah roof off a face: from (o0, y0) at the wall down to (o1, y0 - (o1-o0)*tan).
function leanRoof(H, b, f, s0, s1, o0, o1, y0, tanP, cl, tk) {
  const [tu, tv] = TILE[tk], y1 = y0 - (o1 - o0) * tanP, sl = Math.hypot(o1 - o0, y0 - y1) / tv;
  quad4(b, H.FP(f, s0, o0, y0), H.FP(f, s1, o0, y0), H.FP(f, s1, o1, y1), H.FP(f, s0, o1, y1), [s0 / tu, sl], [s1 / tu, sl], [s1 / tu, 0], [s0 / tu, 0], cl);
  return y1;
}
function flatPoly(b, pts, y, cl, sc = 2) {
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []); } catch { return; }
  for (const [i, j, k] of tris) {
    const A = pts[i], B = pts[j], Cc = pts[k];
    tri(b, [A[0], y, A[1]], [B[0], y, B[1]], [Cc[0], y, Cc[1]], [A[0] / sc, A[1] / sc], [B[0] / sc, B[1] / sc], [Cc[0] / sc, Cc[1] / sc], cl);
  }
}
function chimney(H, u, t, yBot, yTop, cw, cd, plaster) {
  const W = { u0: u - cw / 2, u1: u + cw / 2, t0: t - cd / 2, t1: t + cd / 2 };
  const mat = plaster ? 'rc' : 'brick', cl = plaster ? plaster : WHITE;
  for (const f of rectFaces(W)) wallQ(H, H.s[mat], f, 0, f.L, yBot, yTop, yTop, cl, TILE[mat], yBot);
  boxU(H, H.s.plain, W.u0, W.u1, W.t0, W.t1, yTop - 0.01, yTop, DARK, TP);
  const d = H.d.plain;
  boxU(H, d, W.u0 - 0.06, W.u1 + 0.06, W.t0 - 0.06, W.t1 + 0.06, yTop - 0.22, yTop - 0.06, plaster ? mul(plaster, 0.95) : BRICKC, FR | BK | LF | RT | TP | BT);
  if (LITE) return;
  const n = cd > 0.7 ? 2 : 1;
  for (let i = 0; i < n; i++) { const tt = n === 1 ? t : t + (i ? 0.18 : -0.18); boxU(H, d, u - 0.08, u + 0.08, tt - 0.08, tt + 0.08, yTop, yTop + 0.34, POT, FR | BK | LF | RT); }
}

// ---------- windows, doors, bays ----------
const WREG = { sash: ['sash0', 'sash1', 'sash2', 'sash3'], twin: ['twin0', 'twin1'] };
function regOf(R, kind) { return WREG[kind] ? pick(R, WREG[kind]) : kind; }
const ALU = new Set(['alum', 'alum2', 'glaz', 'glaz2', 'slider', 'louvre']);
// lvl 0: glass only, 1: + sill, 2: + sill + head, 3: + facings (villa front)
function win(H, f, sc, yb, w, h, kind, trim, lvl = 1) {
  const reg = regOf(H.R, kind), tint = ALU.has(reg) ? WHITE : trim;
  atQ(H, H.s.atlas, f, sc - w / 2, sc + w / 2, yb, yb + h, 0.035, reg, tint);
  const d = H.d.plain;
  if (lvl >= 1) boxF(H, d, f, sc - w / 2 - 0.07, sc + w / 2 + 0.07, 0, 0.11, yb - 0.07, yb, ALU.has(reg) ? mul(CONCRETE, 1.1) : trim, FR | TP);
  if (lvl >= 2) boxF(H, d, f, sc - w / 2 - 0.09, sc + w / 2 + 0.09, 0, 0.07, yb + h, yb + h + 0.13, trim, FR | TP);
  if (lvl >= 3) for (const s of [sc - w / 2 - 0.08, sc + w / 2]) boxF(H, d, f, s, s + 0.08, 0, 0.045, yb, yb + h, trim, FR);
}
function door(H, f, sc, yb, w, h, reg, dc, trim, lvl = 1) {
  atQ(H, H.s.atlas, f, sc - w / 2, sc + w / 2, yb, yb + h, 0.03, reg, dc);
  if (!lvl) return;
  const d = H.d.plain;
  for (const s of [sc - w / 2 - 0.1, sc + w / 2]) boxF(H, d, f, s, s + 0.1, 0, 0.05, yb, yb + h, trim, FR);
  boxF(H, d, f, sc - w / 2 - 0.13, sc + w / 2 + 0.13, 0, 0.08, yb + h, yb + h + 0.14, trim, FR | TP);
}
// Bay window on a face: canted (villa) or square (transitional / bungalow box bay).
function bay(H, f, sc, w, proj, canted, yLow, sill, head, wall, trim, roofC, kind, side) {
  const a = sc - w / 2, dd = sc + w / 2, cp = canted ? proj : 0;
  const pts = [[a, 0], [a + cp, proj], [dd - cp, proj], [dd, 0]];
  const ut = ([s, o]) => [f.u + f.du * s + f.nu * o, f.t + f.dt * s + f.nt * o];
  const yTopP = head + 0.28, rise = proj * 0.7 + 0.12;
  for (let i = 0; i < 3; i++) {
    const [ua, ta] = ut(pts[i]), [ub, tb] = ut(pts[i + 1]), L = Math.hypot(ub - ua, tb - ta);
    if (L < 0.05) continue;
    const sf = face(ua, ta, (ub - ua) / L, (tb - ta) / L, L);
    wallQ(H, H.s[wall.mat], sf, 0, L, yLow, sill, sill, wall.col, TILE[wall.mat], wall.yRef);
    wallQ(H, H.s[wall.mat], sf, 0, L, head, yTopP, yTopP, wall.col, TILE[wall.mat], wall.yRef);
    const ww = L - (i === 1 ? 0.16 : 0.12);
    win(H, sf, L / 2, sill, ww, head - sill, i === 1 ? kind : side, trim, i === 1 ? 2 : 1);
  }
  // little hipped roof back to the wall
  const O = pts.map(p => { const [u, t] = ut([p[0] + (p[0] < sc ? -0.06 : 0.06), p[1] > 0 ? p[1] + 0.08 : 0]); return H.P(u, t, yTopP); });
  const K1 = (() => { const [u, t] = ut([a + cp, 0]); return H.P(u, t, yTopP + rise); })(), K2 = (() => { const [u, t] = ut([dd - cp, 0]); return H.P(u, t, yTopP + rise); })();
  const b = H.s.iron;
  tri(b, O[0], O[1], K1, [0, 0], [0.6, 0], [0, 0.6], roofC); q(b, O[1], O[2], K2, K1, roofC, [0, 0, w, 0.8]); tri(b, O[2], O[3], K2, [0, 0], [0.6, 0], [0, 0.6], roofC);
  boxF(H, H.d.plain, f, a - 0.06, dd + 0.06, proj - 0.02, proj + 0.1, yTopP - 0.16, yTopP, trim, FR | BT);
}

// ---------- verandah / porch ----------
// f = wall face behind; s0..s1 along it; depth outward. st: { trim, roofC, tan, bull, posts, lace, brackets, bal, wallL, wallR,
// noRoof, slab, stepS, stepCol, skirt, deckCol, tk }
function verandah(H, f, s0, s1, depth, floorY, y0, st) {
  const SB = H.s, DB = H.d, trim = st.trim, dP = depth - 0.14;
  let yB;
  if (st.noRoof) yB = y0;
  else if (st.bull) {                                   // bullnose: straight from the wall, then a curve down to the beam
    const oS = depth * 0.3, drop = 0.75, segs = [[-0.05, y0]];
    for (let i = 0; i <= 3; i++) { const th = i / 3 * Math.PI / 2; segs.push([oS + (depth + 0.06 - oS) * Math.sin(th), y0 - 0.06 - drop * (1 - Math.cos(th))]); }
    let acc = 0; const e0 = st.wallL ? 0 : 0.12, e1 = st.wallR ? 0 : 0.12;
    for (let i = 0; i < segs.length - 1; i++) {
      const [oa, ya] = segs[i], [ob, yb] = segs[i + 1], L = Math.hypot(ob - oa, yb - ya);
      quad4(SB.iron, H.FP(f, s0 - e0, oa, ya), H.FP(f, s1 + e1, oa, ya), H.FP(f, s1 + e1, ob, yb), H.FP(f, s0 - e0, ob, yb),
        [s0, -acc], [s1, -acc], [s1, -acc - L], [s0, -acc - L], st.roofC);
      acc += L;
    }
    yB = y0 - 0.06 - drop;
  } else {
    const e0 = st.wallL ? 0 : 0.12, e1 = st.wallR ? 0 : 0.12;
    const yF = leanRoof(H, SB[st.tk || 'iron'], f, s0 - e0, s1 + e1, -0.05, depth + 0.12, y0, st.tan, st.roofC, st.tk || 'iron');
    yB = yF + 0.12 * st.tan + 0.02;
    gutter(DB.plain, H.FP(f, s0 - e0, depth + 0.12, yF + 0.02), H.FP(f, s1 + e1, depth + 0.12, yF + 0.02), H.dir(f.nu, f.nt), st.gutC || trim, 0.14, 0.1);
  }
  const beamY = yB - 0.2;
  boxF(H, DB.plain, f, s0, s1, dP - 0.07, dP + 0.07, beamY, yB, trim, FR | BT | BK);
  // posts
  const span = s1 - s0, n = Math.max(1, Math.round(span / 2.6)), ps = [];
  for (let i = 0; i <= n; i++) {
    if ((i === 0 && st.wallL) || (i === n && st.wallR)) continue;
    ps.push(s0 + 0.08 + (span - 0.16) * i / n);
  }
  const gBase = s => { const p = H.FP(f, s, dP, 0); return heightAt(p[0], p[2]); };
  for (const s of ps) {
    const kind = st.posts;
    if (kind === 'taper') {
      const pierTop = floorY + 0.85;
      boxF(H, DB.plain, f, s - 0.24, s + 0.24, dP - 0.24, dP + 0.24, Math.min(floorY, gBase(s)) - 0.2, pierTop, BRICKC, FR | BK | LF | RT | TP);
      const w0 = 0.17, w1 = 0.1, P = (ss, o, y) => H.FP(f, s + ss, dP + o, y);
      const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let i = 0; i < 4; i++) { const [a1, b1] = ring[i], [a2, b2] = ring[(i + 1) % 4];
        q(DB.plain, P(a1 * w0, b1 * w0, pierTop), P(a2 * w0, b2 * w0, pierTop), P(a2 * w1, b2 * w1, beamY), P(a1 * w1, b1 * w1, beamY), trim); }
    } else {
      const w = kind === 'steel' ? 0.035 : 0.055;
      boxF(H, DB.plain, f, s - w, s + w, dP - w, dP + w, st.slab ? floorY : floorY, beamY, kind === 'steel' ? (st.steelC || DARK) : trim, FR | BK | LF | RT);
      if (kind === 'turned' && !LITE) boxF(H, DB.plain, f, s - 0.08, s + 0.08, dP - 0.08, dP + 0.08, floorY, floorY + 0.45, trim, FR | BK | LF | RT | TP);
    }
  }
  // frieze + brackets
  const stops = [s0, ...ps, s1].sort((a, b) => a - b);
  if (st.lace) for (let i = 0; i < stops.length - 1; i++) { const a = stops[i] + (i ? 0.06 : 0), b = stops[i + 1] - (i < stops.length - 2 ? 0.06 : 0); if (b - a > 0.3) strip(H, DB.atlas, f, a, b, beamY - 0.3, beamY, dP, 'lace', 1.0, trim); }
  if (st.brackets) for (const s of ps) for (const sg of [-1, 1]) {
    if (s + sg * 0.4 < s0 - 0.05 || s + sg * 0.4 > s1 + 0.05) continue;
    const [a, b] = sg < 0 ? [s - 0.4, s - 0.05] : [s + 0.05, s + 0.4], y1 = st.lace ? beamY - 0.3 : beamY;
    atQ(H, DB.atlas, f, a, b, y1 - 0.35, y1, dP, 'bracket', trim, sg < 0);
  }
  // deck, skirt, balustrade, steps
  if (!st.noDeck) {
    const mask = FR | TP | (st.wallL ? 0 : LF) | (st.wallR ? 0 : RT) | (st.slab ? BT : 0);
    boxF(H, DB.plain, f, s0, s1, 0, depth, floorY - (st.slab ? 0.25 : 0.18), floorY, st.deckCol || DECK, mask);
    const gl = Math.min(gBase(s0), gBase(s1));
    if (st.skirt && floorY - 0.18 > gl + 0.12) atQ(H, DB.atlas, f, s0, s1, gl - 0.25, floorY - 0.18, depth + 0.005, st.skirt, trim);
  }
  if (st.bal) {
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i] + 0.06, b = stops[i + 1] - 0.06;
      if (st.stepS != null && st.stepS > a - 0.3 && st.stepS < b + 0.3) continue;
      if (b - a > 0.3) strip(H, DB.atlas, f, a, b, floorY, floorY + 0.95, dP, st.balReg || 'balus', 1.1, trim);
    }
    const sideF = (s, sg) => face(f.u + f.du * s, f.t + f.dt * s, f.nu * sg, f.nt * sg, depth);
    if (!st.wallL) { const sf = sideF(s0, 1); strip(H, DB.atlas, sf, 0.05, dP, floorY, floorY + 0.95, 0, st.balReg || 'balus', 1.1, trim); }
    if (!st.wallR) { const sf = sideF(s1, 1); strip(H, DB.atlas, sf, 0.05, dP, floorY, floorY + 0.95, 0, st.balReg || 'balus', 1.1, trim); }
  }
  let foot = null;
  if (st.stepS != null) foot = steps(H, f, st.stepS, 1.2, floorY, depth, st.stepCol || CONCRETE);
  return { yB, foot };
}
// Steps down from yTop starting at o0 on face f; returns the world point at their foot.
function steps(H, f, sc, w, yTop, o0, cl) {
  const P0 = H.FP(f, sc, o0 + 0.4, 0), g = heightAt(P0[0], P0[2]), rise = yTop - g;
  if (rise < 0.14) return H.FP(f, sc, o0 + 0.1, g);
  const n = Math.min(LITE ? 7 : 11, Math.ceil(rise / 0.19)), h = rise / n, tr = 0.28;
  for (let i = 1; i < n; i++) {
    const gi = (() => { const p = H.FP(f, sc, o0 + i * tr, 0); return heightAt(p[0], p[2]); })();
    boxF(H, H.d.plain, f, sc - w / 2, sc + w / 2, o0 + (i - 1) * tr, o0 + i * tr, Math.min(gi, yTop - i * h) - 0.2, yTop - i * h, cl);
  }
  return H.FP(f, sc, o0 + (n - 1) * tr + 0.2, 0);
}

// ---------- site: fence, gate, path, letterbox, shrubs ----------
function insideOther(H, x, z) {
  for (const it of H.nb) { const b = it.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; if (pointInPoly(x, z, it.pts)) return it.rec; }
  return null;
}
function site(H, st, doorUT, footW) {
  const { S, R } = H;
  if (!st.fence && !st.shrubs) return;
  const p0 = H.P(0, 0, 0), ri = roadInfo(p0[0], p0[2]);
  if (!ri.name || !(ri.d < 40)) return;
  const e = 0.8, dx = roadInfo(p0[0] + e, p0[2]).d - roadInfo(p0[0] - e, p0[2]).d, dz = roadInfo(p0[0], p0[2] + e).d - roadInfo(p0[0], p0[2] - e).d;
  const gl = Math.hypot(dx, dz); if (gl < 1e-3) return;
  const gx = dx / gl, gz = dz / gl;
  const away = -(gx * H.Nx + gz * H.Nz);                  // 1 when the house faces the road squarely
  if (away < 0.55) return;
  const bnd = ri.w / 2 + 2.9, yard = ri.d - bnd;
  if (yard < 0.6 || yard > 13) return;
  const Q = [p0[0] - gx * yard, p0[2] - gz * yard];
  if (insideOther(H, (p0[0] + Q[0]) / 2, (p0[2] + Q[1]) / 2) || insideOther(H, Q[0], Q[1])) return;
  let ex = -gz, ez = gx; if (ex * H.Rx + ez * H.Rz < 0) { ex = -ex; ez = -ez; }
  const hw = S.W / 2, cL = S.clearL, cR = S.clearR;
  const extL = S.touch.L ? hw : cL > 3.2 ? hw + 0.25 : hw + Math.min(2.2, cL / 2 - 0.05);
  const extR = S.touch.R ? hw : cR > 3.2 ? hw + 0.25 : hw + Math.min(2.2, cR / 2 - 0.05);
  const dW = H.P(doorUT[0], doorUT[1], 0);
  let sg = clamp((dW[0] - Q[0]) * ex + (dW[2] - Q[1]) * ez, -extL + 0.7, extR - 0.7);
  const gw = 1.0, Wp = (s, k = 0) => [Q[0] + ex * s - gx * k, Q[1] + ez * s - gz * k];
  const fb = H.d, kind = st.fence;
  const G = s => { const p = Wp(s); return heightAt(p[0], p[1]); };
  const P3 = (s, k, y) => { const p = Wp(s, k); return [p[0], y, p[1]]; };
  const runs = [[-extL, sg - gw / 2], [sg + gw / 2, extR]];
  if (kind) for (const [a, b] of runs) {
    if (b - a < 0.4) continue;
    const n = Math.max(1, Math.round((b - a) / 2.4));
    for (let i = 0; i < n; i++) {
      const s0 = a + (b - a) * i / n, s1 = a + (b - a) * (i + 1) / n, g0 = G(s0), g1 = G(s1);
      if (kind === 'picket' || kind === 'slat') {
        const h = kind === 'picket' ? st.fenceH || 1.0 : 1.5, uv = hUV(kind), c = st.fenceC || WHITE;
        quad4(fb.atlas, P3(s0, 0, g0 - 0.05), P3(s1, 0, g1 - 0.05), P3(s1, 0, g1 + h), P3(s0, 0, g0 + h), [uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]], c);
      } else if (kind === 'brick' || kind === 'rock' || kind === 'block') {
        const h = kind === 'rock' ? 0.7 : 0.8, uv = hUV(kind === 'rock' ? 'rockw' : kind === 'block' ? 'bwall' : 'brickw'), c = kind === 'block' ? (st.fenceC || WHITE) : WHITE;
        for (const k of [0.1, -0.1]) quad4(fb.atlas, P3(s0, k, g0 - 0.2), P3(s1, k, g1 - 0.2), P3(s1, k, g1 + h), P3(s0, k, g0 + h), [uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]], c);
        q(fb.plain, P3(s0, 0.12, g0 + h), P3(s1, 0.12, g1 + h), P3(s1, -0.12, g1 + h), P3(s0, -0.12, g0 + h), kind === 'brick' ? col('#c9c3b7') : mul(c, 0.85));
      } else if (kind === 'hedge') {
        const h = 1.1, c = mul(GREEN, 0.8 + R() * 0.3), uv = hUV('hedge');
        for (const k of [0.25, -0.25]) quad4(fb.atlas, P3(s0, k, g0 - 0.1), P3(s1, k, g1 - 0.1), P3(s1, k, g1 + h), P3(s0, k, g0 + h), [uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]], WHITE);
        q(fb.plain, P3(s0, 0.25, g0 + h), P3(s1, 0.25, g1 + h), P3(s1, -0.25, g1 + h), P3(s0, -0.25, g0 + h), c);
      }
    }
    if (kind === 'picket' || kind === 'slat') {               // posts at bay ends
      const pc = kind === 'slat' ? DARK : (st.fenceC || WHITE);
      for (let i = 0; i <= n; i++) {
        const s = a + (b - a) * i / n, g = G(s), w = 0.05, hh = (kind === 'picket' ? (st.fenceH || 1.0) + 0.15 : 1.55);
        const c4 = [P3(s - w, w, 0), P3(s + w, w, 0), P3(s + w, -w, 0), P3(s - w, -w, 0)];
        for (let j = 0; j < 3; j++) { const A = c4[j], B = c4[(j + 1) % 4]; q(fb.plain, [A[0], g - 0.1, A[2]], [B[0], g - 0.1, B[2]], [B[0], g + hh, B[2]], [A[0], g + hh, A[2]], pc); }
        if (kind === 'picket') q(fb.plain, [c4[0][0], g + hh, c4[0][2]], [c4[1][0], g + hh, c4[1][2]], [c4[2][0], g + hh, c4[2][2]], [c4[3][0], g + hh, c4[3][2]], pc);
      }
    }
  }
  // path from gate to the steps / door
  if (footW) {
    const A = Wp(sg, -0.2), B = [footW[0], footW[2]], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L > 0.5 && L < 18) {
      const px = -(B[1] - A[1]) / L * 0.5, pz = (B[0] - A[0]) / L * 0.5, n = Math.max(1, Math.ceil(L / 2.5)), pc = st.pathC || CONCRETE;
      for (let i = 0; i < n; i++) {
        const a = i / n, b = (i + 1) / n, X0 = A[0] + (B[0] - A[0]) * a, Z0 = A[1] + (B[1] - A[1]) * a, X1 = A[0] + (B[0] - A[0]) * b, Z1 = A[1] + (B[1] - A[1]) * b;
        const g0 = heightAt(X0, Z0) + 0.06, g1 = heightAt(X1, Z1) + 0.06;
        q(fb.plain, [X0 - px, g0, Z0 - pz], [X0 + px, g0, Z0 + pz], [X1 + px, g1, Z1 + pz], [X1 - px, g1, Z1 - pz], pc);
      }
    }
  }
  // letterbox by the gate
  if (st.letterbox) {
    const s = sg + gw / 2 + 0.35, p = Wp(s, -0.1), g = heightAt(p[0], p[1]), c = col(pick(R, ['#b8281e', '#f2f0ea', '#1e1e1e', '#2e5a3a', '#7a7d80', '#c9952a']));
    const ex2 = ex * 0.17, ez2 = ez * 0.17, nx = -gx * 0.2, nz = -gz * 0.2;
    const B4 = (y) => [[p[0] - ex2 - nx, y, p[1] - ez2 - nz], [p[0] + ex2 - nx, y, p[1] + ez2 - nz], [p[0] + ex2 + nx, y, p[1] + ez2 + nz], [p[0] - ex2 + nx, y, p[1] - ez2 + nz]];
    const lo = B4(g + 0.95), hi = B4(g + 1.25);
    for (let j = 0; j < 4; j++) q(fb.plain, lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j], c);
    q(fb.plain, hi[0], hi[1], hi[2], hi[3], c);
    if (!st.fence || st.fence === 'hedge') { const w = 0.04; q(fb.plain, [p[0] - w, g - 0.1, p[1]], [p[0] + w, g - 0.1, p[1]], [p[0] + w, g + 0.95, p[1]], [p[0] - w, g + 0.95, p[1]], DARK); }
  }
  // shrubs / flax in the front garden
  if (st.shrubs && !LITE && yard > 1.4) {
    const n = 1 + (R() * 2.6 | 0);
    for (let i = 0; i < n; i++) {
      const s = lerp(-extL + 0.6, extR - 0.6, R()); if (Math.abs(s - sg) < 1.0) continue;
      const k = -lerp(0.6, Math.max(0.7, yard - 0.6), R()), p = Wp(s, k), g = heightAt(p[0], p[1]), sz = 0.5 + R() * 0.6, reg = R() < 0.3 ? 'flax' : 'shrub';
      const uv = hUV(reg), c = mixc(WHITE, col('#c8d8a8'), R() * 0.6);
      for (const [ax, az] of [[ex, ez], [gx, gz]]) quad4(fb.atlas, [p[0] - ax * sz, g - 0.1, p[1] - az * sz], [p[0] + ax * sz, g - 0.1, p[1] + az * sz], [p[0] + ax * sz, g + sz * 1.7, p[1] + az * sz], [p[0] - ax * sz, g + sz * 1.7, p[1] - az * sz],
        [uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]], c);
    }
  }
}

// ---------- footprint analysis ----------
function obbOf(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let mnU = Infinity, mxU = -Infinity, mnV = Infinity, mxV = -Infinity;
    for (const [x, z] of pts) { const u = x * ux + z * uz, v = -x * uz + z * ux; if (u < mnU) mnU = u; if (u > mxU) mxU = u; if (v < mnV) mnV = v; if (v > mxV) mxV = v; }
    const area = (mxU - mnU) * (mxV - mnV);
    if (!best || area < best.area) best = { area, ux, uz, cu: (mnU + mxU) / 2, cv: (mnV + mxV) / 2, a: (mxU - mnU) / 2, b: (mxV - mnV) / 2 };
  }
  if (!best) return null;
  const { ux, uz, cu, cv } = best;
  return { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, U: [ux, uz], V: [-uz, ux], a: best.a, b: best.b };
}
function maxRect(occ, nu, nt) {
  const hg = new Int16Array(nu); let best = { a: 0 };
  for (let j = 0; j < nt; j++) {
    for (let i = 0; i < nu; i++) hg[i] = occ[j * nu + i] ? hg[i] + 1 : 0;
    const st = [];
    for (let i = 0; i <= nu; i++) {
      const h = i < nu ? hg[i] : 0; let start = i;
      while (st.length && st[st.length - 1][1] >= h) {
        const [si, sh] = st.pop(), a = sh * (i - si);
        if (a > best.a) best = { a, i0: si, i1: i, j0: j - sh + 1, j1: j + 1 };
        start = si;
      }
      st.push([start, h]);
    }
  }
  return best;
}
function analyse(r) {
  const o = obbOf(r.pts); if (!o) return null;
  const neg = v => [-v[0], -v[1]];
  let best = null, bestAny = null;
  for (const [N, hN, hD] of [[o.V, o.b, o.a], [neg(o.V), o.b, o.a], [o.U, o.a, o.b], [neg(o.U), o.a, o.b]]) {
    const fx = o.cx + N[0] * hN, fz = o.cz + N[1] * hN;
    const ri = roadInfo(fx + N[0] * 0.5, fz + N[1] * 0.5), ah = roadInfo(fx + N[0] * 3, fz + N[1] * 3);
    const c = { N, hN, hD, fx, fz, ri, score: ri.d + (hD > hN * 1.15 ? 1.5 : 0) };
    if (ah.d < ri.d - 0.5 && (!best || c.score < best.score)) best = c;
    if (!bestAny || c.score < bestAny.score) bestAny = c;
  }
  const c = best || bestAny;
  const S = { fx: c.fx, fz: c.fz, Nx: c.N[0], Nz: c.N[1], W: 2 * c.hD, D: 2 * c.hN, ri: c.ri, frontD: c.ri.d, facing: !!best };
  const Rx = S.Nz, Rz = -S.Nx;
  const pr = r.pts.map(([x, z]) => [(x - c.fx) * Rx + (z - c.fz) * Rz, -((x - c.fx) * S.Nx + (z - c.fz) * S.Nz)]);
  let sa = 0; for (let i = 0, j = pr.length - 1; i < pr.length; j = i++) sa += pr[j][0] * pr[i][1] - pr[i][0] * pr[j][1];
  if (sa < 0) pr.reverse();
  S.pr = pr;
  const hD = c.hD, Dp = S.D, bbA = S.W * Dp, cov = r.area / bbA;
  S.cov = cov;
  let parts;
  if (cov > 0.93) parts = [{ u0: -hD, u1: hD, t0: 0, t1: Dp }];
  else {
    const s = clamp(Math.sqrt(bbA) / 26, 0.3, 0.7), nu = Math.max(1, Math.ceil(S.W / s)), nt = Math.max(1, Math.ceil(Dp / s));
    const su = S.W / nu, st = Dp / nt, occ = new Uint8Array(nu * nt);
    for (let j = 0; j < nt; j++) for (let i = 0; i < nu; i++) occ[j * nu + i] = pointInPoly(-hD + (i + 0.5) * su, (j + 0.5) * st, pr) ? 1 : 0;
    parts = [];
    for (let k = 0; k < 3; k++) {
      const m = maxRect(occ, nu, nt); if (!m.a) break;
      const p = { u0: -hD + m.i0 * su, u1: -hD + m.i1 * su, t0: m.j0 * st, t1: m.j1 * st };
      const w = p.u1 - p.u0, d = p.t1 - p.t0, A = w * d;
      if (k > 0) {
        if (A < Math.max(5, 0.07 * r.area) || w < 1.4 || d < 1.2) break;
        const m0 = parts[0], touch = (Math.abs(p.t1 - m0.t0) < 0.05 || Math.abs(p.t0 - m0.t1) < 0.05) && p.u1 > m0.u0 + 0.5 && p.u0 < m0.u1 - 0.5 ||
          (Math.abs(p.u1 - m0.u0) < 0.05 || Math.abs(p.u0 - m0.u1) < 0.05) && p.t1 > m0.t0 + 0.5 && p.t0 < m0.t1 - 0.5;
        if (!touch) { for (let j = m.j0; j < m.j1; j++) for (let i = m.i0; i < m.i1; i++) occ[j * nu + i] = 0; k--; if (parts.length > 2) break; continue; }
      }
      parts.push(p);
      for (let j = m.j0; j < m.j1; j++) for (let i = m.i0; i < m.i1; i++) occ[j * nu + i] = 0;
      if (parts.length === 3) break;
    }
    if (!parts.length) parts = [{ u0: -hD, u1: hD, t0: 0, t1: Dp }];
    for (const p of parts) {                               // snap to the box edges
      const sn = s * 1.1;
      if (p.u0 + hD < sn) p.u0 = -hD; if (hD - p.u1 < sn) p.u1 = hD; if (p.t0 < sn) p.t0 = 0; if (Dp - p.t1 < sn) p.t1 = Dp;
    }
  }
  S.parts = parts;
  S.quality = parts.reduce((a, p) => a + (p.u1 - p.u0) * (p.t1 - p.t0), 0) / r.area;
  // neighbours: party walls + side clearances
  const nb = [], seen = new Set([r]);
  for (const it of nearby(r.cx, r.cz)) if (it.type === 'b' && !seen.has(it.rec)) {
    seen.add(it.rec);
    if (!it.rec._bb) { let a = Infinity, b = Infinity, cc = -Infinity, d = -Infinity; for (const [x, z] of it.pts) { a = Math.min(a, x); b = Math.min(b, z); cc = Math.max(cc, x); d = Math.max(d, z); } it.rec._bb = [a, b, cc, d]; }
    nb.push({ pts: it.pts, rec: it.rec, bb: it.rec._bb });
  }
  S.nb = nb;
  const inO = (x, z) => { for (const it of nb) { const b = it.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; if (pointInPoly(x, z, it.pts)) return it.rec; } return null; };
  const W = (u, t) => [c.fx + Rx * u - S.Nx * t, c.fz + Rz * u - S.Nz * t];
  S.touch = { L: null, R: null, B: null };
  for (const [side, su] of [['L', -1], ['R', 1]]) {
    let hits = 0, who = null;
    for (const tf of [0.15, 0.4, 0.65, 0.9]) { const [x, z] = W(su * (hD + 0.25), Dp * tf), h = inO(x, z); if (h) { hits++; who = h; } }
    if (hits >= 3) S.touch[side] = who;
    let cl = 5;
    for (const k of [0.3, 0.8, 1.5, 2.3, 3.2, 4.2]) { const [x, z] = W(su * (hD + k), Math.min(2, Dp * 0.3)); if (inO(x, z)) { cl = k; break; } }
    S['clear' + side] = cl;
  }
  return S;
}

// ---------- roof colour ----------
function roofKind(c) {
  if (!c) return null;
  const { r, g, b } = c, mx = Math.max(r, g, b);
  if (r > g * 1.3 && r > b * 1.45 && r > 0.07) return 'red';
  if (mx < 0.05) return 'dark';
  if (g > r * 1.08 && g > b * 1.02) return 'green';
  if (b > r * 1.12) return 'blue';
  return 'grey';
}

// ---------- type classifier ----------
export function classifyHouse(r, ctx, S) {
  const R = rng(seedOf(r.id, 1)), A = r.area, lid = ctx.lid, P = lid ? lid[1] : 0, M = lid ? lid[0] : 0, gap = lid ? P - M : 1.2;
  const b = r.tags.building, lv = ctx.lv || 0, rk = roofKind(ctx.roofCol);
  const nearRoad = S.ri.d - S.ri.w / 2;
  if (A < 30 || (lid && P < 3.2 && A < 70) || (A < 42 && !(lv >= 1) && b === 'yes' && (!lid || P < 4.2))) return 'shed';
  const two = lv >= 2 || ctx.ht > 7 || (lid && (M > 6.4 || (P > 8.8 && M > 5.8)));
  const flat = lid ? gap < 0.55 : false;
  const party = !!(S.touch.L || S.touch.R);
  if (b === 'apartments' || (b === 'residential' && A > 160) || (A > 175 && two) || lv >= 3) return 'flats';
  if (flat) return A > 165 && two ? 'flats' : 'modern';
  if (lid && P > 10.5) return A > 120 ? 'flats' : 'modern';
  if (b === 'terrace' || party) return two ? (rk === 'red' || R() < 0.35 ? 'modern' : 'villa2') : 'terrace';
  if (two) return (rk === 'red' || rk === 'dark') ? (R() < 0.7 ? 'modern' : 'villa2') : (R() < 0.74 ? 'villa2' : 'modern');
  const aspect = S.W / S.D, fw = S.parts.length > 1 && S.parts.slice(1).some(p => p.t1 <= S.parts[0].t0 + 0.3);
  if (rk === 'red') return A < 135 ? pickW(R, [['state', 5], ['bungalow', 4], ['cottage', 1]]) : pickW(R, [['bungalow', 5], ['state', 2], ['bayvilla', 2]]);
  if (A < 78 || (S.W < 7.2 && A < 100)) return pickW(R, [['cottage', 8], ['bayvilla', 1], ['state', 1]]);
  if (fw) return pickW(R, [['bayvilla', 7], ['transitional', 2], ['bungalow', 1]]);
  const sq = aspect > 0.78 && aspect < 1.28 && A > 105;
  void nearRoad;
  return pickW(R, [['bayvilla', 44], ['squarevilla', sq ? 28 : 10], ['transitional', 18], ['bungalow', 10], ['state', 6], ['cottage', A < 110 ? 12 : 3]]);
}

// ---------- the timber family: cottage, villas, transitional, bungalow, state, terrace ----------
function specFor(type, H) {
  const { R, ctx } = H, rk = roofKind(ctx.roofCol);
  const base = { type, storeys: 1, wall: 'wb', win: 'sash', winW: 0.86, winH: 1.75, sill: 0.8, door: 'dVilla', doorW: 1.0, doorH: 2.3, over: 0.32, tk: 'iron',
    corner: true, gutters: true, finial: false, bayKind: null, gableFill: null, rafters: false, knee: false, chim: 1, roof: 'hip' };
  const villaV = () => ({ posts: 'turned', lace: R() < 0.72, brackets: true, bull: R() < 0.45, tan: 0.22, skirt: R() < 0.5 ? 'skirt' : 'lattice' });
  let s;
  switch (type) {
    case 'cottage': s = { ...base, stud: [3.0, 3.3], raise: [0.45, 0.8], pitch: [27, 33], roof: R() < 0.55 ? 'gableX' : 'hip', winH: 1.6, verandah: 'full',
      v: { posts: 'plain', lace: R() < 0.3, brackets: R() < 0.8, bull: R() < 0.35, tan: 0.25, skirt: 'skirt' }, vd: [1.5, 1.8], chim: 1, fence: pickW(R, [['picket', 6], [null, 2], ['hedge', 1], ['rock', 1]]) }; break;
    case 'terrace': s = { ...specFor('cottage', H), type, roof: 'gableX', corner: false }; break;
    case 'bayvilla': s = { ...base, stud: [3.3, 3.6], raise: [0.6, 1.1], pitch: [29, 35], over: 0.36, roof: R() < 0.7 ? 'hip' : 'gableX', bay: true, bayKind: R() < 0.72 ? 'canted' : 'square',
      verandah: 'side', v: villaV(), vd: [1.9, 2.3], finial: R() < 0.8, chim: R() < 0.5 ? 2 : 1, win: R() < 0.3 ? 'twin' : 'sash',
      fence: pickW(R, [['picket', 6], ['brick', 1], ['rock', 2], ['hedge', 1], [null, 1]]) }; break;
    case 'squarevilla': s = { ...base, stud: [3.3, 3.6], raise: [0.6, 1.0], pitch: [29, 34], over: 0.36, roof: 'hip', verandah: 'full', v: villaV(), vd: [1.9, 2.3], chim: 2, win: R() < 0.4 ? 'twin' : 'sash', centred: true,
      fence: pickW(R, [['picket', 6], ['brick', 1], ['rock', 2], ['hedge', 1]]) }; break;
    case 'villa2': s = { ...base, storeys: 2, stud: [3.1, 3.3], stud2: 2.9, raise: [0.5, 0.9], pitch: [27, 33], over: 0.38, roof: 'hip', verandah: R() < 0.75 ? 'double' : 'full',
      v: { ...villaV(), bull: false, lace: true }, vd: [1.8, 2.1], chim: 2, bay: R() < 0.3, bayKind: 'canted', finial: true, fence: pickW(R, [['picket', 6], ['brick', 1], ['rock', 2]]) };
      if (s.verandah === 'double') s.bay = false; break;
    case 'transitional': s = { ...base, stud: [3.0, 3.25], raise: [0.55, 0.9], pitch: [30, 35], over: 0.45, roof: 'hip', bay: true, bayKind: 'square', win: 'case', winW: 1.3, winH: 1.45, sill: 0.9,
      verandah: 'side', v: { posts: 'plain', lace: false, brackets: true, bull: false, tan: 0.22, skirt: 'skirt' }, vd: [1.7, 2.0], gableFill: R() < 0.6 ? 'shingle' : 'batten', knee: true, chim: 1, door: 'dBung',
      fence: pickW(R, [['picket', 4], ['brick', 2], ['rock', 2], ['hedge', 1]]) }; break;
    case 'bungalow': s = { ...base, stud: [2.7, 2.9], raise: [0.45, 0.75], pitch: [18, 24], over: 0.62, roof: R() < 0.7 ? 'gableF' : 'gableX', bay: true, bayKind: 'square', win: 'case3', winW: 1.9, winH: 1.3, sill: 0.9,
      wall: pickW(R, [['wb2', 6], ['rc', 3], ['brick', 1.5]]), verandah: 'porch', v: { posts: 'taper', lace: false, brackets: false, bull: false, tan: 0.2, skirt: null }, vd: [1.9, 2.3],
      gableFill: pickW(R, [['batten', 5], ['shingle', 3], ['vent', 2]]), rafters: true, knee: true, chim: 1, door: 'dBung', doorW: 0.9, doorH: 2.05, corner: false, tk: rk === 'red' ? 'tile' : 'iron',
      fence: pickW(R, [['brick', 5], ['rock', 2], ['hedge', 2], [null, 1]]) }; break;
    case 'state': s = { ...base, stud: [2.4, 2.55], raise: [0.35, 0.6], pitch: [23, 28], over: 0.45, roof: 'hip', win: 'state', winW: 1.6, winH: 1.3, sill: 0.85, door: 'dState', doorW: 0.85, doorH: 2.0,
      wall: R() < 0.6 ? 'wb2' : 'brick', verandah: 'hood', corner: false, chim: 1, extChim: R() < 0.7, tk: rk === 'red' || R() < 0.4 ? 'tile' : 'iron',
      fence: pickW(R, [[null, 4], ['block', 2], ['hedge', 2], ['picket', 1]]) }; break;
  }
  return s;
}
const wallPal = type => type === 'bungalow' ? PAL.bung : type === 'state' ? PAL.state : PAL.villa;

function buildTimber(H, type) {
  const { S, R, ctx, r } = H, sp = specFor(type, H);
  if (S.quality < 0.72) return buildPolyHouse(H, type, sp);
  const cseed = rng(seedOf(Math.min(r.id, ...[S.touch.L, S.touch.R].filter(Boolean).map(x => x.id)), 3));
  const wc = ctx.own ? { r: ctx.own.r, g: ctx.own.g, b: ctx.own.b } : col(pickW(cseed, wallPal(type)));
  const wcB = sp.wall === 'brick' ? mixc(WHITE, wc, 0.15) : wc;
  const trim = lum(wc) > 0.7 && cseed() < 0.15 ? col(pick(cseed, ['#2f3437', '#3f5a45', '#7a2a24'])) : col(pickW(cseed, TRIM));
  const dc = col(pick(cseed, DOORS));
  const rc = ctx.roofCol ? { r: ctx.roofCol.r, g: ctx.roofCol.g, b: ctx.roofCol.b } : col(pick(R, sp.tk === 'tile' ? ROOF_TILE : ROOF_IRON));
  const over = sp.over, party = { L: !!S.touch.L, R: !!S.touch.R };
  // ---- parts ----
  const parts = S.parts.map(p => ({ ...p }));
  const M = parts[0];
  let FW = null, rear = null, side = null;
  for (const p of parts.slice(1)) {
    if (p.t1 <= M.t0 + 0.35 && !FW) FW = p; else if (p.t0 >= M.t1 - 0.35 && !rear) rear = p; else if (!side) side = p;
  }
  const Mw = M.u1 - M.u0, Md = M.t1 - M.t0;
  if (FW && (FW.u1 - FW.u0 > Mw * 0.8 || FW.u1 - FW.u0 < 2.2 || M.t0 > 5)) { if (!side) side = FW; FW = null; }
  let vd = rr(R, sp.vd || [1.8, 2.0]), vZone = null, bayOnFW = false;
  const wantBay = sp.bay && Mw >= 6.8;
  if (FW) {
    bayOnFW = wantBay || type === 'bungalow';
    const left = FW.u0 - M.u0, right = M.u1 - FW.u1;
    if (Math.max(left, right) > 1.8) vZone = left > right ? [M.u0, FW.u0, 'R'] : [FW.u1, M.u1, 'L'];
    vd = clamp(M.t0 - FW.t0 + over - 0.05, 1.2, 2.6);
  } else if (sp.verandah !== 'hood' && Md - vd > 5.5) {
    if (wantBay || sp.verandah === 'porch') {
      const bw = clamp(Mw * (sp.verandah === 'porch' ? 0.55 : 0.42), 2.8, 5.2), onL = R() < 0.5;
      FW = { u0: onL ? M.u0 : M.u1 - bw, u1: onL ? M.u0 + bw : M.u1, t0: M.t0, t1: M.t0 + vd - over, synth: true };
      vZone = onL ? [FW.u1, M.u1, 'L'] : [M.u0, FW.u0, 'R'];
      bayOnFW = true;
    } else vZone = [M.u0, M.u1, null];
    M.t0 += vd - over;
  }
  // rear lean-to synthesised on deep plain bodies
  if (!rear && !side && (M.t1 - M.t0) > Math.max(10.5, 1.4 * Mw) && type !== 'state') {
    const ld = clamp((M.t1 - M.t0) * 0.28, 2.4, 4.2), ins = R() < 0.5 ? 0 : 0.6;
    rear = { u0: M.u0 + (party.L ? 0 : ins), u1: M.u1 - (party.R ? 0 : ins * 0.5), t0: M.t1 - ld, t1: M.t1, lean: true }; M.t1 -= ld;
  } else if (rear) rear.lean = (rear.u1 - rear.u0) < 0.85 * Mw || (rear.t1 - rear.t0) < 4;
  // ---- wall rectangles (inset from the roof outline by the eave overhang) ----
  const all = [M, FW, rear, side].filter(Boolean);
  const touches = (p, sideK) => all.some(o => o !== p && (
    sideK === 'F' ? Math.abs(o.t1 - p.t0) < 0.4 && o.u0 <= p.u0 + 0.3 && o.u1 >= p.u1 - 0.3 :
    sideK === 'B' ? Math.abs(o.t0 - p.t1) < 0.4 && o.u0 <= p.u0 + 0.3 && o.u1 >= p.u1 - 0.3 :
    sideK === 'L' ? Math.abs(o.u1 - p.u0) < 0.4 && o.t0 <= p.t0 + 0.3 && o.t1 >= p.t1 - 0.3 :
                    Math.abs(o.u0 - p.u1) < 0.4 && o.t0 <= p.t0 + 0.3 && o.t1 >= p.t1 - 0.3));
  for (const p of all) {
    p.abs = { F: touches(p, 'F'), B: touches(p, 'B'), L: touches(p, 'L'), R: touches(p, 'R') };
    const e = k => p.abs[k] ? -(over + 0.05) : ((k === 'L' && party.L && Math.abs(p.u0 - S.parts[0].u0) < 0.5 && p.u0 <= -S.W / 2 + 0.4) || (k === 'R' && party.R && p.u1 >= S.W / 2 - 0.4)) ? 0 : over;
    p.w = { u0: p.u0 + e('L'), u1: p.u1 - e('R'), t0: p.t0 + e('F'), t1: p.t1 - e('B') };
    p.party = { L: e('L') === 0 && !p.abs.L, R: e('R') === 0 && !p.abs.R };
  }
  const Mr = M.w;
  if (Mr.u1 - Mr.u0 < 3 || Mr.t1 - Mr.t0 < 3) return null;
  // ---- heights ----
  const gF = Math.max(H.gAt((Mr.u0 + Mr.u1) / 2, Mr.t0 - (vZone ? vd : 0)), H.gAt(Mr.u0, Mr.t0), H.gAt(Mr.u1, Mr.t0));
  const floor = Math.max(ctx.gMax + 0.2, gF + rr(R, sp.raise));
  let stud = rr(R, sp.stud), top = floor + stud + (sp.storeys === 2 ? sp.stud2 : 0);
  const ridgeAxis = sp.roof === 'gableF' ? 't' : sp.roof === 'gableX' ? 'u' : null;
  const fM = roofFrame(Mr, ridgeAxis), bw = fM.bw;
  const tMin = Math.tan(sp.pitch[0] * Math.PI / 180), tMax = Math.tan(sp.pitch[1] * Math.PI / 180);
  let tanP = lerp(tMin, tMax, R());
  if (ctx.lid) {
    const ridge = ctx.gMid + ctx.lid[1];
    let tl = (ridge - top) / bw;
    if (tl < tMin * 0.8) { top = Math.max(floor + Math.min(stud, 2.6) - 0.1 + (sp.storeys === 2 ? sp.stud2 : 0), ridge - bw * tMin * 0.8); tl = (ridge - top) / bw; }
    tanP = clamp(tl, tMin * 0.7, tMax * 1.2);
  }
  const SB = H.s, DB = H.d, wallM = sp.wall, yRef = floor, wallD = { mat: wallM, col: wcB, yRef };
  const floor2 = floor + stud;
  // ---- walls ----
  for (const p of all) {
    const isLean = p === rear && rear.lean;
    const lt = top - 0.35, ltan = 0.21;
    const topAt = isLean ? (u, t) => lt - Math.max(0, t - p.w.t0) * ltan : () => top;
    for (const f of rectFaces(p.w)) {
      if (p.abs[f.side]) continue;
      const a = [f.u, f.t], b = [f.u + f.du * f.L, f.t + f.dt * f.L];
      wallQ(H, SB[wallM], f, 0, f.L, ctx.base, topAt(a[0], a[1]), topAt(b[0], b[1]), wcB, TILE[wallM], yRef);
    }
  }
  // ---- roofs ----
  const fillReg = sp.gableFill;
  const gableDeco = (gr, front) => {
    for (const g of gr.gables) if (g.on) {
      for (const [A, B] of g.rake) {                               // barge boards
        const n = g.n, o = 0.03, A2 = [A[0] + n[0] * o, A[1], A[2] + n[1] * o], B2 = [B[0] + n[0] * o, B[1], B[2] + n[1] * o];
        q(DB.plain, [A2[0], A2[1] - 0.2, A2[2]], [B2[0], B2[1] - 0.2, B2[2]], B2, A2, trim);
      }
      if (sp.finial && front) { const p = g.apexOut; beam(DB.plain, [p[0], p[1] - 0.35, p[2]], [p[0], p[1] + 0.45, p[2]], 0.08, trim); }
      if (fillReg && front) {                                     // shingled / battened / vented gable
        const uv = hUV(fillReg), n = g.n, o = 0.025, sh = (P, k) => [P[0] + n[0] * o, P[1] + k, P[2] + n[1] * o];
        const yb = fillReg === 'vent' ? 0.55 : 0.0, b0 = g.b0, b1 = g.b1, ap = g.apex;
        if (fillReg === 'vent') { const m = (P, t) => [P[0] + (ap[0] - P[0]) * t, P[1] + (ap[1] - P[1]) * t, P[2] + (ap[2] - P[2]) * t];
          tri(DB.atlas, sh(m(b0, 0.55), 0), sh(m(b1, 0.55), 0), sh(ap, -0.1), [uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]], trim); }
        else tri(DB.atlas, sh(b0, 0.05 + yb), sh(b1, 0.05 + yb), sh(ap, -0.05), [uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]], fillReg === 'batten' ? mixc(trim, wc, 0.3) : mixc(WHITE, wc, 0.5));
      }
      if (sp.knee && front && !LITE) for (const sg of [-1, 1]) {   // knee braces under the barge
        const Bm = g.f, base = sg < 0 ? g.b0 : g.b1, n = g.n;
        const P0 = [base[0] + n[0] * 0.05, base[1] - 0.55, base[2] + n[1] * 0.05], P1 = [base[0] + n[0] * (Math.abs(sp.over) + 0.1), base[1] - 0.05, base[2] + n[1] * (Math.abs(sp.over) + 0.1)];
        beam(DB.plain, P0, P1, 0.08, trim, 2); void Bm;
      }
    }
  };
  const gutC = R() < 0.6 ? trim : col('#6f7478');
  const gutters = roof => { if (!sp.gutters) return; for (const [A, B, n] of roof.eaves) gutter(DB.plain, A, B, n, gutC); };
  let main;
  if (sp.roof === 'hip' && !(party.L || party.R)) { main = roofHip(H, SB[sp.tk], Mr, top, tanP, over, rc, sp.tk, null); gutters(main); }
  else {
    const ax = ridgeAxis || (party.L || party.R ? 'u' : null);
    main = roofGable(H, SB[sp.tk], Mr, top, tanP, over, party.L || party.R ? 0 : over * 0.8, rc, sp.tk, ax, wallD, [true, true]);
    gutters(main); gableDeco(main, ax === 't');
  }
  if (sp.rafters) soffits(H, main, top, over);
  const ridgeY = main.yR; H.ridgeY = ridgeY;
  // front wing / bay: gable to the street, running back into the main roof
  let fwRoof = null;
  if (FW) {
    const Fr = FW.w, fbw = (Fr.u1 - Fr.u0) / 2, ext = Math.max(0, (Mr.t0 - Fr.t1)) + fbw + 0.2;
    const ftan = type === 'state' ? tanP : Math.min(tanP * 1.12, (ridgeY - 0.15 - top) / fbw);
    if (type === 'state') { fwRoof = roofHip(H, SB[sp.tk], { ...Fr, t1: Fr.t1 + fbw * 0.6 }, top, tanP, over, rc, sp.tk, 't'); gutters({ eaves: fwRoof.eaves.slice(0, 1).concat(fwRoof.eaves.slice(2)) }); }
    else {
      const wt = sp.verandah === 'porch' && FW.synth ? top : top;
      fwRoof = roofGable(H, SB[sp.tk], Fr, wt, ftan, over, over * 0.8, rc, sp.tk, 't', wallD, [false, true], [ext, 0]);
      gutters(fwRoof); gableDeco(fwRoof, true);
    }
  }
  if (rear) {
    const Rr = rear.w;
    if (rear.lean) {
      const f = face(Rr.u1, Rr.t0, -1, 0, Rr.u1 - Rr.u0);                 // facing back from main's rear wall
      const fb = face(Rr.u0, Rr.t0, 1, 0, Rr.u1 - Rr.u0); fb.nu = 0; fb.nt = 1;   // outward = +t
      const y1 = leanRoof(H, SB.iron, fb, -0.15, Rr.u1 - Rr.u0 + 0.15, -0.1, Rr.t1 - Rr.t0 + over, top - 0.35, 0.21, rc, 'iron');
      gutter(DB.plain, H.FP(fb, -0.15, Rr.t1 - Rr.t0 + over, y1), H.FP(fb, Rr.u1 - Rr.u0 + 0.15, Rr.t1 - Rr.t0 + over, y1), H.dir(0, 1), gutC);
      void f;
    } else { const rg = roofHip(H, SB[sp.tk], Rr, top, tanP, over, rc, sp.tk, null); gutters(rg); }
  }
  if (side) { const sr = roofHip(H, SB[sp.tk], side.w, top, tanP, over, rc, sp.tk, null); gutters(sr); }
  // ---- chimneys ----
  if (sp.extChim && !party.R) {
    const f = rectFaces(Mr)[1], sc = f.L * lerp(0.35, 0.65, R());
    boxF(H, SB.plain, f, sc - 0.5, sc + 0.5, 0, 0.45, ctx.base, ridgeY + 0.3, BRICKC, FR | LF | RT | TP);
    boxF(H, DB.plain, f, sc - 0.12, sc + 0.12, 0.1, 0.34, ridgeY + 0.3, ridgeY + 0.6, POT, FR | BK | LF | RT);
  } else for (let i = 0; i < sp.chim; i++) {
    const fr = main.f, pp = fr.aw * lerp(0.25, 0.6, R()) * (i ? -1 : 1) * (R() < 0.5 ? 1 : -1), qq = fr.bw * lerp(-0.35, 0.35, R());
    const [u, t] = fr.ut(pp, qq), plaster = R() < 0.3 ? mixc(wc, WHITE, 0.4) : null;
    chimney(H, u, t, top - 0.3, ridgeY + rr(R, [0.5, 0.9]), 0.55, R() < 0.5 ? 0.85 : 0.6, plaster);
  }
  // ---- front: verandah, bay, door, windows ----
  const fM_ = rectFaces(Mr)[0];
  let doorUT = [(Mr.u0 + Mr.u1) / 2, Mr.t0], foot = null;
  const sillY = floor + sp.sill, wH = sp.winH, frontLvl = type === 'state' ? 1 : 3;
  const vst = sp.v ? { ...sp.v, trim, roofC: rc, gutC, deckCol: R() < 0.5 ? DECK : col('#7d8287'), stepCol: R() < 0.6 ? CONCRETE : DECK } : null;
  if (FW && bayOnFW) {
    const Fr = FW.w, ff = rectFaces(Fr)[0], fwW = Fr.u1 - Fr.u0;
    if (fwW > 2.6 && sp.bayKind) bay(H, ff, fwW / 2, Math.min(fwW - 0.8, sp.bayKind === 'canted' ? 2.5 : 2.3), sp.bayKind === 'canted' ? 0.55 : 0.45, sp.bayKind === 'canted', ctx.base, sillY, sillY + wH,
      wallD, trim, rc, sp.bayKind === 'canted' ? (R() < 0.5 ? 'twin' : 'sash') : sp.win, sp.bayKind === 'canted' ? 'sash' : (sp.win === 'case3' ? 'case' : sp.win));
    else win(H, ff, fwW / 2, sillY, sp.winW * (sp.win === 'sash' ? 1 : 1), wH, sp.win, trim, 3);
    if (sp.storeys === 2) win(H, ff, fwW / 2, floor2 + 0.7, sp.winW * 1.6, 1.6, 'twin', trim, 3);
    if (sp.corner && !LITE) for (const s of [0, fwW]) boxF(H, DB.plain, ff, s - 0.07, s + 0.07, -0.02, 0.06, floor - 0.25, top - 0.15, trim, FR);
    if (ff.L > 1) skirt(H, ff, 0, ff.L, floor, trim);
  } else if (FW) {
    const Fr = FW.w, ff = rectFaces(Fr)[0], fwW = Fr.u1 - Fr.u0;
    win(H, ff, fwW / 2, sillY, Math.min(fwW - 0.8, sp.winW * (fwW > 3 ? 1.3 : 1)), wH, sp.win === 'sash' ? 'twin' : sp.win, trim, frontLvl);
  }
  if (vZone && sp.verandah !== 'hood') {
    const s0 = vZone[0] - Mr.u0, s1 = vZone[1] - Mr.u0, wl = vZone[2] === 'L', wr = vZone[2] === 'R';
    const sv0 = wl ? s0 + (FW ? (FW.w.u1 - FW.u1) : 0) : s0 + 0.1, sv1 = wr ? s1 - (FW ? FW.u0 - FW.w.u0 : 0) : s1 - 0.1;
    const wa = Math.max(sv0, 0), wb = Math.min(sv1, fM_.L);
    const zw = sv1 - sv0;
    // door + window(s) in the verandah zone
    let ds;
    if (sp.centred) ds = zw / 2 + sv0;
    else if (FW) ds = wl ? sv0 + 0.9 : sv1 - 0.9;
    else ds = R() < 0.5 ? sv0 + zw * 0.3 : sv0 + zw * 0.7;
    ds = clamp(ds, wa + 0.7, wb - 0.7);
    door(H, fM_, ds, floor, sp.doorW, sp.doorH, sp.door, dc, trim, 1);
    doorUT = [Mr.u0 + ds, Mr.t0];
    const gapW = sp.winW + 0.5, slots = [];
    for (let s = sv0 + 0.4 + gapW / 2; s < sv1 - 0.4 - gapW / 2 + 0.01; s += gapW + 0.7) if (Math.abs(s - ds) > sp.doorW / 2 + gapW / 2 + 0.25) slots.push(s);
    if (sp.centred) { const k = Math.min(2, (zw - sp.doorW) / 2 > 2.6 ? 2 : 1); slots.length = 0; for (let i = 1; i <= k; i++) { const off = (sp.doorW / 2 + 0.6 + (gapW + 0.5) * (i - 0.5)); slots.push(ds - off, ds + off); } }
    for (const s of slots.slice(0, 4)) if (s > wa + 0.55 && s < wb - 0.55) win(H, fM_, s, sillY, sp.winW, wH, sp.win, trim, frontLvl);
    const depth = vd;
    const isDouble = sp.verandah === 'double';
    const porch = sp.verandah === 'porch';
    const porchG = porch && FW && FW.synth && sv1 - sv0 > 1.8;
    const y0 = isDouble ? floor2 - 0.05 : porchG ? floor + 2.45 : Math.min(top - 0.28, floor + 3.1);
    const vr = verandah(H, fM_, sv0, sv1, depth, floor, y0, { ...vst, wallL: wl, wallR: wr, stepS: ds, noRoof: isDouble || porchG, bal: isDouble ? false : floor - gF > 0.95 && !porch,
      skirt: vst.skirt, tan: porch ? 0.18 : vst.tan, bull: porch ? false : vst.bull });
    foot = vr.foot;
    if (isDouble) {
      for (const s of slots.slice(0, 2)) if (s > wa + 0.55 && s < wb - 0.55) win(H, fM_, s, floor2 + 0.7, sp.winW, 1.6, sp.win, trim, frontLvl);
      door(H, fM_, ds, floor2 + 0.05, 1.0, 2.25, 'dVilla', mixc(dc, WHITE, 0.4), trim, 1);
      verandah(H, fM_, sv0, sv1, depth, floor2 + 0.05, top - 0.3, { ...vst, wallL: wl, wallR: wr, slab: true, bal: true, bull: false, skirt: null, tan: 0.2 });
    } else if (sp.storeys === 2) for (const s of [zw * 0.3 + sv0, zw * 0.7 + sv0]) win(H, fM_, s, floor2 + 0.7, sp.winW, 1.6, sp.win, trim, frontLvl);
    if (porchG) {                                              // bungalow porch gets its own little gable
      const pr = { u0: Mr.u0 + sv0 + 0.05, u1: Mr.u0 + sv1 - 0.05, t0: Mr.t0 - depth + 0.14, t1: Mr.t0 };
      {
        const pg = roofGable(H, SB[sp.tk], pr, vr.yB, Math.min(tanP * 1.1, 0.5), 0.25, 0.3, rc, sp.tk, 't', { mat: wallM, col: wcB, yRef }, [false, true], [(pr.u1 - pr.u0) / 2 + 0.3, 0]);
        gableDeco(pg, true);
      }
    }
    if (sp.corner && !LITE) for (const s of [0, fM_.L]) if (!(s === 0 && party.L) && !(s > 0 && party.R)) boxF(H, DB.plain, fM_, s - 0.07, s + 0.07, -0.02, 0.06, floor - 0.25, top - 0.15, trim, FR);
  } else {
    // no verandah: state house porch hood / cottage straight onto the front
    const L = fM_.L, ds = FW ? (FW.u0 - Mr.u0 > Mr.u1 - FW.u1 ? (FW.w.u0 - Mr.u0) - 1.0 : (FW.w.u1 - Mr.u0) + 1.0) : L * (R() < 0.5 ? 0.3 : 0.7);
    const dss = clamp(ds, 0.8, L - 0.8);
    door(H, fM_, dss, floor, sp.doorW, sp.doorH, sp.door, dc, trim, 1);
    doorUT = [Mr.u0 + dss, Mr.t0];
    if (sp.verandah === 'hood' || true) {
      const hy = floor + sp.doorH + 0.25;
      boxF(H, SB.plain, fM_, dss - 0.85, dss + 0.85, 0, 1.0, hy, hy + 0.12, R() < 0.5 ? trim : CONCRETE, FR | LF | RT | TP | BT);
      if (R() < 0.6) for (const s of [dss - 0.75, dss + 0.75]) boxF(H, DB.plain, fM_, s - 0.03, s + 0.03, 0.88, 0.94, floor, hy, DARK, FR | BK | LF | RT);
      boxF(H, DB.plain, fM_, dss - 0.85, dss + 0.85, 0, 1.0, floor - 0.25, floor, CONCRETE, FR | LF | RT | TP);
      foot = steps(H, fM_, dss, 1.2, floor, 1.0, CONCRETE);
    }
    const ws = [];
    for (const s of [L * 0.18, L * 0.5, L * 0.82]) if (Math.abs(s - dss) > 1.5 && s > 0.9 && s < L - 0.9) ws.push(s);
    for (const s of ws.slice(0, 2)) win(H, fM_, s, sillY, Math.min(sp.winW, 1.8), wH, sp.win, trim, frontLvl);
    if (sp.storeys === 2) for (const s of [L * 0.3, L * 0.7]) win(H, fM_, s, floor2 + 0.7, sp.winW, 1.6, sp.win, trim, frontLvl);
  }
  skirt(H, fM_, 0, fM_.L, floor, trim);
  // ---- side + rear windows ----
  let budget = LITE ? 6 : 9;
  const sideWin = sp.win === 'case3' ? 'case' : sp.win === 'twin' ? 'sash' : sp.win;
  for (const p of all) {
    const fs = rectFaces(p.w);
    for (const f of fs) {
      if (f.side === 'F' || p.abs[f.side] || (f.side === 'L' && p.party.L) || (f.side === 'R' && p.party.R) || f.L < 2.2 || budget <= 0) continue;
      const isRear = f.side === 'B', isLean = p === rear && rear.lean;
      const step = isRear ? 4.2 : 3.4, n = Math.min(isRear ? 2 : 4, Math.floor((f.L - 0.8) / step) + 1);
      for (let i = 0; i < n && budget > 0; i++) {
        if (R() < 0.18) continue;
        const s = f.L * (i + 0.5) / n, kind = isRear || isLean ? (R() < 0.4 ? 'small' : R() < 0.5 ? 'alum' : sideWin) : sideWin;
        const w = kind === 'small' ? 0.6 : kind === 'alum' ? 1.2 : kind === 'case' ? 1.2 : kind === 'state' ? 1.2 : sp.winW, h = kind === 'small' ? 0.6 : kind === 'alum' ? 1.1 : wH;
        const yb = kind === 'small' ? floor + 1.5 : sillY;
        if (yb + h > (isLean ? top - 0.6 : top - 0.2)) continue;
        win(H, f, s, yb, w, h, kind, trim, isRear ? 0 : 1); budget--;
        if (sp.storeys === 2 && !isLean) { win(H, f, s, floor2 + 0.7, w, Math.min(h, 1.6), kind, trim, isRear ? 0 : 1); }
      }
    }
  }
  // ---- downpipes at the front corners ----
  if (!LITE) for (const s of [0, fM_.L]) if (!(s === 0 && party.L) && !(s > 0 && party.R)) downpipe(H, H.FP(fM_, s + (s ? -0.12 : 0.12), over - 0.05, 0), main.yE - 0.1, gutC);
  // ---- site ----
  site(H, { fence: sp.fence, fenceC: sp.fence === 'picket' ? (R() < 0.7 ? trim : DARK) : sp.fence === 'block' ? wc : null, letterbox: true, shrubs: true,
    pathC: type === 'bungalow' && R() < 0.5 ? col('#8a5a46') : CONCRETE }, doorUT, foot);
  return top;
}
function skirt(H, f, s0, s1, floor, trim) {
  const g0 = (() => { const p = H.FP(f, s0, 0, 0); return heightAt(p[0], p[2]); })(), g1 = (() => { const p = H.FP(f, s1, 0, 0); return heightAt(p[0], p[2]); })();
  const lo = Math.min(g0, g1);
  if (floor - lo < 0.35) return;
  const n = Math.max(1, Math.round((s1 - s0) / 2.4));
  for (let i = 0; i < n; i++) atQ(H, H.d.atlas, f, s0 + (s1 - s0) * i / n, s0 + (s1 - s0) * (i + 1) / n, lo - 0.3, floor - 0.08, 0.02, 'skirt', trim);
}
// Exposed rafters under bungalow eaves: soffit strips textured with rafter tails.
function soffits(H, roof, top, d) {
  if (LITE) return;
  for (const [A, B, n] of roof.eaves) {
    const L = Math.hypot(B[0] - A[0], B[2] - A[2]); if (L < 1) continue;
    const k = Math.max(1, Math.round(L / 2.4));
    for (let i = 0; i < k; i++) {
      const a = i / k, b = (i + 1) / k, P = (t, dd, y) => [A[0] + (B[0] - A[0]) * t - n[0] * dd, y, A[2] + (B[2] - A[2]) * t - n[1] * dd];
      atQ2(H.d.atlas, P(a, 0, roof.yE - 0.02), P(b, 0, roof.yE - 0.02), P(b, d, top - 0.02), P(a, d, top - 0.02), 'rafter');
    }
  }
}
function atQ2(b, A, B, Cc, D, reg, cl = WHITE) { q(b, A, B, Cc, D, cl, hUV(reg)); }

// Irregular footprints: walls follow the real outline, flat roof over it, pitched roofs over the rectangles.
function buildPolyHouse(H, type, sp) {
  const { S, R, ctx } = H;
  const wc = ctx.own ? { r: ctx.own.r, g: ctx.own.g, b: ctx.own.b } : col(pickW(R, wallPal(type)));
  const trim = col(pickW(R, TRIM)), dc = col(pick(R, DOORS));
  const rc = ctx.roofCol ? { r: ctx.roofCol.r, g: ctx.roofCol.g, b: ctx.roofCol.b } : col(pick(R, ROOF_IRON));
  const floor = Math.max(ctx.gMax + 0.2, H.gAt(0, 0) + rr(R, sp.raise)), top = floor + rr(R, sp.stud);
  const pr = S.pr, wallM = sp.wall;
  let frontBest = null;
  for (let i = 0; i < pr.length; i++) {
    const [ua, ta] = pr[i], [ub, tb] = pr[(i + 1) % pr.length], L = Math.hypot(ub - ua, tb - ta);
    if (L < 0.05) continue;
    const f = face(ua, ta, (ub - ua) / L, (tb - ta) / L, L);
    wallQ(H, H.s[wallM], f, 0, L, ctx.base, top, top, wc, TILE[wallM], floor);
    if (f.nt < -0.8 && L > 2 && (!frontBest || ta + tb < frontBest.t * 2 + 0.5 || L > frontBest.L * 1.5)) frontBest = { f, L, t: (ta + tb) / 2 };
    if (L > 2.4 && f.nt > -0.8) win(H, f, L / 2, floor + sp.sill, Math.min(sp.winW, L - 1.2), sp.winH, sp.win === 'twin' ? 'sash' : sp.win === 'case3' ? 'case' : sp.win, trim, 0);
  }
  const ptsW = pr.map(([u, t]) => { const p = H.P(u, t, 0); return [p[0], p[2]]; });
  flatPoly(H.s.iron, ptsW, top + 0.02, mul(rc, 0.9), 1);
  const tanP = Math.tan(sp.pitch[0] * Math.PI / 180);
  let ry = top;
  for (const p of S.parts.slice(0, 2)) {
    if ((p.u1 - p.u0) < 2.5 || (p.t1 - p.t0) < 2.5) continue;
    let tp = tanP; if (ctx.lid) tp = clamp((ctx.gMid + ctx.lid[1] - top) / (Math.min(p.u1 - p.u0, p.t1 - p.t0) / 2), tanP * 0.6, tanP * 1.4);
    const rf = roofHip(H, H.s.iron, p, top, tp, 0.25, rc, 'iron', null); ry = Math.max(ry, rf.yR);
    for (const [A, B, n] of rf.eaves) gutter(H.d.plain, A, B, n, trim);
  }
  let foot = null, doorUT = [0, 0];
  if (frontBest) {
    const f = frontBest.f, s = f.L * (R() < 0.5 ? 0.3 : 0.7);
    door(H, f, s, floor, sp.doorW, sp.doorH, sp.door, dc, trim, 1);
    win(H, f, s < f.L / 2 ? f.L * 0.72 : f.L * 0.28, floor + sp.sill, Math.min(sp.winW * 1.4, f.L * 0.35), sp.winH, sp.win, trim, 2);
    foot = steps(H, f, s, 1.1, floor, 0.05, CONCRETE);
    doorUT = [f.u + f.du * s, f.t + f.dt * s];
  }
  site(H, { fence: sp.fence, letterbox: true, shrubs: true }, doorUT, foot);
  H.mode = 'poly';
  return top;
}

// ---------- modern townhouse (2000s+) ----------
function buildModern(H) {
  const { S, R, ctx } = H;
  const lid = ctx.lid, flat = lid ? lid[1] - lid[0] < 0.55 : R() < 0.5;
  const two = ctx.lv >= 2 || (lid && lid[1] > 6.3) || (!lid && R() < 0.6);
  const n = ctx.lv >= 3 || (lid && lid[1] > 9.3) ? 3 : two ? 2 : 1;
  const floor = Math.max(ctx.gMax + 0.12, H.gAt(0, 0) + 0.15), ff = 2.9;
  let top = floor + n * ff;
  if (lid) top = clamp(ctx.gMid + lid[1] - (flat ? 0.05 : 0.9), floor + 2.5, floor + n * ff + 1.2);
  const cU = col(pickW(R, PAL.modern)), cL = col(pickW(R, PAL.modern2));
  const upMat = pickW(R, [['vboard', 5], ['panel', 2], ['wb2', 2]]), loMat = pickW(R, [['panel', 4], ['block', 3], ['brick', 1.2], ['rc', 2]]);
  const rc = ctx.roofCol ? { r: ctx.roofCol.r, g: ctx.roofCol.g, b: ctx.roofCol.b } : col(pick(R, ['#3a3d40', '#5d6366', '#8a8f93']));
  const SB = H.s, DB = H.d, split = n > 1 ? floor + ff : top;
  const poly = S.quality < 0.85;
  const rects = poly ? [] : S.parts.map(p => ({ ...p }));
  const face0 = [];
  const wallsOf = (f, s0, s1, yTop0, yTop1, k) => {
    const mLo = k % 2 ? upMat : loMat, mUp = k % 2 ? loMat : upMat, cLo = k % 2 ? cU : cL, cUp = k % 2 ? cL : cU;
    const lo = Math.min(split, yTop0, yTop1);
    wallQ(H, SB[mLo], f, s0, s1, ctx.base, lo, lo, mLo === 'brick' ? WHITE : cLo, TILE[mLo], floor);
    if (Math.max(yTop0, yTop1) > lo + 0.05) wallQ(H, SB[mUp], f, s0, s1, lo, Math.max(lo, yTop0), Math.max(lo, yTop1), cUp, TILE[mUp], floor);
  };
  if (poly) {
    const pr = S.pr;
    for (let i = 0; i < pr.length; i++) {
      const [ua, ta] = pr[i], [ub, tb] = pr[(i + 1) % pr.length], L = Math.hypot(ub - ua, tb - ta); if (L < 0.05) continue;
      const f = face(ua, ta, (ub - ua) / L, (tb - ta) / L, L);
      wallsOf(f, 0, L, top + 0.35, top + 0.35, i === 0 ? 1 : 0);
      if (f.nt < -0.75 && L > 2.5) face0.push(f); else if (L > 2.2) for (let k = 0; k < n; k++) win(H, f, L / 2, floor + k * ff + 0.9, Math.min(1.4, L - 1), 1.2, 'alum', WHITE, 0);
    }
    const ptsW = pr.map(([u, t]) => { const p = H.P(u, t, 0); return [p[0], p[2]]; });
    flatPoly(SB.memb, ptsW, top, rc, 2);
    for (let i = 0; i < pr.length; i++) {              // parapet cap
      const [ua, ta] = pr[i], [ub, tb] = pr[(i + 1) % pr.length], L = Math.hypot(ub - ua, tb - ta); if (L < 0.3) continue;
      const f = face(ua, ta, (ub - ua) / L, (tb - ta) / L, L);
      boxF(H, DB.plain, f, 0, L, -0.2, 0.04, top + 0.35, top + 0.42, col('#8a8d8f'), FR | TP);
    }
    H.mode = 'poly';
  } else {
    rects.forEach((p, k) => {
      const wr = { u0: p.u0 + 0.05, u1: p.u1 - 0.05, t0: p.t0 + 0.05, t1: p.t1 - 0.05 };
      const myTop = k === 0 ? top : top - (R() < 0.6 ? ff : 0.6);
      const roofT = flat ? 'flat' : pickW(R, [['mono', 6], ['gable', 2]]);
      const hiFront = R() < 0.5, mTan = 0.14, span = wr.t1 - wr.t0;
      const topAt = roofT === 'mono' ? (u, t) => myTop + (hiFront ? (wr.t1 - t) : (t - wr.t0)) * mTan - span * mTan * 0.5 : () => myTop + (roofT === 'flat' ? 0.35 : 0);
      for (const f of rectFaces(wr)) {
        const a = [f.u, f.t], b = [f.u + f.du * f.L, f.t + f.dt * f.L];
        wallsOf(f, 0, f.L, topAt(a[0], a[1]), topAt(b[0], b[1]), k + (f.side === 'F' ? 0 : f.side === 'L' || f.side === 'R' ? 1 : 0));
        if (f.side === 'F' && k === 0) face0.push(f);
        else if (f.side !== 'F' && f.L > 2.2) {
          const nn = Math.min(2, Math.floor(f.L / 3.2) + 1);
          for (let j = 0; j < nn; j++) for (let lv = 0; lv < Math.max(1, Math.round((myTop - floor) / ff)); lv++) {
            const s = f.L * (j + 0.5) / nn, yb = floor + lv * ff + 0.9;
            if (yb + 1.2 < Math.min(topAt(...a), topAt(...b)) - 0.1) win(H, f, s, yb, f.side === 'B' ? 1.8 : 1.2, f.side === 'B' ? 1.4 : 1.1, f.side === 'B' ? 'glaz2' : 'alum', WHITE, 0);
          }
        }
      }
      if (roofT === 'flat') {
        const ptsW = [[wr.u0, wr.t0], [wr.u1, wr.t0], [wr.u1, wr.t1], [wr.u0, wr.t1]].map(([u, t]) => { const p = H.P(u, t, 0); return [p[0], p[2]]; });
        flatPoly(SB.memb, ptsW, myTop, rc, 2);
        for (const f of rectFaces(wr)) boxF(H, DB.plain, f, -0.02, f.L + 0.02, -0.2, 0.04, myTop + 0.35, myTop + 0.42, col('#8a8d8f'), FR | TP);
      } else if (roofT === 'mono') {
        const ov = 0.3, y = (t) => myTop + (hiFront ? (wr.t1 - t) : (t - wr.t0)) * mTan - span * mTan * 0.5;
        const t0 = wr.t0 - ov, t1 = wr.t1 + ov, u0 = wr.u0 - ov, u1 = wr.u1 + ov;
        quad4(SB.iron, H.P(u0, t0, y(t0)), H.P(u1, t0, y(t0)), H.P(u1, t1, y(t1)), H.P(u0, t1, y(t1)), [u0, t0], [u1, t0], [u1, t1], [u0, t1], rc);
        const ft = rectFaces({ u0, u1, t0, t1 });
        for (const f of ft) { const yy0 = y(f.t), yy1 = y(f.t + f.dt * f.L); boxF(H, DB.plain, f, 0, f.L, -0.02, 0.03, Math.min(yy0, yy1) - 0.22, Math.min(yy0, yy1), DARK, FR); }
      } else {
        const g = roofGable(H, SB.iron, wr, myTop, 0.32, 0.25, 0.25, rc, 'iron', 't', { mat: upMat, col: cU, yRef: floor });
        for (const [A, B, nn] of g.eaves) gutter(DB.plain, A, B, nn, DARK);
      }
    });
  }
  // street front: garage / door / big glazing / balcony
  let doorUT = [0, 0], foot = null;
  const f = face0.sort((a, b) => b.L - a.L)[0];
  if (f) {
    const L = f.L, near = S.ri.d - S.ri.w / 2 < 9;
    let s = 0.9;
    if (near && L > 5 && R() < 0.65) {
      const gw = Math.min(2.7, L * 0.45), gs = R() < 0.5 ? 0.3 + gw / 2 : L - 0.3 - gw / 2;
      atQ(H, SB.atlas, f, gs - gw / 2, gs + gw / 2, Math.max(floor - 0.1, H.gAt(f.u + f.du * gs, f.t) - 0.05), floor + 2.15, 0.03, 'garage', mul(cL, 1.0));
      boxF(H, DB.plain, f, gs - gw / 2 - 0.1, gs + gw / 2 + 0.1, 0, 0.12, floor + 2.15, floor + 2.3, DARK);
      s = gs < L / 2 ? gs + gw / 2 + 0.9 : gs - gw / 2 - 0.9;
    } else {
      s = R() < 0.5 ? 0.9 : L - 0.9;
      const ws = s < L / 2 ? (L + s + 0.6) / 2 : (s - 0.6) / 2, ww = Math.min(2.6, Math.abs(ws - s) * 1.5 - 0.4);
      if (ww > 1.0) win(H, f, ws, floor + 0.05, ww, 2.1, 'slider', WHITE, 0);
    }
    s = clamp(s, 0.6, L - 0.6);
    door(H, f, s, floor, 1.0, 2.2, 'dMod', col(pick(R, ['#2a2c2d', '#8a5a3a', '#e8e6e0', '#3d5f8a', '#c9952a'])), WHITE, 0);
    boxF(H, SB.plain, f, s - 0.8, s + 0.8, 0, 0.9, floor + 2.35, floor + 2.47, DARK, FR | LF | RT | TP | BT);   // entry canopy
    foot = steps(H, f, s, 1.1, floor, 0.0, CONCRETE);
    doorUT = [f.u + f.du * s, f.t + f.dt * s];
    for (let k = 1; k < n; k++) {
      const yb = floor + k * ff;
      if (k === 1 && L > 4 && R() < 0.55) {                   // balcony with glass / steel balustrade
        const b0 = L * 0.18, b1 = L * 0.82;
        boxF(H, SB.plain, f, b0, b1, 0, 1.2, yb - 0.2, yb, col('#9a9c9c'), FR | LF | RT | TP | BT);
        const reg = R() < 0.6 ? 'glassbal' : 'rail';
        atQ(H, DB.atlas, f, b0, b1, yb, yb + 1.0, 1.18, reg);
        win(H, f, L / 2, yb + 0.02, Math.min(3, L * 0.5), 2.1, 'slider', WHITE, 0);
      } else {
        const m = L > 6 ? 2 : 1;
        for (let j = 0; j < m; j++) win(H, f, L * (j + 0.5) / m, yb + 0.5, Math.min(2.4, L / m - 0.8), 1.7, j % 2 ? 'glaz2' : 'glaz', WHITE, 0);
      }
    }
  }
  site(H, { fence: pickW(R, [['slat', 4], [null, 3], ['block', 2]]), fenceC: WHITE, letterbox: true, shrubs: R() < 0.5 }, doorUT, foot);
  return top;
}

// ---------- 1960s–80s flats / ex-council blocks ----------
function buildFlats(H) {
  const { S, R, ctx } = H;
  const lid = ctx.lid, ff = 2.75;
  const n = clamp(ctx.lv >= 2 ? ctx.lv : lid ? Math.round((lid[1] - 0.8) / ff) : 2, 2, 4);
  const floor = Math.max(ctx.gMax + 0.12, H.gAt(0, 0) + 0.15);
  const flat = lid ? lid[1] - lid[0] < 0.7 : R() < 0.4;
  const top = lid ? clamp(ctx.gMid + lid[1] - (flat ? 0.1 : 0.3 * Math.min(S.parts[0].u1 - S.parts[0].u0, S.parts[0].t1 - S.parts[0].t0) / 2), floor + n * ff - 1.2, floor + n * ff + 0.8) : floor + n * ff;
  const mat = pickW(R, [['brick', 4], ['block', 3], ['rc', 2]]), wc = mat === 'brick' ? mixc(WHITE, col('#d8c0a8'), 0.3) : col(pickW(R, PAL.flats));
  const rc = ctx.roofCol ? { r: ctx.roofCol.r, g: ctx.roofCol.g, b: ctx.roofCol.b } : col(pick(R, ROOF_TILE));
  const SB = H.s, DB = H.d, wk = 1.35;
  const M = { ...S.parts[0] };
  if (S.quality < 0.78 || (M.u1 - M.u0) < 6 || (M.t1 - M.t0) < 6) { H.mode = 'poly'; return buildModern(H); }
  const front = M.t0 + wk;                                   // walkway zone inside the outline
  const Wr = { u0: M.u0 + 0.05, u1: M.u1 - 0.05, t0: front, t1: M.t1 - 0.05 };
  for (const f of rectFaces(Wr)) wallQ(H, SB[mat], f, 0, f.L, ctx.base, top + (flat ? 0.4 : 0), top + (flat ? 0.4 : 0), wc, TILE[mat], floor);
  for (const p of S.parts.slice(1)) {                        // extra wings: same block
    const w2 = { u0: p.u0 + 0.05, u1: p.u1 - 0.05, t0: p.t0 + 0.05, t1: p.t1 - 0.05 };
    for (const f of rectFaces(w2)) wallQ(H, SB[mat], f, 0, f.L, ctx.base, top - ff, top - ff, wc, TILE[mat], floor);
    flatPoly(SB.memb, [[w2.u0, w2.t0], [w2.u1, w2.t0], [w2.u1, w2.t1], [w2.u0, w2.t1]].map(([u, t]) => { const q2 = H.P(u, t, 0); return [q2[0], q2[2]]; }), top - ff, col('#8a8a86'));
  }
  if (flat) {
    flatPoly(SB.memb, [[M.u0, M.t0], [M.u1, M.t0], [M.u1, M.t1], [M.u0, M.t1]].map(([u, t]) => { const q2 = H.P(u, t, 0); return [q2[0], q2[2]]; }), top, col('#8f8f8a'));
    boxF(H, SB.plain, rectFaces(Wr)[0], -0.05, Wr.u1 - Wr.u0 + 0.05, 0, wk, top - 0.3, top + 0.1, wc, FR | LF | RT | BT);
  } else {
    const tk = roofKind(ctx.roofCol) === 'red' || R() < 0.5 ? 'tile' : 'iron';
    const hr = roofHip(H, SB[tk], { u0: Wr.u0, u1: Wr.u1, t0: front - wk + 0.4, t1: Wr.t1 }, top, 0.3, 0.5, rc, tk, null); H.ridgeY = hr.yR;
    for (const [A, B, nn] of hr.eaves) gutter(DB.plain, A, B, nn, col('#7a7d80'));
  }
  // walkways, doors, windows
  const fF = rectFaces(Wr)[0], L = fF.L, bays = Math.max(2, Math.round(L / 3.4)), bw = L / bays, slab = col('#b5b1a8');
  const stairS1 = L - 0.2, stairLen = 3.6, stairS0 = stairS1 - stairLen;
  for (let k = 0; k < n; k++) {
    const yb = floor + k * ff;
    for (let i = 0; i < bays; i++) {
      const s = bw * (i + 0.5), isDoor = i % 2 === 0 && s < stairS0 - 0.6;
      if (isDoor) door(H, fF, s - 0.5, yb, 0.85, 2.05, 'dFlat', col(pick(R, ['#3d5f8a', '#9e231b', '#2e5a3a', '#c9952a', '#e8e6e0'])), WHITE, 0);
      win(H, fF, isDoor ? s + 0.55 : s, yb + 0.95, isDoor ? 1.0 : 1.6, 1.2, R() < 0.5 ? 'alum' : 'alum2', WHITE, k === 0 ? 1 : 0);
    }
    if (k > 0) {
      boxF(H, SB.plain, fF, -0.05, stairS0 - 0.05, 0, wk, yb - 0.22, yb, slab, FR | TP | BT | LF);
      strip(H, DB.atlas, fF, 0, stairS0 - 0.05, yb, yb + 1.0, wk - 0.05, 'rail', 2.0, col('#e8e8e4'));
      // dog-leg stair up to this level: outer lane to the half landing, inner lane back to the walkway
      const yl = yb - ff, mid = yl + ff / 2;
      const flight = (o0, o1, sa, sb, ya, yb2) => {
        const P = (s, o, y) => H.FP(fF, s, o, y), nst = Math.max(4, Math.round((yb2 - ya) / 0.18));
        q(SB.plain, P(sa, o0, ya - 0.2), P(sb, o0, yb2 - 0.2), P(sb, o1, yb2 - 0.2), P(sa, o1, ya - 0.2), slab);
        q(SB.plain, P(sa, o1, ya - 0.2), P(sb, o1, yb2 - 0.2), P(sb, o1, yb2), P(sa, o1, ya), slab);
        if (!LITE) for (let j = 0; j < nst; j++) {
          const s0 = sa + (sb - sa) * j / nst, s1 = sa + (sb - sa) * (j + 1) / nst, y = ya + (yb2 - ya) * (j + 1) / nst;
          boxF(H, DB.plain, fF, Math.min(s0, s1), Math.max(s0, s1), o0, o1, y - 0.18, y, slab, FR | TP);
        }
        const ra = P(sa, o1, ya + 1.0), rb = P(sb, o1, yb2 + 1.0);
        q(DB.atlas, P(sa, o1, ya), P(sb, o1, yb2), rb, ra, col('#e8e8e4'), hUV('rail'));
      };
      flight(0.65, wk, stairS0, stairS1 - 1.0, yl, mid);
      boxF(H, SB.plain, fF, stairS1 - 1.0, stairS1, 0.05, wk, mid - 0.2, mid, slab, FR | TP | BT | RT);
      flight(0.05, 0.65, stairS1 - 1.0, stairS0, mid, yb);
    }
  }
  // side + rear windows
  for (const f of rectFaces(Wr).slice(1)) {
    const nb = Math.min(4, Math.max(1, Math.round(f.L / 3.6)));
    for (let k = 0; k < n; k++) for (let i = 0; i < nb; i++) win(H, f, f.L * (i + 0.5) / nb, floor + k * ff + 0.95, f.side === 'B' ? 1.6 : 1.1, 1.2, f.side === 'B' ? 'alum2' : 'alum', WHITE, 0);
  }
  site(H, { fence: pickW(R, [['block', 3], ['brick', 2], [null, 3], ['hedge', 1]]), fenceC: wc, letterbox: false, shrubs: true }, [(M.u0 + M.u1) / 2, M.t0], null);
  return top;
}

// ---------- sheds, garages, sleepouts ----------
function buildShed(H) {
  const { S, R, ctx } = H;
  const M = S.parts[0], W = { u0: M.u0 + 0.12, u1: M.u1 - 0.12, t0: M.t0 + 0.12, t1: M.t1 - 0.12 };
  if (W.u1 - W.u0 < 1 || W.t1 - W.t0 < 1) return null;
  const near = S.ri.d - S.ri.w / 2 < 8 && S.facing, wide = W.u1 - W.u0;
  const garage = near && wide >= 2.6 && wide < 8 && r2(R) < 0.85;
  const P = ctx.lid ? ctx.lid[1] : 2.6;
  const floor = ctx.gMax + 0.05, top = floor + clamp(P - (garage ? 0.5 : 0.4), 2.0, 2.7);
  const mat = garage ? pickW(R, [['block', 3], ['wb2', 3], ['iron', 2], ['vboard', 1]]) : pickW(R, [['iron', 4], ['wb2', 4], ['vboard', 1.5]]);
  const wc = mat === 'iron' ? col(pick(R, ['#9da3a6', '#b5b8b6', '#6f7f6a', '#8a3a2e', '#c9c6bc'])) : col(pickW(R, PAL.shed));
  const rc = ctx.roofCol ? { r: ctx.roofCol.r, g: ctx.roofCol.g, b: ctx.roofCol.b } : col(pick(R, ROOF_IRON));
  const SB = H.s, mono = R() < 0.55, mTan = 0.12, span = W.t1 - W.t0;
  const topAt = mono ? (u, t) => top - (t - W.t0) * mTan : () => top;
  const tk = mat === 'iron' ? [1, 1.5] : TILE[mat];
  for (const f of rectFaces(W)) {
    const a = [f.u, f.t], b = [f.u + f.du * f.L, f.t + f.dt * f.L];
    wallQ(H, SB[mat], f, 0, f.L, ctx.base, topAt(...a), topAt(...b), wc, tk, floor);
  }
  if (mono) {
    const ov = 0.2, y = t => top - (t - W.t0) * mTan;
    quad4(SB.iron, H.P(W.u0 - ov, W.t0 - ov, y(W.t0 - ov)), H.P(W.u1 + ov, W.t0 - ov, y(W.t0 - ov)), H.P(W.u1 + ov, W.t1 + ov, y(W.t1 + ov)), H.P(W.u0 - ov, W.t1 + ov, y(W.t1 + ov)),
      [W.u0, 0], [W.u1, 0], [W.u1, span], [W.u0, span], rc);
  } else roofGable(H, SB.iron, W, top, 0.45, 0.2, 0.15, rc, 'iron', 't', { mat, col: wc, yRef: floor });
  const f = rectFaces(W)[0], L = f.L;
  if (garage) {
    const gw = Math.min(L - 0.4, L > 5.6 ? 4.8 : 2.5), reg = R() < 0.6 ? 'garage' : 'gdoor';
    atQ(H, SB.atlas, f, L / 2 - gw / 2, L / 2 + gw / 2, floor - 0.1, floor + Math.min(2.1, top - floor - 0.15), 0.03, reg, reg === 'garage' ? mixc(WHITE, wc, 0.3) : wc);
    const p0 = H.FP(f, L / 2, 0.3, 0), ri = roadInfo(p0[0], p0[2]);
    if (ri.d - ri.w / 2 > 3.5) {                              // concrete driveway apron toward the road
      const len = Math.min(8, ri.d - ri.w / 2 - 2.6), b = H.d.plain;
      for (let i = 0; i < 2; i++) { const o0 = len * i / 2, o1 = len * (i + 1) / 2, A = H.FP(f, L / 2 - gw / 2, o0, 0), B = H.FP(f, L / 2 + gw / 2, o0, 0), C2 = H.FP(f, L / 2 + gw / 2, o1, 0), D = H.FP(f, L / 2 - gw / 2, o1, 0);
        for (const p of [A, B, C2, D]) p[1] = heightAt(p[0], p[2]) + 0.05; q(b, A, B, C2, D, CONCRETE); }
    }
  } else {
    door(H, f, L * (R() < 0.5 ? 0.3 : 0.7), floor, 0.8, Math.min(2.0, top - floor - 0.15), 'dShed', wc, WHITE, 0);
    const sf = rectFaces(W)[1]; if (sf.L > 1.6) win(H, sf, sf.L / 2, floor + 1.1, 0.7, 0.7, R() < 0.5 ? 'small' : 'case', WHITE, 0);
  }
  return top;
}
const r2 = R => R();

// ---------- entry ----------
const BUILDERS = { shed: buildShed, flats: buildFlats, modern: buildModern };
export function buildHouse(r, ctx) {
  let S;
  try { S = analyse(r); } catch (e) { houseStats.fail++; return null; }
  if (!S) return null;
  const type = classifyHouse(r, ctx, S);
  const R = rng(seedOf(r.id, 2));
  const H = mkH(r, ctx, S, R); H.nb = S.nb; H.mode = S.quality >= 0.72 ? 'rect' : 'poly';
  const keys = Object.values(H.s), dkeys = Object.values(H.d);
  const lens = [...keys, ...dkeys].map(b => [b, b.p.length, b.u.length]);
  const s0 = keys.reduce((a, b) => a + b.p.length, 0), d0 = dkeys.reduce((a, b) => a + b.p.length, 0);
  let top = null;
  try { top = BUILDERS[type] ? BUILDERS[type](H) : buildTimber(H, type); }
  catch (e) { houseStats.fail++; if (houseStats.fail < 5) console.warn('house build failed', r.id, type, e); top = null; }
  if (top == null || !isFinite(top)) {                       // roll back anything half-built, fall back to the generic house
    for (const [b, pl, ul] of lens) { b.p.length = pl; b.n.length = pl; b.c.length = pl; b.u.length = ul; }
    houseStats.nulls++; return null;
  }
  if (globalThis.__houseCheck) globalThis.__houseCheck(r, ctx, S, type, top, lens, H);
  const ds = keys.reduce((a, b) => a + b.p.length, 0) - s0, dd = dkeys.reduce((a, b) => a + b.p.length, 0) - d0;
  houseStats.n++; houseStats.types[type] = (houseStats.types[type] || 0) + 1;
  houseStats.shell[type] = (houseStats.shell[type] || 0) + ds / 9; houseStats.detail[type] = (houseStats.detail[type] || 0) + dd / 9;
  houseStats.modes[H.mode] = (houseStats.modes[H.mode] || 0) + 1;
  return top;
}
