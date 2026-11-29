#!/usr/bin/env node
// Screenshot the game from fixed camera poses (see js/camview.js for the URL params).
//   node scripts/shot.mjs --lm 553203247 --views front,corner,side,aerial [--out shots/library] [--tag v1]
//   node scripts/shot.mjs --cam -41.31340,174.78057,200,5,1.7 --name street
//   node scripts/shot.mjs --poses poses.json          # [{ "name": "a", "lm": 553204452, "view": "front" }, { "name": "b", "cam": "lat,lon,hd,pitch,h" }, ...]
// Options: --size 1280x800  --psx 0|1 (default 0: clean render)  --port 8123  --timeout 120  --chrome <path>  --headed
// Needs `npm i` (playwright-core) and a Chrome/Chromium: set CHROME=/path, or it tries the usual locations.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, s, i, all) => {
  if (s.startsWith('--')) a.push([s.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]); return a;
}, []));
const [W, H] = (args.size || '1280x800').split('x').map(Number), psx = args.psx ?? '0', tag = args.tag ? '-' + args.tag : '';
const outDir = path.resolve(root, args.out || 'shots');

let poses;
if (args.poses) poses = JSON.parse(fs.readFileSync(args.poses, 'utf8'));
else if (args.lm) poses = (args.views || 'front').split(',').map(v => ({ name: `${args.name || args.lm}-${v}`, lm: args.lm, view: v, ...(args.dist && { dist: args.dist }) }));
else if (args.cam) poses = [{ name: args.name || 'cam', cam: args.cam }];
else { console.error('Give --lm <id> [--views a,b], --cam lat,lon,heading,pitch,height, or --poses file.json'); process.exit(1); }

// tiny static server for the repo
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(+args.port || 0);
await new Promise(r => server.once('listening', r));
const base = `http://localhost:${server.address().port}/`;

const { chromium } = await import('playwright-core').catch(() => import('playwright'));
const candidates = [args.chrome, process.env.CHROME, '/opt/pw-browsers/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean);
const executablePath = candidates.find(p => fs.existsSync(p));
const browser = await chromium.launch({ executablePath, headless: !args.headed, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(outDir, { recursive: true });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('console', m => { if (/error|fail|not found/i.test(m.text())) console.log('  [page]', m.text().slice(0, 200)); });
page.on('pageerror', e => console.log('  [pageerror]', e.message));
let code = 0;
for (const p of poses) {
  const q = new URLSearchParams({ psx });
  for (const k of ['cam', 'lm', 'view', 'dist', 'h', 'fov']) if (p[k] != null) q.set(k, p[k]);
  const file = path.join(outDir, `${p.name}${tag}.png`);
  const t0 = Date.now();
  await page.goto(`${base}?${q}`, { waitUntil: 'load' });
  try { await page.waitForFunction('window.__ready', null, { timeout: (+args.timeout || 120) * 1000 }); } catch { console.log(`  timeout: ${p.name}`); code = 1; }
  const st = await page.evaluate('window.__ready');
  if (st !== true) { console.log(`  ${p.name}: not ready (${st})`); code = 1; }
  await page.screenshot({ path: file });
  console.log(`${path.relative(root, file)}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
await browser.close(); server.close(); process.exit(code);
