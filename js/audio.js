// Procedural WebAudio ambience: Wellington wind, gulls, tui, distant traffic, engine hum. N = mute.
// Nothing is created until the first user gesture. updateAudio() is cheap: a few param sets/frame, road lookup 4x/s.
import { heightAt } from './terrain.js';
import { roadInfo } from './roads.js';

let ctx = null, master = null, wind, windF, traffic, trafficF, engA, engB, engF, engG;
let muted = false, t = 0, birdIn = 6, roadT = 0, roadW = 0, hill = 0, nodes = 0;
try { muted = localStorage.getItem('muted') === '1'; } catch {}

function noiseSource(c, brown) {
  const n = c.sampleRate * 3, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let l = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = (l + 0.02 * w) / 1.02; d[i] = brown ? l * 3.5 : w; }
  const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(); nodes++; return s;
}
function chain(src, type, freq, q, gain) {
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = gain; src.connect(f); f.connect(g); g.connect(master);
  nodes += 2; return [f, g];
}
function init() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(ctx.destination); nodes++;
  [windF, wind] = chain(noiseSource(ctx, false), 'bandpass', 500, 0.6, 0.1);
  [trafficF, traffic] = chain(noiseSource(ctx, true), 'lowpass', 220, 0.7, 0);
  engA = ctx.createOscillator(); engA.type = 'sawtooth'; engB = ctx.createOscillator(); engB.type = 'square';
  engF = ctx.createBiquadFilter(); engF.type = 'lowpass'; engF.frequency.value = 300; engG = ctx.createGain(); engG.gain.value = 0;
  engA.connect(engF); engB.connect(engF); engF.connect(engG); engG.connect(master); engA.start(); engB.start();
  nodes += 4;
}
function setMuted(m) {
  muted = m; try { localStorage.setItem('muted', m ? '1' : '0'); } catch {}
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
  const el = document.getElementById('mute'); if (el) el.textContent = m ? 'sound off (N)' : '';
}
function chirp(t0, f0, f1, dur, vol, type, vib) {   // one short swept tone (occasional, so allocation is fine)
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  if (vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = vib; lg.gain.value = f0 * 0.08; l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t0 + dur + 0.05); }
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}
function gull() {
  const t0 = ctx.currentTime + 0.05, n = 2 + (Math.random() * 3 | 0), p = 1500 + Math.random() * 500;
  for (let i = 0; i < n; i++) chirp(t0 + i * 0.32, p, p * 0.55, 0.28, 0.035, 'sawtooth', 28);
}
function tui() {
  const t0 = ctx.currentTime + 0.05, n = 4 + (Math.random() * 4 | 0);
  for (let i = 0; i < n; i++) { const f = 1200 + Math.random() * 2200; chirp(t0 + i * 0.09, f, f * (0.6 + Math.random() * 0.9), 0.07, 0.03, 'sine', 0); }
  chirp(t0 + n * 0.09 + 0.05, 600, 400, 0.18, 0.025, 'triangle', 60);
}

export function updateAudio(dt, x, z, speed) {
  if (!ctx || ctx.state !== 'running') return;
  t += dt; const now = ctx.currentTime;
  if ((roadT -= dt) < 0) {
    roadT = 0.25; const r = roadInfo(x, z);
    roadW = Math.max(0, 1 - r.d / 120) * Math.min(1, r.w / 12);
    hill = Math.max(0, Math.min(1, (heightAt(x, z) - 20) / 120));
  }
  const gust = 0.5 + 0.28 * Math.sin(t * 0.21) + 0.17 * Math.sin(t * 0.67 + 1.3) + 0.08 * Math.sin(t * 1.9 + 4);
  wind.gain.setTargetAtTime((0.05 + 0.1 * gust) * (1 + hill * 1.2), now, 0.2);
  windF.frequency.setTargetAtTime(350 + 450 * gust + 500 * hill, now, 0.2);
  traffic.gain.setTargetAtTime(0.05 + 0.4 * roadW, now, 0.4); trafficF.frequency.setTargetAtTime(160 + 160 * roadW, now, 0.4);
  const s = Math.abs(speed), f = 38 + s * 3.2;
  engA.frequency.setTargetAtTime(f, now, 0.08); engB.frequency.setTargetAtTime(f * 0.5, now, 0.08);
  engF.frequency.setTargetAtTime(180 + s * 22, now, 0.1); engG.gain.setTargetAtTime(0.025 + Math.min(0.06, s * 0.004), now, 0.1);
  if ((birdIn -= dt) < 0) { birdIn = 10 + Math.random() * 25; if (!muted) (Math.random() < 0.5 ? gull : tui)(); }
}
function start() { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); setMuted(muted); }
for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, start, { passive: true });
addEventListener('keydown', e => { if (e.code === 'KeyN') setMuted(!muted); });
window.__audio = () => ({ state: ctx && ctx.state, nodes, muted });
