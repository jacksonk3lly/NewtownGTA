import * as THREE from 'three';
import { canvasTex } from './render.js';

// ================= Textures =================
export function windowAt(g, x, y, w, h) {
  g.fillStyle = '#fbfbfb'; g.fillRect(x - 5, y - 5, w + 10, h + 12);
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, '#60788a'); gr.addColorStop(1, '#1c262e');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = '#fbfbfb'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x, y + h * 0.35 - 2, w, 4);
}
// 256px = 3m x 3m, weatherboards + sash window
export const texHouse = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) { g.fillStyle = '#cfcfcf'; g.fillRect(0, y + 12, w, 4); g.fillStyle = '#ffffff'; g.fillRect(0, y, w, 2); }
  windowAt(g, 86, 60, 84, 118);
});
// 256 x 512 = 5m wide x 6m tall: shopfront, verandah, upstairs windows
export const texShop = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#ececec'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#2a2a2a'; g.fillRect(8, 284, 240, 200);
  const gr = g.createLinearGradient(0, 290, 0, 478); gr.addColorStop(0, '#26313a'); gr.addColorStop(1, '#5d7484');
  g.fillStyle = gr; g.fillRect(14, 290, 228, 188);
  g.fillStyle = '#2a2a2a'; g.fillRect(126, 290, 4, 188);
  g.fillStyle = '#3b3b3b'; g.fillRect(0, 228, w, 42); g.fillStyle = '#5a5a5a'; g.fillRect(0, 264, w, 6);
  windowAt(g, 40, 66, 60, 108); windowAt(g, 156, 66, 60, 108);
});
// 256px = 4m x 3.2m floor: concrete + ribbon window
export const texBig = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#e4e2dc'; g.fillRect(0, 0, w, h);
  const gr = g.createLinearGradient(0, 70, 0, 190); gr.addColorStop(0, '#3a4954'); gr.addColorStop(1, '#6f8696');
  g.fillStyle = gr; g.fillRect(14, 70, 228, 112);
  g.fillStyle = '#d0d0d0'; for (let x = 14; x <= 242; x += 57) g.fillRect(x - 2, 70, 4, 112);
  g.fillStyle = '#c6c3bb'; g.fillRect(0, 0, w, 8);
});
// 128px = 1m of corrugated iron, ribs run down the slope
export const texIron = canvasTex(128, 128, (g, w, h) => {
  for (let x = 0; x < w; x++) {
    const s = 0.5 + 0.5 * Math.cos(x / w * Math.PI * 2 * 13), c = Math.round(195 + 55 * s);
    g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(x, 0, 1, h);
  }
});
export const texFlat = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) { const c = 175 + Math.random() * 60 | 0; g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
});

// 256px = 3 m x 3 m of terracotta rainscreen tiles (Wellington Regional Hospital)
export const texTerra = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#7a3b26'; g.fillRect(0, 0, w, h);
  const th = 256 / 5, tw = 256 / 2.5;
  for (let r = 0; r < 5; r++) for (let c = -1; c < 3; c++) {
    const v = Math.random();
    g.fillStyle = `rgb(${172 + v * 30 | 0},${82 + v * 22 | 0},${56 + v * 14 | 0})`;
    g.fillRect(c * tw + (r % 2 ? tw / 2 : 0) + 2, r * th + 2, tw - 4, th - 4);
  }
});
// 256 x 256 = 3 m wide x 3.8 m floor of glass curtain wall
export const texGlass = canvasTex(256, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#9fc3c8'); gr.addColorStop(0.5, '#4f7f88'); gr.addColorStop(1, '#2f5560');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#26383d'; g.fillRect(0, h - 34, w, 34);                       // floor spandrel
  g.fillStyle = '#d4d9da'; for (let x = 0; x <= w; x += 128) g.fillRect(x - 3, 0, 6, h); g.fillRect(0, h - 36, w, 4);
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(20, 0); g.lineTo(90, 0); g.lineTo(30, h - 40); g.lineTo(0, h - 40); g.fill();
});
// 128px = 1.5 m of plain painted weatherboards (no windows; tint with vertex colour)
export const texBoard = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) {
    const gr = g.createLinearGradient(0, y, 0, y + 16); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#dcdcda');
    g.fillStyle = gr; g.fillRect(0, y, w, 16); g.fillStyle = '#a9a9a6'; g.fillRect(0, y + 14, w, 2);
  }
});
// ---- Landmark detail atlas (1024 x 1024, alpha-tested): windows, doors, fretwork, fence, signs ----
// Regions are [x, y, w, h] in canvas pixels; landmarks.js maps them to UVs with detUV().
export const DET_REG = {
  win2: [0, 0, 256, 192], win1: [256, 0, 128, 192], vwin: [384, 0, 128, 256], door: [512, 0, 128, 256], shopfront: [640, 0, 384, 256],
  lace: [0, 256, 256, 64], bracket: [0, 320, 64, 64], balus: [256, 256, 256, 96], fence: [512, 256, 256, 128], leaves: [768, 256, 256, 256],
  moon: [0, 512, 256, 256], hq: [256, 512, 512, 128], igc: [256, 640, 512, 128], pizza: [768, 512, 256, 96], music: [768, 640, 128, 128],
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
    g.fillStyle = '#fbfbf8'; g.fillRect(px, gy + gh * 0.46, ww, 6);                                  // meeting rail
  }
}
export const texDetail = canvasTex(DET_SIZE, DET_SIZE, g => {
  const R = DET_REG;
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
    g.fillStyle = '#e0c060'; g.fillRect(x + w - 32, y + 170, 8, 10); }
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
    g.fillStyle = '#e06a1e'; g.fillRect(x + 372, y + 40, 12, h - 40); }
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
      const dead = i < 14, a = dead ? Math.PI / 2 + (Math.random() - 0.5) * 1.4 : -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
      const len = (dead ? 60 : 70) + Math.random() * 45;
      g.strokeStyle = dead ? '#9a8a5e' : ['#5f7f2e', '#7a9a3a', '#4c6b28', '#8fae4a'][i % 4]; g.lineWidth = dead ? 3 : 4;
      g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + Math.cos(a) * len * 0.5, cy + Math.sin(a) * len * 0.5 - 6, cx + Math.cos(a) * len, cy + Math.sin(a) * len + (dead ? 0 : 10)); g.stroke();
    } }
  // MOON disc
  { const [x, y, w] = R.moon, c = w / 2;
    const gr = g.createLinearGradient(x, y, x + w, y + w);
    gr.addColorStop(0, '#e2e1dc'); gr.addColorStop(1, '#a3a39e');
    g.fillStyle = gr; g.beginPath(); g.arc(x + c, y + c, c - 2, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(90,90,85,${0.08 + Math.random() * 0.15})`; g.beginPath(); g.arc(x + 30 + Math.random() * (w - 60), y + 30 + Math.random() * (w - 60), 4 + Math.random() * 16, 0, Math.PI * 2); g.fill(); }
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
});
texDetail.wrapS = texDetail.wrapT = THREE.ClampToEdgeWrapping;
export const lamTex = map => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
export const MATS = { house: lamTex(texHouse), shop: lamTex(texShop), big: lamTex(texBig), iron: lamTex(texIron), flat: lamTex(texFlat), terra: lamTex(texTerra), glass: lamTex(texGlass),
  board: lamTex(texBoard), plain: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  det: new THREE.MeshLambertMaterial({ map: texDetail, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }) };
export const buckets = Object.fromEntries(Object.keys(MATS).map(k => [k, { p: [], n: [], u: [], c: [] }]));

export function tri(b, A, B, C, uA, uB, uC, col) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  b.p.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
  b.u.push(uA[0], uA[1], uB[0], uB[1], uC[0], uC[1]);
  for (let i = 0; i < 3; i++) { b.n.push(nx, ny, nz); b.c.push(col.r, col.g, col.b); }
}
