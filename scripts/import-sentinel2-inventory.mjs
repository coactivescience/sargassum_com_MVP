// Turn the CDS "all acquired products" CSV (Sentinel-2 L2A scenes held in S3) into
// public/data/validation/sentinel2-scenes.json: the dates with a 10 m scene over each AOI.
//
//   node scripts/import-sentinel2-inventory.mjs path/to/sargassum-all-acquired-products.csv
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_TO_AOI = {
  "Cancún Hotel Zone – Costa Mujeres – Isla Mujeres": "MX-QR-01",
  "PR South: Cabo Rojo – Guánica (Coactive pilot)": "PR-01",
  "PR South: Ponce – Guayanilla (power plants)": "PR-02",
};
const SCENE = /(S2[ABC])_MSIL2A_(\d{4})(\d{2})(\d{2})T\d{6}_N\d+_R\d+_(T\w{5})_/;

const csvPath = process.argv[2];
if (!csvPath) {
  console.error("usage: node scripts/import-sentinel2-inventory.mjs <csv>");
  process.exit(1);
}
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data", "validation", "sentinel2-scenes.json");

const [header, ...lines] = (await readFile(csvPath, "utf8")).trim().split(/\r?\n/);
const columns = header.split(",");
const siteCol = columns.indexOf("site");
const keyCol = columns.indexOf("object_key");
const scenes = {};
for (const line of lines) {
  const cells = line.split(",");
  const aoi = SITE_TO_AOI[cells[siteCol]];
  const match = cells[keyCol].match(SCENE);
  if (!aoi || !match) continue;
  const [, platform, y, m, d, tile] = match;
  const date = `${y}-${m}-${d}`;
  const byDate = (scenes[aoi] ??= {});
  (byDate[date] ??= { date, tiles: [], platforms: [] });
  if (!byDate[date].tiles.includes(tile)) byDate[date].tiles.push(tile);
  if (!byDate[date].platforms.includes(platform)) byDate[date].platforms.push(platform);
}

const result = {
  source: "CDS acquired Sentinel-2 L2A products (S3 inventory)",
  aois: Object.fromEntries(Object.entries(scenes).map(([aoi, byDate]) => [aoi, Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))])),
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(result, null, 1)}\n`);
for (const [aoi, list] of Object.entries(result.aois)) console.log(`${aoi}: ${list.length} scene dates, ${list[0].date} to ${list.at(-1).date}`);
