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
