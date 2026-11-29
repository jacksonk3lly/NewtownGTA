import * as THREE from 'three';
import { canvasTex } from './render.js';

// ================= Seeded RNG + tiny software raster =================
// Textures are painted per pixel into a float buffer (seeded, so identical on every load), then put on the
// canvas in one go. Everything wraps, so features crossing an edge tile seamlessly. Features are >= 2 px
// so they survive nearest filtering in the PSX pass.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const sm = t => t * t * (3 - 2 * t);
export const ramp = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
export class Px {
  constructor(w, h, seed = 1) { this.w = w; this.h = h; this.d = new Float32Array(w * h * 3); this.r = rng(seed); }
  R(a = 1, b) { const v = this.r(); return b === undefined ? v * a : a + v * (b - a); }
  pick(arr) { return arr[Math.floor(this.r() * arr.length)]; }
  k(x, y) {
    const { w, h } = this; x = Math.floor(x) % w; y = Math.floor(y) % h;
    if (x < 0) x += w; if (y < 0) y += h; return (y * w + x) * 3;
  }
  fill(c) { const d = this.d; for (let q = 0; q < d.length; q += 3) { d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; } return this; }
  dot(x, y, c, a = 1) { const d = this.d, q = this.k(x, y); d[q] += (c[0] - d[q]) * a; d[q + 1] += (c[1] - d[q + 1]) * a; d[q + 2] += (c[2] - d[q + 2]) * a; }
  mulPx(x, y, f) { const d = this.d, q = this.k(x, y); d[q] *= f; d[q + 1] *= f; d[q + 2] *= f; }
  rect(x, y, w, h, c, a = 1) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, c, a);
    return this;
  }
  mul(x, y, w, h, f) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.mulPx(i, j, typeof f === 'function' ? f(i - x, j - y) : f);
    return this;
  }
  // per-pixel paint: fn(x, y, rgbOut) may modify rgbOut in place
  map(x, y, w, h, fn) {
    const c = [0, 0, 0], d = this.d;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const q = this.k(i, j); c[0] = d[q]; c[1] = d[q + 1]; c[2] = d[q + 2];
      fn(i - x, j - y, c, i, j); d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2];
    }
    return this;
  }
  // soft-edged disc; hard = fraction of radius at full alpha
  blob(cx, cy, r, c, a = 1, hard = 0.4, nz) {
    for (let j = Math.floor(cy - r); j <= cy + r; j++) for (let i = Math.floor(cx - r); i <= cx + r; i++) {
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r; if (d >= 1) continue;
      let al = a * Math.min(1, (1 - d) / (1 - hard)); if (nz) al *= nz[this.k(i, j) / 3];
      this.dot(i, j, c, al);
    }
  }
  // stroke a line by stamping th x th squares
  line(x0, y0, x1, y1, th, c, a = 1) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const seen = new Set();
    for (let s = 0; s <= n; s++) {
      const x = Math.round(x0 + (x1 - x0) * s / n - th / 2), y = Math.round(y0 + (y1 - y0) * s / n - th / 2);
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) { const q = this.k(x + i, y + j); if (seen.has(q)) continue; seen.add(q); this.dot(x + i, y + j, c, a); }
    }
  }
  // drip / water streak running down from (x, y), fading out
  streak(x, y, len, w, c, a) {
    let wx = x;
    for (let t = 0; t < len; t++) {
      if (this.r() < 0.08) wx += this.r() < 0.5 ? -1 : 1;
      const f = 1 - t / len; this.rect(wx, y + t, w, 1, c, a * f * (0.6 + 0.4 * this.r()));
    }
  }
  // wandering crack, optionally branching
  crack(x, y, ang, len, th, c, a, branch = 0.04, wig = 0.45) {
    const a0 = ang;
    for (let s = 0; s < len; s += 2) {
      const nx = x + Math.cos(ang) * 2, ny = y + Math.sin(ang) * 2;
      this.line(x, y, nx, ny, th, c, a); x = nx; y = ny; ang += (this.r() - 0.5) * wig + (a0 - ang) * 0.08;
      if (this.r() < branch && len > 20) this.crack(x, y, ang + (this.r() < 0.5 ? 1 : -1) * (0.6 + this.r()), (len - s) * 0.45, Math.max(2, th - 1), c, a * 0.8, branch * 0.5, wig);
    }
  }
  // tileable fractal value noise in [0, 1]; cx, cy = coarsest cell size in px
  noise(cx, cy = cx, oct = 3) {
    const { w, h } = this, out = new Float32Array(w * h);
    let gx = Math.max(1, Math.round(w / cx)), gy = Math.max(1, Math.round(h / cy)), amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      const L = new Float32Array(gx * gy); for (let i = 0; i < L.length; i++) L[i] = this.r();
      for (let y = 0; y < h; y++) {
        const fy = y / h * gy, y0 = Math.floor(fy), ty = sm(fy - y0), r0 = (y0 % gy) * gx, r1 = ((y0 + 1) % gy) * gx;
        for (let x = 0; x < w; x++) {
          const fx = x / w * gx, x0 = Math.floor(fx), tx = sm(fx - x0), x1 = (x0 + 1) % gx;
          const a = L[r0 + x0] + (L[r0 + x1] - L[r0 + x0]) * tx, b = L[r1 + x0] + (L[r1 + x1] - L[r1 + x0]) * tx;
          out[y * w + x] += (a + (b - a) * ty) * amp;
        }
      }
      tot += amp; amp *= 0.5; gx = Math.min(w, gx * 2); gy = Math.min(h, gy * 2);
    }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }
  // multiply everything by a noise field: f = lo + (hi - lo) * n
  grime(n, lo, hi) { const d = this.d; for (let p = 0, q = 0; p < n.length; p++, q += 3) { const f = lo + (hi - lo) * n[p]; d[q] *= f; d[q + 1] *= f; d[q + 2] *= f; } return this; }
  // per-2px-block grain, the PSX "dirty pixel" look
  grain(amt, block = 2) {
    for (let y = 0; y < this.h; y += block) for (let x = 0; x < this.w; x += block) this.mul(x, y, block, block, 1 + (this.r() - 0.5) * amt);
    return this;
  }
  put(g) {
    const { w, h, d } = this, im = g.createImageData && g.createImageData(w, h);
    if (!im || !im.data || im.data.length !== w * h * 4) {                         // no pixel access: flat average colour
      let r = 0, gg = 0, b = 0; for (let q = 0; q < d.length; q += 3) { r += d[q]; gg += d[q + 1]; b += d[q + 2]; }
      const n = w * h; g.fillStyle = `rgb(${r / n | 0},${gg / n | 0},${b / n | 0})`; g.fillRect(0, 0, w, h); return;
    }
    const o = im.data;
    for (let p = 0, q = 0, s = 0; p < w * h; p++, q += 3, s += 4) { o[s] = d[q]; o[s + 1] = d[q + 1]; o[s + 2] = d[q + 2]; o[s + 3] = 255; }
    g.putImageData(im, 0, 0);
  }
}
// canvasTex whose contents are painted with a Px raster
export const pxTex = (w, h, seed, paint) => canvasTex(w, h, g => { const P = new Px(w, h, seed); paint(P, w, h); P.put(g); });
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scl = (a, f) => [a[0] * f, a[1] * f, a[2] * f];

// ---- shared painters ----
// Lapped weatherboards, 16 px per board: lap shadow, rounded nose highlight, butt joints, flaking paint, dirt
function weatherboards(P, base, flake = 0.74) {
  const { w, h } = P, N = P.noise(64, 48, 4), F = P.noise(12, 6, 2), FL = P.noise(20, 14, 3), S = P.noise(6, 96, 2), nb = Math.ceil(h / 16);
  const bf = Array.from({ length: nb }, () => P.R(0.95, 1.03));
  P.map(0, 0, w, h, (x, y, c) => {
    const t = y % 16, prof = t < 3 ? [0.6, 0.74, 0.87][t] : t >= 14 ? 1.05 : 0.95 + 0.06 * (t - 3) / 11;
    const v = prof * bf[Math.floor(y / 16)] * (0.85 + 0.18 * N[y * w + x]) * (0.93 + 0.09 * S[y * w + x]) + (F[y * w + x] - 0.5) * 0.05;
    let col = scl(base, v);
    const fl = FL[y * w + x];                                                       // flaking paint -> grey undercoat / bare timber
    if (fl > flake && t >= 3) col = mix(col, scl([168, 160, 146], prof), 0.7);
    else if (fl > flake - 0.03 && t >= 3) col = scl(col, 0.86);                     // lifted paint edge
    c[0] = col[0]; c[1] = col[1]; c[2] = col[2];
  });
  for (let b = 0; b < nb; b++) if (P.r() < 0.55) {                                  // butt joints
    const x = P.R(w) | 0; P.mul(x, b * 16 + 3, 2, 12, 0.66);
  }
  for (let i = 0; i < w * h / 900; i++) P.rect(P.R(w), P.R(h), 2, 2, [120, 116, 104], P.R(0.15, 0.4));   // nail heads / grit
}
// bottom-of-wall grime and moss (y1 = ground line)
function baseGrime(P, y1, hgt, moss = true) {
  const N = P.noise(16, 8, 2);
  P.map(0, y1 - hgt, P.w, hgt, (x, y, c, X, Y) => {
    const f = Math.pow(y / hgt, 1.6) * (0.55 + 0.6 * N[(Y % P.h) * P.w + (X % P.w)]), k = 1 - 0.32 * f;
    c[0] *= k; c[1] *= k * 1.01; c[2] *= k * 0.95;
  });
  if (moss) for (let i = 0; i < P.w / 3; i++) P.rect(P.R(P.w), y1 - P.R(2, hgt * 0.5), 2, 2, P.pick([[104, 116, 70], [86, 92, 60], [122, 118, 92]]), P.R(0.25, 0.6));
}
// one pane of glass; kind: dark | net | venetian | roller | lit | drapes | office | vertical
function pane(P, x, y, w, h, kind, opt = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  const sky = opt.sky ?? [112, 128, 138], deep = opt.deep ?? [26, 31, 36];
  P.map(x, y, w, h, (i, j, c) => { const t = Math.pow(j / h, 0.75), col = mix(sky, deep, t); c[0] = col[0]; c[1] = col[1]; c[2] = col[2]; });
  if (kind === 'dark' || kind === 'office' || kind === 'drapes' || kind === 'roller') {    // interior gloom + furniture silhouettes
    P.mul(x, y, w, h, 0.72);
    for (let k = 0; k < 2; k++) { const fw = P.R(w * 0.2, w * 0.5), fh = P.R(h * 0.15, h * 0.35); P.rect(x + P.R(w - fw), y + h - fh, fw, fh, [16, 17, 19], 0.6); }
  }
  if (kind === 'office') {                                                          // ceiling tubes, monitors
    for (let r = 0; r < 2; r++) { const ly = y + 4 + r * 7; P.rect(x + 3 + r * 4, ly, w - 10 - r * 8, 2, [214, 224, 220], 0.85 - r * 0.3); }
    for (let k = 0; k < 2; k++) P.rect(x + P.R(4, w - 12), y + h * 0.6, 6, 4, [96, 140, 170], 0.7);
  }
  if (kind === 'lit') {                                                             // warm lamp-lit room
    P.map(x, y, w, h, (i, j, c) => { const col = mix([238, 182, 98], [176, 98, 44], j / h); c[0] = col[0]; c[1] = col[1]; c[2] = col[2]; });
    P.blob(x + w * P.R(0.3, 0.7), y + h * 0.35, Math.min(w, h) * 0.35, [255, 226, 160], 0.7);
    P.rect(x + w * 0.2, y + h * 0.75, w * 0.4, h * 0.25, [90, 46, 24], 0.55);
    opt.drape = opt.drape ?? [128, 46, 34];
  }
  if (kind === 'net') {                                                             // lace net curtain with folds + scalloped hem
    const hem = h * (opt.frac ?? 0.85);
    P.map(x, y, w, Math.round(hem), (i, j, c) => {
      const fold = (i % 6) < 2 ? 0.84 : (i % 6) < 4 ? 1 : 0.94, hole = ((i >> 1) + (j >> 1)) % 3 === 0 && (j >> 1) % 2 === 0;
      const a = hole ? 0.45 : 0.78, col = scl([224, 222, 212], fold);
      c[0] += (col[0] - c[0]) * a; c[1] += (col[1] - c[1]) * a; c[2] += (col[2] - c[2]) * a;
    });
    for (let i = 0; i < w; i += 4) P.rect(x + i, y + hem, 2, 2, [214, 212, 202], 0.7);
  }
  if (kind === 'venetian' || kind === 'roller') {
    const down = h * (opt.frac ?? P.R(0.35, 0.8));
    if (kind === 'venetian') {
      for (let j = 0; j < down; j++) { const s = j % 5; if (s < 3) P.rect(x, y + j, w, 1, scl([206, 202, 190], s === 0 ? 1.06 : s === 2 ? 0.86 : 1), 0.92); }
      P.rect(x, y + down, w, 3, [150, 146, 136], 1);
      P.rect(x + w * 0.8, y, 2, down, [120, 118, 110], 0.6);                          // tilt cord
    } else {
      P.map(x, y, w, Math.round(down), (i, j, c) => { const col = scl(opt.blind ?? [200, 182, 146], 0.92 + 0.08 * Math.sin(i * 0.9)); c[0] = col[0]; c[1] = col[1]; c[2] = col[2]; });
      P.rect(x, y + down, w, 3, [70, 64, 54], 1); P.rect(x + w / 2 - 1, y + down + 3, 2, 3, [200, 196, 186], 1);
    }
  }
  if (kind === 'vertical') {
    for (let i = 0; i < w; i++) { const s = i % 7; if (s < 5) P.rect(x + i, y, 1, h - 2, scl([206, 206, 198], 0.86 + 0.04 * s), s === 0 ? 1 : 0.9); }
  }
  if (opt.drape || kind === 'drapes') {                                             // side curtains with folds
    const col = opt.drape ?? P.pick([[122, 44, 40], [64, 84, 58], [176, 140, 64], [70, 72, 96]]), dw = Math.max(4, Math.round(w * P.R(0.18, 0.3)));
    for (const sx of [x, x + w - dw]) P.map(sx, y, dw, h, (i, j, c) => { const f = 0.72 + 0.3 * Math.abs(Math.sin(i * 1.3)); c[0] = col[0] * f; c[1] = col[1] * f; c[2] = col[2] * f; });
  }
  // reflections: two diagonal sheens, dirty corners, rain spots
  const s0 = P.R(-0.3, 0.6);
  P.map(x, y, w, h, (i, j, c) => {
    const u = (i / w) + (1 - j / h) * 0.55 - s0, a = (u > 0 && u < 0.16 ? 0.17 : u > 0.24 && u < 0.3 ? 0.11 : 0);
    if (a) { c[0] += (230 - c[0]) * a; c[1] += (238 - c[1]) * a; c[2] += (242 - c[2]) * a; }
    const e = Math.min(i, j, w - 1 - i, h - 1 - j); if (e < 3) { const f = 0.8 + e * 0.06; c[0] *= f; c[1] *= f; c[2] *= f; }
  });
  for (let k = 0; k < w * h / 300; k++) P.rect(x + P.R(w - 2), y + P.R(h - 2), 2, 2, [150, 150, 140], P.R(0.08, 0.2));
  P.mul(x, y + h - 4, w, 4, 0.82);                                                  // grime on the bottom rail
}
// timber double-hung sash window in a painted architrave, sill below. (x, y, w, h) = glass opening.
// fx, fy = frame thickness in px (fx smaller on textures squashed horizontally)
function sashWindow(P, x, y, w, h, kinds, fx = 6, fy = 6, opts = [{}, {}]) {
  const white = [246, 245, 240], meet = Math.round(h * 0.46);
  // shadow the architrave throws on the wall (light from upper left)
  P.mul(x + w + fx + 2, y - fy - 4, 3, h + fy + 6, 0.78);
  P.rect(x - fx - 2, y - fy - 2, w + 2 * fx + 4, h + fy + 2, white);               // architrave / facings
  P.mul(x - fx - 2, y - fy - 2, 2, h + fy + 2, 1.03); P.mul(x + w + fx, y - fy - 2, 2, h + fy + 2, 0.84);
  P.rect(x - fx - 6, y - fy - 10, w + 2 * fx + 12, 8, white);                        // head mould with drip edge
  P.mul(x - fx - 6, y - fy - 10, w + 2 * fx + 12, 2, 1.04); P.mul(x - fx - 6, y - fy - 4, w + 2 * fx + 12, 2, 0.74);
  P.mul(x - fx - 2, y - fy - 2, w + 2 * fx + 4, 3, 0.8);
  P.mul(x - 2, y - 2, w + 4, h + 4, 0.7);                                            // reveal depth
  pane(P, x, y, w, meet - 2, kinds[0], opts[0]);
  pane(P, x, y + meet + 4, w, h - meet - 4, kinds[1], opts[1]);
  P.rect(x, y + meet - 2, w, 6, white); P.mul(x, y + meet + 2, w, 2, 0.76);          // meeting rail
  P.mul(x, y, w, 2, 0.6); P.mul(x, y, 2, h, 0.7);                                    // sash in the frame shadow
  // sill: projecting, highlight on top, shadow beneath, water streaks down the wall
  const sx = x - fx - 8, sw = w + 2 * fx + 16, sy = y + h;
  P.rect(sx, sy, sw, 9, white); P.mul(sx, sy, sw, 2, 1.05); P.mul(sx, sy + 7, sw, 2, 0.8);
  P.mul(sx + 2, sy + 9, sw - 2, 5, (i, j) => 0.6 + j * 0.07);
  for (let k = 0; k < 7; k++) P.streak(sx + 2 + P.R(sw - 4), sy + 14, P.R(16, 60), 2, [98, 96, 84], P.R(0.25, 0.45));
  P.streak(sx + 1, sy + 14, P.R(30, 60), 2, [90, 86, 72], 0.5); P.streak(sx + sw - 3, sy + 14, P.R(30, 60), 2, [90, 86, 72], 0.5);
  for (let k = 0; k < 10; k++) P.rect(x - fx + P.R(w + 2 * fx), y - fy + P.R(h + fy), 2, 2, [180, 176, 164], 0.5);   // paint chips on the frame
}
export function windowAt(g, x, y, w, h) {             // legacy helper (canvas 2D)
  g.fillStyle = '#fbfbfb'; g.fillRect(x - 5, y - 5, w + 10, h + 12);
  g.fillStyle = '#2a343c'; g.fillRect(x, y, w, h);
  g.fillStyle = '#fbfbfb'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x, y + h * 0.35 - 2, w, 4);
}
// Rough painted render / plaster with hairline cracks
function plaster(P, base) {
  const N = P.noise(96, 96, 4), F = P.noise(8, 8, 2);
  P.fill(base).grime(N, 0.86, 1.04).grime(F, 0.95, 1.04).grain(0.06);
  for (let k = 0; k < 5; k++) P.crack(P.R(P.w), P.R(P.h), P.R(Math.PI * 2), P.R(14, 40), 2, [150, 146, 138], 0.35, 0.06);
}

// ================= Building textures =================
// 256px = 3m x 3m, weatherboards + sash window (sill 0.9 m, head 2.3 m)
export const texHouse = pxTex(256, 256, 101, (P, w, h) => {
  weatherboards(P, [238, 236, 230], 0.79);
  sashWindow(P, 86, 60, 84, 118, ['net', 'drapes'], 6, 6, [{ frac: 0.9 }, { drape: [150, 58, 44] }]);
  baseGrime(P, h, 14);
});
// 256 x 512 = 5m wide x 6m tall: parapet cornice, upstairs sashes, verandah band, shopfront, tiled stallriser
export const texShop = pxTex(256, 512, 202, (P, w, h) => {
  plaster(P, [234, 231, 224]);
  // pilasters at the tile edges (wrap: 16 px pier between neighbouring shops)
  P.mul(-8, 0, 16, 228, 1.03); P.mul(-8, 0, 2, 228, 1.06); P.mul(6, 0, 2, 228, 0.76); P.mul(-10, 0, 2, 228, 0.8);
  // parapet cornice with dentils and a deep shadow line
  P.rect(0, 0, w, 6, [244, 242, 236]); P.rect(0, 6, w, 6, [222, 219, 212]); P.mul(0, 12, w, 4, 0.66);
  for (let x = 0; x < w; x += 8) { P.rect(x, 16, 4, 6, [236, 233, 226]); P.mul(x + 4, 16, 4, 6, 0.6); }
  P.mul(0, 22, w, 4, (i, j) => 0.7 + j * 0.07);
  for (let k = 0; k < 16; k++) P.streak(P.R(w), 26, P.R(30, 160), P.pick([2, 2, 3, 4]), [104, 100, 90], P.R(0.12, 0.3));   // parapet run-off
  P.rect(0, 196, w, 6, [226, 223, 216]); P.mul(0, 196, w, 2, 1.04); P.mul(0, 202, w, 3, 0.74);   // string course
  sashWindow(P, 40, 66, 60, 108, ['net', 'lit'], 4, 7, [{ frac: 0.75 }, {}]);
  sashWindow(P, 156, 66, 60, 108, ['venetian', 'dark'], 4, 7, [{ frac: 0.6 }, {}]);
  // verandah band: dark painted fascia, bolts with rust drips, soot under the verandah
  P.mul(0, 206, w, 22, (i, j) => 0.72 + j * 0.012);
  const VB = P.noise(32, 8, 2);
  P.map(0, 228, w, 42, (i, j, c, X, Y) => { const v = 50 + 18 * VB[Y * w + X]; c[0] = v; c[1] = v; c[2] = v + 2; });
  P.rect(0, 228, w, 2, [92, 92, 92]); P.rect(0, 264, w, 6, [88, 88, 86]); P.mul(0, 268, w, 2, 0.7);
  for (let x = 20; x < w; x += 54) { P.rect(x, 244, 4, 4, [30, 28, 26]); P.streak(x + 1, 248, P.R(10, 30), 2, [120, 62, 30], 0.5); }
  P.mul(0, 270, w, 14, (i, j) => 0.62 + j * 0.02);
  // shopfront frame + glass
  P.rect(8, 284, 240, 200, [44, 44, 44]); P.mul(8, 284, 240, 2, 1.5); P.mul(246, 284, 2, 200, 0.7);
  pane(P, 14, 290, 228, 34, 'dark', { sky: [130, 144, 150], deep: [60, 68, 74] });              // transom lights
  P.rect(14, 324, 228, 6, [50, 50, 50]); P.mul(14, 324, 228, 2, 1.4);
  pane(P, 14, 330, 112, 148, 'dark', { sky: [92, 106, 114], deep: [30, 34, 38] });
  // shelves of goods behind the left pane
  for (const sy of [370, 410, 446]) {
    P.rect(16, sy, 108, 3, [88, 80, 66], 0.85);
    for (let x = 18; x < 120;) { const gw = P.R(4, 9) | 0, gh = P.R(8, 16) | 0; P.rect(x, sy - gh, gw, gh, scl(P.pick([[150, 60, 46], [196, 168, 80], [70, 110, 140], [210, 206, 196], [80, 130, 74], [180, 110, 60]]), 0.55), 0.85); x += gw + 2; }
  }
  pane(P, 130, 330, 56, 148, 'dark', { sky: [96, 110, 118], deep: [28, 32, 36] });
  // recessed glass door with push bar
  P.rect(186, 330, 56, 148, [36, 36, 36]); pane(P, 192, 336, 44, 136, 'dark', { sky: [80, 92, 100], deep: [18, 20, 22] });
  P.rect(190, 400, 48, 4, [170, 172, 170]); P.mul(190, 404, 48, 2, 0.5);
  P.mul(186, 474, 56, 10, 0.55);
  P.rect(126, 290, 4, 188, [44, 44, 44]); P.rect(182, 330, 4, 148, [44, 44, 44]);
  // taped posters + an OPEN sign
  for (const [px, py, pw, ph] of [[24, 340, 22, 30], [96, 344, 20, 28], [140, 350, 24, 32]]) {
    P.rect(px, py, pw, ph, P.pick([[232, 226, 206], [226, 196, 70], [214, 90, 66]]), 0.95);
    for (let k = 0; k < 4; k++) P.rect(px + 3, py + 4 + k * 6, pw - P.R(6, 12), 2, [50, 48, 44], 0.7);
    P.rect(px - 1, py - 1, 4, 3, [236, 232, 214], 0.8); P.rect(px + pw - 3, py - 1, 4, 3, [236, 232, 214], 0.8);
  }
  P.rect(200, 350, 30, 12, [196, 40, 34]); for (let k = 0; k < 4; k++) P.rect(203 + k * 7, 353, 4, 6, [252, 230, 210]);
  // tiled stallriser with scuffs, a sticker and a tag
  P.map(8, 484, 240, 28, (i, j, c) => { const gr = i % 10 < 2 || j % 10 < 2; const v = gr ? [112, 110, 104] : [38, 58, 50]; c[0] = v[0]; c[1] = v[1]; c[2] = v[2]; });
  P.mul(8, 484, 240, 3, 0.6);
  for (let k = 0; k < 30; k++) P.rect(8 + P.R(236), 486 + P.R(24), P.R(2, 8), 2, [150, 148, 138], P.R(0.2, 0.5));
  P.rect(60, 492, 10, 8, [230, 214, 60]);
  { let tx = 150, ty = 498; const tc = P.pick([[20, 20, 22], [150, 30, 40]]);
    for (let k = 0; k < 9; k++) { const nx = tx + P.R(3, 9), ny = 488 + P.R(18); P.line(tx, ty, nx, ny, 2, tc, 0.9); tx = nx; ty = ny; }
    P.line(146, 506, tx + 4, 504, 2, tc, 0.9); }
  baseGrime(P, h, 10, false);
});
// 256px = 4m x 3.2m floor: precast concrete + aluminium ribbon window (4 panes, each different)
export const texBig = pxTex(256, 256, 303, (P, w, h) => {
  const N = P.noise(128, 64, 5), S = P.noise(6, 96, 2);
  P.fill([226, 224, 218]).grime(N, 0.84, 1.04).grime(S, 0.93, 1.03).grain(0.07);
  P.rect(0, 0, w, 8, [206, 203, 196]); P.mul(0, 0, w, 2, 1.05); P.mul(0, 8, w, 3, 0.72);   // slab edge
  P.mul(0, 0, 2, h, 0.66); P.mul(2, 0, 2, h, 1.06);                                     // panel joint
  for (const ty of [36, 212, 240]) for (let x = 16; x < w; x += 32) { P.rect(x, ty, 3, 3, [118, 114, 106]); P.mul(x, ty + 3, 3, 1, 0.85); }   // form-tie holes
  for (let k = 0; k < 10; k++) P.streak(P.R(w), 11, P.R(10, 50), P.pick([2, 3]), [120, 116, 104], P.R(0.15, 0.3));
  for (let k = 0; k < 4; k++) P.crack(P.R(w), P.R(190, 250), P.R(Math.PI * 2), P.R(10, 30), 2, [146, 142, 134], 0.35);
  // window
  P.rect(12, 68, 232, 116, [146, 148, 150]); P.mul(12, 68, 232, 2, 0.6);
  const kinds = ['venetian', 'office', 'lit', 'vertical'];
  for (let k = 0; k < 4; k++) {
    const x0 = 14 + 57 * k + 2;
    pane(P, x0, 72, 53, 20, 'dark', { sky: [132, 148, 158], deep: [60, 70, 78] });     // top hopper lights
    P.rect(x0, 92, 53, 4, [150, 152, 154]); P.mul(x0, 94, 53, 2, 0.7);
    pane(P, x0, 96, 53, 84, kinds[k], { frac: 0.55 });
  }
  for (let x = 14; x <= 242; x += 57) { P.rect(x - 2, 70, 4, 112, [168, 170, 172]); P.mul(x + 1, 70, 1, 112, 0.7); }
  P.rect(10, 182, 236, 6, [176, 176, 174]); P.mul(10, 182, 236, 2, 1.1); P.mul(10, 188, 236, 4, (i, j) => 0.62 + j * 0.08);   // sill
  for (let k = 0; k < 9; k++) P.streak(P.R(14, 240), 192, P.R(14, 60), P.pick([2, 3]), [96, 92, 82], P.R(0.25, 0.45));
  P.streak(12, 192, 50, 3, [104, 86, 64], 0.5); P.streak(242, 192, 56, 3, [104, 86, 64], 0.5);
});
// 128px = 1m of corrugated iron, ribs run down the slope (13 ribs / m)
export const texIron = pxTex(128, 128, 404, (P, w, h) => {
  const N = P.noise(8, 64, 3), M = P.noise(32, 32, 3), RU = P.noise(24, 24, 3);
  P.map(0, 0, w, h, (x, y, c) => {
    const th = x / w * Math.PI * 2 * 13, cr = Math.cos(th), p = y * w + x;
    let v = 0.76 + 0.15 * cr + 0.09 * Math.sin(th) + 0.14 * Math.pow(Math.max(0, cr), 10);  // asymmetric light + crest glint
    v *= (0.88 + 0.16 * N[p]) * (0.94 + 0.08 * M[p]);
    let col = scl([226, 228, 230], v);
    const r = ramp(RU[p], 0.66, 0.84) * (0.25 + 0.6 * Math.max(0, -cr));        // rust patches, worst in the troughs
    if (r > 0) col = mix(col, scl([150, 86, 50], 0.75 + 0.3 * v), Math.min(0.6, r));
    c[0] = col[0]; c[1] = col[1]; c[2] = col[2];
  });
  P.grain(0.06);
  // roofing screws on every second crest along the purlin, each bleeding a rust streak down the slope
  for (const py of [22, 86]) for (let k = 0; k < 13; k += 2) {
    const x = Math.round(k * w / 13); P.rect(x - 1, py, 2, 2, [60, 56, 52]); P.blob(x, py + 1, 3, [140, 76, 40], 0.4);
    if (P.r() < 0.7) P.streak(x - 1, py + 2, P.R(12, 54), 2, [138, 74, 38], P.R(0.3, 0.55));
  }
  for (let k = 0; k < 6; k++) P.streak(Math.round(P.R(13)) * w / 13 + 4, P.R(h), P.R(20, 60), 2, [128, 70, 40], 0.3);   // trough rust runs
  for (let k = 0; k < 10; k++) P.blob(P.R(w), P.R(h), P.R(1.5, 2.5), [120, 64, 34], P.R(0.3, 0.7), 0.6);           // rust spots
  for (let k = 0; k < 4; k++) {                                                      // lichen clusters
    const cx = P.R(w), cy = P.R(h), lc = P.pick([[200, 204, 166], [176, 186, 124], [214, 206, 150]]);
    for (let j = 0; j < P.R(4, 10); j++) { const lx = cx + P.R(-6, 6), ly = cy + P.R(-6, 6), lr = P.R(1.5, 3.2); P.blob(lx, ly, lr, lc, 0.85, 0.7); P.rect(lx - 1, ly - 1, 2, 2, scl(lc, 0.8), 0.6); }
  }
});
// 128px = 6m of torch-on roof membrane: roll seams, patches, stains, tide marks, vents, gravel, droppings
export const texFlat = pxTex(128, 128, 505, (P, w, h) => {
  const N = P.noise(64, 64, 4);
  P.fill([196, 195, 190]).grime(N, 0.82, 1.05).grain(0.1);
  for (let k = 0; k < 6; k++) { const y = Math.round(k * h / 6); P.mul(0, y, w, 2, 0.78); P.mul(0, y + 2, w, 1, 1.07); }   // 1 m roll laps
  for (let k = 0; k < 5; k++) {                                                      // patch repairs
    const pw = P.R(8, 22), ph = P.R(6, 16), x = P.R(w), y = P.R(h), f = P.pick([0.84, 0.9, 1.06]);
    P.mul(x, y, pw, ph, f); P.mul(x, y + ph - 2, pw, 2, 0.8); P.mul(x + pw - 2, y, 2, ph, 0.82);
  }
  for (let k = 0; k < 8; k++) P.blob(P.R(w), P.R(h), P.R(5, 14), [96, 94, 86], P.R(0.12, 0.28), 0.2);     // stains
  for (let k = 0; k < 3; k++) {                                                      // dried ponding tide marks
    const cx = P.R(w), cy = P.R(h), r = P.R(8, 16);
    for (let j = Math.floor(cy - r - 2); j < cy + r + 2; j++) for (let i = Math.floor(cx - r - 2); i < cx + r + 2; i++) {
      const d = Math.hypot(i - cx, (j - cy) * 1.3); if (Math.abs(d - r) < 1.2) P.mulPx(i, j, 0.88); else if (d < r) P.mulPx(i, j, 0.96);
    }
  }
  for (let k = 0; k < 3; k++) {                                                      // vents: box + pipe
    const x = Math.round(P.R(w)), y = Math.round(P.R(h));
    P.mul(x + 2, y + 2, 7, 7, 0.6); P.rect(x, y, 6, 6, [86, 86, 88]); P.rect(x, y, 6, 2, [156, 156, 158]);
    const px = x + 20, py = y + 10; P.mul(px - 1, py, 5, 5, 0.6); P.rect(px - 2, py - 2, 4, 4, [70, 70, 72]); P.rect(px - 2, py - 2, 2, 2, [150, 150, 150]);
  }
  for (let k = 0; k < 90; k++) P.rect(P.R(w), P.R(h), 2, 2, P.pick([[120, 116, 108], [150, 144, 132], [90, 88, 84]]), P.R(0.4, 0.8));   // gravel
  for (let k = 0; k < 8; k++) P.rect(P.R(w), P.R(h), 2, 2, [244, 244, 240], 0.9);   // gull droppings
  for (let k = 0; k < 6; k++) P.blob(P.R(w), P.R(h), P.R(2, 5), [108, 118, 74], 0.5, 0.5);   // moss
});

// 256px = 3 m x 3 m of terracotta rainscreen tiles (Wellington Regional Hospital): 1.5 m x 0.6 m baguettes, open joints
export const texTerra = pxTex(256, 256, 606, (P, w, h) => {
  const N = P.noise(64, 64, 4);
  P.fill([46, 28, 22]);
  for (let r = 0; r < 5; r++) {
    const y0 = Math.round(r * h / 5), y1 = Math.round((r + 1) * h / 5) - 4;
    for (let c = -1; c < 2; c++) {
      const x0 = c * 128 + (r % 2 ? 64 : 0) + 2, v = P.R(0.8, 1.1), hue = P.R(-12, 12);
      const base = [176 * v + hue, 86 * v, 56 * v - hue * 0.4];
      P.map(x0, y0, 124, y1 - y0, (i, j, col) => {
        const groove = j % 8 < 2 ? 0.9 : 1, edge = j < 2 ? 1.12 : j >= y1 - y0 - 2 ? 0.78 : 1;
        const f = groove * edge; col[0] = base[0] * f; col[1] = base[1] * f; col[2] = base[2] * f;
      });
      P.mul(x0 + 120, y0, 4, y1 - y0, 0.82);
      for (let k = 0; k < 3; k++) P.streak(x0 + P.R(120), y0 + 2, P.R(8, 40), 2, [62, 40, 32], P.R(0.25, 0.45));   // run-off
    }
  }
  P.grime(N, 0.74, 1.06).grain(0.1);
});
// 256 x 256 = 3 m wide x 3.8 m floor of glass curtain wall: two panes reflecting sky + buildings, spandrel below
export const texGlass = pxTex(256, 256, 707, (P, w, h) => {
  const cloud = P.noise(64, 32, 3), gh = h - 36;
  for (let k = 0; k < 2; k++) {
    const x0 = k * 128 + 3, tint = P.R(0.92, 1.06);
    P.map(x0, 0, 122, gh, (i, j, c, X, Y) => {
      const t = j / gh, cl = ramp(cloud[Y * w + X], 0.5, 0.75) * (1 - t);
      let col = mix([170, 198, 206], [58, 96, 106], Math.pow(t, 0.7));
      col = mix(col, [214, 226, 228], cl * 0.6);
      c[0] = col[0] * tint; c[1] = col[1] * tint; c[2] = col[2] * tint;
    });
    // reflected skyline across the lower panes, shifted per pane
    for (let x = x0; x < x0 + 122;) {
      const bw = P.R(8, 26) | 0, bh = P.R(24, 90) | 0; P.rect(x, gh - bh, Math.min(bw, x0 + 122 - x), bh, [34, 56, 64], 0.4);
      for (let wy = gh - bh + 6; wy < gh - 4; wy += 8) for (let wx = x + 2; wx < Math.min(x + bw, x0 + 120) - 2; wx += 6) P.rect(wx, wy, 2, 3, [86, 112, 120], 0.35);
      x += bw;
    }
    if (k === 1) { P.map(x0, 0, 122, 60, (i, j, c) => { const f = 0.94 + 0.06 * Math.sin(i * 0.8); c[0] = 168 * f; c[1] = 176 * f; c[2] = 174 * f; }); P.rect(x0, 60, 122, 3, [96, 104, 104]); }
    P.map(x0, 0, 122, gh, (i, j, c) => { const u = i / 122 + (1 - j / gh) * 0.4, a = u > 0.15 && u < 0.32 ? 0.12 : 0; c[0] += (240 - c[0]) * a; c[1] += (246 - c[1]) * a; c[2] += (248 - c[2]) * a; });
    P.mul(x0, gh - 8, 122, 8, (i, j) => 0.95 - j * 0.02);                            // dirt along the bottom rail
    for (let s = 0; s < 4; s++) P.streak(x0 + P.R(118), 2, P.R(20, 90), 2, [70, 84, 86], 0.18);
  }
  // spandrel: dark fritted glass
  P.map(0, gh, w, 36, (i, j, c) => { const fr = (i % 4 < 2) && (j % 4 < 2); const v = fr ? [52, 72, 78] : [34, 50, 56]; c[0] = v[0]; c[1] = v[1]; c[2] = v[2]; });
  // aluminium mullions + transom: lit face, shadow side
  for (let x = 0; x <= w; x += 128) { P.rect(x - 3, 0, 6, h, [208, 213, 214]); P.mul(x - 3, 0, 2, h, 1.08); P.mul(x + 1, 0, 2, h, 0.72); }
  P.rect(0, gh, w, 4, [208, 213, 214]); P.mul(0, gh + 2, w, 2, 0.7);
  P.grain(0.05);
});
// 128px = 1.5 m of plain painted weatherboards (no windows; tint with vertex colour). No base grime: tiles vertically.
export const texBoard = pxTex(128, 128, 808, (P) => { weatherboards(P, [240, 239, 234], 0.8); });
// ---- Landmark detail atlas (1024 x 1024, alpha-tested): windows, doors, fretwork, fence, signs ----
// Regions are [x, y, w, h] in canvas pixels; landmarks.js maps them to UVs with detUV().
export const DET_REG = {
  win2: [0, 0, 256, 192], win1: [256, 0, 128, 192], vwin: [384, 0, 128, 256], door: [512, 0, 128, 256], shopfront: [640, 0, 384, 256],
  lace: [0, 256, 256, 64], bracket: [0, 320, 64, 64], balus: [256, 256, 256, 96], fence: [512, 256, 256, 128], leaves: [768, 256, 256, 256],
  moon: [0, 512, 256, 256], hq: [256, 512, 512, 128], igc: [256, 640, 512, 128], pizza: [768, 512, 256, 96], music: [768, 640, 128, 128],
  libsign: [0, 768, 512, 80], libglass: [512, 768, 128, 128], libdoor: [640, 768, 128, 256],
};
export const DET_SIZE = 1024;
export function detUV(name) {
  const [x, y, w, h] = DET_REG[name], S = DET_SIZE;
  return [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S];   // u0, v0 (bottom), u1, v1 (top)
}
const STENCIL = '"Stardos Stencil", Stencil, "Arial Black", Impact, sans-serif';
function fitText(g, text, cx, cy, maxW, size, weight = 900, font = STENCIL) {
  g.font = `${weight} ${size}px ${font}`;
  const m = g.measureText(text).width, k = m > maxW ? maxW / m : 1;
  g.save(); g.translate(cx, cy); g.scale(k, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 0); g.restore();
}
function stencilCut(g, x, y, w, size, bg) { g.fillStyle = bg; g.fillRect(x, y + size * 0.04, w, Math.max(2, size * 0.06)); }
function sash(g, x, y, w, h, panes, trim) {
  if (trim) { g.fillStyle = trim; g.fillRect(x, y, w, h); g.fillRect(x - 6, y + h - 14, w + 12, 14); }   // orange facings + sill
  const f = trim ? 10 : 6;
  g.fillStyle = '#fbfbf8'; g.fillRect(x + f, y + f, w - 2 * f, h - 2 * f - (trim ? 10 : 0));
  const gx = x + f + 7, gy = y + f + 7, gw = w - 2 * f - 14, gh = h - 2 * f - 14 - (trim ? 10 : 0), pw = gw / panes;
  for (let i = 0; i < panes; i++) {
    const px = gx + i * pw + (i ? 3 : 0), ww = pw - (panes > 1 ? 3 : 0);
    const gr = g.createLinearGradient(px, gy, px + ww, gy + gh); gr.addColorStop(0, '#7f97a6'); gr.addColorStop(1, '#22303a');
    g.fillStyle = gr; g.fillRect(px, gy, ww, gh);
    if (trim) { g.fillStyle = 'rgba(235,235,228,0.85)'; g.fillRect(px + ww * 0.62, gy, ww * 0.38, gh); }  // net curtain
    g.fillStyle = 'rgba(235,242,245,0.16)'; g.beginPath(); g.moveTo(px + ww * 0.15, gy); g.lineTo(px + ww * 0.45, gy);
    g.lineTo(px + ww * 0.1, gy + gh); g.lineTo(px, gy + gh); g.lineTo(px, gy + gh * 0.4); g.fill();                  // reflection
    g.fillStyle = 'rgba(40,36,30,0.35)'; g.fillRect(px, gy + gh - 6, ww, 6); g.fillRect(px, gy, 4, gh);              // dirt in the corners
    g.fillStyle = '#fbfbf8'; g.fillRect(px, gy + gh * 0.46, ww, 6);                                  // meeting rail
    g.fillStyle = 'rgba(60,60,56,0.45)'; g.fillRect(px, gy + gh * 0.46 + 6, ww, 2);
  }
  g.fillStyle = 'rgba(70,64,52,0.35)'; for (let i = 0; i < 6; i++) g.fillRect(x + 4 + RND() * (w - 8), y + h - 2, 2, 6 + RND() * 14);   // sill drips
}
let RND = rng(909);
// Grime pass over the finished atlas (only where alpha > 0): blotchy 4 px dirt + 2 px grain
function atlasGrime(g, S) {
  const im = g.getImageData && g.getImageData(0, 0, S, S);
  if (!im || !im.data || im.data.length !== S * S * 4) return;
  const n = new Px(256, 256, 910).noise(48, 48, 3), d = im.data, r = rng(911), grain = new Float32Array((S / 2) * (S / 2));
  for (let i = 0; i < grain.length; i++) grain[i] = 1 + (r() - 0.5) * 0.1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const p = (y * S + x) * 4; if (!d[p + 3]) continue;
    const f = (0.84 + 0.2 * n[(y >> 2) * 256 + (x >> 2)]) * grain[(y >> 1) * (S / 2) + (x >> 1)];
    d[p] *= f; d[p + 1] *= f; d[p + 2] *= f * 0.98;
  }
  g.putImageData(im, 0, 0);
}
export const texDetail = canvasTex(DET_SIZE, DET_SIZE, g => {
  const R = DET_REG; RND = rng(909);
  // Moon upstairs: white sashes in orange facings
  sash(g, ...R.win2.slice(0, 2), R.win2[2], R.win2[3], 2, '#d9772f');
  sash(g, ...R.win1.slice(0, 2), R.win1[2], R.win1[3], 1, '#d9772f');
  // villa: tall double-hung sash with white architrave
  { const [x, y, w, h] = R.vwin; g.fillStyle = '#fbfbf8'; g.fillRect(x, y, w, h); sash(g, x + 8, y + 18, w - 16, h - 30, 1, null);
    g.fillStyle = '#e9e9e4'; g.fillRect(x, y, w, 12); g.fillRect(x - 0, y + h - 12, w, 12); }
  // villa: red four-panel door with leadlight panes and a fanlight
  { const [x, y, w, h] = R.door; g.fillStyle = '#fbfbf8'; g.fillRect(x, y, w, h);
    g.fillStyle = '#26323a'; g.fillRect(x + 12, y + 10, w - 24, 44); g.fillStyle = '#fbfbf8'; g.fillRect(x + w / 2 - 2, y + 10, 4, 44);
    g.fillStyle = '#d8261c'; g.fillRect(x + 14, y + 62, w - 28, h - 66);
    for (const lx of [x + 26, x + w / 2 + 6]) {
      g.fillStyle = '#7a1510'; g.fillRect(lx - 4, y + 76, 40, 92);
      const gr = g.createLinearGradient(lx, y + 80, lx, y + 164); gr.addColorStop(0, '#e9c46a'); gr.addColorStop(0.5, '#6aa37a'); gr.addColorStop(1, '#c0504d');
      g.fillStyle = gr; g.fillRect(lx, y + 80, 32, 84);
      g.strokeStyle = '#3a2a1a'; g.lineWidth = 2; g.strokeRect(lx + 8, y + 96, 16, 40);
      g.fillStyle = '#a81d15'; g.fillRect(lx - 2, y + 184, 36, 56);
    }
    g.fillStyle = '#e0c060'; g.fillRect(x + w - 32, y + 170, 8, 10);
    for (let i = 0; i < 60; i++) { g.fillStyle = RND() < 0.5 ? 'rgba(250,236,226,0.35)' : 'rgba(60,10,8,0.3)'; g.fillRect(x + 14 + RND() * (w - 30), y + 62 + RND() * (h - 70), 2 + RND() * 4, 2); }   // chipped paint
    g.fillStyle = 'rgba(40,30,20,0.4)'; g.fillRect(x + 14, y + h - 22, w - 28, 18);                     // kick scuffs
    g.fillStyle = 'rgba(30,20,14,0.35)'; g.fillRect(x + w - 40, y + 150, 22, 40); }                    // hand grime by the lock
  // Moon ground floor: black shopfront, gig posters, grey stall panels, orange "167" strip
  { const [x, y, w, h] = R.shopfront; g.fillStyle = '#141414'; g.fillRect(x, y, w, h);
    g.fillStyle = '#1f3a2c'; g.fillRect(x + 14, y + 40, 46, h - 40);                       // green side door
    g.fillStyle = '#e06a1e'; g.fillRect(x + 66, y + 30, 18, h - 30);                       // orange strip
    g.fillStyle = '#20150c'; g.save(); g.translate(x + 75, y + 70); g.rotate(Math.PI / 2); g.font = '700 16px Arial'; g.textAlign = 'center'; g.fillText('167', 0, 6); g.restore();
    const winBox = (wx, ww) => {
      const gr = g.createLinearGradient(0, y + 60, 0, y + 190); gr.addColorStop(0, '#2c3238'); gr.addColorStop(1, '#0d0f11');
      g.fillStyle = gr; g.fillRect(wx, y + 60, ww, 130);
      const cols = ['#e8452c', '#f2c230', '#f4f1ea', '#2c6fd0', '#c43ad6', '#1a1a1a', '#e87f2a', '#9ad04c'];
      for (let i = 0; i < Math.floor(ww / 22); i++) { g.fillStyle = cols[(i * 5 + wx) % cols.length]; g.fillRect(wx + 4 + i * 22, y + 140 + (i % 2) * 6, 18, 36); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(wx + 6 + i * 22, y + 150 + (i % 2) * 6, 14, 3); }
      g.fillStyle = '#a7a7a2'; g.fillRect(wx, y + 194, ww, 52); g.fillStyle = '#8d6f52'; g.fillRect(wx, y + 194, ww, 8);
    };
    winBox(x + 92, 92); winBox(x + 266, 104);
    g.fillStyle = '#2a211b'; g.fillRect(x + 196, y + 60, 58, h - 60);                        // double doors
    g.fillStyle = '#4a4a46'; g.fillRect(x + 224, y + 60, 2, h - 60); g.fillStyle = '#e8e4da'; g.fillRect(x + 204, y + 100, 12, 16); g.fillRect(x + 232, y + 96, 14, 18);
    g.fillStyle = '#e06a1e'; g.fillRect(x + 372, y + 40, 12, h - 40);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${RND() < 0.5 ? '230,228,220' : '0,0,0'},${0.15 + RND() * 0.3})`; g.fillRect(x + RND() * w, y + 30 + RND() * (h - 30), 2 + RND() * 6, 2 + RND() * 3); }   // stickers, scuffs
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + h - 14, w, 14); }
  // cast-iron style lace frieze
  { const [x, y, w, h] = R.lace; g.strokeStyle = '#fbfbf8'; g.fillStyle = '#fbfbf8'; g.lineWidth = 4;
    g.fillRect(x, y, w, 7); g.fillRect(x, y + h - 9, w, 5);
    for (let i = 0; i < 8; i++) { const cx = x + 16 + i * 32;
      g.beginPath(); g.arc(cx, y + 30, 11, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(cx - 16, y + 7); g.quadraticCurveTo(cx, y + 22, cx + 16, y + 7); g.stroke();
      g.fillRect(cx - 2, y + 41, 4, 14); g.fillRect(cx + 14, y + 7, 4, h - 14); } }
  // corner bracket
  { const [x, y, w, h] = R.bracket; g.fillStyle = '#fbfbf8'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + 8);
    g.quadraticCurveTo(x + 14, y + 14, x + 8, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x + 20, y + 18, 7, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + 38, y + 12, 4, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over'; }
  // balcony balustrade
  { const [x, y, w, h] = R.balus; g.fillStyle = '#fbfbf8'; g.fillRect(x, y, w, 12); g.fillRect(x, y + h - 14, w, 14);
    for (let bx = x + 4; bx < x + w; bx += 16) { g.fillRect(bx, y + 12, 7, h - 26); g.fillRect(bx - 2, y + 30, 11, 6); g.fillRect(bx - 2, y + h - 34, 11, 6); } }
  // charcoal picket fence (rails + pointed pickets)
  { const [x, y, w, h] = R.fence; g.fillStyle = '#2c2f31'; g.fillRect(x, y + 34, w, 9); g.fillRect(x, y + h - 30, w, 9);
    for (let px = x + 2; px < x + w - 8; px += 16) { g.beginPath(); g.moveTo(px, y + 14); g.lineTo(px + 5, y + 4); g.lineTo(px + 10, y + 14); g.lineTo(px + 10, y + h - 6); g.lineTo(px, y + h - 6); g.closePath(); g.fill(); } }
  // cabbage tree leaf head: spiky radial tuft, dead leaves hanging below
  { const [x, y, w, h] = R.leaves, cx = x + w / 2, cy = y + h * 0.55;
    for (let i = 0; i < 70; i++) {
      const dead = i < 14, a = dead ? Math.PI / 2 + (RND() - 0.5) * 1.4 : -Math.PI / 2 + (RND() - 0.5) * Math.PI * 1.7;
      const len = (dead ? 60 : 70) + RND() * 45;
      g.strokeStyle = dead ? '#9a8a5e' : ['#5f7f2e', '#7a9a3a', '#4c6b28', '#8fae4a'][i % 4]; g.lineWidth = dead ? 3 : 4;
      g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + Math.cos(a) * len * 0.5, cy + Math.sin(a) * len * 0.5 - 6, cx + Math.cos(a) * len, cy + Math.sin(a) * len + (dead ? 0 : 10)); g.stroke();
    } }
  // MOON disc
  { const [x, y, w] = R.moon, c = w / 2;
    const gr = g.createLinearGradient(x, y, x + w, y + w);
    gr.addColorStop(0, '#e2e1dc'); gr.addColorStop(1, '#a3a39e');
    g.fillStyle = gr; g.beginPath(); g.arc(x + c, y + c, c - 2, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(90,90,85,${0.08 + RND() * 0.15})`; g.beginPath(); g.arc(x + 30 + RND() * (w - 60), y + 30 + RND() * (w - 60), 4 + RND() * 16, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#6d6d69'; g.lineWidth = 4; g.beginPath(); g.arc(x + c, y + c, c - 4, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#3b3b39'; fitText(g, 'MOON', x + c, y + c, w * 0.86, 84); stencilCut(g, x + 20, y + c, w - 40, 84, '#c9c8c3'); }
  // HEADQUARTERS
  { const [x, y, w, h] = R.hq; g.fillStyle = '#efeee9'; g.fillRect(x, y, w, h); g.strokeStyle = '#8a8a86'; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = '#2d2d2b'; fitText(g, 'HEADQUARTERS', x + w / 2, y + h / 2 + 4, w * 0.92, 84); stencilCut(g, x + 16, y + h / 2 + 4, w - 32, 84, '#efeee9'); }
  // INTERGALACTIC COFFEE
  { const [x, y, w, h] = R.igc; g.fillStyle = '#ecebe5'; g.fillRect(x, y, w, h); g.strokeStyle = '#8a8a86'; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = '#4b4b48'; fitText(g, 'INTERGALACTIC', x + w / 2, y + 44, w * 0.9, 64); fitText(g, 'COFFEE', x + w / 2, y + 98, w * 0.5, 38); }
  { const [x, y, w, h] = R.pizza; g.fillStyle = '#eceae2'; g.fillRect(x, y, w, h); g.fillStyle = '#3a3a38'; fitText(g, 'PIZZA', x + w / 2, y + h / 2 + 3, w * 0.8, 64); }
  { const [x, y, w, h] = R.music; g.fillStyle = '#c9a466'; g.fillRect(x, y, w, h); g.fillStyle = '#2b2116'; fitText(g, 'MUSIC', x + w / 2, y + 42, w * 0.84, 36); fitText(g, 'VENUE', x + w / 2, y + 86, w * 0.84, 36); }
  // Newtown Library: dark brown sign band with white serif LIBRARY + green-and-white Wellington City Libraries roundel
  { const [x, y, w, h] = R.libsign; g.fillStyle = '#4b3a30'; g.fillRect(x, y, w, h);
    g.fillStyle = '#e9e7df'; g.beginPath(); g.arc(x + 44, y + h / 2, 26, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3d8f4a'; g.lineWidth = 7; g.beginPath(); g.arc(x + 44, y + h / 2, 17, 0.3, Math.PI * 1.7); g.stroke();
    g.fillStyle = '#3d8f4a'; g.fillRect(x + 38, y + h / 2 - 6, 12, 12);
    g.fillStyle = '#f4f2ea'; g.font = '700 62px "Times New Roman", Georgia, serif'; g.textBaseline = 'middle'; g.fillText('LIBRARY', x + 92, y + h / 2 + 4); }
  // library glazing: black-framed pane, dark interior with the sky reflected, a bright strip of ceiling light
  { const [x, y, w, h] = R.libglass; const gr = g.createLinearGradient(x, y, x + w * 0.6, y + h); gr.addColorStop(0, '#7d95a6'); gr.addColorStop(0.45, '#2f3f4a'); gr.addColorStop(1, '#14191d');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(230,238,242,0.14)'; g.beginPath(); g.moveTo(x + 14, y); g.lineTo(x + 52, y); g.lineTo(x + 8, y + h); g.lineTo(x, y + h); g.lineTo(x, y + 40); g.fill();
    g.fillStyle = 'rgba(214,190,120,0.3)'; for (let i = 0; i < 7; i++) g.fillRect(x + 8 + i * 17, y + h - 30 - RND() * 22, 9, 40);   // book spines
    g.fillStyle = '#17171a'; g.fillRect(x, y, w, 6); g.fillRect(x, y + h - 6, w, 6); g.fillRect(x, y, 6, h); g.fillRect(x + w - 6, y, 6, h); }
  // library entrance: pair of glass doors in white-painted frames, push plates, notices
  { const [x, y, w, h] = R.libdoor; g.fillStyle = '#e9e8e2'; g.fillRect(x, y, w, h);
    for (const dx of [8, w / 2 + 3]) { const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#6f8795'); gr.addColorStop(1, '#1b2329');
      g.fillStyle = gr; g.fillRect(x + dx, y + 10, w / 2 - 14, h - 56);
      g.fillStyle = '#d4d2ca'; g.fillRect(x + dx, y + h - 40, w / 2 - 14, 36); g.fillStyle = '#9a9890'; g.fillRect(x + dx + (dx < w / 2 ? w / 2 - 28 : 4), y + 130, 5, 46); }
    g.fillStyle = '#f2d84a'; g.fillRect(x + 14, y + 70, 16, 22); g.fillRect(x + w - 34, y + 90, 16, 22); }
  atlasGrime(g, DET_SIZE);
});
texDetail.wrapS = texDetail.wrapT = THREE.ClampToEdgeWrapping;
export const lamTex = map => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
export const MATS = { house: lamTex(texHouse), shop: lamTex(texShop), big: lamTex(texBig), iron: lamTex(texIron), flat: lamTex(texFlat), terra: lamTex(texTerra), glass: lamTex(texGlass),
  board: lamTex(texBoard), plain: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  det: new THREE.MeshLambertMaterial({ map: texDetail, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }) };


// Growable Float32 storage for geometry buckets: ~4x less memory than plain JS number arrays,
// and handed to the GPU without a copy (see asAttr). Supports push(...) and length get/set.
export class F32 {
  constructor() { this.a = new Float32Array(1024); this.n = 0; }
  push(...v) {
    if (this.n + v.length > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + v.length)); b.set(this.a.subarray(0, this.n)); this.a = b; }
    for (let i = 0; i < v.length; i++) this.a[this.n++] = v[i];
    return this.n;
  }
  get length() { return this.n; }
  set length(v) { this.n = Math.min(v, this.n); }
  view() { return this.a.subarray(0, this.n); }
}
export const mkBucket = () => ({ p: new F32(), n: new F32(), u: new F32(), c: new F32() });
function release() { this.array = null; }   // free the CPU copy once the GPU has it (bounding spheres are computed before upload)
export const asAttr = (arr, size) => new THREE.BufferAttribute(arr.view ? arr.view().slice() : new Float32Array(arr), size).onUpload(release);
export const buckets = Object.fromEntries(Object.keys(MATS).map(k => [k, mkBucket()]));

export function tri(b, A, B, C, uA, uB, uC, col) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  b.p.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
  b.u.push(uA[0], uA[1], uB[0], uB[1], uC[0], uC[1]);
  for (let i = 0; i < 3; i++) { b.n.push(nx, ny, nz); b.c.push(col.r, col.g, col.b); }
}
