# NewtownGTA

A browser driving game set in Newtown, Wellington, built with three.js from open data. No build step: it's plain ES modules served by GitHub Pages.

Play: https://jacksonk3lly.github.io/NewtownGTA/

## Files

| File | What it does |
| --- | --- |
| `js/audio.js` | Procedural WebAudio ambience (wind, gulls, tui, traffic, engine); N = mute |
| `index.html`, `css/style.css` | Page, HUD, touch controls, map overlay |
| `js/main.js` | Startup order and the game loop |
| `js/config.js` | Map area, origin, lat/lon ↔ metres |
| `js/data.js` | Loads map data: baked file → device cache → live Overpass |
| `js/terrain.js` | Hills from AWS Terrain Tiles, `heightAt(x, z)` |
| `js/render.js` | Renderer, scene, lights, sky, `canvasTex` |
| `js/textures.js` | Procedural wall/roof textures, materials, geometry buckets |
| `js/geom.js` | Spatial grid, collisions, polygon helpers |
| `js/buildings.js` | Building styles, roofs, chimneys, shops/brands from OSM |
| `js/shops.js` | Verandahs and shop signs |
| `js/streets.js` | Streetlights and parked cars |
| `js/roads.js` | Ground texture (roads, footpaths, parks), street names, spawn |
| `js/trees.js` | Trees |
| `js/car.js` | Player car and driving physics |
| `js/map.js` | Minimap and full map (M) |

## Screenshot / reference harness

Compare the game against real photos from a fixed viewpoint (needs `npm i` once, plus Chrome: set `CHROME=/path` if it isn't found).

- Free camera URL params (gameplay unchanged without them): `?cam=lat,lon,heading,pitch,height` (compass degrees, metres above ground) or `?lm=<osm way id>&view=front|corner|side|aerial[&dist=m&h=eye&fov=deg]`; add `&psx=0` for a clean non-PSX render. `window.__ready` becomes `true` once drawn.
- `node scripts/shot.mjs --lm 553203247 --views front,corner,side,aerial --name library` (or `--cam ...`, or `--poses poses.json`, a list of `{name, lm, view}` / `{name, cam}`) serves the repo and writes PNGs to `shots/` (gitignored). Options: `--size 1280x800 --psx 0|1 --tag v2 --out dir`.
- `node scripts/refs.mjs --name newtown-library --lat -41.3134 --lon 174.7806 --radius 200 --q "Newtown Library" --osm 553203247` downloads Wikimedia Commons photos (geosearch + text search), Mapillary images if `MAPILLARY_TOKEN` is set, and the OSM tags, into `refs/<name>/` with a `refs.json` manifest (licence, author, source page). Check the pictures: text search can match same-named places elsewhere. Photos are gitignored; `refs.json` is kept.

## Map data

`data/newtown-osm.json` is downloaded by the **Bake map data** GitHub Action (Actions tab → Run workflow, also weekly).
The query lives in `data/query.overpassql`. If the baked file is missing, the game falls back to the live Overpass API.

Map data © OpenStreetMap contributors (ODbL). Terrain: AWS Terrain Tiles (incl. LINZ data, CC BY 4.0).
