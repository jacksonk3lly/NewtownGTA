import * as THREE from 'three';
import { models, pickCar } from './models.js';
import { isTouch, toXZ } from './config.js';
import { addToGrid, hitsBuilding } from './geom.js';
import { scene } from './render.js';
import { FOOT, ROAD_W, spawn } from './roads.js';
import { heightAt } from './terrain.js';
import { decorateStreetSigns } from './streetsigns.js';

// ---- Streetlights + parked cars ----
export const CAR_PAINT = ['#c8302a', '#e9e9e6', '#1d1f22', '#8c9196', '#2a4f7a', '#5d6b4c', '#a8a39a', '#6b2430', '#d9c27a', '#3b6e8f'].map(c => new THREE.Color(c));
export function decorateStreets(roads) {
  decorateStreetSigns(roads);
  const lights = [], parked = [], MAXP = isTouch ? 1200 : 3500;
  for (const w of roads) {
    const t = w.tags.highway; if (FOOT.has(t) || t === 'service') continue;
    const W = ROAD_W[t] ?? 5; if (W < 5) continue;
    const pts = w.geometry.map(p => toXZ(p.lat, p.lon));
    let acc = w.id % 30;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
      if (L < 1) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = dz, nz = -dx;
      for (let s = 32 - acc % 32; s < L; s += 32) {
        const side = Math.floor((acc + s) / 32) % 2 ? 1 : -1, off = W / 2 + 0.6;
        lights.push([ax + dx * s + nx * off * side, az + dz * s + nz * off * side, -nx * side, -nz * side]);
      }
      acc += L;
      if (L > 20 && W >= 7 && W <= 12.5) for (let s = 8; s < L - 8; s += 6.5) for (const side of (W >= 8.5 ? [1, -1] : [1])) {
        if (Math.random() > 0.33 || parked.length >= MAXP) continue;
        const off = W / 2 - 1.05, x = ax + dx * s + nx * off * side, z = az + dz * s + nz * off * side;
        if ((spawn && Math.hypot(x - spawn.x, z - spawn.z) < 25) || hitsBuilding(x, z)) continue;
        parked.push([x, z, Math.atan2(-dx, -dz) + (side > 0 ? 0 : Math.PI)]);
      }
    }
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  if (lights.length) {
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0), new THREE.MeshLambertMaterial({ color: 0x8d9296 }), lights.length);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.12, 0.3), new THREE.MeshLambertMaterial({ color: 0x6f7478, emissive: 0x222222 }), lights.length);
    lights.forEach(([x, z, rx, rz], i) => {
      const h = heightAt(x, z);
      pole.setMatrixAt(i, m.compose(new THREE.Vector3(x, h, z), q.identity(), one));
      arm.setMatrixAt(i, m.compose(new THREE.Vector3(x + rx * 0.85, h + 6.95, z + rz * 0.85), q.setFromAxisAngle(up, Math.atan2(-rz, rx)), one));
    });
    for (const im of [pole, arm]) { im.castShadow = true; scene.add(im); }
  }
  if (parked.length && models.cars.length) {                     // real (Kenney) car models
    const V = models.cars, per = V.map(() => []);
    parked.forEach((p, i) => per[pickCar(i, 3)].push(p));
    V.forEach((v, k) => {
      if (!per[k].length) return;
      const im = new THREE.InstancedMesh(v.geometry, v.materials, per[k].length);
      per[k].forEach(([x, z, h], i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(x, heightAt(x, z) + 0.1, z), q.setFromAxisAngle(up, h), one)));
      im.castShadow = im.receiveShadow = true; scene.add(im);
    });
    parked.forEach(([x, z, h]) => addCarBox(x, z, h));
  } else if (parked.length) {
    const lam = new THREE.MeshLambertMaterial();
    const body = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.62, 4.2), lam, parked.length);
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(1.58, 0.52, 2.1), new THREE.MeshLambertMaterial({ color: 0x1f2a33 }), parked.length);
    const tyres = new THREE.InstancedMesh(new THREE.BoxGeometry(1.84, 0.5, 3.0), new THREE.MeshLambertMaterial({ color: 0x151515 }), parked.length);
    parked.forEach(([x, z, h], i) => {
      const y = heightAt(x, z) + 0.1, sx = Math.sin(h), sz = Math.cos(h);
      q.setFromAxisAngle(up, h);
      body.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.66, z), q, one)); body.setColorAt(i, CAR_PAINT[(i * 7) % CAR_PAINT.length]);
      cab.setMatrixAt(i, m.compose(new THREE.Vector3(x + sx * 0.2, y + 1.22, z + sz * 0.2), q, one));
      tyres.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.3, z), q, one));
      const c = [[-0.95, -2.15], [0.95, -2.15], [0.95, 2.15], [-0.95, 2.15]].map(([u, v]) => [x + Math.cos(h) * u + sx * v, z - Math.sin(h) * u + sz * v]);
      addToGrid(Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1])), { type: 'b', pts: c, rec: null });
    });
    for (const im of [body, cab, tyres]) { im.castShadow = true; im.receiveShadow = true; scene.add(im); }
  }
}
function addCarBox(x, z, h) {
  const sx = Math.sin(h), sz = Math.cos(h);
  const c = [[-0.95, -2.15], [0.95, -2.15], [0.95, 2.15], [-0.95, 2.15]].map(([u, v]) => [x + Math.cos(h) * u + sx * v, z - Math.sin(h) * u + sz * v]);
  addToGrid(Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1])), { type: 'b', pts: c, rec: null });
}
