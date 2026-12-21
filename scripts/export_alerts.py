"""Publish sargassum-analyze day records as the site's alert data.

Copies one model run per AOI from validation-runs/ (see scripts/validate_drift.py)
into public/data/alerts/<slug>/, trimming only what the page never draws
(long hotspot lists, per-hotspot ensemble detail). Field names are the model's own.

    python scripts/export_alerts.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "validation-runs"
OUT = ROOT / "public" / "data" / "alerts"

# One run per AOI, chosen for a busy alert window so every section has something to show.
SOURCES = {
    "cancun-hotel-zone": ("MX-QR-01", "mx-2026-05-18"),
    "cabo-rojo-guanica": ("PR-01", "pr1-2026-07-22"),
    "ponce-guayanilla": ("PR-02", "pr2-2026-05-31"),
}
MAX_HOTSPOTS = 60
HOTSPOT_FIELDS = ("id", "lat", "lon", "area_km2", "aoi_arrival_prob", "coastal_arrival_prob", "days_to_aoi", "type_estimate")
DROP = ("MCI_mean", "primary_indicator")


def trim(record: dict) -> dict:
    out = {k: v for k, v in record.items() if k not in DROP}
    spots = sorted(record.get("hotspots", []), key=lambda s: -s.get("area_km2", 0))[:MAX_HOTSPOTS]
    out["hotspots"] = [{k: s.get(k) for k in HOTSPOT_FIELDS} for s in spots]
    out["hotspot_count"] = len(record.get("hotspots", []))
    return out


def main() -> None:
    for slug, (aoi, run) in SOURCES.items():
        days = sorted((RUNS / aoi / run / "days").glob("*.json"))
        if not days:
            print(f"[skip] {slug}: no run at {RUNS / aoi / run}")
            continue
        target = OUT / slug / "days"
        target.mkdir(parents=True, exist_ok=True)
        for old in target.glob("*.json"):
            old.unlink()
        dates = []
        for path in days:
            record = trim(json.loads(path.read_text(encoding="utf-8")))
            (target / path.name).write_text(json.dumps(record, separators=(",", ":")), encoding="utf-8")
            dates.append({"date": record["date"], "level": record["alert"]["level"], "severity": record["severity"],
                          "landings": len((record.get("cleanup") or {}).get("beach_sites") or [])})
        index = {
            "slug": slug, "aoi_id": aoi,
            "model": "CDS sargassum-analyze (detection, Lagrangian drift, alerts, bloom, cleanup)",
            "detection": "VIIRS NFAI backfill (scripts/viirs_backfill_analyze.py)",
            "placeholder": True,
            # The page opens on the latest warning day with forecast landings, so every section has something to show.
            "featured": next((d["date"] for d in reversed(dates) if d["landings"] and d["level"] == "warning"), dates[-1]["date"]),
            "days": dates,
        }
        (OUT / slug / "index.json").write_text(json.dumps(index, indent=1) + "\n", encoding="utf-8")
        size = sum(p.stat().st_size for p in target.glob("*.json")) // 1024
        print(f"{slug}: {len(dates)} days, {dates[0]['date']} to {dates[-1]['date']}, {size} KB")


if __name__ == "__main__":
    main()
