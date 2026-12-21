// Loads destinations and their Sargassum releases. Each release is validated
// against the CDS release model before anything is drawn from it; a release
// that fails validation shows as unavailable rather than as wrong data.
import { validateSargassumDay, validateSargassumRelease } from "./sargassum-schema.js";
import { buildOutlook } from "./outlook.js";

const RELEASES_BASE = "/data/releases";
const outlooks = new Map();
let destinationsPromise;

async function json(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

export function loadDestinations() {
  destinationsPromise ??= json("/data/destinations.json");
  return destinationsPromise;
}

export async function findDestination(slug) {
  return (await loadDestinations()).find((destination) => destination.slug === slug) ?? null;
}

/** Resolves to { outlook, sample } or { error }. */
export function loadOutlook(destination) {
  if (!outlooks.has(destination.slug)) {
    outlooks.set(destination.slug, (async () => {
      try {
        const releaseUrl = `${RELEASES_BASE}/${destination.slug}/release.json`;
        const release = await json(releaseUrl);
        const releaseCheck = validateSargassumRelease(release);
        if (!releaseCheck.ok) throw new Error(releaseCheck.errors.join("; "));
        const latest = release.timeline.at(-1);
        const day = await json(new URL(latest.file, new URL(releaseUrl, location.href)).href);
        const dayCheck = validateSargassumDay(day, latest);
        if (!dayCheck.ok) throw new Error(dayCheck.errors.join("; "));
        return { outlook: buildOutlook(release, day), release, sample: release.sample === true };
      } catch (error) {
        console.warn(`No outlook for ${destination.slug}:`, error);
        return { error };
      }
    })());
  }
  return outlooks.get(destination.slug);
}

/** Reported landings, drift-model results (absent until scripts/validate_drift.py has run) and Sentinel-2 scene dates. */
export async function loadValidation() {
  const optional = (url) => json(url).catch(() => null);
  const [events, results, scenes, s2] = await Promise.all([
    json("/data/validation/events.json"),
    optional("/data/validation/results.json"),
    optional("/data/validation/sentinel2-scenes.json"),
    optional("/data/validation/s2-checks.json"),
  ]);
  const byId = new Map((results?.results ?? []).map((result) => [result.id, result]));
  const s2ById = new Map((s2?.results ?? []).map((check) => [check.id, check]));
  return {
    events: events.events.map((event) => ({ ...event, result: byId.get(event.id) ?? null, s2: s2ById.get(event.id) ?? null })),
    s2Method: s2?.method ?? null,
    generated: results?.generated ?? null,
    method: results?.method ?? null,
    scenes: scenes?.aois ?? {},
  };
}

/** Model alert days for one destination: { index, day } for the chosen date (latest by default), or null if none published. */
export async function loadAlerts(slug, date) {
  try {
    const index = await json(`/data/alerts/${slug}/index.json`);
    const chosen = index.days.find((d) => d.date === (date ?? index.featured)) ?? index.days.at(-1);
    const day = await json(`/data/alerts/${slug}/days/${chosen.date}.json`);
    return { index, day };
  } catch {
    return null;
  }
}
