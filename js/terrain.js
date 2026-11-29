import { D2R, ORIGIN, OUT, toLatLon } from './config.js';

export let heightAt = () => 0;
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
  heightAt = (x, z) => {
    const fx = Math.max(0, Math.min(gw - 1.001, (x - OUT.minX) / GS)), fz = Math.max(0, Math.min(gd - 1.001, (z - OUT.minZ) / GS));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * gw + i;
    return (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + gw] * (1 - u) + grid[k + gw + 1] * u) * v;
  };
}
