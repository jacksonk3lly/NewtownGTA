import * as THREE from 'three';
import { isTouch } from './config.js';
import { psxPrefs, psxTexture } from './psx.js';

// ================= Renderer / scene =================
// With the PSX look on (saved choice, default on) the scene is drawn into a low-res target,
// so MSAA on the canvas is wasted and soft shadows are pointless: decided once at startup.
// No tone mapping: three r160 skips tone mapping when rendering into a render target, so ACES
// would only apply with PSX off. Plain clamped lighting is also more PS1 and more contrasty;
// light intensities below are lowered to suit.
export const renderer = new THREE.WebGLRenderer({ antialias: !psxPrefs.on });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = psxPrefs.on ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
export const maxAniso = renderer.capabilities.getMaxAnisotropy();

export const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc3ced3, 250, 1400);   // psx.js pulls this in to 90..650 while PSX is on
export const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 3000);

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  return psxTexture(t, maxAniso);   // nearest filtering + anisotropy 1 while PSX is on
}
scene.background = canvasTex(2, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#4f82b4'); gr.addColorStop(0.6, '#98b6cc'); gr.addColorStop(1, '#c3ced3');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

// Lower fill + strong warm sun = deeper, cooler shadows and harder contrast (no ACES to compress it).
scene.add(new THREE.HemisphereLight(0xc9dcf0, 0x4a4436, 1.35));
export const sun = new THREE.DirectionalLight(0xffe6c4, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 500 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
