import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPsxCars } from './psxcars.js';

// ================= Free 3D models (Kenney Car Kit + Nature Kit, CC0) =================
// Downloaded into assets/ by the "Bake map data" GitHub Action. If they're missing, the game
// keeps its built-in box cars and simple trees.
// Each model is flattened into one geometry (+ material groups) so it can be instanced cheaply.
export const models = { cars: [], player: null, trees: [], pines: [] };
const CAR_LEN = 4.3;
// Which way the Kenney cars face. Ours drive towards -Z; flip this if parked cars look backwards.
export const CAR_YAW = Math.PI;

async function index(kit) {
  try { const r = await fetch(`assets/${kit}/index.json`); const j = r.ok ? await r.json() : []; return Array.isArray(j) ? j : []; } catch { return []; }
}
const loader = new GLTFLoader();
const load = url => new Promise((res, rej) => loader.load(url, g => res(g.scene), undefined, rej));

// Flatten a glTF scene into { geometry, materials } with its base at y=0, centred on x/z
function flatten(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse(o => { if (o.isMesh) parts.push(o); });
  if (!parts.length) return null;
  const want = ['position', 'normal', 'uv', 'color'].filter(a => parts.every(p => p.geometry.attributes[a]));
  const geoms = [], mats = [];
  for (const p of parts) {
    let g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!want.includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(p.matrixWorld);
    const ms = Array.isArray(p.material) ? p.material : [p.material];
    if (ms.length > 1 && g.groups.length) {                 // split multi-material meshes
      for (const grp of g.groups) {
        const sub = new THREE.BufferGeometry();
        for (const name of want) {
          const a = g.attributes[name];
          sub.setAttribute(name, new THREE.BufferAttribute(a.array.slice(grp.start * a.itemSize, (grp.start + grp.count) * a.itemSize), a.itemSize));
        }
        geoms.push(sub); mats.push(ms[grp.materialIndex]);
      }
    } else { g.clearGroups(); geoms.push(g); mats.push(ms[0]); }
  }
  const geometry = mergeGeometries(geoms, true);
  if (!geometry) return null;
  geometry.computeBoundingBox();
  const b = geometry.boundingBox;
  geometry.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  geometry.computeBoundingBox();
  for (const m of mats) { m.side = THREE.FrontSide; if (m.map) m.map.colorSpace = THREE.SRGBColorSpace; }
  return { geometry, materials: mats };
}
function asCar(f) {
  const s = f.geometry.boundingBox.getSize(new THREE.Vector3());
  if (s.x > s.z) f.geometry.rotateY(Math.PI / 2);           // length along Z
  f.geometry.rotateY(CAR_YAW);
  f.geometry.computeBoundingBox();
  const L = Math.max(s.x, s.z);
  f.geometry.scale(CAR_LEN / L, CAR_LEN / L, CAR_LEN / L);
  f.geometry.computeBoundingBox();
  return f;
}

export async function loadModels() {
  // Cars: prefer the code-built PSX-style cars (js/psxcars.js); Kenney Car Kit is only a fallback.
  let psx = null;
  try { psx = buildPsxCars(); } catch (e) { console.warn('psxcars', e); }
  const [cars, nature] = await Promise.all([psx ? [] : index('cars'), index('nature')]);
  // Everyday Newtown traffic: mostly sedans, SUVs and hatchbacks (names from Kenney Car Kit)
  const CAR_MIX = ['sedan', 'suv', 'hatchback-sports', 'sedan', 'van', 'suv-luxury', 'sedan-sports', 'suv', 'taxi', 'delivery'];
  const pickCars = CAR_MIX.filter(n => cars.includes(n + '.glb')).map(n => n + '.glb');
  const parkable = pickCars.length ? pickCars : cars.filter(n => /sedan|suv|hatch|van/i.test(n));
  const playerName = ['sedan-sports.glb', 'hatchback-sports.glb', 'sedan.glb'].find(n => cars.includes(n)) || parkable[0];
  // Leafy street/garden trees + pines for the tall Town Belt trees (Kenney Nature Kit)
  const LEAFY = ['tree_default', 'tree_oak', 'tree_detailed', 'tree_fat', 'tree_default_dark', 'tree_oak_dark', 'tree_detailed_dark'];
  const PINES = ['tree_pineRoundA', 'tree_pineRoundC', 'tree_pineTallA', 'tree_pineDefaultA'];
  const pickTrees = LEAFY.map(n => n + '.glb').filter(n => nature.includes(n));
  const pickPines = PINES.map(n => n + '.glb').filter(n => nature.includes(n));
  const loadedCars = {};
  const tasks = [
    ...[...new Set(parkable)].map(n => load(`assets/cars/${n}`).then(s => { const f = flatten(s); if (f) loadedCars[n] = asCar(f); }).catch(e => console.warn(n, e))),
    ...pickTrees.map(n => load(`assets/nature/${n}`).then(s => { const f = flatten(s); if (f) models.trees.push(f); }).catch(e => console.warn(n, e))),
    ...pickPines.map(n => load(`assets/nature/${n}`).then(s => { const f = flatten(s); if (f) models.pines.push(f); }).catch(e => console.warn(n, e))),
  ];
  if (playerName) tasks.push(load(`assets/cars/${playerName}`).then(s => { const f = flatten(s); if (f) models.player = asCar(f); }).catch(e => console.warn(e)));
  await Promise.all(tasks);
  models.cars = parkable.map(n => loadedCars[n]).filter(Boolean);     // keeps the mix's weighting (sedans/SUVs most common)
  if (psx?.cars.length) { models.cars = psx.cars; models.player = psx.player; }
  return models;
}

// Pick a car variant index for the i-th parked car, honouring each entry's optional weight
// (taxis and police are rarer). Deterministic so the streets look the same every load.
export function pickCar(i, salt = 0) {
  const V = models.cars, total = V.reduce((s, v) => s + (v.weight ?? 1), 0);
  let x = (((i + 1) * 2654435761 + salt * 40503) >>> 0) % 10007 / 10007 * total;
  for (let k = 0; k < V.length; k++) { x -= V[k].weight ?? 1; if (x < 0) return k; }
  return V.length - 1;
}
