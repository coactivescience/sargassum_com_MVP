// Turns a CDS Sargassum release (schema "sargassum-vertical-v1", validated by
// sargassum-schema.js) plus its latest day record into the beach outlook the
// pages draw. Pure functions only, so tests run them under node.

export const STATUSES = Object.freeze({
  clear: { key: "clear", label: "Clear", note: "No mats expected on the sand. Good day to swim." },
  patchy: { key: "patchy", label: "Patchy", note: "Scattered mats on the sand. Most beaches swimmable." },
  heavy: { key: "heavy", label: "Heavy", note: "Thick mats along the shore. Expect closures and smell." },
});

/** Observed severity of a timeline day maps straight to a beach status. */
const SEVERITY_STATUS = { low: "clear", medium: "patchy", high: "heavy" };

/**
 * Forecast arrival odds (forecast.impact_by_day[].impact_pct) to a status.
 * Placeholder cut-offs until they are calibrated against PR-01 beachings.
 */
export const ODDS_THRESHOLDS = Object.freeze({ patchy: 20, heavy: 50 });

export const FREE_HORIZON_DAYS = 3;
export const PLUS_HORIZON_DAYS = 21;

export function statusFromSeverity(severity) {
  return STATUSES[SEVERITY_STATUS[severity] ?? "clear"];
}

export function statusFromOdds(oddsPct) {
  if (oddsPct >= ODDS_THRESHOLDS.heavy) return STATUSES.heavy;
  if (oddsPct >= ODDS_THRESHOLDS.patchy) return STATUSES.patchy;
  return STATUSES.clear;
}

export function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * @param release  validated sargassum-vertical-v1 payload
 * @param day      validated day record for the release's final timeline day
 */
export function buildOutlook(release, day) {
  const latest = release.timeline.at(-1);
  const impact = [...(day.forecast?.impact_by_day ?? [])].sort((a, b) => a.day - b.day);
  const days = impact.slice(0, PLUS_HORIZON_DAYS).map((entry) => {
    const odds = Math.round(entry.impact_pct);
    return { date: addDays(latest.date, entry.day), odds, status: statusFromOdds(odds) };
  });
  const peak = days.reduce((best, entry) => (best && best.odds >= entry.odds ? best : entry), null);
  const afterPeak = peak ? days.slice(days.indexOf(peak)) : [];
  const clearsOn = afterPeak.find((entry) => entry.status.key === "clear")?.date ?? null;
  return {
    siteId: release.meta.site_id,
    label: release.site.label,
    sourceRevision: release.meta.source_revision,
    today: {
      date: latest.date,
      status: statusFromSeverity(latest.severity),
      coverageKm2: latest.coverage_km2 ?? null,
      cloudCoverPct: latest.cloud_cover_pct ?? null,
      alertActive: latest.alert_active,
    },
    days,
    free: days.slice(0, FREE_HORIZON_DAYS),
    peak,
    clearsOn,
    hotspots: day.hotspots ?? [],
    drift: day.forecast?.drift_centroids ?? [],
  };
}

/** First forecast day at or over the alert rule, or null. */
export function nextArrival(days, thresholdPct) {
  return days.find((entry) => entry.odds >= thresholdPct) ?? null;
}

/**
 * Business crew plan from arrival odds. Volume and crew sizing are sample
 * assumptions (m³ per metre of beach at 100% odds, m³ one crew clears a day)
 * until resort partners give us measured haul-off volumes.
 */
export const CREW_ASSUMPTIONS = Object.freeze({ m3PerMetreAtFullOdds: 0.04, m3PerCrew: 6, maxCrews: 4 });

export function crewPlan(days, beachLengthM, { count = 5 } = {}) {
  return days.slice(0, count).map((entry) => {
    const volume = Math.round((entry.odds / 100) * beachLengthM * CREW_ASSUMPTIONS.m3PerMetreAtFullOdds);
    const crews = Math.min(CREW_ASSUMPTIONS.maxCrews, Math.max(1, Math.ceil(volume / CREW_ASSUMPTIONS.m3PerCrew)));
    return { ...entry, volumeM3: volume, volumeLabel: volume < 8 ? "Light" : `≈ ${volume} m³`, crews };
  });
}

/** Backtest an alert rule on a release timeline: separate episodes where arrival odds crossed it. */
export function countAlertEpisodes(timeline, thresholdPct) {
  let episodes = 0;
  let inside = false;
  for (const row of timeline) {
    const over = (row.arrival_probability_pct ?? 0) >= thresholdPct;
    if (over && !inside) episodes += 1;
    inside = over;
  }
  return episodes;
}
