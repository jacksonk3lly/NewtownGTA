import * as THREE from 'three';
import { IN, toXZ } from './config.js';
import { addToGrid, isClosed, nearby } from './geom.js';
import { canvasTex, scene } from './render.js';
import { heightAt } from './terrain.js';

// ================= Ground: roads, footpaths, parks painted onto the terrain =================
export const ROAD_W = { primary: 13, secondary: 12, tertiary: 10.5, residential: 8.5, unclassified: 7.5, living_street: 6,
  service: 3.5, footway: 1.8, path: 1.6, steps: 1.6, pedestrian: 4, cycleway: 2 };
export const FOOT = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'track', 'bridleway']);
export function groundTexture(ways, size) {
  const S = size / Math.max(IN.w, IN.d), cw = Math.round(IN.w * S), ch = Math.round(IN.d * S);
  return canvasTex(cw, ch, g => {
    g.fillStyle = '#7d9856'; g.fillRect(0, 0, cw, ch);
    for (let i = 0; i < cw * ch / 300; i++) {
      g.fillStyle = Math.random() < 0.5 ? '#738d4f' : '#89a460';
      g.fillRect(Math.random() * cw, Math.random() * ch, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    const path = (geom, close) => {
      g.beginPath();
      geom.forEach((p, i) => { const [x, z] = toXZ(p.lat, p.lon), X = (x - IN.minX) * S, Y = (z - IN.minZ) * S; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      if (close) g.closePath();
    };
    const FILLS = [
      [t => ['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery'].includes(t.landuse) || ['park', 'garden', 'playground'].includes(t.leisure), '#86a85c'],
      [t => ['pitch', 'golf_course', 'sports_centre'].includes(t.leisure), '#94bc66'],
      [t => t.landuse === 'forest' || ['wood', 'scrub', 'heath'].includes(t.natural), '#4d6c37'],
      [t => ['commercial', 'retail', 'industrial'].includes(t.landuse), '#a8a49a'],
      [t => t.amenity === 'parking', '#8e8d88'],
      [t => t.natural === 'water', '#5d86a6'],
    ];
    for (const [test, color] of FILLS) {
      g.fillStyle = color;
      for (const w of ways) if (!w.tags.building && !w.tags.highway && isClosed(w) && test(w.tags)) { path(w.geometry, true); g.fill(); }
    }
    g.lineCap = g.lineJoin = 'round';
    const roads = ways.filter(w => w.tags.highway);
    const wOf = t => ROAD_W[t] ?? (FOOT.has(t) ? 1.6 : 5);
    for (const w of roads) {                                // footpaths either side of streets + footways
      const t = w.tags.highway, sw = FOOT.has(t) ? wOf(t) : t === 'service' ? 0 : wOf(t) + 5.5;
      if (!sw) continue; g.strokeStyle = '#c4bfb4'; g.lineWidth = sw * S; path(w.geometry); g.stroke();
    }
    for (const w of roads) { const t = w.tags.highway; if (FOOT.has(t)) continue; g.strokeStyle = '#8c887f'; g.lineWidth = (wOf(t) + 0.5) * S; path(w.geometry); g.stroke(); }
    for (const w of roads) { const t = w.tags.highway; if (FOOT.has(t)) continue; g.strokeStyle = '#4a4c50'; g.lineWidth = wOf(t) * S; path(w.geometry); g.stroke(); }
    g.setLineDash([3 * S, 5 * S]); g.strokeStyle = '#ebe7da'; g.lineWidth = Math.max(1, 0.15 * S);
    for (const w of roads) if (wOf(w.tags.highway) >= 10) { path(w.geometry); g.stroke(); }
    g.setLineDash([]);
  });
}
export function terrainMesh(ext, step, yOff, material) {
  const w = ext.maxX - ext.minX, d = ext.maxZ - ext.minZ;
  const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / step), Math.ceil(d / step))
    .rotateX(-Math.PI / 2).translate(ext.minX + w / 2, 0, ext.minZ + d / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)) + yOff);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; scene.add(m);
}

// ================= Street names + spawn =================
export let spawn = null;
export function indexRoads(roads) {
  let bestD = Infinity;
  for (const w of roads) {
    const name = w.tags.name; if (!name || FOOT.has(w.tags.highway)) continue;
    const pts = w.geometry.map(p => toXZ(p.lat, p.lon)), bias = name === 'Riddiford Street' ? 0 : 1e6;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      addToGrid(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { type: 'r', ax, az, bx, bz, name, w: ROAD_W[w.tags.highway] ?? 5 });
      const d = Math.hypot((ax + bx) / 2, (az + bz) / 2) + bias;
      if (d < bestD) { bestD = d; spawn = { x: (ax + bx) / 2, z: (az + bz) / 2, heading: Math.atan2(-(bx - ax), -(bz - az)) }; }
    }
  }
}
export function roadInfo(x, z) {
  let best = { d: Infinity, w: 0, name: null };
  for (const it of nearby(x, z)) {
    if (it.type !== 'r') continue;
    const dx = it.bx - it.ax, dz = it.bz - it.az;
    const t = Math.max(0, Math.min(1, ((x - it.ax) * dx + (z - it.az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (it.ax + t * dx), z - (it.az + t * dz));
    if (d < best.d) best = { d, w: it.w, name: it.name };
  }
  return best;
}
export function nearestStreet(x, z) {
  let best = null, bd = 14;
  for (const it of nearby(x, z)) {
    if (it.type !== 'r') continue;
    const dx = it.bx - it.ax, dz = it.bz - it.az;
    const t = Math.max(0, Math.min(1, ((x - it.ax) * dx + (z - it.az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (it.ax + t * dx), z - (it.az + t * dz));
    if (d < bd) { bd = d; best = it.name; }
  }
  return best;
}
