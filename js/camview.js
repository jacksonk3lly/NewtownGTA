import { toXZ } from './config.js';
import { frontEdge } from './landmarks.js';
import { heightAt } from './terrain.js';

// ================= Free-camera views (screenshot harness) =================
// Normal gameplay is untouched; these URL params park a free camera so a page can be screenshotted deterministically
// (see scripts/shot.mjs). window.__ready flips to true once the scene has been drawn from that pose.
//   ?cam=lat,lon,heading,pitch,height   heading = compass degrees (0 N, 90 E), pitch = degrees (+up), height = metres above ground
//   ?lm=<osm way id>&view=front|corner|side|aerial   [&dist=metres] [&h=eye height] [&fov=deg]   frames that building
//   &psx=0|1  forces the PSX look off/on for this load (default: your saved choice)
const q = new URLSearchParams(location.search);
export const viewParams = q.has('cam') || q.has('lm') ? q : null;
const num = (s, d) => { const v = parseFloat(s); return Number.isFinite(v) ? v : d; };

// Returns { x, y, z, yaw, pitch, fov, target:[x,z] } or null when the params don't resolve.
export function resolveView(recs) {
  if (!viewParams) return null;
  const fov = num(viewParams.get('fov'), 0);
  if (viewParams.has('cam')) {
    const [lat, lon, hd, pitch, h] = viewParams.get('cam').split(',').map(Number);
    const [x, z] = toXZ(lat, lon), hr = hd * Math.PI / 180;
    return { x, y: heightAt(x, z) + (Number.isFinite(h) ? h : 1.7), z, yaw: hr, pitch: (pitch || 0) * Math.PI / 180, fov, target: [x, z] };
  }
  const id = +viewParams.get('lm'), r = recs.find(b => b.id === id) || recs.find(b => b.lm && b.lm.anchorId === id);
  if (!r) { console.warn('view: building not found', id); return null; }
  const fe = frontEdge(r, r.lm?.street), view = viewParams.get('view') || 'front';
  // facade frame: n = outward normal of the street-facing edge, e = along the edge
  const n = fe ? [fe.nx, fe.nz] : [0, 1], e = fe ? [fe.dx, fe.dz] : [1, 0];
  const size = Math.sqrt(r.area || 100), dist = num(viewParams.get('dist'), Math.max(9, Math.min(20, size * 0.55)));
  const ang = { front: 0, corner: 40, side: 90, aerial: 25 }[view] ?? 0, a = ang * Math.PI / 180;
  const dir = [n[0] * Math.cos(a) + e[0] * Math.sin(a), n[1] * Math.cos(a) + e[1] * Math.sin(a)];   // camera sits this way from the building
  const cx = fe ? fe.mx : r.cx, cz = fe ? fe.mz : r.cz;   // aim at the middle of the street-facing edge
  const x = cx + dir[0] * dist, z = cz + dir[1] * dist, ground = heightAt(x, z);
  const eye = view === 'aerial' ? dist * 0.9 + 6 : num(viewParams.get('h'), 1.7);
  const ty = heightAt(cx, cz) + (r.top ? (r.top - r.gMin) * 0.4 : 3);
  const horiz = Math.hypot(cx - x, cz - z);
  return { x, y: ground + eye, z, yaw: Math.atan2(cx - x, -(cz - z)), pitch: Math.atan2(ty - (ground + eye), horiz), fov, target: [cx, cz] };
}
