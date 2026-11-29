import { canvasTex } from './render.js';

// ================= Commercial building textures (PSX-era, slightly gritty) =================
// All procedural, seeded (same pixels every load), 32 px per metre, no radial gradients.
//  * texWall  – 128 x 2048 "storey band" atlas: 16 bands, each 4 m wide x 4 m tall, tiling across (U)
//               only. A wall quad maps one storey (floor at the band's bottom) or less. Painted bands are
//               drawn near-white so vertex colour tints them; brick / concrete / glass keep their own colour.
//  * texFac   – facade parts atlas (alpha-tested): shopfront glass with interiors, stall risers, transoms,
//               doors, windows (sash, steel, deco, aluminium, lancet, rose…), roller doors, vents.
//  * texDecor – detail atlas (alpha-tested): fire escape, balustrades, ghost signs, murals, posters, AC units,
//               crosses, graffiti, plus text slots for parapet name / date panels (drawn on demand).
//  * texRoof  – tiling flat-roof membrane (4 m), tinted with the aerial roof colour.

export function seeded(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const PX = 32;                         // pixels per metre
const FONT = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

// ---- shared painting helpers ----
function speckle(g, R, x, y, w, h, n, col, size = 1) {
  for (let i = 0; i < n; i++) { g.fillStyle = col(R()); g.fillRect(x + (R() * w | 0), y + (R() * h | 0), size, size); }
}
// vertical grime streaks, wrapped horizontally inside [x, x+w)
function streaks(g, R, x, y, w, h, n, alpha) {
  for (let i = 0; i < n; i++) {
    const sx = x + (R() * w | 0), len = h * (0.2 + R() * 0.8), sw = 1 + (R() * 3 | 0);
    g.fillStyle = rgb(40, 36, 30, alpha * (0.4 + R() * 0.6)); g.fillRect(sx, y, sw, len);
    if (sx + sw > x + w) g.fillRect(sx - w, y, sw, len);
  }
}
function crack(g, R, x, y, len, col) {
  g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y);
  let cx = x, cy = y;
  for (let i = 0; i < 5; i++) { cx += (R() - 0.5) * len * 0.5; cy += len / 5; g.lineTo(cx | 0, cy | 0); }
  g.stroke();
}
function dirtFoot(g, x, y, w, h) {                        // darker band at the foot of a wall
  const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(50,44,36,0)'); gr.addColorStop(1, 'rgba(50,44,36,0.45)');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
}
// window glass with a hint of interior: kind 0 curtains, 1 blinds, 2 dark, 3 lit, 4 office
function glass(g, R, x, y, w, h, kind = 0) {
  const gr = g.createLinearGradient(x, y, x + w * 0.6, y + h);
  gr.addColorStop(0, '#71899a'); gr.addColorStop(0.55, '#33424d'); gr.addColorStop(1, '#1a2228');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  if (kind === 0) { g.fillStyle = 'rgba(232,228,214,0.8)'; g.fillRect(x, y, Math.max(1, w * 0.3), h); g.fillRect(x + w * 0.72, y, w * 0.28, h); }
  else if (kind === 1) { g.fillStyle = 'rgba(226,214,184,0.85)'; g.fillRect(x, y, w, h * (0.25 + R() * 0.4)); for (let yy = y + 2; yy < y + h * 0.5; yy += 3) { g.fillStyle = 'rgba(120,110,90,0.4)'; g.fillRect(x, yy, w, 1); } }
  else if (kind === 3) { g.fillStyle = 'rgba(255,214,140,0.35)'; g.fillRect(x + 1, y + h * 0.3, w - 2, h * 0.7); }
  else if (kind === 4) { for (let yy = y + 1; yy < y + h; yy += 2) { g.fillStyle = 'rgba(200,204,206,0.35)'; g.fillRect(x, yy, w, 1); } }
  g.fillStyle = 'rgba(255,255,255,0.18)';                  // sky reflection streak
  g.beginPath(); g.moveTo(x + w * 0.15, y); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.05, y + h); g.lineTo(x, y + h); g.lineTo(x, y + h * 0.6); g.fill();
}
// double-hung sash window (white frames), for bands and cells
function sashWin(g, R, x, y, w, h, frame = '#f4f2ea', kind = 0) {
  g.fillStyle = frame; g.fillRect(x, y, w, h);
  const f = Math.max(2, w * 0.08 | 0);
  glass(g, R, x + f, y + f, w - 2 * f, (h - 3 * f) / 2, kind);
  glass(g, R, x + f, y + 2 * f + (h - 3 * f) / 2, w - 2 * f, (h - 3 * f) / 2, kind === 0 ? 2 : kind);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + f, y + h / 2, w - 2 * f, 1);
}

// ================= Wall band atlas =================
export const BAND = { board: 0, boardWin: 1, brick: 2, brickWin: 3, plaster: 4, plasterWin: 5, concrete: 6, ribbon: 7,
  block: 8, blockWin: 9, iron: 10, panel: 11, aptGlass: 12, classroom: 13, plinth: 14, glazing: 15 };
export const BAND_M = 4, BAND_N = 16;
const BW = 128, BH = 128;
function brickCourse(g, R, x0, y0, w, h, base) {
  g.fillStyle = '#8d8478'; g.fillRect(x0, y0, w, h);       // mortar
  for (let y = 0, row = 0; y < h; y += 4, row++) {
    for (let x = (row % 2) * 4 - 4; x < w; x += 8) {
      const v = R(), [r, gg, b] = base;
      g.fillStyle = rgb(r + (v - 0.5) * 40, gg + (v - 0.5) * 24, b + (v - 0.5) * 18);
      g.fillRect(x0 + x, y0 + y, 7, 3);
      if (x < 0) g.fillRect(x0 + x + w, y0 + y, 7, 3);
    }
  }
}
function bandDraw(g, k, R) {
  const y = k * BH, bot = y + BH, m = v => bot - v * PX;   // m(metres above floor) -> canvas y
  const name = Object.keys(BAND).find(n => BAND[n] === k);
  switch (name) {
    case 'board': case 'boardWin': case 'classroom': {
      g.fillStyle = '#efede6'; g.fillRect(0, y, BW, BH);
      for (let yy = y; yy < bot; yy += 5) { g.fillStyle = '#c9c5ba'; g.fillRect(0, yy + 4, BW, 1); g.fillStyle = '#fbfaf5'; g.fillRect(0, yy, BW, 1); }
      speckle(g, R, 0, y, BW, BH, 120, v => rgb(150 + v * 40, 145 + v * 40, 132 + v * 40, 0.5));
      streaks(g, R, 0, y + 20, BW, BH - 20, 6, 0.08);
      if (name === 'boardWin') {
        g.fillStyle = '#f7f6f0'; g.fillRect(44, m(2.55), 40, 58); g.fillRect(40, m(0.85), 48, 4);  // facings + sill
        sashWin(g, R, 48, m(2.45), 32, 50, '#fbfbf6', R() < 0.5 ? 0 : 1);
        g.fillStyle = 'rgba(60,50,40,0.25)'; g.fillRect(40, m(0.85) + 4, 48, 2);
      }
      if (name === 'classroom') {                         // big multi-pane windows + clerestory strip
        g.fillStyle = '#f6f5ef'; g.fillRect(0, m(2.75), BW, 64);
        for (let i = 0; i < 2; i++) {
          const wx = 6 + i * 64;
          glass(g, R, wx, m(2.65), 52, 50, 4);
          g.fillStyle = '#f6f5ef'; for (let c = 1; c < 4; c++) g.fillRect(wx + c * 13, m(2.65), 2, 50); g.fillRect(wx, m(1.75), 52, 2);
        }
        glass(g, R, 0, m(3.45), BW, 14, 2); g.fillStyle = '#f6f5ef'; for (let c = 0; c < BW; c += 16) g.fillRect(c, m(3.45), 2, 14);
        g.fillStyle = 'rgba(60,50,40,0.3)'; g.fillRect(0, m(1.05), BW, 2);
      }
      dirtFoot(g, 0, bot - 14, BW, 14); break;
    }
    case 'brick': case 'brickWin': {
      brickCourse(g, R, 0, y, BW, BH, [150, 72, 52]);
      streaks(g, R, 0, y, BW, BH, 10, 0.12);
      speckle(g, R, 0, y, BW, BH, 60, v => rgb(60 + v * 50, 40 + v * 30, 30, 0.5), 2);
      if (name === 'brickWin') {                          // timber sash under a segmental brick arch
        g.fillStyle = '#7a3a28'; g.beginPath(); g.arc(64, m(2.45), 22, Math.PI, 0); g.fill();
        g.fillStyle = '#d8d2c2'; g.fillRect(40, m(0.88), 48, 4);       // concrete sill
        sashWin(g, R, 46, m(2.45), 36, 50, '#efeadc', R() < 0.5 ? 1 : 0);
        g.fillStyle = '#efeadc'; g.beginPath(); g.arc(64, m(2.45) + 1, 18, Math.PI, 0); g.fill();
        glass(g, R, 49, m(2.45) - 14, 30, 13, 2);
      }
      dirtFoot(g, 0, bot - 16, BW, 16); break;
    }
    case 'plaster': case 'plasterWin': {
      g.fillStyle = '#eceae2'; g.fillRect(0, y, BW, BH);
      speckle(g, R, 0, y, BW, BH, 500, v => rgb(200 + v * 50, 198 + v * 50, 190 + v * 50, 0.6));
      for (let i = 0; i < 5; i++) { g.fillStyle = rgb(210, 205, 194, 0.6); g.fillRect(R() * BW, y + R() * BH, 6 + R() * 18, 4 + R() * 10); }  // patches
      for (let i = 0; i < 3; i++) crack(g, R, 4 + R() * 120, y + R() * 80, 30, 'rgba(90,84,74,0.55)');
      streaks(g, R, 0, y, BW, BH, 9, 0.1);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y, BW, 1);
      if (name === 'plasterWin') {                        // steel multi-pane window with plaster surround
        g.fillStyle = '#dedad0'; g.fillRect(40, m(2.6), 48, 60);
        g.fillStyle = '#3c4248'; g.fillRect(44, m(2.5), 40, 52);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) glass(g, R, 46 + c * 13, m(2.48) + r * 13, 11, 11, r < 2 ? 1 : 2);
        g.fillStyle = 'rgba(80,60,40,0.35)'; g.fillRect(60, m(0.9), 2, 18);   // rust drip from the sill
      }
      dirtFoot(g, 0, bot - 14, BW, 14); break;
    }
    case 'concrete': case 'plinth': {
      g.fillStyle = name === 'plinth' ? '#b9b4a8' : '#c9c5bb'; g.fillRect(0, y, BW, BH);
      speckle(g, R, 0, y, BW, BH, 700, v => rgb(150 + v * 70, 148 + v * 68, 140 + v * 64, 0.5));
      if (name === 'concrete') for (let yy = y + 24; yy < bot; yy += 24) { g.fillStyle = 'rgba(90,86,78,0.35)'; g.fillRect(0, yy, BW, 1); }   // board marks
      g.fillStyle = 'rgba(90,86,78,0.3)'; g.fillRect(63, y, 1, BH);
      streaks(g, R, 0, y, BW, BH, 14, 0.14);
      for (let i = 0; i < 2; i++) { g.fillStyle = 'rgba(140,80,40,0.25)'; g.fillRect(R() * BW, y + R() * 40, 2, 30 + R() * 40); }  // rust stains
      if (name === 'plinth') { g.fillStyle = 'rgba(70,90,50,0.35)'; g.fillRect(0, bot - 10, BW, 10); speckle(g, R, 0, bot - 24, BW, 24, 80, v => rgb(60 + v * 30, 80 + v * 30, 40, 0.6), 2); }
      break;
    }
    case 'ribbon': {                                     // 1960s-80s: concrete spandrel + aluminium ribbon window
      g.fillStyle = '#d2cec4'; g.fillRect(0, y, BW, BH);
      speckle(g, R, 0, y, BW, BH, 400, v => rgb(160 + v * 60, 158 + v * 60, 150 + v * 60, 0.5));
      g.fillStyle = '#9a978f'; g.fillRect(0, m(2.55), BW, 50);
      glass(g, R, 0, m(2.5), BW, 46, 4);
      g.fillStyle = '#a9aaa6'; for (let c = 0; c < BW; c += 38) g.fillRect(c, m(2.5), 3, 46);
      g.fillRect(0, m(1.6), BW, 2);
      g.fillStyle = 'rgba(40,36,30,0.3)'; g.fillRect(0, m(0.95), BW, 3);
      streaks(g, R, 0, m(0.95), BW, 30, 10, 0.18);
      break;
    }
    case 'block': case 'blockWin': {
      g.fillStyle = '#e2ded4'; g.fillRect(0, y, BW, BH);
      for (let yy = y, row = 0; yy < bot; yy += 6, row++) {
        g.fillStyle = 'rgba(110,104,94,0.55)'; g.fillRect(0, yy, BW, 1);
        for (let x = (row % 2) * 7; x < BW; x += 13) g.fillRect(x, yy, 1, 6);
      }
      speckle(g, R, 0, y, BW, BH, 300, v => rgb(170 + v * 60, 166 + v * 60, 156 + v * 60, 0.5));
      streaks(g, R, 0, y, BW, BH, 8, 0.1);
      if (name === 'blockWin') {                          // 1970s aluminium slider
        g.fillStyle = '#b8b9b4'; g.fillRect(28, m(2.3), 72, 46);
        glass(g, R, 30, m(2.25), 33, 42, R() < 0.5 ? 0 : 1); glass(g, R, 65, m(2.25), 33, 42, 1);
        g.fillStyle = '#cfcbc0'; g.fillRect(26, m(0.85), 76, 3);
      }
      dirtFoot(g, 0, bot - 12, BW, 12); break;
    }
    case 'iron': {                                       // corrugated cladding, ribs vertical
      for (let x = 0; x < BW; x++) { const s = 0.5 + 0.5 * Math.cos(x / 4 * Math.PI * 2), c = 175 + 60 * s; g.fillStyle = rgb(c, c, c * 0.98); g.fillRect(x, y, 1, BH); }
      for (let yy = y + 60; yy < bot; yy += 60) { g.fillStyle = 'rgba(60,60,60,0.35)'; g.fillRect(0, yy, BW, 1); }
      for (let i = 0; i < 6; i++) { g.fillStyle = rgb(130, 70, 40, 0.25 + R() * 0.2); const rx = R() * BW; g.fillRect(rx, y + R() * BH, 3, 8 + R() * 30); }
      dirtFoot(g, 0, bot - 18, BW, 18); break;
    }
    case 'panel': {                                      // precast / fibre-cement panels
      g.fillStyle = '#e6e4de'; g.fillRect(0, y, BW, BH);
      speckle(g, R, 0, y, BW, BH, 260, v => rgb(190 + v * 50, 190 + v * 50, 184 + v * 50, 0.5));
      g.fillStyle = 'rgba(90,90,86,0.55)'; g.fillRect(0, y, 1, BH); g.fillRect(64, y, 1, BH); g.fillRect(0, y + 64, BW, 1);
      streaks(g, R, 0, y, BW, BH, 6, 0.1); dirtFoot(g, 0, bot - 12, BW, 12); break;
    }
    case 'aptGlass': {                                   // modern flats: glazing + dark cladding + slab edge
      g.fillStyle = '#e4e2dc'; g.fillRect(0, y, BW, BH);
      g.fillStyle = '#5a5e60'; g.fillRect(64, y, 64, BH);                       // dark panel half
      for (let x = 66; x < BW; x += 8) { g.fillStyle = 'rgba(30,30,30,0.4)'; g.fillRect(x, y, 1, BH); }
      g.fillStyle = '#2d3034'; g.fillRect(4, m(2.8), 56, 90); glass(g, R, 6, m(2.75), 25, 86, 1); glass(g, R, 33, m(2.75), 25, 86, 3);
      g.fillStyle = '#2d3034'; g.fillRect(78, m(2.4), 36, 50); glass(g, R, 80, m(2.35), 32, 46, 0);
      g.fillStyle = '#cfcdc6'; g.fillRect(0, bot - 6, BW, 6);                    // slab edge
      break;
    }
    case 'glazing': {                                    // curtain wall
      const gr = g.createLinearGradient(0, y, BW, bot); gr.addColorStop(0, '#8fb0b8'); gr.addColorStop(0.5, '#47707a'); gr.addColorStop(1, '#2b4a52');
      g.fillStyle = gr; g.fillRect(0, y, BW, BH);
      g.fillStyle = '#2a3a3e'; g.fillRect(0, bot - 26, BW, 26);
      g.fillStyle = '#c6cccd'; for (let x = 0; x < BW; x += 48) g.fillRect(x, y, 2, BH); g.fillRect(0, bot - 27, BW, 2);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(10, y); g.lineTo(40, y); g.lineTo(14, bot - 28); g.lineTo(0, bot - 28); g.fill();
      break;
    }
  }
}
export const texWall = canvasTex(BW, BH * BAND_N, g => {
  const R = seeded(1234);
  for (let k = 0; k < BAND_N; k++) bandDraw(g, k, R);
});
// v range of a band for a quad from h0..h1 metres above the band's floor
export function bandV(k, h0, h1) {
  const top = 1 - k / BAND_N, bot = 1 - (k + 1) / BAND_N, s = (top - bot) / BAND_M, pad = 0.5 / (BH * BAND_N);
  return [Math.min(top - pad, bot + pad + h0 * s), Math.min(top - pad, bot + pad + h1 * s)];
}

// ================= Atlas packing (shelf packer) =================
function packer(W, H, cells) {
  const reg = {}; let x = 0, y = 0, rowH = 0;
  for (const [name, w, h] of cells) {
    if (x + w + 4 > W) { x = 0; y += rowH + 4; rowH = 0; }
    reg[name] = [x + 2, y + 2, w, h]; x += w + 4; rowH = Math.max(rowH, h);
  }
  if (y + rowH > H) console.warn('shoptex: atlas overflow', y + rowH, H);
  return reg;
}
const uvOf = (reg, W, H) => name => {
  const r = reg[name]; if (!r) throw new Error('no atlas cell ' + name);
  const [x, y, w, h] = r;
  return [(x + 0.5) / W, 1 - (y + h - 0.5) / H, (x + w - 0.5) / W, 1 - (y + 0.5) / H];   // u0, v0 (bottom), u1, v1 (top)
};

// ================= Facade atlas =================
export const GLASS_N = 13, WIN_KINDS = ['sash2', 'sash2b', 'sash1', 'sash1b', 'steel', 'deco', 'alu', 'casement', 'arch', 'modern', 'school'];
const FAC_W = 512, FAC_H = 1024;
const FAC_CELLS = [
  ...Array.from({ length: GLASS_N }, (_, i) => ['gl' + i, 128, 72]),
  ['riser_timber', 128, 16], ['riser_tile', 128, 16], ['riser_green', 128, 16], ['riser_alu', 128, 16],
  ['tr_lead', 128, 16], ['tr_plain', 128, 16], ['tr_deco', 128, 16],
  ['door_shop', 40, 96], ['door_alu', 64, 88], ['door_panel', 40, 96], ['door_steel', 40, 84], ['door_church', 64, 112],
  ['door_super', 128, 84], ['door_inst', 96, 88],
  ['sash2', 64, 80], ['sash2b', 64, 80], ['sash1', 36, 80], ['sash1b', 36, 80], ['steel', 64, 64], ['deco', 64, 56],
  ['alu', 64, 48], ['casement', 64, 56], ['arch', 36, 84], ['modern', 64, 96], ['school', 96, 64],
  ['lancet', 32, 96], ['rose', 64, 64], ['roller', 96, 96], ['garage', 80, 64], ['vent', 32, 32], ['brand', 64, 64],
  ['clere', 128, 16], ['sideglass', 32, 72], ['tiles', 32, 32],
];
export const FAC_REG = packer(FAC_W, FAC_H, FAC_CELLS);
export const facUV = uvOf(FAC_REG, FAC_W, FAC_H);

// Shop interior behind the glass (4 m x 2.25 m cell)
function shopGlass(g, R, i, x, y, w, h) {
  const back = ['#3b3226', '#e9e4d6', '#2a2c30', '#141218', '#4a3528', '#d9d6cf', '#2c2a2c', '#e8e2da', '#c9cfd2', '#3a3a40', '#2b2622', '#e6e0cc', '#e8dcc0'][i];
  g.fillStyle = back; g.fillRect(x, y, w, h);
  const floor = y + h * 0.82;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, floor, w, h - (floor - y));
  switch (i) {
    case 0: // cafe: warm lights, counter, tables
      for (let k = 0; k < 5; k++) { g.fillStyle = '#ffd27a'; g.fillRect(x + 10 + k * 24, y + 6, 5, 4); g.fillStyle = 'rgba(255,200,110,0.25)'; g.fillRect(x + 4 + k * 24, y + 10, 18, 14); }
      g.fillStyle = '#6b4a2e'; g.fillRect(x + 70, y + 36, 54, 22); g.fillStyle = '#c9b48a'; g.fillRect(x + 70, y + 34, 54, 3);
      for (let k = 0; k < 2; k++) { g.fillStyle = '#d8d2c6'; g.fillRect(x + 12 + k * 28, y + 44, 18, 3); g.fillRect(x + 20 + k * 28, y + 47, 2, 12); }
      g.fillStyle = '#2a2a2a'; g.fillRect(x + 6, y + 18, 30, 16); g.fillStyle = '#f4f1e6'; for (let k = 0; k < 4; k++) g.fillRect(x + 9, y + 21 + k * 3, 22, 1);  // menu board
      break;
    case 1: // dairy / grocer: shelves
      for (let s = 0; s < 4; s++) { g.fillStyle = '#8c8a84'; g.fillRect(x, y + 10 + s * 14, w, 2);
        for (let k = 0; k < 30; k++) { g.fillStyle = ['#d23a2a', '#f2c230', '#2c6fd0', '#3c9a4a', '#f4f1ea', '#e87f2a'][(k * 7 + s * 3 + (R() * 6 | 0)) % 6]; g.fillRect(x + 2 + k * 4.2, y + 3 + s * 14, 3, 7); } }
      g.fillStyle = '#f2c230'; g.fillRect(x + 4, y + 2, 40, 6); g.fillStyle = '#c4161c'; g.fillRect(x + 84, y + 2, 40, 6);   // window posters
      break;
    case 2: // clothing: racks, mannequin
      g.fillStyle = '#9a9a9a'; g.fillRect(x + 8, y + 22, w - 16, 2);
      for (let k = 0; k < 16; k++) { g.fillStyle = ['#8a2f2a', '#2f3f5e', '#d9c9a3', '#1a1a1a', '#6a7d5a'][k % 5]; g.fillRect(x + 10 + k * 7, y + 24, 6, 22 + (k % 3) * 4); }
      g.fillStyle = '#e8e2d6'; g.fillRect(x + 54, y + 12, 8, 8); g.fillStyle = '#b8342c'; g.fillRect(x + 52, y + 20, 12, 22); g.fillStyle = '#2a2a2a'; g.fillRect(x + 54, y + 42, 3, 16); g.fillRect(x + 59, y + 42, 3, 16);
      break;
    case 3: // bar: dark, neon
      g.fillStyle = '#e8452c'; g.fillRect(x + 14, y + 16, 30, 2); g.fillRect(x + 14, y + 16, 2, 12); g.fillStyle = '#4ad0e0'; g.fillRect(x + 80, y + 14, 26, 2); g.fillRect(x + 92, y + 14, 2, 14);
      g.fillStyle = 'rgba(255,180,90,0.3)'; g.fillRect(x + 50, y + 30, 40, 24);
      for (let k = 0; k < 8; k++) { g.fillStyle = ['#e8452c', '#f2c230', '#9ad04c', '#c43ad6'][k % 4]; g.fillRect(x + 4 + k * 15, y + 54, 10, 12); }   // gig posters
      break;
    case 4: // restaurant: tables, cloths, plants
      for (let k = 0; k < 3; k++) { g.fillStyle = '#f1ece0'; g.fillRect(x + 8 + k * 40, y + 42, 26, 6); g.fillStyle = '#5a3a24'; g.fillRect(x + 19 + k * 40, y + 48, 4, 10); g.fillStyle = '#ffcf80'; g.fillRect(x + 20 + k * 40, y + 38, 2, 4); }
      g.fillStyle = '#3d6b33'; g.fillRect(x + 2, y + 30, 8, 28); g.fillRect(x + w - 10, y + 26, 8, 32);
      g.fillStyle = 'rgba(255,190,110,0.3)'; g.fillRect(x, y, w, 20);
      break;
    case 5: // for lease: empty, paper, sign
      g.fillStyle = 'rgba(240,236,220,0.6)'; g.fillRect(x + 4, y + 4, 44, 50); g.fillRect(x + 84, y + 10, 36, 40);
      g.fillStyle = '#d0242a'; g.fillRect(x + 50, y + 20, 30, 18); g.fillStyle = '#ffffff'; g.font = `700 8px ${FONT}`; g.textAlign = 'center'; g.fillText('LEASE', x + 65, y + 32);
      break;
    case 6: // op shop / books: crammed, posters
      for (let k = 0; k < 40; k++) { g.fillStyle = ['#b8342c', '#d9c9a3', '#2f3f5e', '#6a7d5a', '#e0b040', '#7a5a8a'][(R() * 6) | 0]; g.fillRect(x + R() * (w - 10), y + 8 + R() * 50, 6 + R() * 10, 5 + R() * 10); }
      g.fillStyle = '#f4f1ea'; g.fillRect(x + 4, y + 2, 14, 18); g.fillRect(x + 100, y + 4, 16, 20);
      break;
    case 7: // hairdresser / barber: mirrors, chairs
      for (let k = 0; k < 3; k++) { g.fillStyle = '#b8c8d0'; g.fillRect(x + 10 + k * 40, y + 10, 22, 26); g.fillStyle = '#1a1a1a'; g.fillRect(x + 12 + k * 40, y + 40, 18, 14); g.fillRect(x + 19 + k * 40, y + 54, 4, 6); }
      g.fillStyle = '#c4161c'; g.fillRect(x + 122, y + 4, 4, 50); g.fillStyle = '#ffffff'; for (let s = 0; s < 6; s++) g.fillRect(x + 122, y + 8 + s * 8, 4, 3);
      break;
    case 8: // laundromat: machines
      for (let k = 0; k < 6; k++) { g.fillStyle = '#eef0f0'; g.fillRect(x + 4 + k * 20, y + 30, 18, 28); g.fillStyle = '#4a5a64'; g.fillRect(x + 8 + k * 20, y + 36, 10, 10); g.fillStyle = '#f2f4f4'; g.fillRect(x + 4 + k * 20, y + 8, 18, 18); g.fillStyle = '#4a5a64'; g.fillRect(x + 8 + k * 20, y + 12, 10, 10); }
      break;
    case 9: // office / takeaway: venetians
      for (let yy = y; yy < y + h * 0.7; yy += 3) { g.fillStyle = 'rgba(214,214,206,0.85)'; g.fillRect(x, yy, w, 2); }
      g.fillStyle = '#f4f1ea'; g.fillRect(x + 40, y + 44, 48, 14);
      break;
    case 10: // takeaway (kebab, fish & chips, pizza, noodles): lit menu boards over a counter and hot cabinet
      for (let k = 0; k < 3; k++) { g.fillStyle = '#c4161c'; g.fillRect(x + 6 + k * 40, y + 4, 36, 22); g.fillStyle = '#ffe27a'; for (let l = 0; l < 4; l++) g.fillRect(x + 9 + k * 40, y + 8 + l * 4, 24 - (l % 2) * 6, 2); }
      g.fillStyle = '#b9bdbd'; g.fillRect(x + 4, y + 40, w - 8, 18); g.fillStyle = 'rgba(255,200,110,0.55)'; g.fillRect(x + 10, y + 42, 50, 10); g.fillStyle = '#d9d6cf'; g.fillRect(x + 4, y + 38, w - 8, 3);
      break;
    case 11: // Asian / ethnic grocer: produce crates at the glass, packet shelves, red/gold posters
      for (let k = 0; k < 6; k++) { g.fillStyle = ['#5aa83c', '#e87f2a', '#c4161c', '#f2c230', '#8a3a7a', '#3c9a4a'][k]; g.fillRect(x + 4 + k * 20, y + 40, 17, 14); g.fillStyle = '#8a6a3a'; g.fillRect(x + 4 + k * 20, y + 54, 17, 4); }
      for (let s2 = 0; s2 < 2; s2++) for (let k = 0; k < 26; k++) { g.fillStyle = ['#c4161c', '#f2c230', '#f4f1ea', '#2c6fd0'][(k + s2) % 4]; g.fillRect(x + 3 + k * 4.8, y + 6 + s2 * 14, 4, 11); }
      g.fillStyle = '#c4161c'; g.fillRect(x + 96, y + 30, 26, 8); g.fillStyle = '#f2c230'; g.fillRect(x + 100, y + 32, 18, 2);
      break;
    case 12: // bakery / patisserie: lit pastry cabinet, bread baskets, chalk board
      g.fillStyle = 'rgba(255,225,160,0.4)'; g.fillRect(x, y, w, 22);
      for (let k = 0; k < 4; k++) { g.fillStyle = '#d9d6cf'; g.fillRect(x + 6, y + 8 + k * 11, 70, 2); for (let l = 0; l < 7; l++) { g.fillStyle = ['#c98a4a', '#f0d9a8', '#e8a0a8', '#8a5a2e'][(k + l) % 4]; g.fillRect(x + 8 + l * 9, y + 3 + k * 11, 7, 5); } }
      g.fillStyle = '#b57a3a'; for (let k = 0; k < 3; k++) g.fillRect(x + 84 + k * 14, y + 40, 12, 12);
      g.fillStyle = '#2a2a2a'; g.fillRect(x + 90, y + 8, 30, 18); g.fillStyle = '#f4f1e6'; for (let k = 0; k < 3; k++) g.fillRect(x + 93, y + 12 + k * 4, 22, 1);
      break;
  }
  g.fillStyle = 'rgba(255,255,255,0.16)';                  // street reflection
  g.beginPath(); g.moveTo(x + w * 0.2, y); g.lineTo(x + w * 0.42, y); g.lineTo(x + w * 0.12, y + h); g.lineTo(x - 0, y + h); g.lineTo(x, y + h * 0.7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(x + w * 0.7, y); g.lineTo(x + w * 0.78, y); g.lineTo(x + w * 0.6, y + h); g.lineTo(x + w * 0.52, y + h); g.fill();
  speckle(g, R, x, y, w, h, 60, v => rgb(255, 255, 255, 0.08 + v * 0.1));   // grubby glass
}
function facDraw(g, name, x, y, w, h, R) {
  if (name.startsWith('gl')) { shopGlass(g, R, +name.slice(2), x, y, w, h); return; }
  switch (name) {
    case 'riser_timber': g.fillStyle = '#e8e2d2'; g.fillRect(x, y, w, h); for (let k = 0; k < 8; k++) { g.fillStyle = '#cfc6b0'; g.fillRect(x + 3 + k * 16, y + 3, 12, h - 6); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 3 + k * 16, y + h - 4, 12, 1); } dirtFoot(g, x, y + h - 6, w, 6); break;
    case 'riser_tile': g.fillStyle = '#efe6d2'; g.fillRect(x, y, w, h); for (let k = 0; k < 32; k++) for (let j = 0; j < 4; j++) { g.fillStyle = (k + j) % 2 ? '#7a2c24' : '#e8dcc2'; g.fillRect(x + k * 4, y + j * 4, 3, 3); } break;
    case 'riser_green': g.fillStyle = '#16302a'; g.fillRect(x, y, w, h); for (let k = 0; k < 16; k++) { g.fillStyle = k % 2 ? '#1f4a3c' : '#173a30'; g.fillRect(x + k * 8, y, 7, h - 1); } g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x, y + 1, w, 1); break;
    case 'riser_alu': g.fillStyle = '#9fa3a3'; g.fillRect(x, y, w, h); g.fillStyle = '#6b6f70'; g.fillRect(x, y, w, 2); dirtFoot(g, x, y + h - 6, w, 6); break;
    case 'tr_lead': g.fillStyle = '#e8e2d2'; g.fillRect(x, y, w, h); for (let k = 0; k < 10; k++) { const gx = x + 2 + k * 12.6; const gr = g.createLinearGradient(gx, y, gx, y + h); gr.addColorStop(0, '#d6b85a'); gr.addColorStop(0.5, '#7aa38a'); gr.addColorStop(1, '#a84a3a'); g.fillStyle = gr; g.fillRect(gx, y + 3, 10, h - 6); g.fillStyle = 'rgba(40,30,20,0.6)'; g.fillRect(gx + 4, y + 3, 1, h - 6); } break;
    case 'tr_plain': g.fillStyle = '#e8e2d2'; g.fillRect(x, y, w, h); for (let k = 0; k < 4; k++) glass(g, R, x + 3 + k * 32, y + 3, 28, h - 6, 2); break;
    case 'tr_deco': g.fillStyle = '#e8e2d2'; g.fillRect(x, y, w, h); for (let k = 0; k < 8; k++) { g.fillStyle = '#d8c070'; g.fillRect(x + 4 + k * 16, y + 3, 12, h - 6); g.fillStyle = '#e8e2d2'; g.fillRect(x + 9 + k * 16, y + 3, 2, h - 6); g.fillRect(x + 4 + k * 16, y + 8, 12, 1); } break;
    case 'door_shop': g.fillStyle = '#5a3a24'; g.fillRect(x, y, w, h); glass(g, R, x + 5, y + 6, w - 10, h * 0.55, 3); g.fillStyle = '#4a2e1c'; g.fillRect(x + 5, y + h * 0.66, w - 10, h * 0.28); g.fillStyle = '#d8b860'; g.fillRect(x + w - 9, y + h * 0.55, 3, 5); break;
    case 'door_alu': g.fillStyle = '#a6aaaa'; g.fillRect(x, y, w, h); glass(g, R, x + 3, y + 3, w / 2 - 4, h - 6, 3); glass(g, R, x + w / 2 + 1, y + 3, w / 2 - 4, h - 6, 3); g.fillStyle = '#cfd2d2'; g.fillRect(x + w / 2 - 6, y + h / 2, 3, 12); g.fillRect(x + w / 2 + 3, y + h / 2, 3, 12); break;
    case 'door_panel': g.fillStyle = '#f2efe6'; g.fillRect(x, y, w, h); glass(g, R, x + 4, y + 3, w - 8, 14, 2); g.fillStyle = ['#2f4a3a', '#7a1f1f', '#26384a', '#3a2a1a'][(R() * 4) | 0]; g.fillRect(x + 4, y + 20, w - 8, h - 22); g.fillStyle = 'rgba(0,0,0,0.3)'; for (const [a, b] of [[24, 30], [58, 34]]) { g.fillRect(x + 8, y + a, w / 2 - 10, b - 4); g.fillRect(x + w / 2 + 2, y + a, w / 2 - 10, b - 4); } g.fillStyle = '#d8b860'; g.fillRect(x + w - 10, y + 56, 3, 4); break;
    case 'door_steel': g.fillStyle = '#7d8486'; g.fillRect(x, y, w, h); g.fillStyle = '#9aa1a3'; g.fillRect(x + 3, y + 3, w - 6, h - 3); g.fillStyle = '#2f7d4a'; g.fillRect(x + 8, y + 10, w - 16, 8); g.fillStyle = '#e8e8e8'; g.fillRect(x + 10, y + 12, w - 20, 4); g.fillStyle = '#444'; g.fillRect(x + w - 10, y + 44, 6, 3); speckle(g, R, x, y, w, h, 40, v => rgb(120 + v * 60, 70, 40, 0.4)); break;
    case 'door_church': {
      g.fillStyle = '#5a3a24'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.35); g.quadraticCurveTo(x, y, x + w / 2, y); g.quadraticCurveTo(x + w, y, x + w, y + h * 0.35); g.lineTo(x + w, y + h); g.fill();
      g.fillStyle = '#4a2e1c'; for (let k = 0; k < 8; k++) g.fillRect(x + 4 + k * 7.5, y + h * 0.3, 2, h * 0.7);
      g.fillStyle = '#2a1a10'; g.fillRect(x + w / 2 - 1, y + h * 0.2, 2, h * 0.8); g.fillStyle = '#c8a050'; g.fillRect(x + w / 2 - 6, y + h * 0.62, 3, 3); g.fillRect(x + w / 2 + 3, y + h * 0.62, 3, 3);
      break;
    }
    case 'door_super': g.fillStyle = '#c8cccc'; g.fillRect(x, y, w, h); for (let k = 0; k < 4; k++) glass(g, R, x + 4 + k * 31, y + 4, 27, h - 4, 3); g.fillStyle = 'rgba(255,240,200,0.3)'; g.fillRect(x + 4, y + h * 0.4, w - 8, h * 0.6); g.fillStyle = '#e8452c'; g.fillRect(x + 40, y + 30, 12, 8); g.fillStyle = '#f2c230'; g.fillRect(x + 80, y + 26, 16, 10); break;
    case 'door_inst': g.fillStyle = '#4a4e52'; g.fillRect(x, y, w, h); for (let k = 0; k < 3; k++) glass(g, R, x + 3 + k * 31, y + 3, 28, h - 3, k === 1 ? 3 : 4); g.fillStyle = '#9aa0a4'; g.fillRect(x, y + 18, w, 2); break;
    case 'sash2': case 'sash2b': g.fillStyle = '#f4f2ea'; g.fillRect(x, y, w, h); sashWin(g, R, x + 2, y + 2, w / 2 - 3, h - 4, '#f4f2ea', name === 'sash2' ? 0 : 1); sashWin(g, R, x + w / 2 + 1, y + 2, w / 2 - 3, h - 4, '#f4f2ea', name === 'sash2' ? 0 : 1); break;
    case 'sash1': case 'sash1b': sashWin(g, R, x, y, w, h, '#f4f2ea', name === 'sash1' ? 0 : 1); break;
    case 'steel': g.fillStyle = '#3c4248'; g.fillRect(x, y, w, h); for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) glass(g, R, x + 2 + c * 15.5, y + 2 + r * 12.4, 13.5, 10.4, r < 2 ? 1 : 2); break;
    case 'deco': g.fillStyle = '#e6e2d6'; g.fillRect(x, y, w, h); glass(g, R, x + 3, y + 3, w - 6, h - 6, 0); g.fillStyle = '#e6e2d6'; for (let r = 1; r < 5; r++) g.fillRect(x + 3, y + 3 + r * (h - 6) / 5, w - 6, 2); g.fillRect(x + w / 2 - 1, y + 3, 2, h - 6); break;
    case 'alu': g.fillStyle = '#b4b6b2'; g.fillRect(x, y, w, h); glass(g, R, x + 3, y + 3, w * 0.62, h - 6, 1); glass(g, R, x + w * 0.66, y + 3, w * 0.31, h - 6, 0); g.fillStyle = '#b4b6b2'; g.fillRect(x + 3, y + h * 0.3, w * 0.62, 2); break;
    case 'casement': g.fillStyle = '#f0ede4'; g.fillRect(x, y, w, h); for (let c = 0; c < 3; c++) { glass(g, R, x + 3 + c * 20, y + 3, 18, 14, 2); glass(g, R, x + 3 + c * 20, y + 20, 18, h - 23, c === 1 ? 1 : 0); } break;
    case 'arch': { g.fillStyle = '#efeadc'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.fill();
      glass(g, R, x + 3, y + w / 2, w - 6, h - w / 2 - 3, 1); g.fillStyle = '#efeadc'; g.fillRect(x + 3, y + h * 0.58, w - 6, 2);
      g.fillStyle = '#5a6a74'; g.beginPath(); g.arc(x + w / 2, y + w / 2, w / 2 - 4, Math.PI, 0); g.fill(); break; }
    case 'modern': g.fillStyle = '#2d3034'; g.fillRect(x, y, w, h); glass(g, R, x + 3, y + 3, w / 2 - 4, h - 6, 1); glass(g, R, x + w / 2 + 1, y + 3, w / 2 - 4, h - 6, 3); g.fillStyle = '#2d3034'; g.fillRect(x + 3, y + h * 0.15, w / 2 - 4, 2); break;
    case 'school': g.fillStyle = '#f6f5ef'; g.fillRect(x, y, w, h); for (let c = 0; c < 4; c++) { glass(g, R, x + 3 + c * 23, y + 3, 21, 16, 2); glass(g, R, x + 3 + c * 23, y + 22, 21, h - 25, 4); }
      g.fillStyle = ['#e8452c', '#f2c230', '#2c6fd0', '#3c9a4a'][(R() * 4) | 0]; g.fillRect(x + 10, y + 34, 12, 14); g.fillStyle = '#f4f1ea'; g.fillRect(x + 56, y + 30, 18, 14); break;
    case 'lancet': { const gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, '#c84a3a'); gr.addColorStop(0.3, '#3a5aa8'); gr.addColorStop(0.6, '#d8b048'); gr.addColorStop(1, '#3a7a5a');
      g.fillStyle = '#d8d2c0'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w * 0.9); g.quadraticCurveTo(x, y + 4, x + w / 2, y); g.quadraticCurveTo(x + w, y + 4, x + w, y + w * 0.9); g.lineTo(x + w, y + h); g.fill();
      g.fillStyle = gr; g.beginPath(); g.moveTo(x + 4, y + h - 4); g.lineTo(x + 4, y + w * 0.9 + 2); g.quadraticCurveTo(x + 4, y + 8, x + w / 2, y + 5); g.quadraticCurveTo(x + w - 4, y + 8, x + w - 4, y + w * 0.9 + 2); g.lineTo(x + w - 4, y + h - 4); g.fill();
      g.fillStyle = 'rgba(30,24,20,0.6)'; for (let r = 1; r < 6; r++) g.fillRect(x + 4, y + r * h / 6, w - 8, 1); g.fillRect(x + w / 2, y + 6, 1, h - 10); break; }
    case 'rose': { const c = w / 2; g.fillStyle = '#d8d2c0'; g.beginPath(); g.arc(x + c, y + c, c - 1, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 8; k++) { g.fillStyle = ['#c84a3a', '#3a5aa8', '#d8b048', '#3a7a5a'][k % 4]; g.beginPath(); g.moveTo(x + c, y + c); g.arc(x + c, y + c, c - 5, k * Math.PI / 4, (k + 1) * Math.PI / 4); g.fill(); }
      g.fillStyle = '#d8d2c0'; g.beginPath(); g.arc(x + c, y + c, 6, 0, Math.PI * 2); g.fill(); break; }
    case 'roller': for (let yy = y; yy < y + h; yy += 3) { g.fillStyle = (yy - y) % 6 ? '#d6d6d2' : '#b2b2ae'; g.fillRect(x, yy, w, 3); }
      g.fillStyle = '#8a8a86'; g.fillRect(x, y + h - 4, w, 4); speckle(g, R, x, y, w, h, 80, v => rgb(130 + v * 40, 90, 60, 0.35), 2); streaks(g, R, x, y, w, h, 6, 0.15);
      for (let k = 0; k < 3; k++) { g.strokeStyle = ['#e8452c', '#2c6fd0', '#1a1a1a'][k]; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 10 + R() * 60, y + 50 + R() * 30); for (let s = 0; s < 4; s++) g.lineTo(x + 10 + R() * 70, y + 50 + R() * 35); g.stroke(); }  // tags
      break;
    case 'garage': g.fillStyle = '#e2e0da'; g.fillRect(x, y, w, h); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 3 + c * 19.5, y + 3 + r * 15, 17, 12); } break;
    case 'vent': g.fillStyle = '#9a9a96'; g.fillRect(x, y, w, h); for (let yy = y + 3; yy < y + h - 2; yy += 4) { g.fillStyle = '#4a4a48'; g.fillRect(x + 2, yy, w - 4, 2); } break;
    case 'brand': g.fillStyle = '#f4f4f2'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(0,0,0,0.12)'; for (let yy = y + 16; yy < y + h; yy += 16) g.fillRect(x, yy, w, 1); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x, y, w, 3); break;
    case 'clere': g.fillStyle = '#f0eee8'; g.fillRect(x, y, w, h); for (let k = 0; k < 8; k++) glass(g, R, x + 2 + k * 16, y + 2, 14, h - 4, 2); break;
    case 'sideglass': glass(g, R, x, y, w, h, 3); g.fillStyle = '#5a3a24'; g.fillRect(x, y, 2, h); g.fillRect(x + w - 2, y, 2, h); break;
    case 'tiles': for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { g.fillStyle = (j + k) % 2 ? '#2a2a2a' : '#e8e2d2'; g.fillRect(x + k * 4, y + j * 4, 4, 4); } break;
  }
}
export const texFac = canvasTex(FAC_W, FAC_H, g => {
  const R = seeded(777);
  g.clearRect(0, 0, FAC_W, FAC_H);
  for (const [name] of FAC_CELLS) {
    const [x, y, w, h] = FAC_REG[name];
    facDraw(g, name, x, y, w, h, R);
    if (!['door_church', 'arch', 'lancet', 'rose'].includes(name)) bleed(g, x, y, w, h);
  }
});
// copy each cell's outer pixels 2 px outwards so nearest/mip sampling at the edges doesn't pick up neighbours
function bleed(g, x, y, w, h) {
  const c = g.canvas; if (!c || !g.drawImage) return;
  g.drawImage(c, x, y, w, 1, x, y - 2, w, 2); g.drawImage(c, x, y + h - 1, w, 1, x, y + h, w, 2);
  g.drawImage(c, x, y - 2, 1, h + 4, x - 2, y - 2, 2, h + 4); g.drawImage(c, x + w - 1, y - 2, 1, h + 4, x + w, y - 2, 2, h + 4);
}

// ================= Decor (detail) atlas =================
const DEC_W = 512, DEC_H = 1024;
export const GHOSTS = ['TEA ROOMS', 'DRAPER & CLOTHIER', 'BOOTMAKER', 'FAMILY GROCER', 'BILLIARD SALOON', 'TOBACCONIST', 'COUGH LOZENGES', 'HAIRDRESSER'];
const DEC_CELLS = [
  ['fire', 64, 128], ['balGlass', 64, 32], ['balRail', 64, 32], ['ac', 32, 24], ['cross', 32, 48], ['louvre', 32, 32], ['tag0', 64, 32], ['tag1', 64, 32],
  ...GHOSTS.map((_, i) => ['ghost' + i, 128, 40]), ['mural0', 128, 96], ['mural1', 128, 96], ['mural2', 128, 96], ['poster', 64, 48], ['lattice', 64, 64],
  ['solar', 64, 32], ['skylight', 32, 32], ['pipe', 8, 32], ['stripes', 64, 16], ['dentil', 64, 8], ['bracketC', 16, 24], ['plaque', 32, 24], ['mailbox', 16, 16],
];
export const DEC_REG = packer(DEC_W, 480, DEC_CELLS);
// text slots for name / date panels in the lower half (256 x 32 each, two per row)
export const SLOT_ROWS = 16, SLOT_Y0 = 512, SLOT_W = 256, SLOT_H = 32;
const dates = ['1886', '1894', '1899', '1903', '1906', '1908', '1911', '1913', '1919', '1922', '1925', '1928', '1935', '1938'];
for (let i = 0; i < SLOT_ROWS * 2; i++) DEC_REG['slot' + i] = [(i % 2) * SLOT_W + 2, SLOT_Y0 + Math.floor(i / 2) * SLOT_H + 2, SLOT_W - 4, SLOT_H - 4];
export const decUV = uvOf(DEC_REG, DEC_W, DEC_H);
function mural(g, R, x, y, w, h, k) {
  const pal = [['#e8452c', '#f2c230', '#2c6fd0', '#1a1a1a', '#f4f1ea'], ['#3c9a4a', '#7fd0c0', '#f4b0c0', '#2a2a5a', '#f2c230'], ['#c43ad6', '#4ad0e0', '#f28a30', '#1a1a1a', '#e8e4da']][k];
  g.fillStyle = pal[1]; g.fillRect(x, y, w, h);
  for (let i = 0; i < 9; i++) { g.fillStyle = pal[(i + 2) % 5]; g.beginPath(); const cx = x + R() * w, cy = y + R() * h; g.moveTo(cx, cy); for (let s = 0; s < 5; s++) g.lineTo(x + Math.min(w, Math.max(0, cx - x + (R() - 0.5) * 70)), y + Math.min(h, Math.max(0, cy - y + (R() - 0.5) * 60))); g.fill(); }
  if (k === 0) { g.fillStyle = '#f4f1ea'; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.45, 22, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1a1a1a'; g.fillRect(x + w * 0.5 - 10, y + h * 0.4, 6, 6); g.fillRect(x + w * 0.5 + 4, y + h * 0.4, 6, 6); g.fillRect(x + w * 0.5 - 8, y + h * 0.55, 16, 3); }
  if (k === 1) { for (let i = 0; i < 6; i++) { g.fillStyle = '#2f6a3a'; g.beginPath(); g.ellipse?.(x + 12 + i * 20, y + h - 20, 7, 22, 0.3 * (i % 3 - 1), 0, Math.PI * 2); g.fill(); } g.fillStyle = '#f2c230'; g.beginPath(); g.arc(x + w - 26, y + 22, 14, 0, Math.PI * 2); g.fill(); }
  if (k === 2) { g.strokeStyle = '#1a1a1a'; g.lineWidth = 5; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x + 8, y + 18 + i * 20); g.quadraticCurveTo(x + w / 2, y + 2 + i * 22, x + w - 8, y + 20 + i * 20); g.stroke(); } }
  speckle(g, R, x, y, w, h, 150, v => rgb(255, 255, 255, 0.1 + v * 0.15), 2);
  g.fillStyle = 'rgba(40,36,30,0.2)'; g.fillRect(x, y + h - 8, w, 8);
}
export const texDecor = canvasTex(DEC_W, DEC_H, g => {
  const R = seeded(4242), Rg = DEC_REG;
  g.clearRect(0, 0, DEC_W, DEC_H);
  { const [x, y, w, h] = Rg.fire;                          // fire escape side elevation: landings, stair stringers, rails
    g.strokeStyle = '#2b2d2e'; g.fillStyle = '#2b2d2e'; g.lineWidth = 2;
    for (let k = 0; k < 2; k++) { const ly = y + 4 + k * 64; g.fillRect(x, ly + 26, w, 3); g.fillRect(x, ly, w, 2); for (let px = x; px <= x + w; px += 8) g.fillRect(px, ly, 1, 26);
      g.beginPath(); g.moveTo(x + 4, ly + 28); g.lineTo(x + w - 4, ly + 64); g.stroke(); for (let s = 0; s < 7; s++) g.fillRect(x + 6 + s * 8, ly + 30 + s * 5, 8, 2); } }
  { const [x, y, w, h] = Rg.balGlass; g.fillStyle = 'rgba(150,190,190,0.9)'; g.fillRect(x, y + 3, w, h - 3); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 6, y + 4, 10, h - 6); g.fillStyle = '#3a3d40'; g.fillRect(x, y, w, 3); for (let px = x; px < x + w; px += 32) g.fillRect(px, y, 2, h); }
  { const [x, y, w, h] = Rg.balRail; g.fillStyle = '#2b2d2e'; g.fillRect(x, y, w, 3); g.fillRect(x, y + h - 3, w, 3); for (let px = x + 1; px < x + w; px += 5) g.fillRect(px, y, 1, h); }
  { const [x, y, w, h] = Rg.ac; g.fillStyle = '#e4e4e0'; g.fillRect(x, y, w, h); g.fillStyle = '#5a5a58'; g.beginPath(); g.arc(x + 12, y + 12, 9, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#d0d0cc'; g.lineWidth = 1; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x + 3, y + 5 + k * 5); g.lineTo(x + 21, y + 5 + k * 5); g.stroke(); } g.fillStyle = '#b8b8b4'; g.fillRect(x + 24, y + 4, 6, 16); }
  { const [x, y, w, h] = Rg.cross; g.fillStyle = '#f2efe6'; g.fillRect(x + w / 2 - 3, y, 6, h); g.fillRect(x + 4, y + 12, w - 8, 6); }
  { const [x, y, w, h] = Rg.louvre; g.fillStyle = '#8a8c88'; g.fillRect(x, y, w, h); for (let yy = y + 2; yy < y + h - 2; yy += 4) { g.fillStyle = '#3a3c3a'; g.fillRect(x + 2, yy, w - 4, 2); } }
  for (const k of [0, 1]) { const [x, y, w, h] = Rg['tag' + k]; g.strokeStyle = ['#e8452c', '#2a2a2a'][k]; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 4, y + 20); for (let s = 0; s < 9; s++) g.lineTo(x + 6 + s * 6.5, y + 6 + R() * 22); g.stroke(); g.strokeStyle = ['#f4f1ea', '#c43ad6'][k]; g.lineWidth = 1; g.stroke(); }
  GHOSTS.forEach((t, i) => {                               // faded painted signs: opaque letters only (wall shows through)
    const [x, y, w, h] = Rg['ghost' + i];
    g.fillStyle = 'rgba(236,228,206,1)'; g.strokeStyle = 'rgba(236,228,206,1)'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
    g.font = `900 ${i % 2 ? 15 : 18}px ${i % 3 ? SERIF : FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const m = g.measureText(t).width, k = Math.min(1, (w - 12) / m);
    g.save(); g.translate(x + w / 2, y + h / 2 + 1); g.scale(k, 1); g.fillText(t, 0, 0); g.restore();
    g.globalCompositeOperation = 'destination-out';
    for (let s = 0; s < 260; s++) { g.fillStyle = `rgba(0,0,0,${0.5 + R() * 0.5})`; g.fillRect(x + R() * w, y + R() * h, 1 + R() * 3, 1 + R() * 2); }
    g.globalCompositeOperation = 'source-over';
  });
  for (const k of [0, 1, 2]) { const [x, y, w, h] = Rg['mural' + k]; mural(g, R, x, y, w, h, k); }
  { const [x, y, w, h] = Rg.poster; for (let i = 0; i < 6; i++) { g.fillStyle = ['#f4f1ea', '#e8452c', '#f2c230', '#1a1a1a', '#9ad04c', '#c43ad6'][i]; g.fillRect(x + (i % 3) * 21, y + Math.floor(i / 3) * 24, 20, 23); g.fillStyle = i === 3 ? '#f4f1ea' : '#1a1a1a'; g.fillRect(x + (i % 3) * 21 + 3, y + Math.floor(i / 3) * 24 + 4, 14, 3); g.fillRect(x + (i % 3) * 21 + 3, y + Math.floor(i / 3) * 24 + 14, 10, 2); } }
  { const [x, y, w, h] = Rg.lattice; g.strokeStyle = '#f2efe6'; g.lineWidth = 2; for (let k = -h; k < w; k += 10) { g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + k + h, y + h); g.stroke(); g.beginPath(); g.moveTo(x + k + h, y); g.lineTo(x + k, y + h); g.stroke(); } g.fillStyle = '#f2efe6'; g.fillRect(x, y, w, 3); g.fillRect(x, y + h - 3, w, 3); }
  { const [x, y, w, h] = Rg.solar; g.fillStyle = '#c8ccd0'; g.fillRect(x, y, w, h); for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) { g.fillStyle = '#1c2a44'; g.fillRect(x + 1 + c * 10.5, y + 1 + r * 15.5, 9.5, 14.5); g.fillStyle = 'rgba(160,190,230,0.25)'; g.fillRect(x + 1 + c * 10.5, y + 1 + r * 15.5, 9.5, 3); } }
  { const [x, y, w, h] = Rg.skylight; g.fillStyle = '#c8c8c4'; g.fillRect(x, y, w, h); glass(g, R, x + 3, y + 3, w - 6, h - 6, 2); }
  { const [x, y, w, h] = Rg.pipe; g.fillStyle = '#8a8c88'; g.fillRect(x, y, w, h); g.fillStyle = '#b4b6b2'; g.fillRect(x + 1, y, 2, h); }
  { const [x, y, w, h] = Rg.stripes; for (let k = 0; k < w; k += 16) { g.fillStyle = '#f2c230'; g.fillRect(x + k, y, 8, h); g.fillStyle = '#1a1a1a'; g.fillRect(x + k + 8, y, 8, h); } }
  { const [x, y, w, h] = Rg.dentil; g.fillStyle = '#f2efe6'; g.fillRect(x, y, w, 2); for (let k = 0; k < w; k += 4) g.fillRect(x + k, y, 2, h); }
  { const [x, y, w, h] = Rg.bracketC; g.fillStyle = '#f2efe6'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.quadraticCurveTo(x + w * 0.3, y + h * 0.3, x + 3, y + h); g.lineTo(x, y + h); g.fill(); }
  { const [x, y, w, h] = Rg.plaque; g.fillStyle = '#2a3a4a'; g.fillRect(x, y, w, h); g.fillStyle = '#e8e4da'; g.fillRect(x + 3, y + 4, w - 6, 2); g.fillRect(x + 3, y + 10, w - 10, 2); g.fillRect(x + 3, y + 16, w - 8, 2); }
  { const [x, y, w, h] = Rg.mailbox; g.fillStyle = '#c4161c'; g.fillRect(x, y, w, h); g.fillStyle = '#1a1a1a'; g.fillRect(x + 3, y + 4, w - 6, 2); }
  dates.forEach((d, i) => drawSlot(g, i, d, true));
});
// Text on a transparent slot: raised letters (light) with a dark shadow; tinted by vertex colour.
function drawSlot(g, i, text, serif) {
  const [x, y, w, h] = DEC_REG['slot' + i];
  g.clearRect(x - 2, y - 2, w + 4, h + 4);
  g.font = `700 ${h - 6}px ${serif ? SERIF : FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(text).width, k = Math.min(1.6, (w - 8) / Math.max(1, m));
  g.save(); g.translate(x + w / 2, y + h / 2 + 1); g.scale(k, 1);
  g.fillStyle = 'rgba(40,34,28,1)'; g.fillText(text, 1.5, 1.5);
  g.fillStyle = 'rgba(250,248,240,1)'; g.fillText(text, 0, 0); g.restore();
}
export const DATE_SLOTS = dates.map((d, i) => ({ text: d, slot: 'slot' + i }));
let nextSlot = dates.length;
const named = new Map();
// A parapet name panel: returns the slot name for `text`, or null when the atlas is full.
export function nameSlot(text) {
  text = String(text).toUpperCase().slice(0, 28);
  if (named.has(text)) return named.get(text);
  if (nextSlot >= SLOT_ROWS * 2) return null;
  const s = 'slot' + nextSlot++;
  const g = texDecor.image?.getContext?.('2d');
  if (!g) return null;
  drawSlot(g, +s.slice(4), text, true);
  texDecor.needsUpdate = true; named.set(text, s);
  return s;
}

// ================= Flat roof membrane (tiling, 4 m) =================
export const texRoof = canvasTex(128, 128, g => {
  const R = seeded(99);
  g.fillStyle = '#bdbab2'; g.fillRect(0, 0, 128, 128);
  speckle(g, R, 0, 0, 128, 128, 900, v => rgb(150 + v * 80, 148 + v * 78, 140 + v * 74, 0.55));
  for (let x = 0; x < 128; x += 32) { g.fillStyle = 'rgba(80,78,72,0.4)'; g.fillRect(x, 0, 2, 128); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 2, 0, 1, 128); }   // seams
  for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(60,64,50,0.18)'; g.fillRect(R() * 110, R() * 110, 10 + R() * 30, 8 + R() * 20); }   // ponding stains
  for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(40,40,40,0.25)'; g.fillRect(R() * 120, R() * 120, 8, 6); }   // patches
});
