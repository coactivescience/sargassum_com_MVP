// Leaflet maps (Leaflet is a global from vendor/leaflet.js).
// - Overview: each destination coloured by today's status, the satellite-monitored
//   AOIs, detected patches at sea, and their forecast drift toward the coast.
// - Beach: one destination's monitored AOI with today's patches and drift.
const COLORS = { clear: "#5fb5b0", patchy: "#d9a93a", heavy: "#b4471f", outline: "#062502", spot: "#c98a1a", aoi: "#cce8ba" };
const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";

function baseMap(element, options = {}) {
  const L = window.L;
  const map = L.map(element, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, ...options });
  L.tileLayer(TILES, { maxZoom: 16, attribution: "Tiles &copy; Esri" }).addTo(map);
  return map;
}

function drawAoi(map, release, destination) {
  return window.L.geoJSON(release.aoi, {
    style: { color: COLORS.outline, weight: 1.5, fillColor: COLORS.aoi, fillOpacity: 0.55, dashArray: "6 4" },
  }).bindTooltip(`${destination.aoi_id} · ${destination.name} · satellite-monitored`).addTo(map);
}

function drawDrift(map, outlook) {
  const L = window.L;
  L.polyline(outlook.drift.map((point) => [point.lat, point.lon]), { color: COLORS.outline, weight: 1.5, opacity: 0.45, dashArray: "4 5" }).addTo(map);
  for (const spot of outlook.hotspots) {
    L.circleMarker([spot.lat, spot.lon], { radius: 2, stroke: false, fillColor: COLORS.spot, fillOpacity: 0.75 }).addTo(map);
  }
}

function drawDestination(map, destination, outlook) {
  const status = outlook.today.status;
  return window.L.circleMarker([destination.lat, destination.lon], { radius: 7, color: COLORS.outline, weight: 2, fillColor: COLORS[status.key], fillOpacity: 1 })
    .bindTooltip(`${destination.name} · ${status.label}`)
    .addTo(map);
}

export function drawOverviewMap(element, entries) {
  const map = baseMap(element);
  const points = entries.map(({ destination }) => [destination.lat, destination.lon]);
  if (points.length) map.fitBounds(points, { padding: [32, 32] });
  else map.setView([19, -75], 4);

  for (const { destination, outlook, release } of entries) {
    if (!outlook) continue;
    if (destination.aoi_id) drawAoi(map, release, destination);
    drawDrift(map, outlook);
    drawDestination(map, destination, outlook)
      .on("click", () => window.dispatchEvent(new CustomEvent("navigate", { detail: `/beach/${destination.slug}` })));
  }
  return map;
}

export function drawBeachMap(element, { destination, outlook, release }) {
  const map = baseMap(element, { dragging: true, zoomControl: true });
  // Leaflet needs a view before vector layers are added.
  map.fitBounds(window.L.geoJSON(release.aoi).getBounds(), { padding: [20, 20] });
  drawAoi(map, release, destination);
  drawDrift(map, outlook);
  drawDestination(map, destination, outlook);
  return map;
}
