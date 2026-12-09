# Sargassum Outlook AOIs — CDS site onboarding

One GeoJSON per AOI, WGS84, one Polygon each. In CDS an AOI is a
`platform.sites` row: the polygon is the row's `geometry`, and the site is
enabled for the `sargassum` application through `platform.site_applications`.

| AOI | File | Why | Span (deg) |
| --- | --- | --- | --- |
| PR-01 Cabo Rojo – Guánica | `PR-01_cabo-rojo-guanica.geojson` | Coactive pilot, 112 days ≥50% covered, 6 model-current cells | 0.39 x 0.25 |
| PR-02 Ponce – Guayanilla | `PR-02_ponce-guayanilla.geojson` | Power-plant intakes, 112 days ≥50% covered, inside UP-02 | 0.34 x 0.22 |
| MX-QR-01 Cancún Hotel Zone | `MX-QR-01_cancun-hotel-zone.geojson` | Resort coast in a second country, 107 days ≥50% covered | 0.22 x 0.18 |

## Notes for the data pull

- Polygons straddle the coast on purpose, like
  `testdata/sargassum/puerto-rico/puerto-rico-south-coast-aoi.geojson`:
  detection masks land plus a 2-pixel coastal buffer, so a thin coastal strip
  would leave no OLCI pixels inside the AOI.
- All spans are well under the container's 3.0° `MAX_AOI_SPAN_DEGREES`.
- No `metadata.sargassum.acquisition_bounds` is set; the container widens the
  AOI for currents and winds itself. Add one later if the drift region needs to
  reach further upstream (e.g. UP-02 for PR-02).
- One `sargassum-acquire` / `sargassum-analyze` job may span at most 31 days
  (`SARGASSUM_MAX_ACQUISITION_DAYS`), so a 2-year backfill is ~24 monthly
  windows per AOI.
- The website consumes the `sargassum-vertical-v1` release produced by
  `sargassum-analyze` (release JSON plus one dated day file per timeline row).
