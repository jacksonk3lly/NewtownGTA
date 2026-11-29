import * as THREE from 'three';

// ================= PSX look =================
// Low-res render target -> nearest upscale + 4x4 Bayer dither + 5-bit colour,
// vertex snapping (jitter) and optional affine texture wobble on every material,
// nearest texture filtering. Choice is remembered in localStorage ('psx', 'psxLevel').

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode etc. */ } },
};
const touch = (() => { try { return matchMedia('(pointer:coarse)').matches; } catch { return false; } })();

// Preset levels, named by the height of an equivalent 16:9 screen. The long side of the
// render target is level * 16/9 (so 360 -> 640 px across), in either orientation.
export const LEVELS = [240, 320, 360, 480];
const savedLevel = +store.get('psxLevel');
export const psxPrefs = {
  on: (new URLSearchParams(location.search).get('psx') ?? store.get('psx2')) !== '0',   // ?psx=0|1 overrides the saved choice (screenshots)                                   // default ON
  level: LEVELS.includes(savedLevel) ? LEVELS.indexOf(savedLevel) : (touch ? 1 : 2),
};

// Shared uniforms: every patched material points at these same objects, so toggling
// or resizing never recompiles anything.
const U = {
  psxSnap: { value: new THREE.Vector2(0, 0) },   // snap grid in clip-space "pixels"; 0 = off
  psxAffine: { value: 0 },                       // 0 = perspective-correct, 1 = full PS1 affine
};
const opts = { snap: 1.0, affine: 0 };   // affine wobble off: 'noperspective' isn't allowed in WebGL's GLSL ES 3.00          // snap: grid = render target px / snap; >1 = coarser
let affineOK = true;                              // noperspective needs GLSL ES 3.00 (WebGL2)

// ---------- textures ----------
const textures = new Set();
let maxAniso = 1;
function applyTex(t) {
  if (psxPrefs.on) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestMipmapLinearFilter;   // crunchy texels, no hard mip bands
    t.anisotropy = 1;
  } else {
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = maxAniso;
  }
}
/** Register a texture so it follows the PSX filtering mode (canvasTex calls this). */
export function psxTexture(t, aniso) {
  if (!t || textures.has(t)) return t;
  if (aniso) maxAniso = Math.max(maxAniso, aniso);
  textures.add(t); applyTex(t);
  return t;
}
function refreshTextures() { for (const t of textures) { applyTex(t); if (t.image) t.needsUpdate = true; } }

// ---------- materials ----------
const VERT_DECL = /* glsl */`uniform vec2 psxSnap;
#ifdef USE_MAP
#ifdef PSX_AFFINE
noperspective varying vec2 vPsxAffUv;
#endif
#endif
`;
const VERT_SNAP = /* glsl */`#include <project_vertex>
if ( psxSnap.x > 0.0 && gl_Position.w > 0.0 ) {
	vec2 psxG = psxSnap * 0.5;
	gl_Position.xy = floor( gl_Position.xy / gl_Position.w * psxG + 0.5 ) / psxG * gl_Position.w;
}
`;
const VERT_UV = /* glsl */`#include <uv_vertex>
#ifdef USE_MAP
#ifdef PSX_AFFINE
vPsxAffUv = vMapUv;
#endif
#endif
`;
const FRAG_DECL = /* glsl */`#ifdef USE_MAP
#ifdef PSX_AFFINE
uniform float psxAffine;
noperspective varying vec2 vPsxAffUv;
#endif
#endif
`;
let FRAG_MAP = null;      // built lazily from three's own map_fragment chunk
const fragMap = () => FRAG_MAP ??= /* glsl */`#ifdef USE_MAP
#ifdef PSX_AFFINE
vec2 psxMapUv = mix( vMapUv, vPsxAffUv, psxAffine );
#else
vec2 psxMapUv = vMapUv;
#endif
#endif
` + THREE.ShaderChunk.map_fragment.replace(/vMapUv/g, 'psxMapUv');

function patchShader(shader) {
  if (!shader.vertexShader.includes('#include <project_vertex>')) return;
  shader.uniforms.psxSnap = U.psxSnap;
  shader.uniforms.psxAffine = U.psxAffine;
  let vs = VERT_DECL + shader.vertexShader.replace('#include <project_vertex>', VERT_SNAP);
  let fs = shader.fragmentShader;
  if (affineOK && opts.affine > 0 && vs.includes('#include <uv_vertex>') && fs.includes('#include <map_fragment>')) {
    vs = '#define PSX_AFFINE\n' + vs.replace('#include <uv_vertex>', VERT_UV);
    fs = '#define PSX_AFFINE\n' + FRAG_DECL + fs.replace('#include <map_fragment>', fragMap());
  }
  shader.vertexShader = vs; shader.fragmentShader = fs;
}

const patched = new WeakSet();
/** Patch one material (or an array of them) for vertex snapping / affine UVs. Safe to call repeatedly. */
export function psxMaterial(m) {
  if (Array.isArray(m)) { m.forEach(psxMaterial); return m; }
  if (!m || patched.has(m) || m.isShaderMaterial || m.isRawShaderMaterial || m.isSpriteMaterial || m.isPointsMaterial) return m;
  patched.add(m);
  const prev = m.onBeforeCompile;
  const ownKey = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey : null;
  const prevSrc = typeof prev === 'function' ? prev.toString() : '';
  m.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    patchShader(shader);
  };
  // Keep chained onBeforeCompile functions apart in the program cache.
  m.customProgramCacheKey = function () { return 'psx' + (affineOK && opts.affine > 0 ? 'a' : '') + '|' + (ownKey ? ownKey.call(this) : prevSrc); };
  for (const k of ['map', 'emissiveMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap']) if (m[k]?.isTexture) psxTexture(m[k]);
  m.needsUpdate = true;
  return m;
}
/** Patch every mesh material under root (call after the scene is built, and on anything added later). */
export function psxify(root) {
  root.traverse(o => { if (o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) psxMaterial(o.material); });
  return root;
}

// ---------- post pass ----------
const BLIT_VS = /* glsl */`varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const BLIT_FS = /* glsl */`uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uLevels, uDither, uScan, uVig, uContrast, uSat, uExposure;
varying vec2 vUv;
float bayer2( vec2 a ) { a = floor( a ); return fract( a.x / 2.0 + a.y * a.y * 0.75 ); }
float bayer4( vec2 a ) { return bayer2( 0.5 * a ) * 0.25 + bayer2( a ); }
vec3 toSRGB( vec3 c ) {
	c = clamp( c, 0.0, 1.0 );
	return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) );
}
void main() {
	vec2 px = floor( vUv * uRes );
	vec3 c = texture2D( tDiffuse, ( px + 0.5 ) / uRes ).rgb * uExposure;   // linear (sRGB RT decoded by GPU)
	c = toSRGB( c );
	float l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
	c = mix( vec3( l ), c, uSat );
	c = clamp( ( c - 0.5 ) * uContrast + 0.5, 0.0, 1.0 );
	vec2 q = vUv - 0.5;
	c *= 1.0 - uVig * dot( q, q ) * 2.0;
	c *= 1.0 - uScan * step( 0.5, fract( vUv.y * uRes.y ) );
	float d = 0.5 + ( bayer4( px ) + 0.5 / 16.0 - 0.5 ) * uDither;
	c = floor( c * uLevels + d ) / uLevels;
	gl_FragColor = vec4( c, 1.0 );
}`;

/**
 * createPSX(renderer, { scene, camera, bindKeys }) -> pipeline.
 * pipeline.render(scene, camera) replaces renderer.render(scene, camera).
 */
export function createPSX(renderer, { scene = null, bindKeys = true } = {}) {
  affineOK = false;   // see opts.affine
  maxAniso = Math.max(maxAniso, renderer.capabilities?.getMaxAnisotropy?.() ?? 1);
  const rt = new THREE.WebGLRenderTarget(4, 4, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true,
  });
  // 8-bit sRGB storage: shaders write linear, GPU encodes on write and decodes on read,
  // so darks keep their precision. (WebGL1 has no sRGB render targets: stay linear.)
  rt.texture.colorSpace = renderer.capabilities?.isWebGL2 !== false ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;

  const mat = new THREE.ShaderMaterial({
    vertexShader: BLIT_VS, fragmentShader: BLIT_FS, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: {
      tDiffuse: { value: rt.texture }, uRes: { value: new THREE.Vector2(4, 4) },
      uLevels: { value: 31 },      // 5 bits per channel
      uDither: { value: 1.0 },     // 0 = plain banding, 1 = full ordered dither
      uScan: { value: 0.05 },      // darkening of every other low-res row half
      uVig: { value: 0.35 },
      uContrast: { value: 1.12 },
      uSat: { value: 0.9 },        // slightly desaturated = grittier
      uExposure: { value: 1.0 },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quadScene.add(quad);

  const fog = scene?.fog ? { near: scene.fog.near, far: scene.fog.far } : null;
  let w = innerWidth, h = innerHeight;
  const listeners = [];

  function layout() {
    const long = Math.round(LEVELS[psxPrefs.level] * 16 / 9);
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    const s = Math.min(1, long / Math.max(w, h, 1));
    const rw = Math.max(16, Math.min(buf.x || w, Math.round(w * s))), rh = Math.max(16, Math.min(buf.y || h, Math.round(h * s)));
    rt.setSize(rw, rh);
    mat.uniforms.uRes.value.set(rw, rh);
    if (psxPrefs.on && opts.snap > 0) U.psxSnap.value.set(rw / opts.snap, rh / opts.snap); else U.psxSnap.value.set(0, 0);
    U.psxAffine.value = psxPrefs.on ? opts.affine : 0;
  }
  function applyFog() {
    if (!fog || !scene?.fog) return;
    scene.fog.near = psxPrefs.on ? Math.min(fog.near, 90) : fog.near;
    scene.fog.far = psxPrefs.on ? Math.min(fog.far, 650) : fog.far;
  }
  const changed = () => { store.set('psx2', psxPrefs.on ? '1' : '0'); store.set('psxLevel', String(LEVELS[psxPrefs.level])); listeners.forEach(f => f(api)); };

  const api = {
    get enabled() { return psxPrefs.on; },
    get level() { return LEVELS[psxPrefs.level]; },
    uniforms: mat.uniforms,     // tweak look live: psx.uniforms.uLevels.value = 15 etc.
    target: rt,
    render(scn, cam) {
      if (!psxPrefs.on) { renderer.render(scn, cam); return; }
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      renderer.render(scn, cam);
      renderer.setRenderTarget(prev);
      renderer.render(quadScene, quadCam);
    },
    setSize(nw, nh) { w = nw; h = nh; layout(); },
    setLevel(n) { psxPrefs.level = Math.max(0, Math.min(LEVELS.length - 1, n | 0)); layout(); changed(); },
    cycleLevel() { api.setLevel((psxPrefs.level + 1) % LEVELS.length); },
    setEnabled(on) { psxPrefs.on = !!on; layout(); applyFog(); refreshTextures(); changed(); },
    toggle() { api.setEnabled(!psxPrefs.on); return psxPrefs.on; },
    /** jitter: 1 = snap to render-target pixels (PS1-accurate), 2 = twice as coarse, 0 = off. affine: 0..1. */
    setOptions({ snap, affine } = {}) {
      if (snap !== undefined) opts.snap = Math.max(0, snap);
      if (affine !== undefined) U.psxAffine.value = psxPrefs.on ? (opts.affine = Math.max(0, Math.min(1, affine))) : 0;
      layout();
    },
    onChange(f) { listeners.push(f); f(api); },
    dispose() { rt.dispose(); mat.dispose(); quad.geometry.dispose(); },
  };
  layout(); applyFog(); refreshTextures();
  if (bindKeys) addEventListener('keydown', e => {
    if (e.repeat || e.target?.tagName === 'INPUT') return;
    if (e.code === 'KeyP') api.toggle();
    else if (e.code === 'KeyO' && psxPrefs.on) api.cycleLevel();
  });
  return api;
}
