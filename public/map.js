// Leaflet maps (Leaflet is a global from vendor/leaflet.js).
// - Overview: each destination coloured by today's status, the satellite-monitored
//   AOIs, detected patches at sea, and their forecast drift toward the coast.
// - Beach: one destination's monitored AOI with today's patches and drift.
const COLORS = { clear: "#5fb5b0", patchy: "#d9a93a", heavy: "#b4471f", outline: "#062502", spot: "#c98a1a", aoi: "#cce8ba" };
// Alert layers use distinct hues so radius, landings, barriers, patches and drift don't blend together.
// Keep in step with the .map-key rules in app.css.
const ALERT_COLORS = { radius: "#6a2c91", landing: "#d7191c", barrier: "#1f6fd1", patch: "#e8890c", path: "#1f2d3a" };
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

export function drawBeachMap(element, { destination, outlook, radiusKm }) {
  const L = window.L;
  const map = baseMap(element, { dragging: true, zoomControl: true });
  const center = L.latLng(destination.lat, destination.lon);
  // Leaflet needs a view before vector layers are added.
  if (radiusKm) map.fitBounds(center.toBounds(radiusKm * 2000), { padding: [20, 20] });
  else map.setView(center, 12);
  if (radiusKm) {
    L.circle(center, { radius: radiusKm * 1000, color: ALERT_COLORS.radius, weight: 2.5, fillColor: ALERT_COLORS.radius, fillOpacity: 0.1 })
      .bindTooltip(`Arrival radius: ${radiusKm} km from ${destination.name}`).addTo(map);
  }
  drawDestination(map, destination, outlook);
  return map;
}

// Alert map: the model's own outputs for one day. Layers are added by plan, so each
// package sees what it pays for: radius and site for everyone, drift from Plus,
// landing points and barrier (interception) points from Business.
export function drawAlertMap(element, { destination, aoi, record, radiusKm, layers }) {
  const L = window.L;
  const map = baseMap(element, { dragging: true, zoomControl: true });
  const bounds = L.latLngBounds([[destination.lat, destination.lon]]);
  if (aoi) bounds.extend(L.geoJSON(aoi).getBounds());
  // Frame everything this plan can see: the radius, and the landing and barrier points.
  if (radiusKm) bounds.extend(L.latLng(destination.lat, destination.lon).toBounds(radiusKm * 2000));
  if (layers.landing) {
    for (const p of [...(record.cleanup?.beach_sites ?? []), ...(record.cleanup?.interception_points ?? [])]) bounds.extend([p.lat, p.lon]);
  }
  map.fitBounds(bounds.pad(0.1));
  if (aoi) L.geoJSON(aoi, { style: { color: COLORS.outline, weight: 1.5, fillColor: COLORS.aoi, fillOpacity: 0.35, dashArray: "6 4" } }).addTo(map);
  if (radiusKm) {
    L.circle([destination.lat, destination.lon], { radius: radiusKm * 1000, color: ALERT_COLORS.radius, weight: 2.5, fillColor: ALERT_COLORS.radius, fillOpacity: 0.08 })
      .bindTooltip(`Arrival radius: ${radiusKm} km from ${destination.name}`).addTo(map);
  }
  if (layers.drift) {
    for (const spot of record.hotspots) {
      L.circleMarker([spot.lat, spot.lon], { radius: Math.max(2, Math.min(8, Math.sqrt(spot.area_km2))), stroke: false, fillColor: ALERT_COLORS.patch, fillOpacity: 0.7 })
        .bindTooltip(`Detected patch ${spot.id}: ${spot.area_km2} km², ${spot.aoi_arrival_prob}% reaches the site`).addTo(map);
    }
    for (const path of record.forecast.sample_trajectories ?? []) {
      L.polyline(path.path.map((p) => [p.lat, p.lon]), { color: ALERT_COLORS.path, weight: 2, opacity: 0.8, dashArray: "4 5" })
        .bindTooltip(`Drift of ${path.hotspot_id}: ${path.aoi_arrival_prob}% reaches the site`).addTo(map);
    }
  }
  if (layers.landing) {
    for (const site of record.cleanup?.beach_sites ?? []) {
      L.circleMarker([site.lat, site.lon], { radius: 6, color: COLORS.outline, weight: 1.5, fillColor: ALERT_COLORS.landing, fillOpacity: 0.9 })
        .bindTooltip(`Landing point #${site.rank}: ${site.arrival_date}, ${site.expected_wet_tonnes[0]}–${site.expected_wet_tonnes[1]} t`).addTo(map);
    }
    for (const point of record.cleanup?.interception_points ?? []) {
      L.circleMarker([point.lat, point.lon], { radius: 6, color: COLORS.outline, weight: 1.5, fillColor: ALERT_COLORS.barrier, fillOpacity: 0.95 })
        .bindTooltip(`Barrier point #${point.rank}: ${point.share_of_arrivals_pct}% of arrivals pass here, ${point.hours_before_arrival} h before landing`).addTo(map);
    }
  }
  L.circleMarker([destination.lat, destination.lon], { radius: 7, color: COLORS.outline, weight: 2, fillColor: "#ffffff", fillOpacity: 1 })
    .bindTooltip(destination.name).addTo(map);
  return map;
}
