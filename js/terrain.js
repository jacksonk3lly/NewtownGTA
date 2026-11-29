import { D2R, ORIGIN, OUT, toLatLon } from './config.js';

// heightAt(x, z): LiDAR ground (1 m survey, baked to a 2 m grid) inside the map area, blended into the
// coarser AWS terrain tiles towards the edges and beyond.
let aws = () => 0, lidar = null;
export let heightAt = () => 0;
function rebuild() {
  if (!lidar) { heightAt = aws; return; }
  const { nx, nz, x0, z0, cell, scale, q } = lidar, x1 = x0 + (nx - 1) * cell, z1 = z0 + (nz - 1) * cell;
  heightAt = (x, z) => {
    const edge = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    if (edge <= 0) return aws(x, z);
    const fx = (x - x0) / cell, fz = (z - z0) / cell, i = Math.min(nx - 2, fx | 0), j = Math.min(nz - 2, fz | 0), u = fx - i, v = fz - j, k = j * nx + i;
    const l = ((q[k] * (1 - u) + q[k + 1] * u) * (1 - v) + (q[k + nx] * (1 - u) + q[k + nx + 1] * u) * v) * scale;
    const w = Math.min(1, edge / 80);
    return w === 1 ? l : l * w + aws(x, z) * (1 - w);
  };
}
export async function loadLidarGround() {
  try {
    const [h, b] = await Promise.all([fetch('data/lidar-ground.json'), fetch('data/lidar-ground.bin')]);
    if (!h.ok || !b.ok) return false;
    lidar = { ...(await h.json()), q: new Int16Array(await b.arrayBuffer()) };
    if (lidar.q.length !== lidar.nx * lidar.nz) { lidar = null; return false; }
    rebuild(); return true;
  } catch (e) { console.warn('no LiDAR ground', e); return false; }
}
export async function loadTerrain() {
  const Z = 15, n = 2 ** Z;
  const tx = lon => (lon + 180) / 360 * n;
  const ty = lat => { const r = lat * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
  const [latN, lonW] = toLatLon(OUT.minX, OUT.minZ), [latS, lonE] = toLatLon(OUT.maxX, OUT.maxZ);
  const x0 = Math.floor(tx(lonW)), x1 = Math.floor(tx(lonE)), y0 = Math.floor(ty(latN)), y1 = Math.floor(ty(latS));
  const cw = (x1 - x0 + 1) * 256, ch = (y1 - y0 + 1) * 256;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(new Promise((res, rej) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { ctx.drawImage(img, (x - x0) * 256, (y - y0) * 256); res(); };
    img.onerror = () => rej(new Error('terrain tile failed'));
    img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
  }));
  await Promise.all(jobs);
  const px = ctx.getImageData(0, 0, cw, ch).data;
  const ePx = (i, j) => {
    i = Math.max(0, Math.min(cw - 1, i)); j = Math.max(0, Math.min(ch - 1, j));
    const k = (j * cw + i) * 4; return px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
  };
  const elev = (lat, lon) => {
    const fx = (tx(lon) - x0) * 256 - 0.5, fy = (ty(lat) - y0) * 256 - 0.5;
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    return (ePx(i, j) * (1 - u) + ePx(i + 1, j) * u) * (1 - v) + (ePx(i, j + 1) * (1 - u) + ePx(i + 1, j + 1) * u) * v;
  };
  const h0 = elev(ORIGIN.lat, ORIGIN.lon), GS = 4;
  const gw = Math.ceil((OUT.maxX - OUT.minX) / GS) + 1, gd = Math.ceil((OUT.maxZ - OUT.minZ) / GS) + 1;
  const grid = new Float32Array(gw * gd);
  for (let j = 0; j < gd; j++) for (let i = 0; i < gw; i++) {
    const [lat, lon] = toLatLon(OUT.minX + i * GS, OUT.minZ + j * GS);
    grid[j * gw + i] = elev(lat, lon) - h0;
  }
  aws = (x, z) => {
    const fx = Math.max(0, Math.min(gw - 1.001, (x - OUT.minX) / GS)), fz = Math.max(0, Math.min(gd - 1.001, (z - OUT.minZ) / GS));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * gw + i;
    return (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + gw] * (1 - u) + grid[k + gw + 1] * u) * v;
  };
  rebuild();
}
