import * as THREE from 'three';

// ================= PSX-style street cars =================
// Everyday Newtown traffic built in code: mid/low-poly lofted bodies (~600-800 triangles) with a
// grimy hand-painted canvas atlas per colour variant (windows, panel gaps, lights, plates, rust),
// in the spirit of late-90s console racers. No real badges or logos.
// Each car is ONE BufferGeometry with two material groups: 0 = body atlas, 1 = wheels/chassis.
// Base at y=0, centred on x/z, length along Z, front facing -Z (same as the player car).

// ---------- small helpers ----------
const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const css = (c, a = 1) => `rgba(${c.map(v => Math.max(0, Math.min(255, Math.round(v)))).join(',')},${a})`;
const mul = (c, f) => c.map(v => v * f);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lerp = (a, b, t) => a + (b - a) * t;
const AT = 512;                       // body atlas size (px)
const GT = 128;                       // shared wheel texture size (px)

// ---------- body types ----------
// keys: [d (m back from the nose), yb underside, yS shoulder/beltline, yTop top centre, wf width fraction, tf top-width fraction]
// marks: ws0 windscreen base, roofF/roofR roof ends, rwB rear-glass base (or tray start for the ute)
const SPECS = {
  sedan: {   // 90s Corolla-ish 4-door
    L: 4.30, HW: 0.84, R: 0.29, WW: 0.19, axles: [0.86, 3.31], ra: 0.40, rim: 'hub', rear: 'boot', front: 'car', strip: true,
    keys: [[0, .30, .70, .76, .90, .86], [.10, .26, .76, .84, .97, .88], [.40, .23, .80, .88, 1, .90], [1.30, .22, .84, .95, 1, .90],
      [2.02, .22, .87, 1.38, 1, .74], [2.92, .22, .88, 1.39, 1, .74], [3.58, .22, .89, 1.00, 1, .88], [4.18, .26, .89, .97, .99, .88], [4.30, .30, .82, .88, .93, .86]],
    ws0: 1.30, roofF: 2.02, roofR: 2.92, rwB: 3.58, glass: [1.42, 3.05], doors: [1.30, 2.30, 3.02], handles: [2.14, 2.86], pillars: [[2.30, .07]],
  },
  sunny: {   // boxier 90s Nissan-ish sedan
    L: 4.32, HW: 0.83, R: 0.29, WW: 0.18, axles: [0.88, 3.31], ra: 0.40, rim: 'hub', rear: 'boot', front: 'car', strip: true, boxy: true,
    keys: [[0, .30, .72, .78, .92, .88], [.08, .26, .77, .84, .98, .90], [.40, .23, .80, .87, 1, .91], [1.32, .22, .84, .93, 1, .91],
      [1.98, .22, .88, 1.37, 1, .77], [2.95, .22, .89, 1.38, 1, .77], [3.52, .22, .91, 1.02, 1, .90], [4.22, .27, .91, 1.00, 1, .90], [4.32, .31, .84, .90, .95, .88]],
    ws0: 1.32, roofF: 1.98, roofR: 2.95, rwB: 3.52, glass: [1.44, 3.08], doors: [1.32, 2.28, 3.04], handles: [2.12, 2.88], pillars: [[2.28, .08]],
  },
  hatch: {   // 5-door hatch
    L: 4.05, HW: 0.84, R: 0.29, WW: 0.19, axles: [0.84, 3.30], ra: 0.40, rim: 'hub', rear: 'hatch', front: 'car', strip: true,
    keys: [[0, .30, .70, .76, .90, .86], [.10, .26, .76, .84, .97, .88], [.38, .23, .80, .88, 1, .90], [1.18, .22, .84, .95, 1, .90],
      [1.92, .22, .87, 1.39, 1, .75], [3.30, .22, .89, 1.40, 1, .75], [3.86, .24, .90, 1.02, .99, .86], [4.05, .30, .84, .90, .95, .86]],
    ws0: 1.18, roofF: 1.92, roofR: 3.30, rwB: 3.86, glass: [1.30, 3.22], doors: [1.28, 2.25, 2.95], handles: [2.09, 2.79], pillars: [[2.25, .07], [2.97, .05]],
  },
  demio: {   // tall little 5-door (Demio-ish)
    L: 3.85, HW: 0.82, R: 0.28, WW: 0.18, axles: [0.78, 3.18], ra: 0.38, rim: 'hub', rear: 'hatch', front: 'car', strip: false,
    keys: [[0, .30, .72, .80, .90, .86], [.10, .27, .78, .88, .97, .88], [.36, .24, .82, .93, 1, .90], [.98, .23, .88, 1.00, 1, .90],
      [1.70, .23, .92, 1.50, 1, .78], [3.50, .23, .94, 1.50, 1, .78], [3.74, .25, .94, 1.10, .99, .86], [3.85, .30, .88, .95, .95, .86]],
    ws0: 0.98, roofF: 1.70, roofR: 3.50, rwB: 3.74, glass: [1.08, 3.46], doors: [1.20, 2.05, 2.78], handles: [1.89, 2.62], pillars: [[2.05, .07], [2.81, .06]],
  },
  wagon: {   // Legacy-ish estate
    L: 4.68, HW: 0.85, R: 0.30, WW: 0.20, axles: [0.92, 3.56], ra: 0.41, rim: 'hub', rear: 'hatch', front: 'car', strip: true, rails: true,
    keys: [[0, .30, .68, .74, .90, .86], [.10, .26, .74, .82, .97, .88], [.40, .23, .79, .87, 1, .90], [1.42, .22, .83, .93, 1, .90],
      [2.16, .22, .86, 1.37, 1, .76], [4.30, .22, .88, 1.35, 1, .76], [4.56, .24, .89, 1.02, .99, .86], [4.68, .30, .83, .90, .95, .86]],
    ws0: 1.42, roofF: 2.16, roofR: 4.30, rwB: 4.56, glass: [1.54, 4.28], doors: [1.37, 2.50, 3.22], handles: [2.34, 3.06], pillars: [[2.50, .07], [3.25, .06]],
  },
  ute: {     // Hilux-ish single cab with a tray
    L: 4.72, HW: 0.84, R: 0.35, WW: 0.22, axles: [0.98, 4.00], ra: 0.46, rim: 'steel', rear: 'tray', front: 'ute', strip: false,
    keys: [[0, .42, .88, .94, .90, .86], [.10, .38, .94, 1.02, .97, .88], [.42, .36, .98, 1.08, 1, .90], [1.28, .36, 1.02, 1.14, 1, .90],
      [1.86, .36, 1.05, 1.66, 1, .78], [2.50, .36, 1.06, 1.67, 1, .78], [2.56, .36, 1.06, 1.12, 1, .95], [4.64, .38, 1.06, 1.12, 1, .95], [4.72, .42, 1.02, 1.08, .98, .94]],
    ws0: 1.28, roofF: 1.86, roofR: 2.50, rwB: 2.56, glass: [1.38, 2.42], doors: [1.48, 2.45], handles: [2.29], pillars: [],
  },
  van: {     // Previa/Estima-ish egg van
    L: 4.75, HW: 0.90, R: 0.31, WW: 0.20, axles: [0.98, 3.86], ra: 0.42, rim: 'hub', rear: 'hatch', front: 'van', strip: true,
    keys: [[0, .30, .62, .70, .88, .84], [.12, .26, .70, .84, .96, .86], [.45, .24, .78, .98, 1, .88], [1.55, .24, .92, 1.76, 1, .80],
      [4.42, .24, .95, 1.75, 1, .80], [4.62, .26, .94, 1.20, .99, .84], [4.75, .30, .86, .94, .95, .84]],
    ws0: 0.45, roofF: 1.55, roofR: 4.42, rwB: 4.62, glass: [0.60, 4.38], doors: [1.44, 1.60, 2.86], handles: [1.46, 2.10], pillars: [[1.58, .07], [2.86, .07]], slide: true,
  },
  player: {  // lowered 90s 3-door hatch on alloys
    L: 4.02, HW: 0.86, R: 0.29, WW: 0.22, axles: [0.84, 3.28], ra: 0.40, rim: 'alloy', rear: 'hatch', front: 'car', strip: false, inset: 0.0, archLift: 0.04, spoiler: true,
    keys: [[0, .24, .64, .70, .90, .86], [.10, .20, .70, .78, .97, .88], [.38, .17, .75, .83, 1, .90], [1.25, .16, .80, .90, 1, .90],
      [2.00, .16, .83, 1.30, 1, .74], [3.25, .16, .85, 1.31, 1, .74], [3.88, .18, .87, .98, .99, .86], [4.02, .24, .82, .88, .95, .86]],
    ws0: 1.25, roofF: 2.00, roofR: 3.25, rwB: 3.88, glass: [1.36, 3.18], doors: [1.28, 2.50], handles: [2.33], pillars: [[2.52, .05]],
  },
};
export const PSX_SPECS = SPECS;

// ---------- shape: stations along the car ----------
function interpKeys(keys, d) {
  let i = 0; while (i < keys.length - 2 && keys[i + 1][0] < d) i++;
  const a = keys[i], b = keys[i + 1], t = Math.max(0, Math.min(1, (d - a[0]) / (b[0] - a[0])));
  return a.map((v, k) => lerp(v, b[k], t));
}
function stations(sp) {
  const want = sp.keys.map(k => ({ d: k[0], key: true }));
  for (const a of sp.axles) for (const o of [0, .6, 1, 1.07]) for (const s of o ? [-1, 1] : [1]) want.push({ d: a + s * o * sp.ra, key: false });
  want.sort((p, q) => p.d - q.d);
  const out = [];
  for (const w of want) {
    if (w.d < 0 || w.d > sp.L) continue;
    const last = out[out.length - 1];
    if (last && w.d - last.d < 0.02) { if (w.key && !last.key) out[out.length - 1] = w; continue; }
    out.push(w);
  }
  const top = sp.R * 2 + (sp.archLift ?? 0.07);
  let s = 0, prev = null;
  return out.map(({ d }) => {
    const [, yb0, yS, yTop, wf, tf] = interpKeys(sp.keys, d);
    let yb = yb0;
    for (const a of sp.axles) {
      const t = Math.abs(d - a) / sp.ra;
      if (t <= 1.0001) yb = Math.max(yb, t < .6 ? lerp(top, top - .06, t / .6) : lerp(top - .06, yb0 + .14, (t - .6) / .4));
    }
    const hw = sp.HW * wf, ch = Math.min(0.05, (yTop - yS) * 0.4), crown = 0.018;
    if (prev) s += Math.hypot(d - prev.d, (yTop + crown) - prev.yt);
    prev = { d, yt: yTop + crown };
    const r = [[0, yb], [hw - .09, yb], [hw, Math.min(yb + .09, yS - .02)], [hw, yS], [hw * tf, yTop - ch], [hw * tf - .10, yTop], [0, yTop + crown]];
    return { d, yb, yS, yTop, r4y: yTop - ch, hw, tf, s, ring: [...r, ...r.slice(1, 6).reverse().map(([x, y]) => [-x, y])] };
  });
}
const SEG = ['bot', 'side', 'side', 'side', 'top', 'top', 'top', 'top', 'side', 'side', 'side', 'bot'];

// Atlas regions (canvas px) — shared by the shape UVs and the painter
const RG = {
  side: (sp, d, y) => [4 + d / sp.L * 504, 196 - y * 96],
  top: (S, s, u) => [4 + s / S * 504, 202 + u * 124],
  front: (x, y) => [128 - x * 124, 452 - (y - 0.1) * 124],
  rear: (x, y) => [384 + x * 124, 452 - (y - 0.1) * 124],
  misc: { dark: [0, 458, 48, 510], paint: [48, 458, 96, 510], black: [96, 458, 144, 510], chrome: [144, 458, 192, 510], sign: [192, 458, 320, 510], bar: [320, 458, 448, 510] },
};
const GR = { hub: [32, 32], alloy: [96, 32], steel: [32, 96], tread: [64, 64, 128, 96], dark: [64, 96, 128, 128] };

// ---------- geometry building ----------
function mesh() { return { pos: [], nrm: [], uv: [] }; }
function tri(M, a, b, c, ua, ub, uc, size, na) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz); if (l < 1e-7) return;
  nx /= l; ny /= l; nz /= l;
  for (const [p, t, k] of [[a, ua, 0], [b, ub, 1], [c, uc, 2]]) {
    M.pos.push(p[0], p[1], p[2]);
    const n = na ? na[k] : [nx, ny, nz]; M.nrm.push(n[0], n[1], n[2]);
    M.uv.push(t[0] / size, 1 - t[1] / size);
  }
}
// Box with each side face mapped to a whole atlas rect, reading the right way round from outside
function box(M, cx, cy, cz, sx, sy, sz, rect, size, topRect = rect) {
  const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const n of F) {
    const up = n[1] ? [0, 0, -n[1]] : [0, 1, 0];
    const rt = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];   // up × n = viewer's right
    const h = [sx / 2, sy / 2, sz / 2], R = n[1] ? topRect : rect;
    const c = [cx + n[0] * h[0], cy + n[1] * h[1], cz + n[2] * h[2]];
    const ext = v => Math.abs(v[0]) * h[0] + Math.abs(v[1]) * h[1] + Math.abs(v[2]) * h[2];
    const er = ext(rt), eu = ext(up);
    const P = (a, b) => [c[0] + rt[0] * er * a + up[0] * eu * b, c[1] + rt[1] * er * a + up[1] * eu * b, c[2] + rt[2] * er * a + up[2] * eu * b];
    const T = (a, b) => [lerp(R[0] + .5, R[2] - .5, (a + 1) / 2), lerp(R[3] - .5, R[1] + .5, (b + 1) / 2)];
    tri(M, P(-1, -1), P(1, -1), P(1, 1), T(-1, -1), T(1, -1), T(1, 1), size);
    tri(M, P(-1, -1), P(1, 1), P(-1, 1), T(-1, -1), T(1, 1), T(-1, 1), size);
  }
}
function wheel(M, sp, side, zc) {
  const N = 10, R = sp.R, W = sp.WW, x1 = side * (sp.HW - (sp.inset ?? 0.03)), x0 = x1 - side * W;
  const [rcx, rcy] = GR[sp.rim], [tx0, ty0, tx1, ty1] = GR.tread;
  const ang = i => -Math.PI / 2 + i / N * Math.PI * 2;
  const pt = (x, i) => [x, R + Math.sin(ang(i)) * R, zc + Math.cos(ang(i)) * R];
  const nr = i => [0, Math.sin(ang(i)), Math.cos(ang(i))];
  for (let i = 0; i < N; i++) {           // tread, smooth normals
    const u0 = lerp(tx0, tx1, i / N), u1 = lerp(tx0, tx1, (i + 1) / N);
    const A = pt(x0, i), B = pt(x1, i), C = pt(x0, i + 1), D = pt(x1, i + 1);
    const [a, b, c, d] = side > 0 ? [A, B, C, D] : [B, A, D, C];
    const [ta, tb, tc, td] = [[u0, ty0], [u0, ty1], [u1, ty0], [u1, ty1]];
    // (b-a) runs along +X, (c-a) around the rim: (b-a)×(c-a) points out
    tri(M, a, b, c, ta, tb, tc, GT, [nr(i), nr(i), nr(i + 1)]);
    tri(M, b, d, c, tb, td, tc, GT, [nr(i), nr(i + 1), nr(i + 1)]);
  }
  const ctr = [x1, R, zc], RP = 31;       // outer face: tyre sidewall + rim, one fan
  for (let i = 0; i < N; i++) {
    const p = pt(x1, i), q = pt(x1, i + 1);
    const tp = [rcx - side * Math.cos(ang(i)) * RP, rcy - Math.sin(ang(i)) * RP], tq = [rcx - side * Math.cos(ang(i + 1)) * RP, rcy - Math.sin(ang(i + 1)) * RP];
    if (side > 0) tri(M, ctr, q, p, [rcx, rcy], tq, tp, GT); else tri(M, ctr, p, q, [rcx, rcy], tp, tq, GT);
  }
}

export function buildShape(type, extra = null) {
  const sp = SPECS[type], st = stations(sp), S = st[st.length - 1].s, L2 = sp.L / 2;
  const body = mesh(), gear = mesh(), n = st[0].ring.length;
  const uvOf = (cls, k, si) => {
    const s = st[si], [x, y] = s.ring[k];
    if (cls === 'side') return RG.side(sp, s.d, y);
    if (cls === 'top') return RG.top(S, s.s, Math.abs(x) / (s.hw * s.tf));
    return [24, 484];
  };
  for (let i = 0; i < st.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n, cls = SEG[k];
      const P = (kk, ii) => [st[ii].ring[kk][0], st[ii].ring[kk][1], st[ii].d - L2];
      const A = P(k, i), B = P(k2, i), C = P(k, i + 1), D = P(k2, i + 1);
      const uA = uvOf(cls, k, i), uB = uvOf(cls, k2, i), uC = uvOf(cls, k, i + 1), uD = uvOf(cls, k2, i + 1);
      tri(body, A, B, C, uA, uB, uC, AT);
      tri(body, B, D, C, uB, uD, uC, AT);
    }
  }
  for (const [si, dir, map] of [[0, -1, RG.front], [st.length - 1, 1, RG.rear]]) {    // nose + tail faces
    const s = st[si], z = s.d - L2;
    const cx = 0, cy = s.ring.reduce((a, p) => a + p[1], 0) / n, c = [cx, cy, z];
    for (let k = 0; k < n; k++) {
      const p = s.ring[k], q = s.ring[(k + 1) % n], P = [p[0], p[1], z], Q = [q[0], q[1], z];
      if (dir < 0) tri(body, c, Q, P, map(cx, cy), map(q[0], q[1]), map(p[0], p[1]), AT);
      else tri(body, c, P, Q, map(cx, cy), map(p[0], p[1]), map(q[0], q[1]), AT);
    }
  }
  const at = d => { let i = 0; while (i < st.length - 2 && st[i + 1].d < d) i++; const a = st[i], b = st[i + 1], t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d))); return { yS: lerp(a.yS, b.yS, t), yTop: lerp(a.yTop, b.yTop, t), hw: lerp(a.hw, b.hw, t), tf: lerp(a.tf, b.tf, t) }; };
  // mirrors
  const m = at(sp.ws0 + 0.16);
  for (const sd of [1, -1]) box(body, sd * (m.hw + 0.05), m.yS + 0.08, sp.ws0 + 0.16 - L2, 0.08, 0.10, 0.15, RG.misc.black, AT);
  const mid = (sp.roofF + sp.roofR) / 2, rf = at(mid);
  if (sp.rails) for (const sd of [1, -1]) box(body, sd * (rf.hw * rf.tf - 0.14), rf.yTop + 0.03, mid - L2, 0.045, 0.06, sp.roofR - sp.roofF - 0.25, RG.misc.black, AT);
  if (sp.spoiler) { const r = at(sp.roofR); box(body, 0, r.yTop + 0.01, sp.roofR + 0.10 - L2, r.hw * r.tf * 2 - 0.08, 0.035, 0.26, RG.misc.paint, AT); }
  if (extra === 'sign') box(body, 0, rf.yTop + 0.10, mid + 0.1 - L2, 0.56, 0.17, 0.26, RG.misc.sign, AT, RG.misc.paint);
  if (extra === 'bar') box(body, 0, rf.yTop + 0.065, mid - 0.15 - L2, 1.15, 0.10, 0.24, RG.misc.bar, AT, RG.misc.chrome);
  // running gear: wheels + a dark chassis tub so you can't see through the arches
  for (const a of sp.axles) for (const sd of [1, -1]) wheel(gear, sp, sd, a - L2);
  const zc0 = sp.axles[0] - sp.ra * 0.9, zc1 = sp.axles[1] + sp.ra * 0.9, yc0 = 0.12, yc1 = sp.R * 2;
  box(gear, 0, (yc0 + yc1) / 2, (zc0 + zc1) / 2 - L2, (sp.HW - sp.WW - 0.08) * 2, yc1 - yc0, zc1 - zc0, GR.dark, GT);
  return { sp, st, S, body, gear, at };
}

// ---------- painting ----------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function path(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); }
function grain(g, R, x0, y0, w, h, n, amt) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${amt * R()})` : `rgba(255,255,255,${amt * 0.7 * R()})`;
    g.fillRect(x0 + Math.floor(R() * w), y0 + Math.floor(R() * h), 1, 1);
  }
}
function glassFill(g, R, pts, x0, y0, x1, y1, tint, horiz, inner) {
  g.save(); path(g, pts); g.clip();
  const gr = horiz ? g.createLinearGradient(x0, 0, x1, 0) : g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, css(mix([132, 152, 166], [30, 34, 40], tint)));
  gr.addColorStop(0.5, css(mix([52, 64, 74], [16, 18, 21], tint)));
  gr.addColorStop(1, css(mix([30, 36, 42], [10, 11, 12], tint)));
  g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (inner) inner();
  g.fillStyle = `rgba(225,238,248,${0.20 - tint * 0.1})`;        // sky reflection streaks
  for (let k = 0; k < 2; k++) {
    const a = lerp(x0, x1, 0.15 + R() * 0.6), w = 3 + R() * 6, sk = (y1 - y0) * 0.6;
    path(g, [[a, y0], [a + w, y0], [a + w - sk, y1], [a - sk, y1]]); g.fill();
  }
  g.fillStyle = 'rgba(120,105,80,0.18)'; g.fillRect(x0, y1 - 3, x1 - x0, 3);    // grubby bottom edge
  g.restore();
  g.strokeStyle = '#0c0d0e'; g.lineWidth = 2; path(g, pts); g.stroke();
}
function plateText(R) {
  const A = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  return [0, 1, 2].map(() => A[Math.floor(R() * A.length)]).join('') + String(100 + Math.floor(R() * 900));
}
function plate(g, cx, cy, txt, dirt) {        // NZ-style: white plate, black characters
  const w = 46, h = 15, x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
  g.fillStyle = '#111'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = '#ecece4'; g.fillRect(x, y, w, h);
  g.fillStyle = '#151515'; g.fillRect(x + 1, y + 1, w - 2, 1); g.fillRect(x + 1, y + h - 2, w - 2, 1);
  g.font = 'bold 12px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(txt, x + w / 2, y + h / 2 + 1);
  g.fillStyle = `rgba(90,75,55,${0.15 + dirt * 0.25})`; g.fillRect(x, y + h - 4, w, 4);
}

function paintBody(shape, look) {
  const { sp, st, S, at } = shape, R = rng(look.seed), cv = canvas(AT, AT), g = cv.getContext('2d');
  const P = hx(look.paint), dirt = look.dirt ?? 0.3, rust = look.rust ?? 0, tint = look.tint ?? 0.25;
  const lower = look.lower ? hx(look.lower) : null;
  const SD = (d, y) => RG.side(sp, d, y), TP = (s, u) => RG.top(S, s, u);
  const sOf = d => { let i = 0; while (i < st.length - 2 && st[i + 1].d < d) i++; const a = st[i], b = st[i + 1]; return lerp(a.s, b.s, Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)))); };
  const ybAt = d => { let i = 0; while (i < st.length - 2 && st[i + 1].d < d) i++; const a = st[i], b = st[i + 1]; return lerp(a.yb, b.yb, Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)))); };
  const r4At = d => { let i = 0; while (i < st.length - 2 && st[i + 1].d < d) i++; const a = st[i], b = st[i + 1]; return lerp(a.r4y, b.r4y, Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)))); };
  const line = (x0, y0, x1, y1, c, w = 1) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const rect = (a, b, c) => { g.fillStyle = c; g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); };
  const dk = css(mul(P, 0.45)), gap = css(mul(P, 0.35)), hi = css(mix(P, [255, 255, 255], 0.35), 0.8);

  // ===== base paint everywhere =====
  g.fillStyle = css(P); g.fillRect(0, 0, AT, AT);

  // ===== SIDE VIEW =====
  { const gr = g.createLinearGradient(0, SD(0, 1.7)[1], 0, SD(0, 0.2)[1]);
    gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.03)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.28)');
    g.fillStyle = gr; g.fillRect(0, 0, AT, 200); }
  if (lower) { g.fillStyle = css(lower); g.fillRect(0, SD(0, 0.50)[1], AT, 200 - SD(0, 0.50)[1]); }
  grain(g, R, 0, 0, AT, 200, 4000, 0.10);
  rect(SD(0, 0), SD(sp.L, 0.31), css(mul(lower ?? P, 0.55)));                    // sills
  const shoulder = d => SD(d, at(d).yS);
  for (let d = 0; d < sp.L; d += 0.04) {                                          // shoulder crease
    const [x, y] = shoulder(d); g.fillStyle = hi; g.fillRect(x, y + 1, 5, 1); g.fillStyle = css(mul(P, 0.75)); g.fillRect(x, y + 5, 5, 1);
  }
  for (const [d0, d1] of [[0, 0.24], [sp.L - 0.24, sp.L]]) {                     // bumper corners
    rect(SD(d0, 0.18), SD(d1, 0.55), css(sp.front === 'ute' ? [150, 155, 158] : mul(P, 0.93)));
    line(...SD(d0, 0.555), ...SD(d1, 0.555), gap);
  }
  if (sp.strip) { rect(SD(0.05, 0.46), SD(sp.L - 0.05, 0.51), '#26282a'); line(...SD(0.05, 0.51), ...SD(sp.L - 0.05, 0.51), '#4a4d50'); }
  if (look.chequer) {                                                             // police / taxi side stripe (generic)
    const [ca, cb] = look.chequer, h = 0.13, y0 = 0.52;
    for (let d = 0.05, j = 0; d < sp.L - 0.05; d += 0.13, j++) for (let r = 0; r < 2; r++) rect(SD(d, y0 + r * h / 2), SD(Math.min(d + 0.13, sp.L - 0.05), y0 + (r + 1) * h / 2), (j + r) % 2 ? ca : cb);
  }
  if (look.police) {                                                              // NZ Police: blue POLICE on the front doors, above the Battenburg band
    const [ta, tb] = [SD(sp.doors[0] + 0.12, 0.70), SD(sp.doors[1] - 0.10, 0.70)];
    g.save(); g.fillStyle = '#16367f'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('POLICE', (ta[0] + tb[0]) / 2, ta[1]); g.restore();
  }
  // side windows
  const [gA, gC] = sp.glass, wp = [];
  for (let d = gA; d <= gC + 1e-6; d += 0.05) wp.push([d, Math.max(r4At(d) - 0.03, at(d).yS + 0.035)]);
  const winTop = wp.map(([d, y]) => SD(d, y)), winBot = wp.slice().reverse().map(([d]) => SD(d, at(d).yS + 0.03));
  const wpts = [...winTop, ...winBot];
  const wx0 = SD(gA, 0)[0], wx1 = SD(gC, 0)[0], wy0 = SD(0, 1.8)[1], wy1 = SD(0, 0.85)[1];
  glassFill(g, R, wpts, wx0, wy0, wx1, wy1, tint, false, () => {
    g.fillStyle = 'rgba(8,9,10,0.55)';                                          // seats/headrests
    for (const d of [sp.ws0 + 0.78, sp.ws0 + 1.55]) if (d < gC - 0.1) { const [x, y] = SD(d, at(d).yS + 0.30); g.fillRect(x - 6, y, 12, 14); g.fillRect(x - 10, y + 12, 22, 20); }
  });
  for (const [d, w] of sp.pillars) { const a = SD(d - w / 2, r4At(d) + 0.01), b = SD(d + w / 2, at(d).yS + 0.02); rect(a, b, '#141516'); }
  // door gaps + handles
  for (const d of sp.doors) {
    const y0 = at(d).yS - 0.005, y1 = ybAt(d) + 0.06;
    line(...SD(d, y0), ...SD(d, y1), gap); line(SD(d, 0)[0] + 1, SD(0, y0)[1], SD(d, 0)[0] + 1, SD(0, y1)[1], hi);
  }
  if (sp.slide) line(...SD(sp.doors[2] - 0.05, at(3).yS - 0.03), ...SD(sp.roofR - 0.15, at(3).yS - 0.03), '#1a1b1c', 2);
  for (const d of sp.handles) { const a = SD(d, at(d).yS - 0.06), b = SD(d + 0.12, at(d).yS - 0.095); rect(a, b, '#1c1d1e'); g.fillStyle = hi; g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), 1); }
  { const d = sp.axles[1] + 0.10, y = at(d).yS - 0.08; rect(SD(d, y), SD(d + 0.15, y - 0.11), css(mul(P, 0.85))); g.strokeStyle = gap; g.lineWidth = 1; const a = SD(d, y), b = SD(d + 0.15, y - 0.11); g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
  // lamp wraps + side repeater
  { const y = at(0.05).yS; rect(SD(0, y - 0.16), SD(0.07, y - 0.03), '#c7ccce'); rect(SD(0.07, y - 0.16), SD(0.10, y - 0.06), '#d07a1c');
    rect(SD(0.30, y - 0.07), SD(0.36, y - 0.10), '#cf7a20');
    const yr = at(sp.L - 0.05).yS; rect(SD(sp.L - 0.07, yr - 0.19), SD(sp.L, yr - 0.03), '#9c1517'); rect(SD(sp.L - 0.07, yr - 0.19), SD(sp.L, yr - 0.15), '#c0301f'); }
  // arch lips, rust, road grime
  for (const a of sp.axles) {
    const pts = []; for (let d = a - sp.ra - 0.01; d <= a + sp.ra + 0.01; d += 0.02) pts.push(SD(d, ybAt(d) + 0.012));
    g.strokeStyle = '#0e0f10'; g.lineWidth = 3; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
    if (rust > 0) for (let i = 0; i < 60 * rust; i++) {
      const d = a + (R() * 2 - 1) * sp.ra * 1.15, [x, y] = SD(d, ybAt(d) + 0.02 + R() * 0.07);
      g.fillStyle = R() < 0.5 ? 'rgba(110,55,25,0.85)' : 'rgba(150,80,35,0.7)'; g.fillRect(x, y - 2, 1 + R() * 3, 1 + R() * 2);
    }
    for (let i = 0; i < 90 * dirt; i++) {                                       // splash behind the wheel
      const d = a + sp.ra * (0.6 + R() * 1.1), [x, y] = SD(d, 0.2 + R() * 0.38 * R());
      g.fillStyle = `rgba(${70 + R() * 30},${58 + R() * 20},${40 + R() * 15},${0.3 + R() * 0.4})`; g.fillRect(x, y, 1 + R() * 2, 1);
    }
  }
  if (rust > 0) for (let i = 0; i < 120 * rust; i++) { const d = R() * sp.L, [x, y] = SD(d, ybAt(d) + R() * 0.1); g.fillStyle = 'rgba(115,58,26,0.8)'; g.fillRect(x, y, 1 + R() * 3, 1); }
  { const gr = g.createLinearGradient(0, SD(0, 0.62)[1], 0, SD(0, 0.18)[1]);
    gr.addColorStop(0, 'rgba(95,80,60,0)'); gr.addColorStop(1, `rgba(88,72,52,${0.25 + dirt * 0.55})`); g.fillStyle = gr; g.fillRect(0, 0, AT, 200); }

  // ===== TOP STRIP (bonnet → windscreen → roof → rear glass → boot/hatch/tray) =====
  { const gr = g.createLinearGradient(0, 202, 0, 326); gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0.02)'); g.fillStyle = gr; g.fillRect(0, 200, AT, 128); }
  grain(g, R, 0, 200, AT, 128, 2500, 0.10);
  const T = (d, u) => TP(sOf(d), u);
  line(...T(0.10, 0), ...T(0.10, 0.9), gap);                                    // bonnet front edge
  line(...T(0.10, 0.86), ...T(sp.ws0 - 0.08, 0.86), gap);                       // bonnet shut lines
  if (look.bonnetVents) for (const u of [0.25, 0.55]) rect(T(sp.ws0 - 0.45, u), T(sp.ws0 - 0.25, u + 0.12), '#141516');
  { const a = TP(sOf(sp.ws0) - 0.08, 0), b = TP(sOf(sp.ws0), 0.86); rect(a, b, '#1d1f21'); for (let x = a[0] + 1; x < b[0]; x += 2) line(x, a[1], x, b[1], '#2c2f31'); }
  const glassTop = (s0, s1, horizFlip) => {
    const a = TP(s0, 0), b = TP(s1, 0.80);
    glassFill(g, R, [[a[0], a[1] - 2], [b[0], a[1] - 2], [b[0], b[1]], [a[0], b[1]]], a[0], a[1], b[0], b[1], tint, true);
    return [a, b];
  };
  { const [a, b] = glassTop(sOf(sp.ws0) + 0.01, sOf(sp.roofF) - 0.03);         // windscreen + wipers + mirror
    line(a[0] + 2, lerp(a[1], b[1], 0.1), a[0] + 10, lerp(a[1], b[1], 0.55), '#0b0b0b', 2);
    line(a[0] + 2, lerp(a[1], b[1], 0.6), a[0] + 10, lerp(a[1], b[1], 0.98), '#0b0b0b', 2);
    rect([b[0] - 9, a[1]], [b[0] - 4, a[1] + 8], '#121314');
    g.fillStyle = `rgba(95,85,65,${0.15 + dirt * 0.2})`; g.fillRect(a[0], a[1], 4, b[1] - a[1]); }
  line(...TP(sOf(sp.roofF), 0.84), ...TP(sOf(sp.roofR), 0.84), gap);           // roof gutters
  if (sp.rear !== 'tray') {
    const [a, b] = glassTop(sOf(sp.roofR) + 0.04, sOf(sp.rwB) - 0.03);
    for (let y = a[1] + 3; y < b[1] - 2; y += 4) line(a[0] + 3, y, b[0] - 3, y, 'rgba(150,90,60,0.45)');   // demister lines
  } else {
    glassTop(sOf(sp.roofR) + 0.01, sOf(sp.rwB) - 0.01);
    const a = TP(sOf(sp.rwB) + 0.03, 0), b = TP(S - 0.05, 0.88);                  // tray floor
    rect(a, b, '#363735'); for (let y = a[1] + 4; y < b[1]; y += 6) line(a[0], y, b[0], y, '#4b4c49', 2);
    for (let i = 0; i < 200 * dirt; i++) { g.fillStyle = `rgba(90,72,50,${R() * 0.6})`; g.fillRect(lerp(a[0], b[0], R()), lerp(a[1], b[1], R()), 2, 1); }
    line(b[0], a[1], b[0], b[1], '#1b1c1d', 2);                                   // tailgate top
  }
  if (sp.rear === 'boot') { line(...TP(sOf(sp.rwB) + 0.04, 0), ...TP(sOf(sp.rwB) + 0.04, 0.86), gap); line(...TP(sOf(sp.rwB) + 0.04, 0.86), ...TP(S - 0.08, 0.86), gap); }
  if (sp.rear === 'hatch') { line(...TP(sOf(sp.roofR) + 0.01, 0), ...TP(sOf(sp.roofR) + 0.01, 0.86), gap); line(...TP(sOf(sp.roofR), 0.86), ...TP(S, 0.86), gap); }
  for (let i = 0; i < 160 * dirt; i++) { g.fillStyle = `rgba(${80 + R() * 40},${70 + R() * 30},${50 + R() * 20},${0.25 + R() * 0.4})`; g.fillRect(R() * AT, 202 + R() * 124, 1, 1); }

  // ===== FRONT FACE =====
  const f0 = st[0], fl = st[st.length - 1];
  const FR = RG.front, RR = RG.rear;
  { const gr = g.createLinearGradient(0, 328, 0, 456); gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.22)'); g.fillStyle = gr; g.fillRect(0, 328, AT, 128); }
  grain(g, R, 0, 328, AT, 128, 2500, 0.10);
  { const y = f0.yS, W = f0.hw, yb = f0.yb, ute = sp.front === 'ute', van = sp.front === 'van';
    if (ute) rect(FR(-W, yb), FR(W, yb + 0.2), '#a3a8ab');                      // chrome bumper
    else if (lower) rect(FR(-W, yb), FR(W, yb + 0.22), css(lower));
    line(...FR(-W, yb + 0.2), ...FR(W, yb + 0.2), gap);
    rect(FR(-0.42, yb + 0.03), FR(0.42, yb + 0.085), '#121314');                 // lower intake
    for (const sx of [-1, 1]) rect(FR(sx * 0.60, yb + 0.10), FR(sx * 0.70, yb + 0.14), '#c98a2a');
    const hy0 = van ? y - 0.13 : ute ? y - 0.21 : y - 0.165, hy1 = y - 0.035, gx = ute ? 0.46 : 0.40;
    for (const sx of [-1, 1]) {                                                 // headlights
      const xa = sx * (gx + 0.02), xb = sx * (W - 0.05);
      rect(FR(xa, hy0), FR(xb, hy1), '#26292c');
      rect(FR(xa + sx * 0.012, hy0 + 0.012), FR(xb - sx * 0.08, hy1 - 0.012), '#b9c2c6');
      rect(FR(xb - sx * 0.08, hy0 + 0.012), FR(xb - sx * 0.012, hy1 - 0.012), '#d4892a');
      for (const t of [0.25, 0.62]) { const [cx, cy] = FR(lerp(xa, xb - sx * 0.08, t), (hy0 + hy1) / 2); g.fillStyle = '#7f888c'; g.fillRect(cx - 4, cy - 4, 8, 8); g.fillStyle = '#f6f7ef'; g.fillRect(cx - 1, cy - 2, 2, 2); }
      g.fillStyle = `rgba(150,130,80,${0.1 + dirt * 0.25})`; const a = FR(xa, hy0), b = FR(xb, hy1); g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    }
    const ga = FR(-gx, ute ? y - 0.24 : van ? y - 0.10 : y - 0.15), gb = FR(gx, y - 0.045);           // grille
    rect(ga, gb, '#131517'); for (let yy = Math.min(ga[1], gb[1]) + 2; yy < Math.max(ga[1], gb[1]) - 1; yy += ute ? 5 : 3) line(Math.min(ga[0], gb[0]) + 1, yy, Math.max(ga[0], gb[0]) - 1, yy, ute ? '#8e9396' : '#3a3e42');
    if (ute) { const [cx, cy] = FR(0, (y - 0.24 + y - 0.045) / 2); g.fillStyle = '#9ca1a4'; g.fillRect(cx - 1, Math.min(ga[1], gb[1]), 2, Math.abs(gb[1] - ga[1])); }
    line(...FR(-W, y - 0.015), ...FR(W, y - 0.015), gap);                       // bonnet lip
    if (look.police) {                                                          // grille lights + Battenburg bumper strip
      for (const sx of [-1, 1]) rect(FR(sx * 0.14, y - 0.12), FR(sx * 0.26, y - 0.08), sx < 0 ? '#d02020' : '#2a56d8');
      for (let x = -W + 0.02, j = 0; x < W - 0.02; x += 0.10, j++) for (let r = 0; r < 2; r++) rect(FR(x, yb + 0.20 + r * 0.04), FR(Math.min(x + 0.10, W - 0.02), yb + 0.24 + r * 0.04), (j + r) % 2 ? look.chequer[0] : look.chequer[1]);
    }
    plate(g, ...FR(0, yb + 0.155), look.plate, dirt);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(40,35,25,${R() * 0.6})`; g.fillRect(FR(-W, 0)[0] + R() * W * 248, FR(0, yb + R() * (y - yb))[1], 1, 1); }   // bugs/grit
  }
  // ===== REAR FACE =====
  { const y = fl.yS, W = fl.hw, yb = fl.yb, ute = sp.rear === 'tray', van = sp.front === 'van';
    if (lower) rect(RR(-W, yb), RR(W, yb + 0.22), css(lower));
    if (ute) rect(RR(-W, yb), RR(W, yb + 0.16), '#a3a8ab');
    line(...RR(-W, yb + 0.2), ...RR(W, yb + 0.2), gap);
    for (const sx of [-1, 1]) rect(RR(sx * 0.58, yb + 0.09), RR(sx * 0.70, yb + 0.12), '#7a1012');   // reflectors
    { const [cx, cy] = RR(0.45, yb + 0.03); g.fillStyle = '#0d0d0d'; g.fillRect(cx - 4, cy - 3, 8, 6); }    // exhaust
    if (ute || van) {
      for (const sx of [-1, 1]) {
        const xa = sx * (W - 0.17), xb = sx * (W - 0.03), y0 = ute ? y - 0.42 : yb + 0.24, y1 = y - 0.04;
        rect(RR(xa, y0), RR(xb, y1), '#1e1012'); rect(RR(xa + sx * .01, y0 + .01), RR(xb - sx * .01, y1 - .01), '#a3171b');
        rect(RR(xa + sx * .01, lerp(y0, y1, .42)), RR(xb - sx * .01, lerp(y0, y1, .55)), '#d07a22');
        rect(RR(xa + sx * .01, lerp(y0, y1, .55)), RR(xb - sx * .01, lerp(y0, y1, .66)), '#d7dad3');
        for (let t = .1; t < .4; t += .1) line(...RR(xa, lerp(y0, y1, t)), ...RR(xb, lerp(y0, y1, t)), '#c8322a');
      }
      if (ute) line(...RR(-W + 0.18, y - 0.03), ...RR(W - 0.18, y - 0.03), '#1b1c1d', 2);
      plate(g, ...RR(0, ute ? yb + 0.30 : yb + 0.36), look.plate, dirt);
    } else {
      const y0 = y - 0.19, y1 = y - 0.03;
      for (const sx of [-1, 1]) {                                               // taillights
        const xa = sx * 0.36, xb = sx * (W - 0.04);
        rect(RR(xa, y0), RR(xb, y1), '#1c0e0f');
        rect(RR(xa + sx * .012, y0 + .012), RR(xb - sx * .012, y1 - .012), '#9f161a');
        rect(RR(xa + sx * .012, y0 + .012), RR(xa + sx * .07, y1 - .012), '#d27a22');
        rect(RR(xa + sx * .07, y0 + .012), RR(xa + sx * .12, y1 - .012), '#d9dcd5');
        for (let t = .3; t < 1; t += .3) line(...RR(xa + sx * .12, lerp(y0, y1, t)), ...RR(xb, lerp(y0, y1, t)), '#cf3a2e');
      }
      rect(RR(-0.34, y - 0.15), RR(0.34, y - 0.06), '#2b0d10');                   // garnish (no badge)
      if (look.police) {                                                        // rear: POLICE + Battenburg strip
        { const [cx, cy] = RR(0, y - 0.105); g.save(); g.fillStyle = '#ececea'; g.fillRect(cx - 40, cy - 9, 80, 18); g.fillStyle = '#16367f'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', cx, cy + 1); g.restore(); }
        for (let x = -W + 0.02, j = 0; x < W - 0.02; x += 0.10, j++) for (let r = 0; r < 2; r++) rect(RR(x, yb + 0.04 + r * 0.04), RR(Math.min(x + 0.10, W - 0.02), yb + 0.08 + r * 0.04), (j + r) % 2 ? look.chequer[0] : look.chequer[1]);
      }
      plate(g, ...RR(0, Math.max(yb + 0.16, y - 0.27)), look.plate, dirt);
    }
    line(...RR(-W + 0.05, y - 0.005), ...RR(W - 0.05, y - 0.005), gap);
    const gr = g.createLinearGradient(0, RR(0, y)[1], 0, RR(0, yb)[1]); gr.addColorStop(0, 'rgba(90,75,55,0)'); gr.addColorStop(1, `rgba(85,70,50,${0.25 + dirt * 0.5})`);
    g.fillStyle = gr; g.fillRect(256, 328, 256, 128);
  }
  // front-face road grime
  { const gr = g.createLinearGradient(0, FR(0, f0.yS)[1], 0, FR(0, f0.yb)[1]); gr.addColorStop(0, 'rgba(90,75,55,0)'); gr.addColorStop(1, `rgba(85,70,50,${0.2 + dirt * 0.4})`); g.fillStyle = gr; g.fillRect(0, 328, 256, 128); }

  // ===== MISC swatches =====
  const M = RG.misc, mr = (r, c) => { g.fillStyle = c; g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); };
  mr([0, 456, AT, AT], '#121314'); mr(M.paint, css(P)); mr(M.black, '#1d1e20'); mr(M.dark, '#111213');
  { const gr = g.createLinearGradient(0, M.chrome[1], 0, M.chrome[3]); gr.addColorStop(0, '#d8dcde'); gr.addColorStop(0.5, '#7d8387'); gr.addColorStop(1, '#b0b5b8'); g.fillStyle = gr; g.fillRect(M.chrome[0], M.chrome[1], 48, 52); }
  { const [x0, y0, x1, y1] = M.sign; mr(M.sign, '#111'); mr([x0 + 2, y0 + 2, x1 - 2, y1 - 2], '#f0c22e');
    g.fillStyle = '#121212'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TAXI', (x0 + x1) / 2, (y0 + y1) / 2 + 2); }
  { const [x0, y0, x1, y1] = M.bar, xm = (x0 + x1) / 2; mr(M.bar, '#9aa0a4'); mr([x0 + 2, y0 + 4, xm - 1, y1 - 8], '#c81e1e'); mr([xm + 1, y0 + 4, x1 - 2, y1 - 8], '#2050d6');
    for (let x = x0 + 8; x < x1 - 4; x += 10) mr([x, y0 + 8, x + 4, y1 - 14], 'rgba(255,255,255,0.35)'); }
  return cv;
}

function paintGear() {
  const cv = canvas(GT, GT), g = cv.getContext('2d'), R = rng(99);
  g.fillStyle = '#161616'; g.fillRect(0, 0, GT, GT);
  const disc = (cx, cy, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); };
  const tyre = (cx, cy) => { disc(cx, cy, 32, '#141414'); disc(cx, cy, 30, '#232323'); disc(cx, cy, 24, '#1a1a1a');
    g.fillStyle = '#2f2f2f'; for (let a = 0; a < 6.28; a += 0.5) g.fillRect(cx + Math.cos(a) * 27 - 1, cy + Math.sin(a) * 27, 3, 1); };
  { const [cx, cy] = GR.hub; tyre(cx, cy); disc(cx, cy, 21, '#8f9497'); disc(cx, cy, 19, '#b8bcbe');           // steel + plastic hubcap
    g.fillStyle = '#3a3d40'; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.fillRect(cx + Math.cos(a) * 14 - 2, cy + Math.sin(a) * 14 - 2, 4, 4); }
    disc(cx, cy, 6, '#9da1a3'); disc(cx, cy, 2, '#5d6164');
    g.strokeStyle = 'rgba(110,85,55,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 18, 0, 6.29); g.stroke(); }
  { const [cx, cy] = GR.alloy; tyre(cx, cy); disc(cx, cy, 23, '#c9a75c'); disc(cx, cy, 20, '#1d1d1d');           // bronze 5-spoke
    g.strokeStyle = '#a8853e'; g.lineWidth = 6; for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 - Math.PI / 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20); g.stroke(); }
    disc(cx, cy, 6, '#b8954c'); disc(cx, cy, 2, '#2a2a2a'); disc(cx - 6, cy - 6, 1.5, '#efe2b5'); }
  { const [cx, cy] = GR.steel; tyre(cx, cy); disc(cx, cy, 22, '#2b2c2d'); disc(cx, cy, 17, '#3a3b3c');               // black steelie
    g.fillStyle = '#101010'; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.fillRect(cx + Math.cos(a) * 12 - 2, cy + Math.sin(a) * 12 - 2, 4, 4); }
    disc(cx, cy, 5, '#9a9fa2'); }
  { const [x0, y0, x1, y1] = GR.tread; g.fillStyle = '#1e1e1e'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = '#0f0f0f'; for (let x = x0; x < x1; x += 4) { g.fillRect(x, y0 + 4, 2, 10); g.fillRect(x + 2, y0 + 18, 2, 10); }
    g.fillStyle = '#292929'; g.fillRect(x0, y0, x1 - x0, 2); g.fillRect(x0, y1 - 2, x1 - x0, 2); }
  { const [x0, y0, x1, y1] = GR.dark; g.fillStyle = '#121212'; g.fillRect(x0, y0, x1 - x0, y1 - y0); for (let i = 0; i < 80; i++) { g.fillStyle = 'rgba(70,58,40,0.5)'; g.fillRect(x0 + R() * 64, y0 + R() * 32, 2, 1); } }
  return cv;
}

// ---------- three.js wrapping ----------
function texture(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; t.anisotropy = 4;
  return t;
}
function toGeometry(shape) {
  const g = new THREE.BufferGeometry(), parts = [shape.body, shape.gear];
  const P = [], N = [], U = []; let start = 0;
  parts.forEach((M, i) => {
    for (const v of M.pos) P.push(v); for (const v of M.nrm) N.push(v); for (const v of M.uv) U.push(v);
    const cnt = M.pos.length / 3; g.addGroup(start, cnt, i); start += cnt;
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// Parked/traffic mix: [type, extra, look]. Colours: white, silver, black, dark blue, maroon, champagne, green, gunmetal.
const C = { white: '#e6e6e0', silver: '#a7abaf', black: '#17181a', blue: '#1f2c48', maroon: '#5a1a22', champ: '#bcab8a', green: '#23412e', gun: '#4a4e52', teal: '#2f6d6a' };
const MIX = [
  ['sedan', null, { paint: C.white, dirt: 0.30 }],
  ['sedan', null, { paint: C.silver, dirt: 0.20 }],
  ['sedan', null, { paint: C.gun, dirt: 0.35 }],
  ['sunny', null, { paint: C.champ, dirt: 0.45, rust: 0.6 }],
  ['sunny', null, { paint: C.white, dirt: 0.55, rust: 0.3 }],
  ['hatch', null, { paint: C.maroon, dirt: 0.45, rust: 0.5 }],
  ['hatch', null, { paint: C.black, dirt: 0.25 }],
  ['hatch', null, { paint: C.silver, dirt: 0.35 }],
  ['demio', null, { paint: C.teal, dirt: 0.30 }],
  ['demio', null, { paint: C.blue, dirt: 0.25 }],
  ['wagon', null, { paint: C.green, dirt: 0.40, rust: 0.25 }],
  ['wagon', null, { paint: C.champ, dirt: 0.30 }],
  ['ute', null, { paint: C.white, dirt: 0.90, rust: 0.2 }],
  ['van', null, { paint: C.silver, lower: '#55595d', dirt: 0.30 }],
  ['sedan', 'sign', { paint: C.white, dirt: 0.20, chequer: ['#151515', '#e9c22c'] }],                       // taxi
  ['sedan', 'bar', { paint: '#ececea', dirt: 0.15, chequer: ['#1d3f8f', '#e5c21c'], police: true, tint: 0.5 }], // police
];
const PLAYER = ['player', null, { paint: '#e8b11b', dirt: 0.12, tint: 0.85, bonnetVents: true }];

let cache = null;
export function buildPsxCars() {
  if (cache) return cache;
  const geos = {}, R = rng(20261129);
  const gearMat = new THREE.MeshLambertMaterial({ map: texture(paintGear()) });
  const make = ([type, extra, look], i) => {
    const k = type + '|' + extra;
    if (!geos[k]) { const sh = buildShape(type, extra); geos[k] = { sh, geometry: toGeometry(sh) }; }
    const L = { seed: 1000 + i * 77, plate: plateText(R), ...look };
    const mat = new THREE.MeshLambertMaterial({ map: texture(paintBody(geos[k].sh, L)) });
    return { geometry: geos[k].geometry, materials: [mat, gearMat], type, extra, weight: extra ? 0.3 : 1 };   // weight: optional hint for placers (taxi/police rarer)
  };
  const cars = MIX.map(make);
  cache = { cars, player: make(PLAYER, 99) };
  return cache;
}
