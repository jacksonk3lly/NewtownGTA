import * as THREE from 'three';
import { isTouch, toXZ } from './config.js';
import { hitsBuilding, isClosed, pointInPoly, polyArea, ring } from './geom.js';
import { onCarriageway } from './ground.js';
import { psxTrees } from './psxtrees.js';
import { scene } from './render.js';
import { heightAt } from './terrain.js';

// ================= Trees =================
// Positions + heights come from the LiDAR (data/lidar-trees.json) when it has been baked;
// otherwise OSM tree nodes plus random scatter in parks and bush.
export async function loadLidarTrees() {
  try { const r = await fetch('data/lidar-trees.json'); return r.ok ? await r.json() : null; } catch { return null; }
}

function scatter(els) {
  const spots = [];
  for (const e of els) if (e.type === 'node' && e.tags?.natural === 'tree') spots.push([...toXZ(e.lat, e.lon), 0, 0]);
  for (const w of els) {
    if (w.type !== 'way' || !w.tags || !isClosed(w)) continue;
    const t = w.tags;
    const dens = (t.landuse === 'forest' || ['wood', 'scrub'].includes(t.natural)) ? 1 / 45 : ['park', 'garden'].includes(t.leisure) ? 1 / 350 : 0;
    if (!dens) continue;
    const pts = ring(w), xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const n = Math.min(polyArea(pts) * dens, 2000);
    for (let k = 0, placed = 0; k < n * 4 && placed < n; k++) {
      const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
      if (pointInPoly(x, z, pts) && !hitsBuilding(x, z)) { spots.push([x, z, 0, 0]); placed++; }
    }
  }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; }
  return spots;
}

export function makeTrees(els, lidar) {
  const MAX = isTouch ? 2500 : 9000;
  let list = (lidar?.length ? lidar.filter(([x, z, h]) => h <= 34) : scatter(els)).filter(([x, z]) => !hitsBuilding(x, z) && !onCarriageway(x, z));
  if (list.length > MAX) { const step = list.length / MAX; list = Array.from({ length: MAX }, (_, i) => list[Math.floor(i * step)]); }   // even spread, not just the tallest
  // each entry: [x, z, height, crownRadius]; 0 = pick a random size
  for (const t of list) { if (!t[2]) t[2] = 6 + Math.random() * 6; if (!t[3]) t[3] = t[2] * 0.33; }
  const N = list.length; if (!N) return 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);

  const P = psxTrees();
  if (P.trees.length) {
    const V = [...P.trees, ...P.pines], per = V.map(() => []), nL = P.trees.length, nP = P.pines.length;
    list.forEach((t, i) => per[t[2] > 16 && nP ? nL + (i % nP) : i % nL].push(t));        // tall Town Belt trees -> pines
    V.forEach((v, k) => {
      if (!per[k].length) return;
      const s = v.geometry.boundingBox.getSize(new THREE.Vector3()), w = Math.max(s.x, s.z) || 1;
      const im = new THREE.InstancedMesh(v.geometry, v.materials, per[k].length);
      per[k].forEach(([x, z, h, r], i) => {
        const sy = h / s.y, sxz = Math.min(sy * 1.6, Math.max(sy * 0.6, (2 * r) / w));
        im.setMatrixAt(i, m.compose(new THREE.Vector3(x, heightAt(x, z) - 0.1, z), q.setFromAxisAngle(up, (x * 13.7 + z * 7.1) % 6.28), new THREE.Vector3(sxz, sy, sxz)));
      });
      im.castShadow = im.receiveShadow = true; scene.add(im);
    });
    return N;
  }
  // Fallback: simple low-poly trees
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), N);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.25, 1, 6), new THREE.MeshLambertMaterial({ color: 0x5a4632 }), N);
  const GREENS = ['#3d5e2e', '#4f7236', '#5e7f3c', '#36502a', '#6b8a44', '#47663a'].map(c => new THREE.Color(c));
  list.forEach(([x, z, h, r], i) => {
    const g = heightAt(x, z), th = Math.max(1.2, h - r * 1.6), cr = r;
    trunks.setMatrixAt(i, m.compose(new THREE.Vector3(x, g + th / 2, z), q.identity(), new THREE.Vector3(1, th, 1)));
    q.setFromAxisAngle(up, (x * 13.7 + z * 7.1) % 6.28);
    crowns.setMatrixAt(i, m.compose(new THREE.Vector3(x, g + th + cr * 0.8, z), q, new THREE.Vector3(cr, cr * 0.95, cr)));
    crowns.setColorAt(i, GREENS[i % GREENS.length]);
  });
  for (const t of [crowns, trunks]) { t.castShadow = true; t.receiveShadow = true; scene.add(t); }
  return N;
}
