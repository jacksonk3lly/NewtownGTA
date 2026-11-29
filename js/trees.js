import * as THREE from 'three';
import { isTouch, toXZ } from './config.js';
import { hitsBuilding, isClosed, pointInPoly, polyArea, ring } from './geom.js';
import { scene } from './render.js';
import { heightAt } from './terrain.js';

// ================= Trees =================
export function makeTrees(els) {
  const spots = [], MAX = isTouch ? 1800 : 6000;
  for (const e of els) if (e.type === 'node' && e.tags?.natural === 'tree') spots.push(toXZ(e.lat, e.lon));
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
      if (pointInPoly(x, z, pts) && !hitsBuilding(x, z)) { spots.push([x, z]); placed++; }
    }
  }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const list = spots.slice(0, MAX), N = list.length; if (!N) return;
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), N);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.25, 1, 5), new THREE.MeshLambertMaterial({ color: 0x5a4632 }), N);
  const GREENS = ['#3d5e2e', '#4f7236', '#5e7f3c', '#36502a', '#6b8a44', '#47663a'].map(c => new THREE.Color(c));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  list.forEach(([x, z], i) => {
    const h = heightAt(x, z), th = 1.5 + Math.random() * 2.5, cr = 1.8 + Math.random() * 2.4;
    m.compose(new THREE.Vector3(x, h + th / 2, z), q.identity(), new THREE.Vector3(1, th, 1)); trunks.setMatrixAt(i, m);
    e.set(0, Math.random() * 6.28, 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, h + th + cr * 0.6, z), q, new THREE.Vector3(cr, cr * (0.9 + Math.random() * 0.4), cr));
    crowns.setMatrixAt(i, m); crowns.setColorAt(i, GREENS[i % GREENS.length]);
  });
  for (const t of [crowns, trunks]) { t.castShadow = true; t.receiveShadow = true; scene.add(t); }
}
