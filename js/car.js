import * as THREE from 'three';
import { $, IN, isTouch } from './config.js';
import { hitsBuilding } from './geom.js';
import { scene } from './render.js';
import { heightAt } from './terrain.js';

// ================= Car =================
export const car = new THREE.Group(); car.rotation.order = 'YXZ';
export const carBox = (w, h, d, color, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color })); b.position.set(x, y, z); b.castShadow = true; car.add(b); return b; };
carBox(1.9, 0.62, 4.3, 0xc8302a, 0, 0.66, 0);
carBox(1.66, 0.58, 2.2, 0x1f2a33, 0, 1.24, 0.2);
carBox(1.7, 0.06, 2.0, 0xc8302a, 0, 1.55, 0.2);
carBox(1.95, 0.25, 0.2, 0x2b2b2b, 0, 0.45, -2.15); carBox(1.95, 0.25, 0.2, 0x2b2b2b, 0, 0.45, 2.15);
carBox(0.4, 0.14, 0.05, 0xfff6d0, -0.62, 0.78, -2.16); carBox(0.4, 0.14, 0.05, 0xfff6d0, 0.62, 0.78, -2.16);
carBox(0.4, 0.14, 0.05, 0xff2a1a, -0.62, 0.78, 2.16); carBox(0.4, 0.14, 0.05, 0xff2a1a, 0.62, 0.78, 2.16);
export const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14).rotateZ(Math.PI / 2), wheelMat = new THREE.MeshLambertMaterial({ color: 0x151515 });
for (const [x, z] of [[-0.92, -1.38], [0.92, -1.38], [-0.92, 1.38], [0.92, 1.38]]) { const w = new THREE.Mesh(wheelGeo, wheelMat); w.position.set(x, 0.36, z); w.castShadow = true; car.add(w); }
scene.add(car);

export const state = { x: 0, z: 0, heading: 0, speed: 0, y: 0 };
export const keys = { fwd: false, back: false, left: false, right: false };
export const KEYMAP = { KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
addEventListener('keydown', e => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = true; });
addEventListener('keyup', e => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
if (isTouch) {
  $('pad').style.display = 'flex';
  for (const b of document.querySelectorAll('#pad button')) {
    const set = v => e => { e.preventDefault(); keys[b.dataset.k] = v; b.classList.toggle('on', v); };
    b.addEventListener('pointerdown', set(true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(false));
  }
}

export function updateCar(dt) {
  const MAX = 42, ACC = 20, BRAKE = 34, DRAG = 0.35;
  const fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
  const hF = heightAt(state.x + fx * 1.6, state.z + fz * 1.6), hB = heightAt(state.x - fx * 1.6, state.z - fz * 1.6);
  const slope = (hF - hB) / 3.2;
  if (keys.fwd) state.speed += (state.speed < 0 ? BRAKE : ACC) * dt;
  else if (keys.back) state.speed -= (state.speed > 0 ? BRAKE : ACC * 0.6) * dt;
  else state.speed -= state.speed * DRAG * dt;
  state.speed -= 9.8 * slope * dt * 0.8;                         // Wellington hills: gravity
  if (!keys.fwd && !keys.back && Math.abs(state.speed) < 0.4 && Math.abs(slope) < 0.18) state.speed = 0;
  state.speed = Math.max(-MAX * 0.4, Math.min(MAX, state.speed));
  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  state.heading += steer * dt * 2.1 * Math.min(1, Math.abs(state.speed) / 6) / (1 + Math.abs(state.speed) / 30) * Math.sign(state.speed);
  const nx = state.x + fx * state.speed * dt, nz = state.z + fz * state.speed * dt, dir = Math.sign(state.speed || 1);
  if (hitsBuilding(nx + fx * 2.1 * dir, nz + fz * 2.1 * dir)) state.speed *= -0.3;
  else { state.x = nx; state.z = nz; }
  state.x = Math.max(IN.minX, Math.min(IN.maxX, state.x)); state.z = Math.max(IN.minZ, Math.min(IN.maxZ, state.z));
  state.y = (hF + hB) / 2;
  car.position.set(state.x, state.y + 0.1, state.z);
  car.rotation.set(Math.atan(slope), state.heading, 0);
  return [fx, fz];
}
// Swap the box car for a real model once one is loaded
export function usePlayerModel(f) {
  if (!f) return;
  for (const c of [...car.children]) car.remove(c);
  const mesh = new THREE.Mesh(f.geometry, f.materials);
  mesh.castShadow = true; mesh.receiveShadow = true;
  car.add(mesh);
}
