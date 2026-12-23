# TSIRD Project State

Public review candidate for Kiremt 1991–2026 uses evidence 9b4b786efc72. See [publication standard](TSIRD_PUBLIC_REVIEW.md). Scientific approval remains pending.

## Inspected baseline and release state

Inspected **2026-09-08** against [fikrukidane/tsird-atlas](https://github.com/fikrukidane/tsird-atlas). This records repository state, not a new live operational acceptance test. It supersedes the earlier context snapshot that identified v0.2.2 and planned Phase 3 search.

| Evidence | State at inspection |
| --- | --- |
| GitHub `main` | [`8848d9d743e6f2cb97f50e0b214b2c85d3eeb169`](https://github.com/fikrukidane/tsird-atlas/commit/8848d9d743e6f2cb97f50e0b214b2c85d3eeb169), 2026-03-27: `chore: remove backup files, update gitignore for public release`. |
| Highest version tag | `v1.0.0`, resolving to commit `70e68e360e0ba229225e350b9e8bdd8bb24f431d`, the 2026-03-07 Phase 3/cartography merge. Main is four commits ahead. |
| In-repository release description | [v1.0.0 — First Production Release](releases/v1.0.0.md), dated 2026-03-07. |
| GitHub latest formal Release | [v0.3.0 — Search & Zoom for Tigray Woredas and Tabias](https://github.com/fikrukidane/tsird-atlas/releases/tag/v0.3.0), published 2026-03-04; tag resolves to `4bfbde5c2a689a265eed6cff5b32e55dcc5d41b2`. Confirmed through GitHub's `/releases/latest` API. |

These are different records: current main is **post-v1.0.0 code**, while GitHub's latest formal Release remains v0.3.0. Do not describe main as v0.2.2, equate it with the v1.0.0 tag, or infer a newer formal release. Registry title `TSIRD Atlas v2.0`, registry `version: 1.0`, frontend package version `0.1.0`, and edge `/map/version` value `0.1.0` are separate embedded labels, not evidence of another atlas release.

### Changes after the v1.0.0 tag

| Commit | Change |
| --- | --- |
| `2285bab` | Removes production localhost/device-app triggers from the frontend; adds a release guard script. |
| `d21ab55` | Corrects `MS_MAPFILE_PATTERN` to `MS_MAP_PATTERN` in MapServer configuration. |
| `c1edfbe` | Documents the FCGI recycle failure and fix as Lesson 7 / Problem #13. |
| `8848d9d` | Removes backup files and updates ignore rules for public release. |

## Implemented state

See [master context](TSIRD_MASTER_CONTEXT.md) for source paths and request flow.

- Phase 3 search is implemented: FastAPI/PostGIS bilingual Woreda/Tabia lookup, zoom-to-bbox, and orange bbox highlight. The active frontend has moved beyond the static JSON search described by the formal v0.3.0 Release.
- Navigator overview, full zoom, distance/area tools, persistent Display Settings, temporal controls, TOC and legend behavior, scale handling, and GetFeatureInfo are present in the active scripts.
- Cartography includes Tigray zone-based Woreda styling, bilingual Woreda/Tabia labels, Ethiopia hierarchy, Eritrea admin layers, and DEM/slope classifications.
- Dynamic drought evidence views select retained source observations by their
  observation period. A local post-load synchronization step keeps the native
  raster and Tabia layer on that same run, while historical backfills are
  retained without taking over the current native-raster path.
- Compose defines `tsird-postgis`, `tsird-mapserver`, `tsird-web`, `tsird-api`, `tsird-etl`, and `tsird-edge`. Jupyter is historical context, not a current Compose service.
- Local-only Drought Intelligence development adds a controlled internal
  runner and six bounded, active local n8n schedules: calendar-aware CHIRPS
  final-month discovery/refresh, CHIRPS rapid probe, NDVI and SWI metadata
  probes, provider-gated WaPOR refresh, and monthly capacity inventory. LST,
  Outlook, and forecast studies remain inactive pending separate data
  contracts. The final CHIRPS workflow first checks at most six completed
  calendar months and only downloads a new final raster when it is both
  available upstream and absent from the retained evidence store; the prior
  validated current raster remains in place on an unavailable or failed run.
  WaPOR T
  supplies agricultural water-use / crop-activity context, not crop extent,
  yield, drought, or food-security status. A fixed runner endpoint also
  performs read-only local drought-storage inventories; it has no archive or
  deletion capability. They are not production services or production schedules. The
  local `/map/drought/control/` dashboard is likewise read-only: it exposes
  redacted source/runner/storage status through the API but does not connect to
  n8n's database or expose n8n workflow controls. The development UI has
source-specific WMS evidence maps and per-Tabia retained
observation history. Current Copernicus source items are explicitly
`degraded` for freshness and are not published as drought or food-security
layers.
- Development rainfall history has a separate list and run-specific API
  contract. `latest` is ordered by source-observation date (then established
  seasonal scope), not local import time; selected historical snapshots are
  explicitly archived observations rather than as-issued forecasts or model
  backtests.
- The local control snapshot also exposes a read-only Seasonal Agricultural
  Stress & Response Priority evidence-readiness gate. It reports aggregate run
  status, freshness, coverage, boundary compatibility, and static baseline
  years; it has no scoring or publication path. A draft decision matrix remains
  blocked while core evidence is stale, degraded, incomplete, or lacks a
  reviewed seasonal baseline.
- The local-only historical Priority Replay runner reads the active Model Studio
  draft and produces January--August 2026 draft, Tabia-level plausibility
  snapshots from retained CHIRPS and static population/cropland/accessibility
  context. Each result retains its threshold trace and planning cue. It is not
  scheduled, is never published automatically, and is not a forecast,
  allocation, IPC phase, or food-security classification.
- Model Studio includes a separate, client-side Scenario Laboratory over a
  fixed 16-case candidate-review shortlist and retained August 2026 evidence.
  Its controls are unsaved and require an explicit local-confounder review
  state before showing a discussion signal; they cannot alter Priority Replay,
  save configuration, issue a priority class, or make a forecast/allocation
  recommendation.
- The immediate model workflow is documented historical calibration review,
  not an automated replay schedule. Reviewers compare January--August 2026
  draft results, retained evidence, and optional provider-native FEWS NET
  context before an administrator saves a revised Model Studio draft. A
  three-month operational draft remains blocked on validated NDVI/WaPOR
  baselines, an approved seasonal-outlook contract, versioned decision
  snapshots, and practitioner review.
- A fixed local, metadata-only availability preflight found that the configured
  NDVI catalogue has 2016--2025 coverage for every calendar month, while
  matching WaPOR T/AETI entries begin in 2018. Thus 2018--2025 is the shared
  candidate range for expert baseline-method review. The project sponsor
  recorded it as a provisional, reviewable eight-year candidate on 2026-09-14.
  The manual fixed 2018--2025 candidate-history retrieval completed on
  2026-09-14 with 96 monthly slots. It produced 8,952 quality-approved
  Tabia-month candidate-reference rows for each of NDVI and WaPOR (24 rows per
  indicator excluded by the quality/coverage rule). It has no schedule, does
  not publish a layer, and cannot alter Priority Replay. The resulting
  same-calendar-month reference remains review-required, not a valid operational
  baseline. The first bounded candidate is a 27-file technical pilot across
  2018/2021/2025 and February/August/November, documented with mandatory
  review/stop criteria. The corrected strict-month pilot completed on
  2026-09-14 and remains review-only; it did not create a baseline or change
  Priority replay.
- FEWS NET public acute-food-insecurity classifications are retained in local
  development as provider-issued Ethiopia native-FSC context for January,
  February, April, June and July 2026. The Priority workspace can select an
  issue and show it separately or as an outline comparison with the historical
  Tabia replay. A selected Tabia receives only its intersecting provider area
  details; no class is transferred to the Tabia, no crosswalk exists, and the
  provider data has no score impact. The local n8n weekly Monday availability
  check identifies possible future releases but cannot automatically retain
  any provider geometry.
- Production-release preparation is local-only. The repository now has a
  compact release manifest/validator and a builder for retained API summaries,
  latest retrospective replay geometry and provider-native FEWS NET geometry.
  The first local staging release is checksum-validated but deliberately not
  approved or served. Separate API release-reader routes return 404 until a
  future publisher writes an approved current-release pointer to a narrowly
  mounted release root. A tracked production Compose overlay specifies that
  narrow read-only release mount, and a documented two-account SFTP/forced-
  command activation design preserves the separation from development n8n. A
  separate host-side preflight checks only the previously inventoried host's
  release-time capacity, Compose shape, running API and read-only mount; it
  does not repeat the VPS inventory or mutate the host.
  Public replay packaging sanitizes development action/priority/rule fields
  into neutral C1--C4 retrospective draft codes with retained evidence values;
  the validator rejects operational planning wording or those internal fields.
  A separate read-only public-release acceptance script verifies the deliberate
  no-release state locally and will verify the activated viewer, manifest
  assets, and public replay boundary after a future promotion.
  No VPS inventory was repeated. On 2026-09-16, two restricted VPS release
  accounts and their ingress/serving paths were provisioned and boundary-tested:
  one account is SFTP-only to the ingress directory, and the other accepts only
  the forced `activate <release-id>` command. A tracked, inactive local n8n
  publisher template uses those distinct roles but has not been imported or
  credential-configured. The publisher script is forced to Unix line endings
  through `.gitattributes`, because it executes inside a Linux container even
  when staged from a Windows checkout.
  The repository now also defines an automatic indicator-evidence package and
  a separate nested production pointer. Only source-derived Tabia evidence
  summaries and fixed display-ready native-grid TIFF derivatives that pass
  technical checks can use it; Priority Replay, FEWS NET, model configuration
  and source archives cannot. Its n8n schedule and VPS wrapper
  deployment remain an operational step, not evidence of automatic production
  publication already occurring.
  The tracked automatic-publisher template now provides the missing narrow
  n8n path: it checks all six fixed retained-evidence streams and six
  display-ready raster checksums, skips unchanged evidence using a persistent
  fingerprint, and can invoke only the existing `activate-indicators` forced
  command. It remains inactive pending the documented local end-to-end
  rehearsal and one read-only raster-folder mount into n8n.
  An October 10 local operational audit found that the previous development
  stack had stopped after an API environment regression and that the retained
  n8n schedules could no longer reach the internal runner. The active TSIRD
  workflows were paused during recovery. This is operational evidence, not a
  claim that historical schedule templates were healthy or that production
  publication has resumed. The recovery branch adds a per-source freshness
  contract, a forward-only automatic-indicator pointer guard and an external
  public freshness monitor; all remain subject to local verification and the
  required controlled end-to-end rehearsal before reactivation.
  A tagged-source
  GitHub Actions workflow publishes the three prebuilt serving images (web, API
  and edge) to GHCR only for an explicit `tsird-drought-v*` tag or manual
  dispatch. The intended VPS configuration pins the generated SHA image tags;
  the first candidate tag, `tsird-drought-v0.1.0-rc.1` at
  `1f88ef7f9ec7af4cdbcd5fffd56fd81e5a03df83`, completed its three-image GHCR
  build successfully on 2026-09-16. This is a CI-only rehearsal: no VPS
  deployment, production data release or public activation followed.
- A subsequent, explicitly approved public data release was staged from the
  local n8n mount and activated on the VPS at `2026-09-17T03:42:03Z`:
  `2026-09-17T032845Z`. It contains 18 checksum-validated, sanitised assets:
  the compact Tabia evidence workspace summary, January--August 2026 retained
  replay snapshots, and January/February/April/June/July 2026 provider-native
  FEWS NET issue geometries. It advanced only the narrow public
  `current.json` pointer; it did not transfer raw rasters, mount development
  n8n data, run ETL, or alter the priority model. The rollback predecessor is
  `2026-09-16T225513Z`. Public browser checks confirmed the approved Drought
  Intelligence workspace and the public Priority Review controls after
  activation.
- The `/map/` proxy contract remains active, including `/map/ogc` and `/map/api/gazetteer`. Public URLs in release notes are documented deployment targets, not availability checks performed here.
- The production public-drought route design adds a searchable per-Tabia
  approved-evidence workspace to the release package and production-only static
  entry-document overlays. This lets production retain the public
  `/map/drought/`, `/priority/`, `/scenario/`, and `/model/` route structure
  without exposing development APIs, raw rasters, n8n state, pipeline controls,
  or model configuration. The already-activated release `2026-09-17T032845Z`
  includes the six retained indicator summaries. The public workspace may
  present each released stream, its recorded source/run context, searchable
  Tabia detail, and links to retained replay/FEWS NET context; it must not
  silently substitute live development endpoints or raw artifacts.
- The public-development parity contract is recorded in
  [public-development-parity-contract.md](drought/public-development-parity-contract.md).
  The implementation branch replaces the reduced public viewer with the shared
  Atlas shell and Drought Dashboard, backed only by approved-release adapter
  routes. It also restores the familiar route hierarchy for the public release,
  Priority Review, Scenario Laboratory and Model information. This is branch
  state pending review and deployment; it must not be described as live until
  the corresponding immutable images and production overlay have been applied.
- The controlled Experimental Outlook prototype is documented separately in
  [public-experimental-outlook-prototype.md](drought/public-experimental-outlook-prototype.md).
  It is intentionally synthetic, Woreda-shaped and review-only; it is not an
  approved evidence release, provider forecast, or operational decision
  product. Its deployment branch must deny development APIs and the mutable
  Model, Scenario and Pipeline-Control routes before it can be described as
  production-ready.
- Stage-1 public-performance implementation is branch state pending review and
  deployment. It adds a release-ID geometry descriptor and immutable gzip
  sidecars, a public Tabia-boundary fallback that never calls the unavailable
  development boundary API, revalidated release pointers, dynamic gzip
  fallback, cached on-demand indicator loading, and active-source freshness
  labels. Large JSON sidecars are validator-required and the budget now
  includes render-blocking third-party critical transfer. Its production
  Compose overlay substitutes a generated Atlas registry and MapServer vector
  include that omit development-only drought layers; a post-deploy WMS renderer
  check is required before treating that overlay as live.

### Registry inventory

Static counts from [ui/web/data/atlas-registry.json](../ui/web/data/atlas-registry.json) at the baseline commit:

| Item | Count |
| --- | ---: |
| Categories | 12 |
| Layer definitions | 62 |
| Definitions marked published | 59 |
| Vector definitions | 38 |
| External WMS raster definitions | 16 |
| Other raster definitions | 6 |
| XYZ basemaps | 2 |

The last four rows partition all 62 definitions, including unpublished entries. `ethiopia_hillshade`, `ethiopia_cia_basemap`, and `ethiopia_language` are marked unpublished. These are **registry counts**, not a count of advertised WMS layers, visible TOC entries, or successfully rendered datasets.

## Known limits and remaining work

- Live containers, production availability, map rendering, bilingual search results, and external WMS availability were not tested in this documentation inspection. Historical reports of stability remain historical evidence.
- A complete deployment requires external spatial data, populated PostGIS tables, and local credentials. `db/init/` does not create/populate the gazetteer tables. Existing credential-like defaults or placeholders in tracked configuration must not be treated as valid deployment credentials or copied into new documentation.
- API `/health` returns a static OK response without checking database access. Gazetteer database errors are logged and returned as an empty result list, so HTTP 200 or no matches alone does not prove working search.
- Several README/phase examples are stale: Jupyter, static search, registry paths, ETL script paths, and absolute localhost WMS guidance must be checked against active code. The main mapfile includes `vectors_gold.map`; the alternate publication includes are not selected by it.
- The repository has focused validation scripts and Compose healthchecks, but `ui/web/package.json` has only a placeholder npm test command. No complete automated test suite is established by this checkout.
- README lists incremental orchestration and raster pipeline integration as in progress, and real-time incremental updates/full WCS configuration as unimplemented. Treat these as recorded backlog statements, not new commitments. Phase 3 search must no longer be presented as the next unimplemented milestone. No subsequent milestone is established by this inspection.

## Verification and development checks

Inspection covered GitHub main/history, local tag targets, GitHub's latest Release API, Compose/Dockerfiles, active HTML/JavaScript, registry JSON, API SQL, MapServer configuration/includes, database initialization, and release/troubleshooting notes. Registry counts were computed from JSON. Documentation validation checks local links and whitespace; no application code is changed.

For future changes, run only the checks relevant to the change and record actual outcomes. From the repository root:

```bash
git diff --check
# Registry changes; requires Python 3 and PyYAML:
python3 tools/validate_registry.py ui/web/data/atlas-registry.json
# Served frontend changes and before tagging releases:
bash scripts/check-no-localhost-in-production.sh
```

With an intentionally configured local stack on port 18080, read-only smoke requests include:

```bash
curl -fI http://localhost:18080/map/
curl -fsS http://localhost:18080/map/data/atlas-registry.json
curl -fsS 'http://localhost:18080/map/ogc?SERVICE=WMS&REQUEST=GetCapabilities'
curl -fsS 'http://localhost:18080/map/api/gazetteer?q=Adwa'
```

Inspect capabilities contents and actual map rendering, not merely HTTP status. Search checks need known populated English/Tigrinya records and correct bbox zoom/highlight. UI changes also need browser checks of the `/map/` entry point and affected controls. Data-changing ETL runs and production deployments require separate task scope; this documentation refresh does not perform them.
