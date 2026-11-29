import { keys, state } from './car.js';
import { $, IN, isTouch, toXZ } from './config.js';
import { isClosed } from './geom.js';
import { FOOT, ROAD_W } from './roads.js';

// ================= Map: minimap + full map (M) =================
export let mapImg = null, MS = 1, mapOpen = false;
export const mapView = { x: 0, z: 0, zoom: 1 };                  // bigEl map: centre (world) + px per metre
export function buildMap(ways, pois) {
  const size = isTouch ? 1600 : 2400;
  MS = size / Math.max(IN.w, IN.d);
  const cw = Math.round(IN.w * MS), ch = Math.round(IN.d * MS);
  mapImg = document.createElement('canvas'); mapImg.width = cw; mapImg.height = ch;
  const g = mapImg.getContext('2d');
  const XY = p => { const [x, z] = toXZ(p.lat, p.lon); return [(x - IN.minX) * MS, (z - IN.minZ) * MS]; };
  const path = (geom, close) => { g.beginPath(); geom.forEach((p, i) => { const [X, Y] = XY(p); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); if (close) g.closePath(); };
  g.fillStyle = '#e9e5da'; g.fillRect(0, 0, cw, ch);
  const AREAS = [
    [t => ['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery'].includes(t.landuse) || ['park', 'garden', 'playground', 'pitch', 'sports_centre'].includes(t.leisure), '#c3dba4'],
    [t => t.landuse === 'forest' || ['wood', 'scrub', 'heath'].includes(t.natural), '#9fc387'],
    [t => t.amenity === 'parking', '#d6d2c8'],
    [t => t.natural === 'water', '#a8cde6'],
  ];
  for (const [test, col] of AREAS) { g.fillStyle = col; for (const w of ways) if (!w.tags.building && !w.tags.highway && isClosed(w) && test(w.tags)) { path(w.geometry, true); g.fill(); } }
  g.fillStyle = '#cdc6b8'; g.strokeStyle = '#b3ab9b'; g.lineWidth = 1;
  for (const w of ways) if (w.tags.building && isClosed(w)) { path(w.geometry, true); g.fill(); g.stroke(); }
  g.lineCap = g.lineJoin = 'round';
  const roads = ways.filter(w => w.tags.highway), wOf = t => ROAD_W[t] ?? (FOOT.has(t) ? 1.6 : 5);
  const MAIN = new Set(['primary', 'secondary', 'tertiary']);
  for (const pass of [0, 1]) for (const w of roads) {
    const t = w.tags.highway, foot = FOOT.has(t);
    if (foot && pass === 0) continue;
    g.setLineDash(foot ? [3, 3] : []);
    g.strokeStyle = foot ? '#b9a98f' : pass ? (MAIN.has(t) ? '#f7d774' : '#ffffff') : '#b5ae9f';
    g.lineWidth = Math.max(foot ? 1 : 2, (foot ? 1.2 : wOf(t) + (pass ? 0 : 1.6)) * MS);
    path(w.geometry); g.stroke();
  }
  g.setLineDash([]);
  // street names along each road's longest segment
  const best = new Map();
  for (const w of roads) {
    const name = w.tags.name; if (!name || FOOT.has(w.tags.highway)) continue;
    for (let i = 1; i < w.geometry.length; i++) {
      const [ax, ay] = XY(w.geometry[i - 1]), [bx, by] = XY(w.geometry[i]), L = Math.hypot(bx - ax, by - ay);
      if (!best.has(name) || best.get(name).L < L) best.set(name, { L, ax, ay, bx, by });
    }
  }
  const fs = Math.max(11, 3.2 * MS);
  g.font = `600 ${fs}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [name, s] of best) {
    if (g.measureText(name).width > s.L * 1.6) continue;
    let ang = Math.atan2(s.by - s.ay, s.bx - s.ax); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
    g.save(); g.translate((s.ax + s.bx) / 2, (s.ay + s.by) / 2); g.rotate(ang);
    g.lineWidth = 3; g.strokeStyle = '#ffffffd0'; g.strokeText(name, 0, 0); g.fillStyle = '#3d3a33'; g.fillText(name, 0, 0);
    g.restore();
  }
  // shops: dots, and names for the landmarks
  for (const p of pois) {
    const X = (p.x - IN.minX) * MS, Y = (p.z - IN.minZ) * MS;
    g.fillStyle = p.brand ? (p.brand.sign || '#d0473c') : '#6a7fa8';
    g.beginPath(); g.arc(X, Y, p.brand ? 5 : 3, 0, Math.PI * 2); g.fill();
    if (p.brand) {
      g.font = `700 ${fs * 1.05}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'left';
      g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(p.name, X + 8, Y); g.fillStyle = '#222'; g.fillText(p.name, X + 8, Y);
    }
  }
}
export function drawArrow(g, X, Y, ang, s) {
  g.save(); g.translate(X, Y); g.rotate(ang);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.7, s * 0.8); g.lineTo(0, s * 0.4); g.lineTo(-s * 0.7, s * 0.8); g.closePath();
  g.fillStyle = '#e8402f'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); g.restore();
}
export const miniEl = $('mini'), miniCtx = miniEl.getContext('2d');
export function drawMini() {
  if (!mapImg) return;
  const W = miniEl.width, H = miniEl.height, k = 1.6 / MS;          // ~1.6 screen px per metre
  miniCtx.save(); miniCtx.clearRect(0, 0, W, H);
  miniCtx.beginPath(); miniCtx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); miniCtx.clip();
  miniCtx.fillStyle = '#e9e5da'; miniCtx.fillRect(0, 0, W, H);
  miniCtx.translate(W / 2, H / 2); miniCtx.rotate(state.heading); miniCtx.scale(k, k);
  miniCtx.drawImage(mapImg, -(state.x - IN.minX) * MS, -(state.z - IN.minZ) * MS);
  miniCtx.restore();
  drawArrow(miniCtx, W / 2, H / 2, 0, 9);
  miniCtx.beginPath(); miniCtx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); miniCtx.lineWidth = 3; miniCtx.strokeStyle = '#1b1d20cc'; miniCtx.stroke();
  const nx = -Math.sin(-state.heading), ny = -Math.cos(-state.heading), r = W / 2 - 12; // north marker
  miniCtx.font = '700 13px system-ui'; miniCtx.textAlign = 'center'; miniCtx.textBaseline = 'middle';
  miniCtx.fillStyle = '#1b1d20'; miniCtx.beginPath(); miniCtx.arc(W / 2 + nx * r, H / 2 + ny * r, 9, 0, 7); miniCtx.fill();
  miniCtx.fillStyle = '#fff'; miniCtx.fillText('N', W / 2 + nx * r, H / 2 + ny * r + 1);
}
export const bigEl = $('bigmap'), bigCanvas = $('bigcanvas'), bigCtx = bigCanvas.getContext('2d');
export function drawBig() {
  const dpr = Math.min(devicePixelRatio, 2), W = bigCanvas.clientWidth, H = bigCanvas.clientHeight;
  if (bigCanvas.width !== W * dpr || bigCanvas.height !== H * dpr) { bigCanvas.width = W * dpr; bigCanvas.height = H * dpr; }
  bigCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bigCtx.fillStyle = '#d9d4c7'; bigCtx.fillRect(0, 0, W, H);
  const s = mapView.zoom / MS, ox = W / 2 - (mapView.x - IN.minX) * mapView.zoom, oy = H / 2 - (mapView.z - IN.minZ) * mapView.zoom;
  bigCtx.save(); bigCtx.translate(ox, oy); bigCtx.scale(s, s); bigCtx.drawImage(mapImg, 0, 0); bigCtx.restore();
  drawArrow(bigCtx, ox + (state.x - IN.minX) * mapView.zoom, oy + (state.z - IN.minZ) * mapView.zoom, -state.heading, 12);
}
export function toggleMap(open = !mapOpen) {
  if (!mapImg) return;
  mapOpen = open; bigEl.style.display = open ? 'block' : 'none';
  if (open) { mapView.x = state.x; mapView.z = state.z; mapView.zoom = Math.min(innerWidth, innerHeight) / 500; for (const k in keys) keys[k] = false; drawBig(); }
}
addEventListener('keydown', e => { if (e.code === 'KeyM') toggleMap(); if (e.code === 'Escape' && mapOpen) toggleMap(false); });
$('mapbtn').addEventListener('click', () => toggleMap());
$('mapclose').addEventListener('click', () => toggleMap(false));
{ // drag to pan, wheel / pinch to zoom
  const pts = new Map(); let pinch = 0;
  const clampZoom = z => Math.max(0.2, Math.min(8, z));
  bigCanvas.addEventListener('pointerdown', e => { bigCanvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
  bigCanvas.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const [px, py] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { mapView.x -= (e.clientX - px) / mapView.zoom; mapView.z -= (e.clientY - py) / mapView.zoom; }
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) mapView.zoom = clampZoom(mapView.zoom * d / pinch); pinch = d;
    }
    drawBig();
  });
  const up = e => { pts.delete(e.pointerId); pinch = 0; };
  bigCanvas.addEventListener('pointerup', up); bigCanvas.addEventListener('pointercancel', up);
  bigCanvas.addEventListener('wheel', e => { e.preventDefault(); mapView.zoom = clampZoom(mapView.zoom * Math.exp(-e.deltaY * 0.0015)); drawBig(); }, { passive: false });
}
