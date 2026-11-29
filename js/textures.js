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
export const lamTex = map => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
export const MATS = { house: lamTex(texHouse), shop: lamTex(texShop), big: lamTex(texBig), iron: lamTex(texIron), flat: lamTex(texFlat), terra: lamTex(texTerra), glass: lamTex(texGlass) };
export const buckets = Object.fromEntries(Object.keys(MATS).map(k => [k, { p: [], n: [], u: [], c: [] }]));

export function tri(b, A, B, C, uA, uB, uC, col) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  b.p.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
  b.u.push(uA[0], uA[1], uB[0], uB[1], uC[0], uC[1]);
  for (let i = 0; i < 3; i++) { b.n.push(nx, ny, nz); b.c.push(col.r, col.g, col.b); }
}
