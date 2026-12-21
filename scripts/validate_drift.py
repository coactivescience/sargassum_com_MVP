"""Check the CDS drift model against reported sargassum landings.

For each event in public/data/validation/events.json, run ``sargassum-analyze``
(via scripts/viirs_backfill_analyze.py, on VIIRS NFAI) over the AOI for the
days leading up to the landing, then ask: did a forecast issued 1-7 days before
the reported date put the arrival on or near it?

Writes public/data/validation/results.json for the site's Track record page.
Raw runs go to validation-runs/ (not committed) and are reused on re-runs.

    copernicusmarine login              # once
    python scripts/validate_drift.py            # run every event that hasn't run yet
    python scripts/validate_drift.py --only PR-01  # one AOI
    python scripts/validate_drift.py --score-only  # rescore existing runs

Set CDS_REPO if coactive_data_service is not a sibling of this repo.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CDS_REPO = Path(os.environ.get("CDS_REPO", ROOT.parent / "coactive_data_service"))
EVENTS = ROOT / "public" / "data" / "validation" / "events.json"
RESULTS = ROOT / "public" / "data" / "validation" / "results.json"
RUNS = ROOT / "validation-runs"
AOI_FILES = {
    "MX-QR-01": ROOT / "aois" / "MX-QR-01_cancun-hotel-zone.geojson",
    "PR-01": ROOT / "aois" / "PR-01_cabo-rojo-guanica.geojson",
    "PR-02": ROOT / "aois" / "PR-02_ponce-guayanilla.geojson",
}

LOOKBACK_DAYS = 10  # offshore detections need time to drift in; the model's horizon is 7 days
LOOKAHEAD_DAYS = 3  # satellite view of the landing itself
LEAD_MIN, LEAD_MAX = 1, 7  # a forecast counts if issued 1-7 days before the reported start
WATCH_PCT = 30.0  # the model's own "watch" alert level (assessment.WATCH_PROBABILITY)
DATE_SLACK_DAYS = 2  # predicted onset or peak within +/-2 days of the reported window


def iso(d: date) -> str:
    return d.isoformat()


def window_for(event: dict, today: date) -> tuple[date, date]:
    start = date.fromisoformat(event["start_date"]) - timedelta(days=LOOKBACK_DAYS)
    end = min(date.fromisoformat(event.get("end_date") or event["start_date"]) + timedelta(days=LOOKAHEAD_DAYS), today - timedelta(days=1))
    return start, min(end, start + timedelta(days=30))


def run_dir(event: dict) -> Path:
    return RUNS / event["aoi_id"] / event["id"]


def run_event(event: dict, today: date) -> bool:
    out = run_dir(event)
    if any((out / "days").glob("*.json")):
        print(f"  [skip] {event['id']}: already run")
        return True
    start, end = window_for(event, today)
    out.mkdir(parents=True, exist_ok=True)
    command = [sys.executable, str(ROOT / "scripts" / "viirs_backfill_analyze.py"), str(AOI_FILES[event["aoi_id"]]),
               iso(start), iso(end), str(out), "--label", event["aoi_id"]]
    print(f"  [run] {event['id']}: {iso(start)} to {iso(end)}")
    with open(out / "run.log", "w", encoding="utf-8") as log:
        code = subprocess.call(command, stdout=log, stderr=subprocess.STDOUT, cwd=CDS_REPO)
    if code != 0:
        print(f"  [fail] {event['id']}: exit {code}, see {out / 'run.log'}")
    return code == 0


def load_days(event: dict) -> list[dict]:
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted((run_dir(event) / "days").glob("*.json"))]


def score(event: dict, today: date) -> dict:
    reported_start = date.fromisoformat(event["start_date"])
    reported_end = date.fromisoformat(event.get("end_date") or event["start_date"])
    days = load_days(event)
    start, end = window_for(event, today)
    base = {"id": event["id"], "window": {"start": iso(start), "end": iso(end)}}
    if not days:
        failed = (run_dir(event) / "run.log").exists()
        return {**base, "verdict": "not_run" if not failed else "run_failed", "forecasts": []}

    lo, hi = reported_start - timedelta(days=DATE_SLACK_DAYS), reported_end + timedelta(days=DATE_SLACK_DAYS)
    forecasts, warned = [], []
    for record in days:
        issued = date.fromisoformat(record["date"])
        lead = (reported_start - issued).days
        outlook = record.get("forecast") or {}
        onset = outlook.get("days_until_impact")
        peak = outlook.get("days_until_peak_impact")
        row = {
            "issued": record["date"],
            "lead_days": lead,
            "arrival_pct": outlook.get("arrival_probability_pct", 0.0),
            "predicted_onset": iso(issued + timedelta(days=onset)) if onset else None,
            "predicted_peak": iso(issued + timedelta(days=peak)) if peak else None,
            "coverage_km2": record.get("coverage_km2"),
            "cloud_cover_pct": record.get("cloud_cover_pct"),
            "data_quality": record.get("data_quality"),
            "severity": record.get("severity"),
        }
        forecasts.append(row)
        if LEAD_MIN <= lead <= LEAD_MAX and row["arrival_pct"] >= WATCH_PCT:
            dates = [date.fromisoformat(d) for d in (row["predicted_onset"], row["predicted_peak"]) if d]
            if any(lo <= d <= hi for d in dates):
                warned.append(row)

    in_lead = [f for f in forecasts if LEAD_MIN <= f["lead_days"] <= LEAD_MAX]
    seen_at_landing = [f for f in forecasts if iso(reported_start) <= f["issued"] <= iso(reported_end + timedelta(days=LOOKAHEAD_DAYS))]
    # A reported quiet period is the control: a warning onto it is a false alarm.
    quiet = event.get("kind") == "quiet"
    if not in_lead:
        verdict = "no_view"  # no usable satellite pass in the week before
    elif warned:
        verdict = "false_alarm" if quiet else "forecast"
    else:
        verdict = "quiet_ok" if quiet else "missed"
    best = max(in_lead, key=lambda f: f["arrival_pct"], default=None)
    return {
        **base,
        "verdict": verdict,
        "lead_days": max(f["lead_days"] for f in warned) if warned else None,
        "best_arrival_pct": best["arrival_pct"] if best else None,
        # How often the model was at watch level that week, whatever date it predicted: high means it was "always on".
        "watch_days": sum(f["arrival_pct"] >= WATCH_PCT for f in in_lead),
        "view_days": len(in_lead),
        "first_warning": min(warned, key=lambda f: f["issued"]) if warned else None,
        "detected_at_landing_km2": max((f["coverage_km2"] or 0 for f in seen_at_landing), default=None),
        "forecasts": forecasts,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--only", help="AOI id, e.g. PR-01")
    parser.add_argument("--event", help="one event id")
    parser.add_argument("--score-only", action="store_true")
    args = parser.parse_args()
    today = datetime.now(timezone.utc).date()

    data = json.loads(EVENTS.read_text(encoding="utf-8"))
    events = [e for e in data["events"] if (not args.only or e["aoi_id"] == args.only) and (not args.event or e["id"] == args.event)]
    if not args.score_only:
        if not (CDS_REPO / "scripts" / "local-sargassum-analyze.py").exists():
            print(f"coactive_data_service not found at {CDS_REPO}; set CDS_REPO", file=sys.stderr)
            return 1
        for event in events:
            run_event(event, today)

    previous = json.loads(RESULTS.read_text(encoding="utf-8")) if RESULTS.exists() else {"results": []}
    scored = {r["id"]: r for r in previous["results"]}
    for event in events:
        scored[event["id"]] = score(event, today)
    results = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "method": {
            "model": "CDS sargassum-analyze drift (CMEMS currents, no winds) on VIIRS NFAI detections",
            "detection": "VIIRS NFAI only (CMEMS cmems_obs-mob_glo_bgc_nrt_mr_viirs_P1D-i); production uses OLCI NFAI + MCI, whose archive only covers recent months",
            "lookback_days": LOOKBACK_DAYS, "lead_days": [LEAD_MIN, LEAD_MAX],
            "watch_pct": WATCH_PCT, "date_slack_days": DATE_SLACK_DAYS,
        },
        "results": [scored[e["id"]] for e in data["events"] if e["id"] in scored],
    }
    RESULTS.write_text(json.dumps(results, indent=1) + "\n", encoding="utf-8")
    counts: dict[str, int] = {}
    for r in results["results"]:
        counts[r["verdict"]] = counts.get(r["verdict"], 0) + 1
    print(f"Wrote {RESULTS.relative_to(ROOT)}: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
