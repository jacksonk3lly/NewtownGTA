#!/usr/bin/env python3
"""Bake real-world detail for Newtown from LINZ open data (AWS Registry of Open Data).

Outputs (all in the game's local metre coordinates, see js/config.js):
  data/lidar-buildings.json  {"b": {osm_way_id: [median_height, p95_height, "rrggbb"]}}
  data/lidar-ground.bin      int16 ground heights (LiDAR DEM), 2 m grid, units = scale metres, relative to origin
  data/lidar-ground.json     grid header
  data/lidar-trees.json      [[x, z, height, crown_radius], ...] from the LiDAR surface model

Sources: Wellington City LiDAR 1m DEM/DSM (2025, falls back to 2019-2020) and
Wellington 0.075m Urban Aerial Photos (2025, falls back to 2021) — LINZ, CC BY 4.0.
"""
import json, math, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin
from urllib.request import urlopen

os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif,.tiff,.TIF,.TIFF')
os.environ.setdefault('VSI_CACHE', 'TRUE')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '2')

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.merge import merge
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import Polygon, mapping

# Must match js/config.js
S, W, N, E = -41.322, 174.770, -41.303, 174.788
OLAT, OLON = -41.3127, 174.7790
EARTH_R, D2R = 6378137.0, math.pi / 180
COSLAT = math.cos(OLAT * D2R)
PAD = 60                       # metres of extra data around the map area
GROUND_CELL = 2.0              # metres
GROUND_SCALE = 0.05            # int16 unit, metres
IMG_RES = 0.3                  # metres per pixel for roof colours

ELEV = 'https://nz-elevation.s3.ap-southeast-2.amazonaws.com/wellington/{}/{}_1m/2193/collection.json'
IMG = 'https://nz-imagery.s3.ap-southeast-2.amazonaws.com/wellington/{}/rgb/2193/collection.json'
SURVEYS = ['wellington-city_2025', 'wellington-city_2019-2020']
IMAGERY = ['wellington_2025_0.075m', 'wellington_2021_0.075m']

to_nztm = Transformer.from_crs(4326, 2193, always_xy=True)
to_wgs = Transformer.from_crs(2193, 4326, always_xy=True)


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def to_xz(lat, lon):
    return (lon - OLON) * D2R * EARTH_R * COSLAT, -(lat - OLAT) * D2R * EARTH_R


def to_latlon(x, z):
    return OLAT - z / EARTH_R / D2R, OLON + x / (EARTH_R * COSLAT) / D2R


def get_json(url, tries=4):
    for i in range(tries):
        try:
            with urlopen(url, timeout=60) as r:
                return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(1 + i * 2)


def tiles(collection_url):
    """URLs of the COG tiles in a STAC collection that overlap Newtown."""
    try:
        col = get_json(collection_url)
    except Exception as e:
        log('  no collection:', collection_url, e)
        return []
    links = [l['href'] for l in col.get('links', []) if l.get('rel') == 'item']
    log(f'{collection_url}: {len(links)} items')

    def one(h):
        url = urljoin(collection_url, h)
        it = get_json(url)
        b = it.get('bbox')
        if not b or b[0] > E or b[2] < W or b[1] > N or b[3] < S:
            return None
        for a in it.get('assets', {}).values():
            href = a.get('href', '')
            if href.lower().endswith(('.tif', '.tiff')):
                return urljoin(url, href)
        return None

    with ThreadPoolExecutor(32) as ex:
        found = [u for u in ex.map(one, links) if u]
    log(f'  {len(found)} tiles overlap Newtown')
    return found


xs, ys = to_nztm.transform([W, E, W, E], [S, S, N, N])
BOUNDS = (min(xs) - PAD, min(ys) - PAD, max(xs) + PAD, max(ys) + PAD)


def mosaic(urls, res, indexes=None, nodata=None, resampling=Resampling.bilinear):
    srcs = [rasterio.open('/vsicurl/' + u) for u in urls]
    nd = nodata if nodata is not None else srcs[0].nodata
    arr, T = merge(srcs, bounds=BOUNDS, res=res, indexes=indexes, nodata=nd, resampling=resampling)
    for s in srcs:
        s.close()
    return arr, T, nd


def elevation():
    """DEM + DSM (same grid), newest survey first, holes filled from older surveys."""
    dem = dsm = T = None
    used = []
    for survey in SURVEYS:
        dem_urls, dsm_urls = tiles(ELEV.format(survey, 'dem')), tiles(ELEV.format(survey, 'dsm'))
        if not dem_urls or not dsm_urls:
            continue
        log(f'reading {survey}: {len(dem_urls)} DEM + {len(dsm_urls)} DSM tiles')
        a, T1, nd = mosaic(dem_urls, 1.0, indexes=[1], nodata=-9999)
        b, _, _ = mosaic(dsm_urls, 1.0, indexes=[1], nodata=-9999)
        a, b = a[0].astype('float32'), b[0].astype('float32')
        a[a <= -9998] = np.nan
        b[b <= -9998] = np.nan
        if dem is None:
            dem, dsm, T = a, b, T1
        else:
            hole = np.isnan(dem) | np.isnan(dsm)
            dem[hole], dsm[hole] = a[hole], b[hole]
        used.append(survey)
        cover = 1 - np.mean(np.isnan(dem) | np.isnan(dsm))
        log(f'  coverage now {cover:.1%}')
        if cover > 0.995:
            break
    if dem is None:
        sys.exit('No LiDAR tiles found for Newtown')
    return dem, dsm, T, used


def imagery():
    for name in IMAGERY:
        urls = tiles(IMG.format(name))
        if not urls:
            continue
        log(f'reading aerial {name}: {len(urls)} tiles at {IMG_RES} m')
        arr, T, _ = mosaic(urls, IMG_RES, indexes=[1, 2, 3], nodata=0)
        return arr, T, name
    log('no aerial imagery found — roof colours skipped')
    return None, None, None


def fill_nan(a):
    bad = np.isnan(a)
    if not bad.any():
        return a
    idx = ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True)
    return a[tuple(idx)]


def sample(a, T, X, Y):
    """Bilinear sample of raster a (grid transform T) at NZTM coordinates."""
    col = (X - T.c) / T.a - 0.5
    row = (Y - T.f) / T.e - 0.5
    return ndimage.map_coordinates(a, [row, col], order=1, mode='nearest')


def per_label(labels, values, n):
    """Group pixel values by label (1..n). Returns list of arrays."""
    flat_l, flat_v = labels.ravel(), values.reshape(-1, values.shape[-1]) if values.ndim == 3 else values.ravel()
    keep = flat_l > 0
    if values.ndim == 2:
        keep &= ~np.isnan(flat_v)
    flat_l, flat_v = flat_l[keep], flat_v[keep]
    order = np.argsort(flat_l, kind='stable')
    flat_l, flat_v = flat_l[order], flat_v[order]
    cuts = np.searchsorted(flat_l, np.arange(1, n + 2))
    return [flat_v[cuts[i]:cuts[i + 1]] for i in range(n)]


def main():
    osm = json.load(open('data/newtown-osm.json'))['elements']
    blds = [e for e in osm if e['type'] == 'way' and 'building' in e.get('tags', {}) and len(e.get('geometry', [])) >= 4]
    polys = []
    for e in blds:
        X, Y = to_nztm.transform([p['lon'] for p in e['geometry']], [p['lat'] for p in e['geometry']])
        pg = Polygon(zip(X, Y))
        polys.append(pg if pg.is_valid else pg.buffer(0))
    log(f'{len(blds)} buildings')

    dem, dsm, T, surveys = elevation()
    ndsm = dsm - dem
    labels = rasterize([(mapping(p), i + 1) for i, p in enumerate(polys) if not p.is_empty],
                       out_shape=dem.shape, transform=T, fill=0, dtype='int32')
    groups = per_label(labels, ndsm, len(polys))
    small = [i for i, g in enumerate(groups) if len(g) < 4]
    if small:   # tiny footprints: include touched pixels
        lab2 = rasterize([(mapping(polys[i]), i + 1) for i in small], out_shape=dem.shape, transform=T,
                         fill=0, dtype='int32', all_touched=True)
        g2 = per_label(lab2, ndsm, len(polys))
        for i in small:
            groups[i] = g2[i]

    colours = [None] * len(polys)
    img, TI, img_name = imagery()
    if img is not None:
        shrunk = [(mapping(p.buffer(-0.6)), i + 1) for i, p in enumerate(polys) if not p.buffer(-0.6).is_empty]
        lab = rasterize(shrunk, out_shape=img.shape[1:], transform=TI, fill=0, dtype='int32')
        rgb = np.moveaxis(img, 0, -1)
        cg = per_label(lab, rgb, len(polys))
        for i, px in enumerate(cg):
            px = px[px.sum(axis=1) > 0]
            if len(px) >= 6:
                colours[i] = '%02x%02x%02x' % tuple(int(v) for v in np.median(px, axis=0))

    out = {}
    for i, e in enumerate(blds):
        g = groups[i]
        if len(g) < 2:
            continue
        out[e['id']] = [round(float(np.median(g)), 1), round(float(np.percentile(g, 95)), 1), colours[i]]
    json.dump({'src': {'lidar': surveys, 'aerial': img_name}, 'b': out}, open('data/lidar-buildings.json', 'w'), separators=(',', ':'))
    log(f'heights for {len(out)} buildings, colours for {sum(1 for c in colours if c)}')

    # Ground grid in game coordinates
    demf = fill_nan(dem.copy())
    x0, z0 = to_xz(N, W)
    x1, z1 = to_xz(S, E)
    nx, nz = int(math.ceil((x1 - x0) / GROUND_CELL)) + 1, int(math.ceil((z1 - z0) / GROUND_CELL)) + 1
    gx, gz = np.meshgrid(x0 + np.arange(nx) * GROUND_CELL, z0 + np.arange(nz) * GROUND_CELL)
    lat, lon = to_latlon(gx, gz)
    X, Y = to_nztm.transform(lon, lat)
    h = sample(demf, T, X, Y)
    oX, oY = to_nztm.transform(OLON, OLAT)
    h0 = float(sample(demf, T, np.array([oX]), np.array([oY]))[0])
    q = np.clip(np.round((h - h0) / GROUND_SCALE), -32767, 32767).astype('<i2')
    q.tofile('data/lidar-ground.bin')
    json.dump({'nx': nx, 'nz': nz, 'x0': x0, 'z0': z0, 'cell': GROUND_CELL, 'scale': GROUND_SCALE, 'h0': round(h0, 2),
               'src': surveys}, open('data/lidar-ground.json', 'w'))
    log(f'ground grid {nx}x{nz}')

    # Trees: local maxima in the vegetation height model (outside buildings)
    veg = np.nan_to_num(ndsm, nan=0)
    veg[ndimage.binary_dilation(labels > 0, iterations=2)] = 0
    veg = ndimage.gaussian_filter(veg, 1.0)
    peaks = (veg == ndimage.maximum_filter(veg, size=5)) & (veg > 4)
    rr, cc = np.nonzero(peaks)
    hts = veg[rr, cc]
    order = np.argsort(-hts)[:15000]
    rr, cc, hts = rr[order], cc[order], hts[order]
    X = T.c + (cc + 0.5) * T.a
    Y = T.f + (rr + 0.5) * T.e
    lon, lat = to_wgs.transform(X, Y)
    tx, tz = to_xz(np.array(lat), np.array(lon))
    trees = [[round(float(a), 1), round(float(b), 1), round(float(c), 1), round(float(min(7, max(1.5, c * 0.33))), 1)]
             for a, b, c in zip(tx, tz, hts) if x0 <= a <= x1 and z0 <= b <= z1]
    json.dump(trees, open('data/lidar-trees.json', 'w'), separators=(',', ':'))
    log(f'{len(trees)} trees')


if __name__ == '__main__':
    main()
