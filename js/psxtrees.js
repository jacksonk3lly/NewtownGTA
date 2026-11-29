import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex } from './render.js';

// ================= PS1-style trees =================
// Low-poly trunk + branches, with crowns made of alpha-cutout leaf textures (crossed cards + a
// leafy shell), the classic PSX trick. Each variant is one geometry with two material groups
// (bark, leaves) so it can be instanced. Base at y=0, height 1 (scaled per tree).
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function leafTex(palette, needles) {
  return canvasTex(128, 128, g => {
    g.clearRect(0, 0, 128, 128);
    for (let i = 0; i < (needles ? 900 : 650); i++) {
      // denser in the middle, ragged edge
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 62, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
      const c = palette[(rnd() * palette.length) | 0];
      g.fillStyle = c;
      if (needles) g.fillRect(x, y, 1 + (rnd() * 2 | 0), 3 + (rnd() * 3 | 0));
      else { g.beginPath(); g.ellipse(x, y, 2 + rnd() * 2.5, 1.5 + rnd() * 1.5, rnd() * 3, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 120; i++) { g.fillStyle = 'rgba(15,25,10,0.55)'; g.fillRect(64 + (rnd() - 0.5) * 100, 64 + (rnd() - 0.5) * 100, 3, 3); } // shadow gaps
  });
}
const barkTex = () => canvasTex(32, 64, g => {
  g.fillStyle = '#4a3b2c'; g.fillRect(0, 0, 32, 64);
  for (let i = 0; i < 60; i++) { const v = 40 + rnd() * 50 | 0; g.fillStyle = `rgb(${v + 20},${v + 10},${v})`; g.fillRect(rnd() * 32, rnd() * 64, 2, 4 + rnd() * 8); }
  for (let i = 0; i < 12; i++) { g.fillStyle = 'rgba(90,110,60,0.5)'; g.fillRect(rnd() * 32, 40 + rnd() * 24, 3, 3); }   // moss
});

function cylinder(r0, r1, h, from, dir) {
  const g = new THREE.CylinderGeometry(r1, r0, h, 6, 1, true).translate(0, h / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return g.applyQuaternion(q).translate(from.x, from.y, from.z);
}
function cards(cx, cy, cz, w, h, n, rot) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(new THREE.PlaneGeometry(w, h).rotateY(rot + i * Math.PI / n).translate(cx, cy, cz));
  out.push(new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2).rotateY(rot).translate(cx, cy + h * 0.1, cz)); // top card
  return out;
}
const clean = g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };

function broadleaf(v) {
  seed = 1000 + v * 77;
  const trunkH = 0.32 + rnd() * 0.1, bark = [cylinder(0.035, 0.022, trunkH, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))];
  const leaves = [];
  const blobs = 3 + (rnd() * 2 | 0);
  for (let i = 0; i < blobs; i++) {
    const a = i / blobs * Math.PI * 2 + rnd(), out = 0.12 + rnd() * 0.12, y = trunkH + 0.12 + rnd() * 0.3;
    const tip = new THREE.Vector3(Math.cos(a) * out, y, Math.sin(a) * out);
    bark.push(cylinder(0.02, 0.008, tip.clone().sub(new THREE.Vector3(0, trunkH * 0.8, 0)).length(), new THREE.Vector3(0, trunkH * 0.8, 0), tip.clone().sub(new THREE.Vector3(0, trunkH * 0.8, 0))));
    const s = 0.28 + rnd() * 0.14;
    leaves.push(new THREE.IcosahedronGeometry(s * 0.55, 1).scale(1, 0.8, 1).translate(tip.x, tip.y + 0.05, tip.z));
    leaves.push(...cards(tip.x, tip.y + 0.05, tip.z, s * 1.3, s * 1.1, 2, rnd() * 3));
  }
  leaves.push(new THREE.IcosahedronGeometry(0.3, 1).scale(1, 0.75, 1).translate(0, 0.78, 0));
  leaves.push(...cards(0, 0.78, 0, 0.75, 0.5, 3, rnd()));
  return [bark, leaves];
}
function pine(v) {
  seed = 5000 + v * 91;
  const bark = [cylinder(0.03, 0.012, 0.95, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))], leaves = [];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const y = 0.25 + i * 0.15, r = 0.3 * (1 - i / (tiers + 0.6)) + rnd() * 0.04, h = 0.24;
    leaves.push(new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y + h / 2, 0));
    leaves.push(...cards(0, y + h * 0.4, 0, r * 2, h, 2, rnd() * 3));
  }
  return [bark, leaves];
}

let cache = null;
export function psxTrees() {
  if (cache) return cache;
  const barkM = new THREE.MeshLambertMaterial({ map: barkTex() });
  const leafMats = [
    ['#2f4a22', '#3d5c2a', '#4f7034', '#26391b', '#5e7d3a'],      // generic broadleaf
    ['#22351f', '#2d4527', '#3a5a30', '#1a2817', '#47663a'],      // dark native (karaka/pōhutukawa-ish)
    ['#4a5e2a', '#5f7334', '#6f8640', '#3b4c22', '#7f9450'],      // lighter, dusty
  ].map(p => new THREE.MeshLambertMaterial({ map: leafTex(p), alphaTest: 0.5, side: THREE.DoubleSide }));
  const pineM = new THREE.MeshLambertMaterial({ map: leafTex(['#1f3020', '#2a3f28', '#33492c', '#17241a'], true), alphaTest: 0.5, side: THREE.DoubleSide });
  const make = ([bark, leaves], leafM) => {
    const b = mergeGeometries(bark.map(clean)), l = mergeGeometries(leaves.map(clean));
    const geometry = mergeGeometries([b, l], true);
    geometry.computeBoundingBox();
    return { geometry, materials: [barkM, leafM] };
  };
  cache = {
    trees: [0, 1, 2, 3, 4, 5].map(v => make(broadleaf(v), leafMats[v % 3])),
    pines: [0, 1, 2].map(v => make(pine(v), pineM)),
  };
  return cache;
}
