"""Check reported sargassum landings against the Sentinel-2 L2A scenes CDS holds in R2.

For every event in public/data/validation/events.json, take the scenes within
WINDOW_DAYS of the reported dates (from the CDS acquired-products CSV), read
only the bands needed straight out of each .SAFE.zip with ranged GETs, and
measure floating algae inside the AOI:

- FAI (floating algae index) from B04 / B8A / B11 at 20 m,
- cloud, shadow and no-data masked with the scene classification (SCL),
- land masked as pixels SCL calls vegetation/soil in most clear looks
  (sargassum on water is often classed as vegetation, but only on some days).

Writes public/data/validation/s2-checks.json and a quicklook per scene to
public/data/validation/s2/<aoi>/<date>.jpg. Band crops are cached in s2-cache/.

    set R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY (read-only key for the bucket)
    python scripts/s2_validate.py <sargassum-all-acquired-products.csv>
"""
from __future__ import annotations

import csv
import io
import json
import os
import sys
import tempfile
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

# Use rasterio's bundled PROJ data: a PostGIS install can put an older proj.db on PROJ_LIB.
import importlib.util  # noqa: E402

_proj = Path(importlib.util.find_spec("rasterio").origin).parent / "proj_data"
if _proj.exists():
    os.environ["PROJ_LIB"] = os.environ["PROJ_DATA"] = str(_proj)

import boto3
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_geom

ROOT = Path(__file__).resolve().parent.parent
EVENTS = ROOT / "public" / "data" / "validation" / "events.json"
OUT_JSON = ROOT / "public" / "data" / "validation" / "s2-checks.json"
OUT_PNG = ROOT / "public" / "data" / "validation" / "s2"
CACHE = ROOT / "s2-cache"
ENDPOINT = "https://0d80409324f0ffb6c359817bbb92d95b.r2.cloudflarestorage.com"
AOI_FILES = {
    "MX-QR-01": ROOT / "aois" / "MX-QR-01_cancun-hotel-zone.geojson",
    "PR-01": ROOT / "aois" / "PR-01_cabo-rojo-guanica.geojson",
    "PR-02": ROOT / "aois" / "PR-02_ponce-guayanilla.geojson",
}
SITE_TO_AOI = {
    "Cancún Hotel Zone – Costa Mujeres – Isla Mujeres": "MX-QR-01",
    "PR South: Cabo Rojo – Guánica (Coactive pilot)": "PR-01",
    "PR South: Ponce – Guayanilla (power plants)": "PR-02",
}
BANDS = ("B04", "B8A", "B11", "SCL", "TCI")
WINDOW_DAYS = 3
RES = 20.0
BOA_OFFSET = 1000  # processing baseline >= 04.00 adds 1000 to L2A reflectance DNs
FAI_MIN = 0.015  # reflectance; floating vegetation sits well above open water (~0)
MIN_CLEAR_PCT = 20.0  # share of the AOI's water that must be cloud-free to call "not seen"
MIN_SARGASSUM_KM2 = 0.25  # above the residual specks seen on reported-clear days
COAST_BUFFER_PX = 3  # 60 m at 20 m
CLOUDY = {0, 1, 3, 8, 9, 10, 11}  # no data, saturated, shadow, clouds, cirrus, snow
LANDISH = {4, 5}  # vegetation, bare soil


class RangeFile(io.RawIOBase):
    """Seekable read-only view of an R2 object using ranged GETs, so zipfile can read one member."""

    def __init__(self, client, bucket: str, key: str):
        self.client, self.bucket, self.key, self.pos = client, bucket, key, 0
        self.size = client.head_object(Bucket=bucket, Key=key)["ContentLength"]

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def readinto(self, buffer):
        if self.pos >= self.size:
            return 0
        end = min(self.pos + len(buffer), self.size) - 1
        data = self.client.get_object(Bucket=self.bucket, Key=self.key, Range=f"bytes={self.pos}-{end}")["Body"].read()
        buffer[: len(data)] = data
        self.pos += len(data)
        return len(data)


def aoi_grid(aoi_id: str, crs) -> tuple[dict, rasterio.Affine, tuple[int, int], np.ndarray]:
    geo = json.loads(AOI_FILES[aoi_id].read_text(encoding="utf-8"))["features"][0]["geometry"]
    geom = transform_geom("EPSG:4326", crs, geo)
    xs = [p[0] for ring in geom["coordinates"] for p in ring]
    ys = [p[1] for ring in geom["coordinates"] for p in ring]
    left, top = np.floor(min(xs) / RES) * RES, np.ceil(max(ys) / RES) * RES
    width, height = int(np.ceil((max(xs) - left) / RES)), int(np.ceil((top - min(ys)) / RES))
    transform = from_origin(left, top, RES, RES)
    inside = geometry_mask([geom], out_shape=(height, width), transform=transform, invert=True)
    return geom, transform, (height, width), inside


def fetch_scene(client, bucket: str, key: str, aoi_id: str) -> Path:
    """Crop each needed band of one scene to the AOI grid and cache it as .npz."""
    name = key.split("/")[-1].replace(".SAFE.zip", "")
    cached = CACHE / aoi_id / f"{name}.npz"
    if cached.exists():
        return cached
    cached.parent.mkdir(parents=True, exist_ok=True)
    archive = zipfile.ZipFile(io.BufferedReader(RangeFile(client, bucket, key), buffer_size=1 << 20))
    members = {b: next(m for m in archive.namelist() if m.endswith(f"_{b}_20m.jp2") and "R20m" in m) for b in BANDS}
    out: dict[str, np.ndarray] = {}
    grid = None
    for band, member in members.items():
        with tempfile.NamedTemporaryFile(suffix=".jp2", delete=False) as tmp:
            tmp.write(archive.read(member))
        try:
            with rasterio.open(tmp.name) as src:
                if grid is None:
                    _, transform, shape, _ = grid = aoi_grid(aoi_id, src.crs)
                    out["crs"] = np.array(src.crs.to_string())
                _, transform, shape, _ = grid
                count = src.count
                dst = np.zeros((count, *shape), dtype=src.dtypes[0])
                for i in range(count):
                    reproject(rasterio.band(src, i + 1), dst[i], dst_transform=transform, dst_crs=src.crs, resampling=Resampling.nearest, src_nodata=0, dst_nodata=0)
                out[band] = dst if count > 1 else dst[0]
        finally:
            os.unlink(tmp.name)
    np.savez_compressed(cached, **out)
    return cached


def load(path: Path) -> dict:
    with np.load(path) as data:
        return {k: data[k] for k in data.files}


def reflectance(dn: np.ndarray) -> np.ndarray:
    return (dn.astype(np.float32) - BOA_OFFSET) / 10000.0


def quicklook(tci: np.ndarray, valid: np.ndarray, detected: np.ndarray, inside: np.ndarray, path: Path) -> None:
    from PIL import Image

    rgb = np.moveaxis(tci, 0, -1).astype(np.float32)
    rgb = np.clip(rgb * 1.6, 0, 255)  # TCI is dark over water; brighten for display
    rgb[~inside] *= 0.45
    rgb[detected] = (255, 90, 20)
    image = Image.fromarray(rgb.astype(np.uint8))
    scale = 640 / max(image.size)
    if scale < 1:
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.BILINEAR)
    path.parent.mkdir(parents=True, exist_ok=True)
    image.convert("RGB").save(path, quality=82, optimize=True)


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    client = boto3.client("s3", endpoint_url=ENDPOINT, region_name="auto",
                          aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"], aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"])
    events = json.loads(EVENTS.read_text(encoding="utf-8"))["events"]
    if os.environ.get("ONLY_EVENT"):  # quick single-event test
        events = [e for e in events if e["id"] == os.environ["ONLY_EVENT"]]

    scenes: dict[str, dict[str, list[tuple[str, str]]]] = defaultdict(lambda: defaultdict(list))  # aoi -> date -> [(bucket, key)]
    for row in csv.DictReader(open(sys.argv[1], encoding="utf-8")):
        aoi = SITE_TO_AOI.get(row["site"])
        stamp = row["object_key"].split("/")[-1].split("_")[2][:8]
        if aoi:
            scenes[aoi][f"{stamp[:4]}-{stamp[4:6]}-{stamp[6:]}"].append((row["bucket"], row["object_key"]))

    wanted: dict[str, set[str]] = defaultdict(set)
    for e in events:
        start, end = date.fromisoformat(e["start_date"]), date.fromisoformat(e.get("end_date") or e["start_date"])
        for d in scenes[e["aoi_id"]]:
            if start - timedelta(days=WINDOW_DAYS) <= date.fromisoformat(d) <= end + timedelta(days=WINDOW_DAYS):
                wanted[e["aoi_id"]].add(d)

    total = sum(len(scenes[a][d]) for a in wanted for d in wanted[a])
    done = 0
    cached: dict[str, dict[str, list[Path]]] = defaultdict(lambda: defaultdict(list))
    for aoi in sorted(wanted):
        for d in sorted(wanted[aoi]):
            for bucket, key in scenes[aoi][d]:
                done += 1
                try:
                    cached[aoi][d].append(fetch_scene(client, bucket, key, aoi))
                    print(f"[{done}/{total}] {aoi} {d} {key.split('/')[-1][:60]}", flush=True)
                except Exception as error:  # one bad scene shouldn't stop the run
                    print(f"[{done}/{total}] [fail] {aoi} {d}: {type(error).__name__}: {error}", flush=True)

    checks: dict[str, dict] = {}
    for aoi, by_date in cached.items():
        first = load(next(iter(by_date.values()))[0])
        _, transform, shape, inside = aoi_grid(aoi, str(first["crs"]))
        # Land: pixels classed vegetation/soil in most of their clear looks across all scenes we hold.
        landish = np.zeros(shape, np.int32)
        clear = np.zeros(shape, np.int32)
        for paths in by_date.values():
            for path in paths:
                scl = load(path)["SCL"]
                ok = (scl > 0) & ~np.isin(scl, list(CLOUDY))
                clear += ok
                landish += ok & np.isin(scl, list(LANDISH))
        land = (clear > 0) & (landish >= 0.6 * clear)
        # Shoreline, mangrove and lagoon-edge pixels mix land and water and read as floating vegetation;
        # keep COAST_BUFFER_PX pixels (60 m) clear of land so only mats on the water count.
        from scipy.ndimage import binary_dilation as _dilate  # noqa: PLC0415
        land = _dilate(land, iterations=COAST_BUFFER_PX)
        water = inside & ~land
        water_km2 = water.sum() * RES * RES / 1e6

        per_date = {}
        for d, paths in sorted(by_date.items()):
            # Mosaic the scene's tiles over the AOI grid: first valid pixel wins.
            bands = {b: None for b in BANDS}
            for path in paths:
                data = load(path)
                for b in BANDS:
                    arr = data[b]
                    if bands[b] is None:
                        bands[b] = arr.copy()
                    else:
                        empty = (bands[b] == 0) if arr.ndim == 2 else (bands[b].sum(axis=0) == 0)
                        if arr.ndim == 2:
                            bands[b][empty] = arr[empty]
                        else:
                            bands[b][:, empty] = arr[:, empty]
            scl = bands["SCL"]
            cloud = np.isin(scl, list(CLOUDY)) | (scl == 0)
            # Cloud edges read as bright vegetation; keep two pixels away from them.
            from scipy.ndimage import binary_dilation, binary_opening  # noqa: PLC0415
            cloud = binary_dilation(cloud, iterations=2)
            valid = water & ~cloud
            red, nir, swir = (reflectance(bands[b]) for b in ("B04", "B8A", "B11"))
            fai = nir - (red + (swir - red) * (865 - 665) / (1610 - 665))
            detected = valid & (fai > FAI_MIN)
            detected = binary_opening(detected, structure=np.ones((2, 2)))  # drop single noisy pixels
            sargassum_km2 = round(float(detected.sum()) * RES * RES / 1e6, 3)
            clear_pct = round(100 * float(valid.sum()) / max(1, water.sum()), 1)
            png = OUT_PNG / aoi / f"{d}.jpg"
            quicklook(bands["TCI"], valid, detected, inside, png)
            per_date[d] = {
                "date": d, "tiles": len(paths), "clear_water_pct": clear_pct,
                "sargassum_km2": sargassum_km2,
                "sargassum_pct_of_clear": round(100 * float(detected.sum()) / max(1, valid.sum()), 3),
                "quicklook": f"/data/validation/s2/{aoi}/{d}.jpg",
            }
            print(f"{aoi} {d}: clear {clear_pct}% sargassum {sargassum_km2} km2", flush=True)
        checks[aoi] = {"water_km2": round(water_km2, 1), "scenes": per_date}

    results = []
    for e in events:
        start, end = date.fromisoformat(e["start_date"]), date.fromisoformat(e.get("end_date") or e["start_date"])
        near = [s for d, s in checks.get(e["aoi_id"], {}).get("scenes", {}).items()
                if start - timedelta(days=WINDOW_DAYS) <= date.fromisoformat(d) <= end + timedelta(days=WINDOW_DAYS)]
        usable = [s for s in near if s["clear_water_pct"] >= MIN_CLEAR_PCT]
        seen = [s for s in usable if s["sargassum_km2"] >= MIN_SARGASSUM_KM2]
        if not near:
            verdict = "no_scene"
        elif not usable:
            verdict = "too_cloudy"
        elif seen:
            verdict = "seen"
        else:
            verdict = "not_seen"
        best = max(seen or usable or near, key=lambda s: (s["sargassum_km2"], s["clear_water_pct"]), default=None)
        results.append({"id": e["id"], "verdict": verdict, "best": best, "scenes": sorted(near, key=lambda s: s["date"])})

    OUT_JSON.write_text(json.dumps({
        "method": {
            "source": "Sentinel-2 L2A (CDS R2 bucket), 20 m", "index": "FAI from B04/B8A/B11",
            "fai_min": FAI_MIN, "coast_buffer_m": COAST_BUFFER_PX * RES, "window_days": WINDOW_DAYS, "min_clear_pct": MIN_CLEAR_PCT, "min_sargassum_km2": MIN_SARGASSUM_KM2,
        },
        "aois": {a: {"water_km2": c["water_km2"]} for a, c in checks.items()},
        "results": results,
    }, indent=1) + "\n", encoding="utf-8")
    counts = defaultdict(int)
    for r in results:
        counts[r["verdict"]] += 1
    print(f"Wrote {OUT_JSON.relative_to(ROOT)}: {dict(counts)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
