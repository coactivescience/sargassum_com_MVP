import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { validateSargassumDay, validateSargassumRelease } from "../public/sargassum-schema.js";
import { addDays, buildOutlook, countAlertEpisodes, crewPlan, nextArrival, statusFromOdds, statusFromSeverity } from "../public/outlook.js";

const releasesDir = new URL("../public/data/releases/", import.meta.url);

test("severity and odds map to beach statuses", () => {
  assert.equal(statusFromSeverity("low").key, "clear");
  assert.equal(statusFromSeverity("medium").key, "patchy");
  assert.equal(statusFromSeverity("high").key, "heavy");
  assert.equal(statusFromOdds(19).key, "clear");
  assert.equal(statusFromOdds(20).key, "patchy");
  assert.equal(statusFromOdds(50).key, "heavy");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
});

const release = {
  meta: { site_id: "00000000-0000-4000-a000-000000000000", source_revision: "analyze-2026-11-10-2026-12-09" },
  site: { label: "Test beach" },
  timeline: [
    { date: "2026-12-08", severity: "low", arrival_probability_pct: 80, alert_active: true },
    { date: "2026-12-09", severity: "medium", coverage_km2: 2, cloud_cover_pct: 40, arrival_probability_pct: 10, alert_active: false },
  ],
};
const day = {
  hotspots: [{ lat: 17.5, lon: -66 }],
  forecast: { impact_by_day: [5, 30, 70, 40, 10].map((impact_pct, i) => ({ day: i + 1, impact_pct })) },
};

test("buildOutlook dates the forecast from the release's final day", () => {
  const outlook = buildOutlook(release, day);
  assert.equal(outlook.today.date, "2026-12-09");
  assert.equal(outlook.today.status.key, "patchy");
  assert.deepEqual(outlook.days.map((d) => d.date), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]);
  assert.deepEqual(outlook.free.map((d) => d.status.key), ["clear", "patchy", "heavy"]);
  assert.equal(outlook.peak.date, "2026-12-12");
  assert.equal(outlook.clearsOn, "2026-12-14");
});

test("business helpers find the arrival, size crews, and backtest the rule", () => {
  const { days } = buildOutlook(release, day);
  assert.equal(nextArrival(days, 70).date, "2026-12-12");
  assert.equal(nextArrival(days, 90), null);
  const plan = crewPlan(days, 640);
  assert.equal(plan.length, 5);
  assert.ok(plan.every((row) => row.crews >= 1 && row.crews <= 4));
  assert.equal(countAlertEpisodes(release.timeline, 70), 1);
});

test("every generated sample release is a valid CDS release with a valid latest day", async () => {
  const slugs = await readdir(releasesDir);
  assert.ok(slugs.length > 0, "run npm run sample-data first");
  for (const slug of slugs) {
    const payload = JSON.parse(await readFile(new URL(`${slug}/release.json`, releasesDir), "utf8"));
    assert.deepEqual(validateSargassumRelease(payload).errors, [], slug);
    const latest = payload.timeline.at(-1);
    const record = JSON.parse(await readFile(new URL(`${slug}/${latest.file}`, releasesDir), "utf8"));
    assert.deepEqual(validateSargassumDay(record, latest).errors, [], slug);
    assert.equal(buildOutlook(payload, record).days.length, 21, slug);
  }
});
