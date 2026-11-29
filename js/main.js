import * as THREE from 'three';
import { VERSION, BUILT } from './version.js';
import { loadLidarBuildings } from './buildings.js';
import { loadLidarGround } from './terrain.js';
import { loadLidarTrees } from './trees.js';
import { loadModels, models } from './models.js';
import { usePlayerModel } from './car.js';
import { assignPOIs, emitBuildings, prepBuildings } from './buildings.js';
import { state, updateCar } from './car.js';
import { $, IN, OUT, isTouch, setStatus } from './config.js';
import { loadOSM } from './data.js';
import { hitsBuilding } from './geom.js';
import { buildMap, drawBig, drawMini, mapOpen } from './map.js';
import { updateAudio } from './audio.js';
import { camera, renderer, scene, sun } from './render.js';
import { buildRoadMeshes } from './roadmesh.js';
import { groundMesh, indexRoadAreas } from './ground.js';
import { flushDetail, updateDetail } from './detail.js';
import { createPSX, psxify, psxPrefs } from './psx.js';
import { groundTexture, indexRoads, nearestStreet, spawn, terrainMesh } from './roads.js';
import { decorateShops } from './shops.js';
import { decorateStreets } from './streets.js';
import { fillCarparks } from './carparks.js';
import { heightAt, loadTerrain } from './terrain.js';
import { makeTrees } from './trees.js';
import { resolveView, viewParams } from './camview.js';

// ================= Loop =================
const clock = new THREE.Clock(), camPos = new THREE.Vector3(), tmp = new THREE.Vector3();
let frame = 0, freeView = null;   // freeView: fixed screenshot camera from ?cam= / ?lm= (js/camview.js)
const psx = createPSX(renderer, { scene });   // P = toggle PSX look, O = cycle resolution
$('psxbtn').onclick = () => psx.toggle();
psx.onChange(p => { $('psxbtn').classList.toggle('on', p.enabled); camera.far = p.enabled ? 700 : 3000; camera.updateProjectionMatrix(); });
$('psxbtn').classList.toggle('on', psx.enabled); if (psx.enabled) { camera.far = 700; camera.updateProjectionMatrix(); }
// Safety net: if any shader fails to compile (black screen), turn the PSX look off and reload once.
let shaderChecked = false;
function checkShaders() {
  shaderChecked = true;
  const progs = renderer.info.programs, bad = Array.isArray(progs) && progs.some(p => p && p.diagnostics && p.diagnostics.runnable === false);
  if (bad && psxPrefs.on) {
    let tried = false; try { tried = sessionStorage.getItem('psxFallback') === '1'; sessionStorage.setItem('psxFallback', '1'); } catch {}
    try { localStorage.setItem('psx2', '0'); } catch {}
    console.error('PSX shaders failed — falling back to normal rendering');
    if (!tried) location.reload();
  }
}
function tickFree() {
  const v = freeView;
  camera.position.set(v.x, v.y, v.z); camera.rotation.set(v.pitch, -v.yaw, 0, 'YXZ');
  updateDetail(v.x, v.z);
  sun.position.set(v.target[0] + 70, v.y + 130, v.target[1] + 50); sun.target.position.set(v.target[0], v.y - 1.7, v.target[1]);
  psx.render(scene, camera);
  if (!shaderChecked && frame > 3) checkShaders();
  if (frame++ === 6) window.__ready = true;   // a few frames in: shaders compiled, textures uploaded, detail chunks shown
  requestAnimationFrame(tickFree);
}
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const [fx, fz] = updateCar(mapOpen ? 0 : dt);
  updateDetail(camera.position.x, camera.position.z);
  updateAudio(dt, state.x, state.z, state.speed);
  let back = 11;
  while (back > 3 && hitsBuilding(state.x - fx * back, state.z - fz * back)) back -= 1;
  const cx = state.x - fx * back, cz = state.z - fz * back;
  const cy = Math.max(heightAt(cx, cz) + 1.8, state.y + 4.2 + (11 - back) * 1.1);
  camPos.lerp(tmp.set(cx, cy, cz), 1 - Math.exp(-dt * 4));
  camera.position.copy(camPos);
  camera.lookAt(state.x, state.y + 1.6, state.z);
  sun.position.set(state.x + 70, state.y + 130, state.z + 50);
  sun.target.position.set(state.x, state.y, state.z);
  if (frame++ % 10 === 0) {
    $('street').textContent = nearestStreet(state.x, state.z) ?? '';
    $('speed').textContent = Math.round(Math.abs(state.speed) * 3.6) + ' km/h';
  }
  if (mapOpen) drawBig(); else { if (frame % 2 === 0) drawMini(); psx.render(scene, camera); if (!shaderChecked && frame > 3) checkShaders(); }
  requestAnimationFrame(tick);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); psx.setSize(innerWidth, innerHeight); });

// ================= Go =================
$('ver').textContent = `v${VERSION} · ${BUILT}`;
try {
  setStatus('Loading map and hills…');
  const soft = p => p.catch(e => { console.warn(e); return null; });
  const [els, terr, , , lidarTrees] = await Promise.all([
    loadOSM(), loadTerrain().then(() => true, e => { console.warn(e); return false; }),
    soft(loadLidarGround()), soft(loadLidarBuildings()), soft(loadLidarTrees()), soft(loadModels()),
  ]);
  usePlayerModel(models.player);
  setStatus('Building Newtown…');
  await new Promise(r => setTimeout(r, 30));
  const ways = els.filter(e => e.type === 'way' && e.geometry && e.tags);
  const maxTex = Math.min(renderer.capabilities.maxTextureSize, isTouch ? 2048 : 4096);
  indexRoadAreas(ways.filter(w => w.tags.highway));
  groundMesh(IN, 4, 0, new THREE.MeshLambertMaterial({ map: groundTexture(ways, maxTex) }));
  terrainMesh(OUT, 20, -0.8, new THREE.MeshLambertMaterial({ color: 0x567a3e }));
  const roads = ways.filter(w => w.tags.highway);
  indexRoads(roads);
  buildRoadMeshes(roads);
  const recs = prepBuildings(ways.filter(w => w.tags.building));
  const pois = assignPOIs(recs, els);
  emitBuildings(recs);
  decorateShops(recs);
  decorateStreets(roads);
  fillCarparks(ways);
  makeTrees(els, lidarTrees);
  flushDetail();
  buildMap(ways, pois);
  if (spawn) Object.assign(state, spawn);
  state.y = heightAt(state.x, state.z);
  camPos.set(state.x + Math.sin(state.heading) * 11, state.y + 6, state.z + Math.cos(state.heading) * 11);
  if (!terr) $('credits').textContent += ' · (hills failed to load — flat mode)';
  if (psxPrefs.on) psxify(scene);
  $('status').remove();
  freeView = resolveView(recs);
  if (viewParams && !freeView) window.__ready = 'view-not-found';
  if (freeView) {
    document.body.classList.add('shot');
    if (freeView.fov) { camera.fov = freeView.fov; camera.updateProjectionMatrix(); }
    camera.far = 3000; camera.updateProjectionMatrix();
    tickFree();
  } else tick();
} catch (err) {
  setStatus('Couldn’t load Newtown: ' + err.message + '. Check your connection and refresh.');
}
