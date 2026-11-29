# NewtownGTA

A browser driving game set in Newtown, Wellington, built with three.js from open data. No build step: it's plain ES modules served by GitHub Pages.

Play: https://jacksonk3lly.github.io/NewtownGTA/

## Files

| File | What it does |
| --- | --- |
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

## Map data

`data/newtown-osm.json` is downloaded by the **Bake map data** GitHub Action (Actions tab → Run workflow, also weekly).
The query lives in `data/query.overpassql`. If the baked file is missing, the game falls back to the live Overpass API.

Map data © OpenStreetMap contributors (ODbL). Terrain: AWS Terrain Tiles (incl. LINZ data, CC BY 4.0).
