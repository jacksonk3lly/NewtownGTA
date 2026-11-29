import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ================= Free 3D models (Kenney Car Kit + Nature Kit, CC0) =================
// Downloaded into assets/ by the "Bake map data" GitHub Action. If they're missing, the game
// keeps its built-in box cars and simple trees.
// Each model is flattened into one geometry (+ material groups) so it can be instanced cheaply.
export const models = { cars: [], player: null, trees: [] };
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
  const [cars, nature] = await Promise.all([index('cars'), index('nature')]);
  const SKIP = /wheel|debris|kart|race|tractor|firetruck|fire-truck|garbage|ambulance|truck-flat|box|cone|barrier|gate/i;
  const parkable = cars.filter(n => !SKIP.test(n));
  const pickCars = [...parkable.filter(n => /sedan|hatch|suv|van|taxi|delivery|police|truck/i.test(n))].slice(0, 8);
  const playerName = ['sedan-sports', 'hatchback-sports', 'sedan', 'suv'].map(k => parkable.find(n => n.startsWith(k))).find(Boolean) || parkable[0];
  const treeNames = nature.filter(n => /^tree/i.test(n) && !/trunk|stump|log|fall|dead|bark/i.test(n));
  const pickTrees = treeNames.filter(n => /default|oak|fat|tall|detailed|simple|plateau|blocks|cone|pine/i.test(n)).slice(0, 8);
  const tasks = [
    ...pickCars.map(n => load(`assets/cars/${n}`).then(s => { const f = flatten(s); if (f) models.cars.push(asCar(f)); }).catch(e => console.warn(n, e))),
    ...pickTrees.map(n => load(`assets/nature/${n}`).then(s => { const f = flatten(s); if (f) models.trees.push(f); }).catch(e => console.warn(n, e))),
  ];
  if (playerName) tasks.push(load(`assets/cars/${playerName}`).then(s => { const f = flatten(s); if (f) models.player = asCar(f); }).catch(e => console.warn(e)));
  await Promise.all(tasks);
  return models;
}
