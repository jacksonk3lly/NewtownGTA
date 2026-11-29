import * as THREE from 'three';
import { canvasTex } from './render.js';

// ================= House textures (PSX-era, low-res, slightly gritty) =================
// Wall / roof textures are near-white so the vertex colour (paint / aerial roof colour) tints them.
// Everything is drawn with a seeded RNG so every load is identical. No radial gradients, no pixel reads.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const grey = (v, a = 1) => a >= 1 ? `rgb(${v | 0},${v | 0},${v | 0})` : `rgba(${v | 0},${v | 0},${v | 0},${a})`;
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
function specks(g, R, x, y, w, h, n, lo, hi, a = 1, sz = 1) {
  for (let i = 0; i < n; i++) { g.fillStyle = grey(lo + R() * (hi - lo), a); g.fillRect(x + R() * w | 0, y + R() * h | 0, sz + (R() < 0.2 ? 1 : 0), sz); }
}

// ---- walls (128 px tiles; metres per repeat in TILE) ----
// Villa rusticated weatherboards: 8 boards per tile, notched shadow line, butt joints, paint wear.
const texWB = canvasTex(128, 128, (g, w, h) => {
  const R = rng(11);
  for (let i = 0; i < 8; i++) {
    const y = i * 16, base = 232 + R() * 10;
    const gr = g.createLinearGradient(0, y, 0, y + 16);
    gr.addColorStop(0, grey(base + 8)); gr.addColorStop(0.55, grey(base)); gr.addColorStop(1, grey(base - 22));
    g.fillStyle = gr; g.fillRect(0, y, w, 16);
    g.fillStyle = grey(120); g.fillRect(0, y + 14, w, 2);                      // shadow under the lap
    g.fillStyle = grey(200); g.fillRect(0, y + 3, w, 1);                       // rusticated notch
    for (let j = 0; j < 1 + (R() * 2 | 0); j++) { const x = R() * w | 0; g.fillStyle = grey(150); g.fillRect(x, y, 1, 14); g.fillStyle = grey(250); g.fillRect(x + 1, y, 1, 14); }
  }
  specks(g, R, 0, 0, w, h, 260, 170, 215, 0.55);                                // grime / chipped paint
  for (let i = 0; i < 18; i++) { g.fillStyle = grey(255, 0.7); g.fillRect(R() * w | 0, R() * h | 0, 2 + R() * 4 | 0, 1); }
  for (let i = 0; i < 6; i++) { const x = R() * w | 0; g.fillStyle = grey(160, 0.18); g.fillRect(x, 0, 1 + (R() * 2 | 0), h); }   // drip streaks
});
// Bevel-back weatherboards (bungalows, state houses): wider, softer shadow.
const texWB2 = canvasTex(128, 128, (g, w, h) => {
  const R = rng(12);
  for (let i = 0; i < 7; i++) {
    const y = Math.round(i * 128 / 7), y1 = Math.round((i + 1) * 128 / 7), base = 228 + R() * 12;
    const gr = g.createLinearGradient(0, y, 0, y1); gr.addColorStop(0, grey(base + 10)); gr.addColorStop(1, grey(base - 26));
    g.fillStyle = gr; g.fillRect(0, y, w, y1 - y); g.fillStyle = grey(135); g.fillRect(0, y1 - 2, w, 2);
    if (R() < 0.7) { const x = R() * w | 0; g.fillStyle = grey(165); g.fillRect(x, y, 1, y1 - y - 2); }
  }
  specks(g, R, 0, 0, w, h, 220, 175, 220, 0.5);
});
const texRC = canvasTex(128, 128, (g, w, h) => {                               // roughcast / stucco
  const R = rng(13);
  g.fillStyle = grey(226); g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { g.fillStyle = grey(200 + R() * 50, 0.25); g.fillRect(R() * w, R() * h, 8 + R() * 24, 6 + R() * 16); }
  specks(g, R, 0, 0, w, h, 2200, 165, 255, 1);
  specks(g, R, 0, 0, w, h, 300, 120, 160, 0.8);
  for (let i = 0; i < 4; i++) { const x = R() * w | 0; g.fillStyle = grey(150, 0.15); g.fillRect(x, 0, 2, h); }
});
const texBrick = canvasTex(128, 128, (g, w, h) => {                            // red-brown brick, running bond
  const R = rng(14);
  g.fillStyle = '#b3ab9f'; g.fillRect(0, 0, w, h);
  const cols = [[142, 59, 42], [156, 70, 48], [127, 52, 38], [163, 82, 58], [111, 46, 34], [148, 88, 66]];
  for (let row = 0; row < 16; row++) for (let c = -1; c < 6; c++) {
    const x0 = Math.round(c * 128 / 6 + (row % 2 ? 64 / 6 : 0)), x1 = Math.round((c + 1) * 128 / 6 + (row % 2 ? 64 / 6 : 0));
    const [r, gg, b] = cols[R() * cols.length | 0], k = 0.85 + R() * 0.3;
    g.fillStyle = rgb(r * k, gg * k, b * k); g.fillRect(x0 + 1, row * 8 + 1, x1 - x0 - 2, 6);
    if (R() < 0.3) { g.fillStyle = rgb(60, 30, 25, 0.45); g.fillRect(x0 + 1, row * 8 + 1, (x1 - x0) / 2, 6); }
    g.fillStyle = rgb(255, 230, 210, 0.15); g.fillRect(x0 + 1, row * 8 + 1, x1 - x0 - 2, 1);
  }
  specks(g, R, 0, 0, w, h, 500, 40, 120, 0.35);
});
const texBlock = canvasTex(128, 128, (g, w, h) => {                            // painted concrete block 4 x 8 per tile
  const R = rng(15);
  g.fillStyle = grey(150); g.fillRect(0, 0, w, h);
  for (let row = 0; row < 8; row++) for (let c = -1; c < 4; c++) {
    const x = c * 32 + (row % 2 ? 16 : 0), v = 220 + R() * 18;
    g.fillStyle = grey(v); g.fillRect(x + 1, row * 16 + 1, 30, 14);
    g.fillStyle = grey(v + 12); g.fillRect(x + 1, row * 16 + 1, 30, 2);
  }
  specks(g, R, 0, 0, w, h, 900, 175, 240, 0.8);
  for (let i = 0; i < 5; i++) { g.fillStyle = grey(120, 0.12); g.fillRect(R() * w, 0, 3, h); }
});
const texVB = canvasTex(128, 128, (g, w, h) => {                               // vertical shiplap / cedar boards
  const R = rng(16);
  for (let i = 0; i < 8; i++) {
    const x = i * 16, v = 215 + R() * 30;
    const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, grey(v + 15)); gr.addColorStop(1, grey(v - 15));
    g.fillStyle = gr; g.fillRect(x, 0, 16, h);
    g.fillStyle = grey(70); g.fillRect(x + 14, 0, 2, h);
    for (let k = 0; k < 6; k++) { g.fillStyle = grey(v - 30, 0.4); g.fillRect(x + 2 + R() * 11 | 0, R() * h | 0, 1, 10 + R() * 30); }
  }
  specks(g, R, 0, 0, w, h, 160, 120, 200, 0.4);
});
const texPanel = canvasTex(128, 128, (g, w, h) => {                            // fibre-cement sheets 1.2 x 2.4 m
  const R = rng(17);
  for (let i = 0; i < 2; i++) { g.fillStyle = grey(232 + R() * 14); g.fillRect(i * 64, 0, 64, h); }
  g.fillStyle = grey(110); g.fillRect(62, 0, 2, h); g.fillRect(126, 0, 2, h); g.fillRect(0, 126, w, 2);
  g.fillStyle = grey(180); for (let x = 6; x < w; x += 29) for (let y = 8; y < h; y += 30) g.fillRect(x, y, 1, 1);
  specks(g, R, 0, 0, w, h, 250, 190, 235, 0.5);
  for (let i = 0; i < 3; i++) { g.fillStyle = grey(150, 0.1); g.fillRect(R() * w, 0, 4, h); }
});
// ---- roofs (u along the eave, v up the slope) ----
const texIron = canvasTex(128, 128, (g, w, h) => {                             // corrugated iron, 1 m tile, weathered
  const R = rng(18);
  for (let x = 0; x < w; x++) { const s = 0.5 + 0.5 * Math.cos(x / w * Math.PI * 2 * 13); g.fillStyle = grey(175 + 72 * s); g.fillRect(x, 0, 1, h); }
  for (let i = 0; i < 14; i++) { const x = R() * w | 0, y = R() * h | 0; g.fillStyle = rgb(120, 70, 45, 0.25 + R() * 0.25); g.fillRect(x, y, 2 + R() * 3 | 0, 10 + R() * 40); }  // rust streaks
  g.fillStyle = grey(110, 0.6); g.fillRect(0, 96, w, 1);                                // sheet lap
  for (let x = 4; x < w; x += 10) { g.fillStyle = grey(90); g.fillRect(x, 98, 1, 1); g.fillRect(x, 30, 1, 1); }   // nail heads
  specks(g, R, 0, 0, w, h, 600, 100, 170, 0.35);
});
const texTile = canvasTex(128, 128, (g, w, h) => {                             // concrete / clay tiles, 1.4 m tile
  const R = rng(19);
  for (let row = 0; row < 4; row++) {
    const y = row * 32;
    for (let c = 0; c < 4; c++) {
      const v = 210 + R() * 35, x = c * 32;
      const gr = g.createLinearGradient(0, y, 0, y + 32); gr.addColorStop(0, grey(v - 40)); gr.addColorStop(0.25, grey(v + 10)); gr.addColorStop(1, grey(v - 10));
      g.fillStyle = gr; g.fillRect(x, y, 32, 32);
      g.fillStyle = grey(v - 35); g.fillRect(x + 15, y + 4, 2, 28); g.fillStyle = grey(v + 20); g.fillRect(x + 17, y + 4, 1, 28);
      g.fillStyle = grey(80); g.fillRect(x, y, 1, 32);
    }
    g.fillStyle = grey(70); g.fillRect(0, y, w, 3);                                      // course shadow
  }
  specks(g, R, 0, 0, w, h, 700, 90, 180, 0.35);
  for (let i = 0; i < 25; i++) { g.fillStyle = rgb(70, 90, 50, 0.35); g.fillRect(R() * w, R() * h, 2 + R() * 4, 2); }   // lichen
});
const texMemb = canvasTex(128, 128, (g, w, h) => {                             // butynol / torch-on membrane, 2 m tile
  const R = rng(20);
  g.fillStyle = grey(200); g.fillRect(0, 0, w, h);
  specks(g, R, 0, 0, w, h, 1500, 150, 230, 1);
  g.fillStyle = grey(140); g.fillRect(63, 0, 2, h); g.fillStyle = grey(225); g.fillRect(65, 0, 1, h);
  for (let i = 0; i < 6; i++) { g.fillStyle = grey(120, 0.2); g.fillRect(R() * w, R() * h, 10 + R() * 30, 8 + R() * 20); }   // ponding stains
});

// ---- detail atlas (512 x 1024, alpha-tested) ----
export const HREG = {
  sash0: [0, 0, 64, 128], sash1: [64, 0, 64, 128], sash2: [128, 0, 64, 128], sash3: [192, 0, 64, 128],
  twin0: [256, 0, 128, 128], twin1: [384, 0, 128, 128],
  case: [0, 128, 128, 128], case3: [128, 128, 128, 128], state: [256, 128, 128, 128], alum: [384, 128, 128, 128],
  glaz: [0, 256, 128, 128], slider: [128, 256, 128, 128], dVilla: [256, 256, 64, 128], dBung: [320, 256, 64, 128], dState: [384, 256, 64, 128], dMod: [448, 256, 64, 128],
  lace: [0, 384, 256, 32], balus: [0, 416, 256, 32], picket: [256, 384, 128, 64], slat: [384, 384, 128, 64],
  bracket: [0, 448, 64, 64], skirt: [64, 448, 128, 32], lattice: [64, 480, 128, 32], shingle: [192, 448, 128, 64], batten: [320, 448, 128, 64], vent: [448, 448, 64, 64],
  garage: [0, 512, 128, 128], gdoor: [128, 512, 128, 128], shrub: [256, 512, 128, 128], flax: [384, 512, 128, 128],
  rail: [0, 640, 128, 32], glassbal: [0, 672, 128, 32], brickw: [128, 640, 128, 64], rockw: [256, 640, 128, 64], rafter: [384, 640, 128, 32], hedge: [384, 672, 128, 32],
  dFlat: [0, 704, 64, 128], small: [64, 704, 64, 64], louvre: [64, 768, 64, 64], dShed: [128, 704, 64, 128], glaz2: [192, 704, 128, 128], alum2: [320, 704, 128, 128],
  bwall: [448, 704, 64, 128],
};
export const HAT_W = 512, HAT_H = 1024;
export function hUV(name) {
  const [x, y, w, h] = HREG[name];
  return [(x + 0.5) / HAT_W, 1 - (y + h - 0.5) / HAT_H, (x + w - 0.5) / HAT_W, 1 - (y + 0.5) / HAT_H];
}
const FABRIC = [[150, 40, 40], [60, 80, 120], [180, 150, 90], [90, 110, 70], [120, 70, 110], [200, 190, 170], [70, 60, 50], [170, 100, 60]];
// Glass with what's behind it: 0 nets + drapes, 1 venetian half down, 2 dark + reflection, 3 drapes drawn, 4 roller blind
function glass(g, R, x, y, w, h, kind, fab) {
  const gr = g.createLinearGradient(x, y, x + w * 0.6, y + h);
  gr.addColorStop(0, '#6d8696'); gr.addColorStop(0.5, '#33444f'); gr.addColorStop(1, '#141c22');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  const [fr, fg, fb] = fab;
  if (kind === 0) { g.fillStyle = 'rgba(232,230,220,0.78)'; g.fillRect(x, y + h * 0.15, w, h * 0.85); g.fillStyle = rgb(fr, fg, fb); g.fillRect(x, y, Math.max(2, w * 0.18), h); g.fillRect(x + w - Math.max(2, w * 0.18), y, Math.max(2, w * 0.18), h); }
  else if (kind === 1) { g.fillStyle = '#cfcbc2'; for (let yy = y; yy < y + h * 0.55; yy += 3) g.fillRect(x, yy, w, 2); }
  else if (kind === 3) { g.fillStyle = rgb(fr, fg, fb); g.fillRect(x, y, w, h); g.fillStyle = rgb(fr * 0.6, fg * 0.6, fb * 0.6); for (let xx = x + 2; xx < x + w; xx += 5) g.fillRect(xx, y, 1, h); }
  else if (kind === 4) { g.fillStyle = rgb(215, 200, 165); g.fillRect(x, y, w, h * 0.38); g.fillStyle = '#8a7a5a'; g.fillRect(x, y + h * 0.38, w, 2); }
  g.fillStyle = 'rgba(255,255,255,0.16)';                                                 // sky reflection streak
  g.beginPath(); g.moveTo(x + w * 0.15, y); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.1, y + h * 0.7); g.lineTo(x, y + h * 0.7); g.lineTo(x, y + h * 0.3); g.fill();
}
function frameBox(g, x, y, w, h, col, sh = '#9c9a94') { g.fillStyle = sh; g.fillRect(x, y, w, h); g.fillStyle = col; g.fillRect(x + 1, y + 1, w - 2, h - 2); }
// Double-hung sash in white facings, fills the whole region (facings drawn; sill is geometry).
function sashWin(g, R, x, y, w, h, kind, bars) {
  frameBox(g, x, y, w, h, '#f3f1ea');
  g.fillStyle = '#dcd9d0'; g.fillRect(x + 1, y + 1, w - 2, 5);                         // head shadow
  const ix = x + 6, iw = w - 12, top = y + 10, mid = y + Math.round(h * 0.5), bot = y + h - 8;
  const fab = FABRIC[R() * FABRIC.length | 0];
  glass(g, R, ix + 3, top + 3, iw - 6, mid - top - 6, kind === 0 ? 2 : kind, fab);
  glass(g, R, ix + 3, mid + 3, iw - 6, bot - mid - 6, kind, fab);
  g.fillStyle = '#f7f5ef'; g.fillRect(ix, mid - 3, iw, 6);                             // meeting rails
  g.fillStyle = '#a7a49c'; g.fillRect(ix, mid + 3, iw, 1);
  if (bars) { g.fillStyle = '#f7f5ef'; g.fillRect(x + w / 2 - 1, top, 3, bot - top); }
  g.fillStyle = 'rgba(80,70,60,0.35)'; for (let i = 0; i < 10; i++) g.fillRect(x + R() * w, y + R() * h, 1, 1 + R() * 3);
}
function casement(g, R, x, y, w, h, leaves, lead, kind, frame = '#f3f1ea') {
  frameBox(g, x, y, w, h, frame);
  const fab = FABRIC[R() * FABRIC.length | 0], tl = Math.round(h * 0.3), lw = (w - 8) / leaves;
  for (let i = 0; i < leaves; i++) {
    const lx = x + 4 + i * lw;
    glass(g, R, lx + 3, y + 5, lw - 6, tl - 8, 2, fab);
    if (lead) {                                                                                 // leadlight top-lights
      g.fillStyle = ['#c9a23a', '#7aa36a', '#b8503e', '#d9d2b0'][i % 4]; g.fillRect(lx + lw / 2 - 3, y + 8, 6, tl - 14);
      g.strokeStyle = '#2a2a28'; g.lineWidth = 1; for (let k = 0; k < 3; k++) g.strokeRect(lx + 3 + k * (lw - 6) / 3, y + 5, (lw - 6) / 3, tl - 8);
    }
    glass(g, R, lx + 3, y + tl + 2, lw - 6, h - tl - 8, kind, fab);
    g.fillStyle = frame; g.fillRect(lx + lw - 2, y, 4, h);
  }
  g.fillStyle = frame; g.fillRect(x, y + tl - 3, w, 5);
}
function doorLeaf(g, R, x, y, w, h, kind) {
  g.fillStyle = '#2a2622'; g.fillRect(x, y, w, h);
  const fl = Math.round(h * 0.17);
  if (kind === 'villa') {
    glass(g, R, x + 4, y + 3, w - 8, fl - 6, 2, FABRIC[0]); g.fillStyle = '#e6e3da'; g.fillRect(x + w / 2 - 1, y + 3, 2, fl - 6);
    g.fillStyle = '#dcdcdc'; g.fillRect(x + 4, y + fl, w - 8, h - fl - 2);
    for (const [px, py, pw, ph] of [[9, fl + 8, 20, 36], [35, fl + 8, 20, 36], [9, fl + 52, 20, 44], [35, fl + 52, 20, 44]]) {
      g.fillStyle = '#b0b0b0'; g.fillRect(x + px, y + py, pw, ph); g.fillStyle = '#efefef'; g.fillRect(x + px + 2, y + py + 2, pw - 4, ph - 4);
      if (py === fl + 8) { g.fillStyle = ['#c9a23a', '#6f9a6a', '#b04a3a'][R() * 3 | 0]; g.fillRect(x + px + 4, y + py + 4, pw - 8, ph - 8); g.fillStyle = '#3a3a3a'; g.fillRect(x + px + pw / 2 - 1, y + py + 4, 1, ph - 8); }
    }
  } else if (kind === 'bung') {
    g.fillStyle = '#d8d8d8'; g.fillRect(x + 4, y + 3, w - 8, h - 5);
    for (let i = 0; i < 3; i++) { glass(g, R, x + 9 + i * 16, y + 12, 13, 34, 2, FABRIC[0]); g.fillStyle = '#c9a23a'; g.fillRect(x + 13 + i * 16, y + 15, 5, 6); }
    for (let i = 0; i < 3; i++) { g.fillStyle = '#ababab'; g.fillRect(x + 9 + i * 16, y + 56, 13, 62); g.fillStyle = '#e8e8e8'; g.fillRect(x + 11 + i * 16, y + 58, 9, 58); }
  } else if (kind === 'state') {
    g.fillStyle = '#e0e0e0'; g.fillRect(x + 4, y + 3, w - 8, h - 5);
    for (let k = x + 8; k < x + w - 6; k += 6) { g.fillStyle = '#c4c4c4'; g.fillRect(k, y + 3, 1, h - 5); }
    for (let i = 0; i < 3; i++) glass(g, R, x + 22 + i * 4, y + 18 + i * 14, 14, 10, 2, FABRIC[0]);
  } else if (kind === 'mod') {
    g.fillStyle = '#d0d0d0'; g.fillRect(x + 3, y + 3, w - 22, h - 5);
    glass(g, R, x + w - 16, y + 3, 12, h - 6, 2, FABRIC[0]);
    g.fillStyle = '#9a9a9a'; g.fillRect(x + w - 26, y + 50, 2, 34);
  } else if (kind === 'flat') {
    g.fillStyle = '#d4d4d4'; g.fillRect(x + 4, y + 3, w - 8, h - 5); glass(g, R, x + 22, y + 16, 20, 30, 2, FABRIC[0]);
    g.fillStyle = '#5a5a5a'; g.font = '700 14px Arial'; g.textAlign = 'center'; g.fillText(String(1 + (R() * 9 | 0)), x + w / 2, y + 66);
  } else if (kind === 'shed') {
    g.fillStyle = '#d6d6d6'; g.fillRect(x + 3, y + 3, w - 6, h - 5);
    for (let k = x + 3; k < x + w - 3; k += 9) { g.fillStyle = '#a2a2a2'; g.fillRect(k, y + 3, 1, h - 5); }
    g.fillStyle = '#bdbdbd'; g.fillRect(x + 3, y + 18, w - 6, 8); g.fillRect(x + 3, y + h - 26, w - 6, 8);
    g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(-1.1); g.fillRect(-48, -4, 96, 8); g.restore();
  }
  g.fillStyle = '#c9a23a'; g.fillRect(x + w - 14, y + Math.round(h * 0.55), 4, 6);           // brass knob
  g.fillStyle = 'rgba(40,30,20,0.3)'; g.fillRect(x + 4, y + h - 10, w - 8, 8);              // kick grime
}
const texAtlas = canvasTex(HAT_W, HAT_H, g => {
  const R = rng(21), r = n => HREG[n];
  // sash windows: 4 variants (behind-glass treatment), with 2/2 glazing bars on some
  [0, 1, 3, 4].forEach((k, i) => { const [x, y, w, h] = r('sash' + i); sashWin(g, R, x, y, w, h, k, i === 2); });
  { const [x, y, w, h] = r('twin0'); sashWin(g, R, x, y, w / 2 + 2, h, 0, false); sashWin(g, R, x + w / 2 - 2, y, w / 2 + 2, h, 1, false); }
  { const [x, y, w, h] = r('twin1'); sashWin(g, R, x, y, w / 2 + 2, h, 4, true); sashWin(g, R, x + w / 2 - 2, y, w / 2 + 2, h, 3, true); }
  { const [x, y, w, h] = r('case'); casement(g, R, x, y, w, h, 2, false, 0); }
  { const [x, y, w, h] = r('case3'); casement(g, R, x, y, w, h, 3, true, 4); }
  { const [x, y, w, h] = r('state'); frameBox(g, x, y, w, h, '#f1efe6');
    glass(g, R, x + 44, y + 6, 40, h - 12, 0, FABRIC[2]);
    for (const sx of [x + 6, x + 88]) for (let k = 0; k < 3; k++) glass(g, R, sx, y + 6 + k * 39, 34, 35, k === 2 ? 4 : 2, FABRIC[1]);
    g.fillStyle = '#f1efe6'; g.fillRect(x, y + 40, 44, 3); g.fillRect(x + 84, y + 40, 44, 3); }
  { const [x, y, w, h] = r('alum'); frameBox(g, x, y, w, h, '#a9aba8', '#5a5c5c');
    glass(g, R, x + 4, y + 4, w / 2 - 6, h - 8, 1, FABRIC[5]); glass(g, R, x + w / 2 + 2, y + 4, w / 2 - 6, h * 0.3, 2, FABRIC[5]); glass(g, R, x + w / 2 + 2, y + h * 0.3 + 6, w / 2 - 6, h * 0.7 - 10, 4, FABRIC[5]);
    g.fillStyle = '#8a8c8a'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x + w / 2, y + h * 0.3 + 2, w / 2, 3); }
  { const [x, y, w, h] = r('alum2'); frameBox(g, x, y, w, h, '#4a3a2e', '#2a221c');                 // bronze anodised (1980s)
    glass(g, R, x + 4, y + 4, w * 0.62, h - 8, 3, FABRIC[6]); glass(g, R, x + w * 0.62 + 8, y + 4, w * 0.38 - 12, h - 8, 2, FABRIC[6]); }
  { const [x, y, w, h] = r('glaz'); frameBox(g, x, y, w, h, '#2e3133', '#1a1c1d');
    glass(g, R, x + 4, y + 4, w * 0.6 - 6, h - 8, 2, FABRIC[6]); glass(g, R, x + w * 0.6 + 2, y + 4, w * 0.4 - 6, h - 8, 4, FABRIC[5]); }
  { const [x, y, w, h] = r('glaz2'); frameBox(g, x, y, w, h, '#e9e9e6', '#9a9a96');
    glass(g, R, x + 4, y + 4, w - 8, h * 0.7, 2, FABRIC[6]); glass(g, R, x + 4, y + h * 0.7 + 8, w - 8, h * 0.3 - 12, 1, FABRIC[5]); }
  { const [x, y, w, h] = r('slider'); frameBox(g, x, y, w, h, '#a9aba8', '#5a5c5c');
    glass(g, R, x + 4, y + 4, w / 2 - 6, h - 8, 0, FABRIC[3]); glass(g, R, x + w / 2 + 2, y + 4, w / 2 - 6, h - 8, 2, FABRIC[3]);
    g.fillStyle = '#7a7c7a'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x + w / 2 - 10, y + h / 2, 3, 12); }
  { const [x, y, w, h] = r('dVilla'); doorLeaf(g, R, x, y, w, h, 'villa'); }
  { const [x, y, w, h] = r('dBung'); doorLeaf(g, R, x, y, w, h, 'bung'); }
  { const [x, y, w, h] = r('dState'); doorLeaf(g, R, x, y, w, h, 'state'); }
  { const [x, y, w, h] = r('dMod'); doorLeaf(g, R, x, y, w, h, 'mod'); }
  { const [x, y, w, h] = r('dFlat'); doorLeaf(g, R, x, y, w, h, 'flat'); }
  { const [x, y, w, h] = r('dShed'); doorLeaf(g, R, x, y, w, h, 'shed'); }
  { const [x, y, w, h] = r('small'); frameBox(g, x, y, w, h, '#f1efe6'); g.fillStyle = '#c9cdd0'; g.fillRect(x + 6, y + 6, w - 12, h - 12);
    specks(g, R, x + 6, y + 6, w - 12, h - 12, 120, 170, 230, 1); g.fillStyle = '#f1efe6'; g.fillRect(x, y + 24, w, 4); }
  { const [x, y, w, h] = r('louvre'); frameBox(g, x, y, w, h, '#b8bab8', '#666'); for (let yy = y + 5; yy < y + h - 5; yy += 7) { g.fillStyle = '#8fa2ad'; g.fillRect(x + 5, yy, w - 10, 5); g.fillStyle = '#e7ecee'; g.fillRect(x + 5, yy, w - 10, 1); } }
  { const [x, y, w, h] = r('bwall'); g.fillStyle = '#e8e4da'; g.fillRect(x, y, w, h); specks(g, R, x, y, w, h, 300, 180, 230, 1); }
  // cast-iron lace frieze (tile = 1 m)
  { const [x, y, w, h] = r('lace'); g.strokeStyle = '#f4f2ec'; g.fillStyle = '#f4f2ec'; g.lineWidth = 2;
    g.fillRect(x, y, w, 4); g.fillRect(x, y + h - 5, w, 3);
    for (let i = 0; i < 8; i++) { const cx = x + 16 + i * 32;
      g.beginPath(); g.arc(cx, y + 16, 6, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(cx - 16, y + 4); g.quadraticCurveTo(cx, y + 12, cx + 16, y + 4); g.stroke();
      g.fillRect(cx - 1, y + 22, 2, 6); g.fillRect(cx + 15, y + 4, 2, h - 8);
      g.beginPath(); g.moveTo(cx - 8, y + 27); g.lineTo(cx, y + 22); g.lineTo(cx + 8, y + 27); g.stroke(); } }
  { const [x, y, w, h] = r('balus'); g.fillStyle = '#f4f2ec'; g.fillRect(x, y, w, 5); g.fillRect(x, y + h - 5, w, 5);
    for (let bx = x + 3; bx < x + w; bx += 11) { g.fillRect(bx, y + 5, 4, h - 10); g.fillRect(bx - 1, y + 10, 6, 3); g.fillRect(bx - 1, y + h - 13, 6, 3); } }
  { const [x, y, w, h] = r('picket'); g.fillStyle = '#f4f2ec'; g.fillRect(x, y + 16, w, 5); g.fillRect(x, y + h - 14, w, 5);
    for (let px = x + 1; px < x + w - 6; px += 11) { g.beginPath(); g.moveTo(px, y + 9); g.lineTo(px + 3.5, y + 2); g.lineTo(px + 7, y + 9); g.lineTo(px + 7, y + h - 2); g.lineTo(px, y + h - 2); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(90,90,80,0.5)'; for (let px = x + 1; px < x + w - 6; px += 11) g.fillRect(px + 5, y + 10, 2, h - 12); }
  { const [x, y, w, h] = r('slat'); for (let yy = y + 1; yy < y + h; yy += 8) { g.fillStyle = grey(210 + R() * 30); g.fillRect(x, yy, w, 6); g.fillStyle = grey(160); g.fillRect(x, yy + 5, w, 1); }
    g.fillStyle = grey(140); g.fillRect(x, y, 3, h); g.fillRect(x + w - 3, y, 3, h); }
  { const [x, y, w, h] = r('bracket'); g.fillStyle = '#f4f2ec'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + 7);
    g.quadraticCurveTo(x + 14, y + 14, x + 7, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x + 20, y + 18, 7, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + 39, y + 10, 4, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(x + 9, y + 38, 3, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over'; }
  { const [x, y, w, h] = r('skirt'); g.fillStyle = grey(225); g.fillRect(x, y, w, h);
    for (let px = x; px < x + w; px += 12) { g.fillStyle = grey(140); g.fillRect(px + 11, y, 1, h); }
    for (const vx of [x + 22, x + 86]) { g.fillStyle = '#2a2a28'; g.fillRect(vx, y + 10, 20, 10); g.fillStyle = grey(200); for (let k = 0; k < 3; k++) g.fillRect(vx, y + 12 + k * 3, 20, 1); }
    specks(g, R, x, y, w, h, 120, 120, 180, 0.6); }
  { const [x, y, w, h] = r('lattice'); g.strokeStyle = '#ecebe5'; g.lineWidth = 2; g.fillStyle = '#ecebe5'; g.fillRect(x, y, w, 3);
    for (let k = -h; k < w; k += 10) { g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); g.stroke(); g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + k + h, y + h); g.stroke(); } }
  { const [x, y, w, h] = r('shingle'); g.fillStyle = grey(140); g.fillRect(x, y, w, h);
    for (let row = 0; row < 8; row++) for (let c = -1; c < 11; c++) { const sx = x + c * 12 + (row % 2) * 6, sy = y + row * 8, v = 205 + R() * 40;
      g.fillStyle = grey(v); g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + 11, sy); g.lineTo(sx + 11, sy + 5); g.quadraticCurveTo(sx + 5.5, sy + 11, sx, sy + 5); g.closePath(); g.fill(); } }
  { const [x, y, w, h] = r('batten'); g.fillStyle = grey(225); g.fillRect(x, y, w, h); specks(g, R, x, y, w, h, 500, 170, 250, 1);
    for (let px = x + 4; px < x + w; px += 16) { g.fillStyle = grey(140); g.fillRect(px + 4, y, 1, h); g.fillStyle = grey(245); g.fillRect(px, y, 4, h); }
    g.fillStyle = grey(245); g.fillRect(x, y + h - 6, w, 6); }
  { const [x, y, w, h] = r('vent'); g.fillStyle = '#f2f0ea'; g.beginPath(); g.moveTo(x + w / 2, y + 2); g.lineTo(x + w - 2, y + h - 2); g.lineTo(x + 2, y + h - 2); g.closePath(); g.fill();
    for (let yy = y + 22; yy < y + h - 6; yy += 6) { const half = (yy - y) / h * (w / 2) - 8; g.fillStyle = '#3a3a38'; g.fillRect(x + w / 2 - half, yy, half * 2, 3); } }
  { const [x, y, w, h] = r('garage'); frameBox(g, x, y, w, h, '#e6e6e2', '#7a7a76');
    for (let yy = y + 4; yy < y + h - 2; yy += 6) { g.fillStyle = grey(196); g.fillRect(x + 3, yy + 4, w - 6, 2); g.fillStyle = grey(244); g.fillRect(x + 3, yy, w - 6, 1); }
    specks(g, R, x, y, w, h, 200, 140, 200, 0.5); g.fillStyle = 'rgba(70,60,40,0.35)'; g.fillRect(x + 3, y + h - 14, w - 6, 12); }
  { const [x, y, w, h] = r('gdoor'); frameBox(g, x, y, w, h, '#d6d6d2', '#6a6a66');
    for (const hx of [x + 4, x + w / 2 + 1]) { const hw = w / 2 - 5;
      for (let k = hx; k < hx + hw; k += 8) { g.fillStyle = grey(170); g.fillRect(k, y + 4, 1, h - 8); }
      g.fillStyle = grey(190); g.fillRect(hx, y + 14, hw, 8); g.fillRect(hx, y + h - 22, hw, 8);
      g.save(); g.translate(hx + hw / 2, y + h / 2); g.rotate(-0.95); g.fillRect(-58, -4, 116, 8); g.restore();
      glass(g, R, hx + 6, y + 28, hw - 12, 18, 2, FABRIC[6]); } }
  { const [x, y, w, h] = r('shrub'); const cols = ['#3f5f2a', '#4f7232', '#2f4a22', '#5e8040', '#6b8a3a'];
    for (let i = 0; i < 260; i++) { const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * 0.46, cx = x + w / 2 + Math.cos(a) * rr * w, cy = y + h * 0.56 + Math.sin(a) * rr * h * 0.86;
      g.fillStyle = cols[R() * cols.length | 0]; g.fillRect(cx - 3, cy - 2, 5 + R() * 4, 3 + R() * 3); }
    for (let i = 0; i < 30; i++) { g.fillStyle = ['#c84a6a', '#e8e0d0', '#d8b03a'][i % 3]; g.fillRect(x + 20 + R() * (w - 40), y + 20 + R() * (h - 40), 3, 3); } }
  { const [x, y, w, h] = r('flax'); g.lineCap = 'round';
    for (let i = 0; i < 46; i++) { const a = -Math.PI / 2 + (R() - 0.5) * 2.4, len = h * (0.45 + R() * 0.5), bx = x + w / 2 + (R() - 0.5) * 16;
      g.strokeStyle = ['#4a5f2a', '#5d7432', '#3c4f25', '#6f6a35'][i % 4]; g.lineWidth = 3 + R() * 2;
      g.beginPath(); g.moveTo(bx, y + h - 2); g.quadraticCurveTo(bx + Math.cos(a) * len * 0.4, y + h - 2 + Math.sin(a) * len * 0.7, bx + Math.cos(a) * len, y + h - 2 + Math.sin(a) * len); g.stroke(); } }
  { const [x, y, w, h] = r('rail'); g.fillStyle = '#e8e8e4'; g.fillRect(x, y, w, 4); g.fillRect(x, y + h - 4, w, 3); for (let bx = x + 2; bx < x + w; bx += 9) g.fillRect(bx, y + 4, 2, h - 6); }
  { const [x, y, w, h] = r('glassbal'); g.fillStyle = '#8fa4ae'; g.fillRect(x, y + 3, w, h - 3); g.fillStyle = '#b4c6cd'; g.fillRect(x + 6, y + 6, 20, h - 10);
    g.fillStyle = '#d6d8d8'; g.fillRect(x, y, w, 3); for (let bx = x; bx < x + w; bx += 64) g.fillRect(bx, y, 2, h); }
  { const [x, y, w, h] = r('brickw'); g.fillStyle = '#aaa294'; g.fillRect(x, y, w, h);
    for (let row = 0; row < 7; row++) for (let c = -1; c < 7; c++) { const bx = x + c * 20 + (row % 2) * 10, k = 0.8 + R() * 0.35;
      g.fillStyle = rgb(150 * k, 64 * k, 46 * k); g.fillRect(Math.max(x, bx + 1), y + 8 + row * 8, 18, 6); }
    g.fillStyle = '#c9c3b7'; g.fillRect(x, y, w, 8); g.fillStyle = '#8a8478'; g.fillRect(x, y + 7, w, 1); }
  { const [x, y, w, h] = r('rockw'); g.fillStyle = '#4c4a46'; g.fillRect(x, y, w, h);
    for (let i = 0; i < 46; i++) { const v = 95 + R() * 70; g.fillStyle = rgb(v, v * 0.96, v * 0.9); g.fillRect(x + R() * (w - 18), y + 6 + R() * (h - 14), 10 + R() * 14, 6 + R() * 8); }
    g.fillStyle = '#9d9a92'; g.fillRect(x, y, w, 6); }
  { const [x, y, w, h] = r('rafter'); g.fillStyle = '#e6e2d6'; g.fillRect(x, y, w, h); for (let bx = x + 12; bx < x + w; bx += 32) { g.fillStyle = '#8a7a64'; g.fillRect(bx, y, 7, h); g.fillStyle = '#5a4e40'; g.fillRect(bx + 7, y, 2, h); } }
  { const [x, y, w, h] = r('hedge'); g.fillStyle = '#2f4a22'; g.fillRect(x, y + 2, w, h - 2); for (let i = 0; i < 300; i++) { g.fillStyle = ['#3f5f2a', '#4f7232', '#5e8040', '#263d1c'][i % 4]; g.fillRect(x + R() * w, y + R() * h, 3, 2); } }
});
texAtlas.wrapS = texAtlas.wrapT = THREE.ClampToEdgeWrapping;

const lam = (map, extra) => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, ...extra });
// Metres per texture repeat (across, up).
export const TILE = { wb: [1.5, 1.5], wb2: [1.5, 1.5], rc: [1.5, 1.5], brick: [1.38, 1.38], block: [1.6, 1.6], vboard: [1.2, 1.2], panel: [2.4, 2.4],
  iron: [1, 1], tile: [1.4, 1.4], memb: [2, 2] };
export const HMAT = {
  wb: lam(texWB), wb2: lam(texWB2), rc: lam(texRC), brick: lam(texBrick), block: lam(texBlock), vboard: lam(texVB), panel: lam(texPanel),
  iron: lam(texIron), tile: lam(texTile), memb: lam(texMemb),
  atlas: lam(texAtlas, { alphaTest: 0.5 }),
  plain: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
};
