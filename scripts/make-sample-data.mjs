// Writes SAMPLE Sargassum releases for every destination, in the exact shape
// CDS sargassum-analyze publishes (schema "sargassum-vertical-v1"):
//
//   public/data/releases/<slug>/release.json         release payload
//   public/data/releases/<slug>/days/<date>.json     day record for the latest day
//
// Real releases from the CDS data pull replace these files one for one.
// Output is deterministic per slug and ends on today's date (UTC).

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateSargassumDay, validateSargassumRelease, SARGASSUM_SCHEMA } from "../public/sargassum-schema.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const releasesDir = join(root, "public", "data", "releases");
const TIMELINE_DAYS = 30;
const HORIZON_DAYS = 21;

const AOI_FILES = {
  "PR-01": "PR-01_cabo-rojo-guanica.geojson",
  "PR-02": "PR-02_ponce-guayanilla.geojson",
  "MX-QR-01": "MX-QR-01_cancun-hotel-zone.geojson",
};

function hash(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

function random(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleUuid(slug) {
  const hex = [0, 1, 2, 3].map((i) => hash(`${slug}:${i}`).toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const round = (value, places = 2) => Number(value.toFixed(places));
const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function aoiFor(destination) {
  if (destination.aoi_id) return JSON.parse(await readFile(join(root, "aois", AOI_FILES[destination.aoi_id]), "utf8"));
  const { lat, lon } = destination;
  return {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: { name: destination.name, sample: true },
      geometry: { type: "Polygon", coordinates: [[[lon - 0.1, lat - 0.1], [lon + 0.1, lat - 0.1], [lon + 0.1, lat + 0.1], [lon - 0.1, lat + 0.1], [lon - 0.1, lat - 0.1]]] },
    }],
  };
}

/** Two arrival waves over 21 days, sized per destination, like a bloom passing and a second one following. */
function impactByDay(rand) {
  const first = { amp: 10 + rand() * 75, center: 1 + rand() * 4, width: 1.5 + rand() * 2 };
  const second = { amp: 10 + rand() * 70, center: 9 + rand() * 6, width: 1.5 + rand() * 2.5 };
  const base = 3 + rand() * 8;
  return Array.from({ length: HORIZON_DAYS }, (_, i) => {
    const day = i + 1;
    const wave = (w) => w.amp * Math.exp(-(((day - w.center) / w.width) ** 2));
    return { day, impact_pct: round(Math.min(95, base + wave(first) + wave(second) + rand() * 4), 1) };
  });
}

function severityFor(coveragePct) {
  return coveragePct >= 1.2 ? "high" : coveragePct >= 0.4 ? "medium" : "low";
}

async function build(destination, today) {
  const rand = random(hash(destination.slug));
  const siteId = sampleUuid(destination.slug);
  const sourceRevision = `analyze-${addDays(today, -(TIMELINE_DAYS - 1))}-${today}`;
  const impact = impactByDay(rand);
  const peakImpact = impact.reduce((a, b) => (b.impact_pct > a.impact_pct ? b : a));

  // Hotspots upstream (east/south-east), drifting west toward the beach.
  const spotCount = 12 + Math.floor(rand() * 30);
  const origin = { lat: destination.lat - 0.4 - rand() * 0.6, lon: destination.lon + 1.2 + rand() * 1.8 };
  const hotspots = Array.from({ length: spotCount }, () => ({
    lat: round(origin.lat + (rand() - 0.5) * 1.2, 4),
    lon: round(origin.lon + (rand() - 0.5) * 2.0, 4),
    weight: round(0.2 + rand() * 2, 2),
    coastal_arrival_prob: round(rand() * peakImpact.impact_pct, 1),
  }));
  const driftCentroids = Array.from({ length: HORIZON_DAYS + 1 }, (_, day) => {
    const t = day / HORIZON_DAYS;
    return { day, lat: round(origin.lat + (destination.lat - origin.lat) * t + Math.sin(t * Math.PI) * 0.15, 4), lon: round(origin.lon + (destination.lon - origin.lon) * t, 4) };
  });

  const timeline = Array.from({ length: TIMELINE_DAYS }, (_, i) => {
    const date = addDays(today, i - (TIMELINE_DAYS - 1));
    const isLatest = i === TIMELINE_DAYS - 1;
    const coveragePct = isLatest ? round(impact[0].impact_pct / 40, 3) : round(Math.max(0, 0.6 + Math.sin(i / 4 + rand()) * 0.7 + (rand() - 0.5) * 0.4), 3);
    const cloud = round(20 + rand() * 70, 1);
    const arrival = isLatest ? peakImpact.impact_pct : round(Math.max(0, 20 + Math.sin(i / 5) * 35 + rand() * 20), 1);
    return {
      date,
      severity: severityFor(coveragePct),
      coverage_pct: coveragePct,
      coverage_km2: round(coveragePct * 4.5, 1),
      valid_pct: round(100 - cloud, 1),
      cloud_cover_pct: cloud,
      nfai_mean: null,
      mci_mean: null,
      arrival_probability_pct: arrival,
      coastal_impact_pct: isLatest ? impact[6].impact_pct : round(arrival * 0.4, 1),
      days_until_peak_impact: isLatest ? peakImpact.day : null,
      trend: i === 0 ? "baseline" : "stable",
      data_quality: cloud > 70 ? "poor" : cloud > 45 ? "fair" : "good",
      alert_confidence: "medium",
      hotspot_count: isLatest ? hotspots.length : Math.floor(rand() * 40),
      alert_active: arrival >= 70,
      origin_region: "Eastern Caribbean approach",
      file: `days/${date}.json`,
    };
  });

  const latest = timeline.at(-1);
  const peak = timeline.reduce((a, b) => (b.coverage_pct > a.coverage_pct ? b : a));
  const release = {
    schema: SARGASSUM_SCHEMA,
    sample: true,
    meta: { application_key: "sargassum", site_id: siteId, source_revision: sourceRevision, aoi_id: destination.aoi_id },
    site: { id: siteId, label: destination.name },
    detection_method: "sample",
    aoi: await aoiFor(destination),
    approach_zone: null,
    timeline,
    summary: {
      days: timeline.length,
      first_date: timeline[0].date,
      last_date: latest.date,
      alert_days: timeline.filter((row) => row.alert_active).length,
      severity_days: Object.fromEntries(["low", "medium", "high"].map((s) => [s, timeline.filter((row) => row.severity === s).length])),
      peak: { date: peak.date, coverage_pct: peak.coverage_pct },
    },
    latest: { ...latest },
  };
  const day = {
    date: latest.date,
    sample: true,
    severity: latest.severity,
    hotspots,
    forecast: {
      model: "sample",
      arrival_probability_pct: peakImpact.impact_pct,
      days_until_peak_impact: peakImpact.day,
      impact_by_day: impact,
      drift_centroids: driftCentroids,
    },
  };

  for (const [what, result] of [["release", validateSargassumRelease(release, { siteId })], ["day", validateSargassumDay(day, latest)]]) {
    if (!result.ok) throw new Error(`${destination.slug} ${what} is invalid: ${result.errors.join("; ")}`);
  }
  return { release, day };
}

const destinations = JSON.parse(await readFile(join(root, "public", "data", "destinations.json"), "utf8"));
const today = new Date().toISOString().slice(0, 10);
await rm(releasesDir, { recursive: true, force: true });
for (const destination of destinations) {
  const { release, day } = await build(destination, today);
  const dir = join(releasesDir, destination.slug);
  await mkdir(join(dir, "days"), { recursive: true });
  await writeFile(join(dir, "release.json"), `${JSON.stringify(release, null, 2)}\n`);
  await writeFile(join(dir, release.latest.file), `${JSON.stringify(day, null, 2)}\n`);
}
console.log(`Wrote sample releases for ${destinations.length} destinations ending ${today}.`);
