# TSIRD DEV State-of-the-Platform Inventory

**Audit date:** 2026-09-20 (audit window approx. 14:05–14:40 UTC)
**Scope:** local DEV environment on the development workstation only. No production host, VPS, or production data was touched.
**Mode:** read-only. The only write is this file, on branch `docs/dev-state-inventory-2026-09-20`, created from `drought-intelligence-foundation` @ `1f73a3d`.
**Secrets:** all credential values are redacted. Variables are named, never valued.

## How to read this document

Every statement carries one tag:

| Tag | Meaning |
| --- | --- |
| **VERIFIED** | Observed directly. Evidence (file path, command, or HTTP request) is given. |
| **INFERRED** | Derived from verified evidence by stated reasoning. Not directly observed. |
| **UNKNOWN** | Not observable with the access available in this audit. |

### Access available in this audit (and its limits)

- **VERIFIED:** Read access to the repository folder `C:\docker\projects\tsird-atlas` through a Linux shell on the workstation (mounted as `~/mnt/tsird-atlas`). That shell has **no `docker`, `psql`, `gdalinfo`, or `rasterio`**. Evidence: `which docker psql gdalinfo` returned nothing; `import rasterio` failed.
- **VERIFIED:** Read-only HTTP GET access to the running edge at `http://localhost:18080/map/` through the desktop browser pane (same-origin `fetch`). No POST, PUT, or DELETE request was issued.
- **VERIFIED:** n8n answers at `http://localhost:5678`, but every REST call returned `401 Unauthorized` and redirected to `/signin`. The audit did not sign in (entering credentials is outside scope).
- Consequence: `docker compose ps/config`, `psql` catalogue queries, `n8n export:workflow`, and n8n execution history could **not** be run. Where the task asks for them, this document reports **UNKNOWN** and substitutes the closest read-only evidence (Compose files, SQL migrations, a Sept 8 `pg_dump`, live API responses, tracked workflow JSON, on-disk runner receipts).

### Critical finding about code provenance (read first)

- **VERIFIED:** The primary checkout is on branch `drought-intelligence-foundation` @ `1f73a3d`. `origin/main` is at `ec1f877` (Merge PR #23). `1f73a3d` is an ancestor of `origin/main`, and `origin/main` is **51 commits ahead**. Evidence: `git log --oneline HEAD..origin/main | wc -l` → 51; `git merge-base --is-ancestor HEAD origin/main` → true.
- **VERIFIED:** The **running** stack serves code that is newer than the primary checkout. The live API OpenAPI document (`GET /map/api/openapi.json`) lists `/drought/public/indicators`, `/drought/public/dashboard/*` and `/drought/development/exposure/{measure}/features`, none of which exist in `api/main.py` at `1f73a3d`. Live WMS `GetCapabilities` advertises six `tigray_drought_*_raw_public` layers that are absent from the primary checkout's mapfiles but present in several `.worktrees/*` branches.
- **VERIFIED:** The served `src/drought/DroughtDashboard.js` (SHA-1 `a5c68dec…`, 142,708 bytes) matches **none** of: `HEAD`, `origin/main` (LF or CRLF), or any of the 19 `.worktrees/*` copies. Evidence: SHA-1 comparison of served bytes versus `git show <ref>:path | sha1sum` and each worktree file.
- **INFERRED:** The running containers were built from a working tree that is not this checkout at `HEAD`: an uncommitted state of a worktree, another clone, or an image built earlier. **UNKNOWN:** the exact source path and commit of the running images. Evidence required: `docker compose ls`, `docker inspect` image labels, or the Compose project working directory.
- **Implication:** Sections below cite code at `1f73a3d` **and** check `origin/main` wherever a finding depends on code. The zonal-statistics code that governs Section 6 is **unchanged in methodology** between `1f73a3d` and `origin/main`. The only diff adds a `TSIRD_RETAIN_HISTORICAL_ONLY` publish switch. Evidence: `git diff HEAD origin/main -- etl/drought/*_tabia_summary.py`.
- **VERIFIED:** The project's master context (`docs/TSIRD_MASTER_CONTEXT.md`) is anchored to GitHub main `8848d9d` (inspected 2026-09-08). It predates both branches above, so its description of routes, workflows and publishers is incomplete relative to the running system.

---

## 1. System context

### 1.1 Compose definition (repository)

**VERIFIED** from `docker-compose.yml`, `docker-compose.local.yml`, `docker-compose.production.yml` at `1f73a3d`:

| Service | Image / build | Host port | Volumes | Network | Depends on | Health check |
| --- | --- | --- | --- | --- | --- | --- |
| `tsird-postgis` | `postgis/postgis:16-3.4` | none | `tsird-pgdata` (base) **overridden locally by `tsird-local-pgdata`**; `./db/init` ro | `tsird-network` | — | `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB`, 30 s |
| `tsird-mapserver` | `camptocamp/mapserver:8.6.0` | none | `./infra/mapserver/mapfiles`, `ms.config`→`/etc/mapserver.conf` ro, fonts ro, symbols ro, `./data:/data` ro | `tsird-network` | postgis healthy | WMS GetCapabilities grep (at `1f73a3d`); **GetMap of `tigray_towns`** on `origin/main` |
| `tsird-web` | build `./ui/web` (Nginx, :8080) | none | — | `tsird-network` | — | `curl /health` |
| `tsird-api` | build `./api` (FastAPI/Uvicorn :8000) | none | **local override adds `./data:/data` ro** | `tsird-network` | postgis healthy | `urllib` GET `/health` |
| `tsird-etl` | build `./etl` (GDAL `ubuntu-small-3.10.1`) | none | `./data:/data` rw | `tsird-network` | postgis healthy | `/usr/local/bin/etl_healthcheck.sh`, 60 s |
| `tsird-edge` | build `./infra/edge` (Nginx) | `127.0.0.1:${TSIRD_EDGE_PORT}:8080` | — | `tsird-network` | web, mapserver, api healthy | `curl /map/health` |
| `tsird-drought-runner` (local override only) | build `./etl`, `uvicorn runner:app` :8090 | none | `./data:/data` rw | `tsird-network` | postgis healthy | `urllib` GET `/healthz` |

- **VERIFIED:** Env files: all services read `.env.tsird`. The runner also reads `.env.tsird.cdse` and `.env.tsird.cds`. Variable names only:
  - `.env.tsird`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`, `TSIRD_EDGE_PORT`, `TZ`, `DROUGHT_RUNNER_TOKEN`.
  - `.env.tsird.cdse`: `CDSE_OAUTH_CLIENT_ID`, `CDSE_OAUTH_CLIENT_SECRET`, `CDSE_OAUTH_TOKEN_URL`, `CDSE_NDVI_COLLECTION`, `CDSE_SWI_COLLECTION`, `CDSE_LST_COLLECTION`.
  - `.env.tsird.cds`: `C3S_CDS_API_URL`, `C3S_CDS_API_KEY`.
- **VERIFIED:** The three `.env.tsird*` files are Git-ignored (`git check-ignore` → `.gitignore:21 .env.*`). The non-secret values are `TSIRD_EDGE_PORT=18080`, `TZ=UTC`, `POSTGRES_PORT=5432`, `POSTGRES_DB=tsird`.
- **VERIFIED:** `docker-compose.local.yml` is **tracked** in Git (`git ls-files` returns it; first added in `8763c57`). The master context describes it as "Git-ignored". That description is inaccurate.
- **INFERRED:** `POSTGRES_PORT` is not used for any port mapping, so PostGIS is not host-reachable. Reasoning: no `ports:` key on `tsird-postgis` in any Compose file.
- **VERIFIED:** `MS_DEBUGLEVEL: "5"` and `CPL_DEBUG: "ON"` are set on MapServer in the base Compose file.

### 1.2 Running state

| Item | Status | Evidence |
| --- | --- | --- |
| `docker compose ps` / `config` output, image digests, container health states | **UNKNOWN** | No Docker CLI in the audit shell. |
| Edge up | **VERIFIED** | `GET /map/health` → 200 `OK`; `/map/version` → 200 (hardcoded component version). |
| Web up | **VERIFIED** | `/map/`, `/map/drought/`, `/priority/`, `/priority/model/`, `/priority/scenario/`, `/control/`, `/release/` → 200. |
| API up and DB reachable | **VERIFIED** | `/map/api/health` 200; DB-backed routes (e.g. `/drought/development/ndvi/latest`) → 200 with 748 rows. |
| MapServer up | **VERIFIED** | `GetCapabilities` → 200, 90,871 bytes, **123 named layers**, but **10.2 s** response time. |
| Drought runner up | **VERIFIED (partial)** | `/drought/development/model-readiness` (proxied to runner `/readiness`) → 200. |
| Runner `/control` | **VERIFIED failing** | `/map/api/drought/development/control` → **503** "Local drought control service unavailable", twice, ~4.6 s each. |
| n8n up | **VERIFIED** | `localhost:5678` serves the n8n SPA; REST requires sign-in (401). |
| `tsird-etl` container | **UNKNOWN** | Not observable without Docker. |

### 1.3 Local URLs

| Component | URL | Status |
| --- | --- | --- |
| Atlas | `http://localhost:18080/map/` | **VERIFIED** |
| Drought workspace | `http://localhost:18080/map/drought/` (+ `/priority/`, `/priority/model/`, `/priority/scenario/`, `/control/`, `/release/`) | **VERIFIED** |
| API | `http://localhost:18080/map/api/` (OpenAPI at `/map/api/openapi.json`) | **VERIFIED** |
| WMS | `http://localhost:18080/map/ogc` | **VERIFIED** |
| n8n | `http://localhost:5678` (bound to `127.0.0.1` per `docs/drought/n8n-storage-baseline.md`) | **VERIFIED** reachable; binding per doc only |
| PostGIS | not host-published; `tsird-postgis:5432` on `tsird-network` only | **INFERRED** (see 1.1) |
| Drought runner | `tsird-drought-runner:8090`, internal only | **VERIFIED** in Compose; no host port |

- **VERIFIED:** n8n container details are documented but not in this repository's Compose files. `docs/drought/n8n-storage-baseline.md` (2026-09-09) records the container name `powermachine-n8n`, n8n 2.6.4, SQLite, `Africa/Addis_Ababa`, 30-day execution pruning, and blocked node env access. **UNKNOWN:** whether these settings are still current.

---

## 2. Source inventory

Retained dates come from files on disk under `data/drought/` (**VERIFIED**, directory listings), cross-checked with live API `latest` responses (**VERIFIED**).

| Source (source_id) | Provider / product | Variable(s) | Native resolution (retained grid) | CRS | Cadence | Retrieval method | First → latest retained observation | Lands in (files) | Lands in (tables) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `chc-chirps-v3` | CHC CHIRPS v3.0 monthly final | rainfall mm | 0.05° (75×56 px Tigray clip) | EPSG:4326 | monthly | HTTPS file GET `data.chc.ucsb.edu/.../v3.0/monthly/global/tifs` | Baseline 1991–2020 (Jan–Aug only); analysis 2026-01 → **2026-08** | `cache/tabia-extent-v1/` (248 TIF), `published/chirps-v3-2026-*.tif`, `outputs/chirps-v3-2026-*-baseline-1991-2020.{csv,manifest.json}` (9 runs) | `tsird.drought_rainfall_run`, `tsird.drought_tabia_rainfall_condition`, `tsird.drought_artifact_registry` |
| `chc-chirps-v3-preliminary` | CHC CHIRPS v3.0 preliminary pentad, Africa | rainfall mm | 0.05° | EPSG:4326 | pentadal | HTTPS index scrape + file GET `.../prelim/pentads/africa/tifs/` | 2026-01 p1 → **2026-09 p1** (six-pentad window ending 2026-09-05) | `cache/prelim-tabia-extent-v1/` (49 TIF), `cache/prelim-final-baseline-v1/` (1991–2020 Aug p2–Sep p1), `outputs/chirps-v3-prelim-*` (9 runs) | `tsird.drought_preliminary_rainfall_run`, `tsird.drought_tabia_preliminary_rainfall` |
| `cdse-clms-ndvi-v3` | Copernicus CLMS NDVI 300 m 10-daily v3 (CDSE) | NDVI, QFLAG, dataMask | 0.002777° (~300 m; 1327×989) | EPSG:4326 | 10-daily | OAuth client credentials → Sentinel Hub Catalog + Process API (BYOC) | **2018-01-21 → 2026-08-21**, 113 monthly snapshots (one dekad per month, the 21st) | `raw/cdse-clms-ndvi-v3/` (113 TIF, 194 MB), `published/ndvi-current.tif`, `outputs/cdse-clms-ndvi-v3-*` | `tsird.drought_ndvi_run`, `tsird.drought_tabia_ndvi`, `tsird.drought_tabia_ndvi_seasonal_reference` |
| `cdse-clms-swi-v4` | Copernicus CLMS SWI 12.5 km 10-daily v4 | SWI010/040/100, QFLAG040, dataMask | ~0.0996°×0.0981° (37×28) | EPSG:4326 | 10-daily | CDSE Process API | **2026-01-21 → 2026-08-21**, 8 monthly snapshots | `raw/cdse-clms-swi-v4/` (8), `published/swi040-current.tif`, `outputs/cdse-clms-swi-v4-*` | `tsird.drought_swi_run`, `tsird.drought_tabia_swi` |
| `cdse-clms-lst-v2` | Copernicus CLMS LST 5 km hourly **v2 (superseded upstream)** | LST, ERRORBAR, PPP, QFLAG | ~0.0498° (74×55) | EPSG:4326 | hourly (snapshots) | CDSE Process API | **2026-01-21 12:00Z → 2026-06-01 07:00Z**, 9 snapshots | `raw/cdse-clms-lst-v2/` (9), `published/lst-current.tif`, `outputs/cdse-clms-lst-v2-*` | `tsird.drought_lst_run`, `tsird.drought_tabia_lst` |
| `fao-wapor-v3` | FAO WaPOR v3 L2 dekadal T and AETI | transpiration, AETI (mm/day) | 0.000977° (~100 m; 3773×2813, tiled) | EPSG:4326 | dekadal | Public GISMGR v2 catalogue API + COG windowed read | **2018-01 D3 → 2026-08 D3**, 104 snapshots (D3 only, one per month) | `raw/fao-wapor-v3/` (208 TIF, 1.1 GB), `published/wapor-transpiration-current.tif`, `outputs/fao-wapor-v3-l2-*` | `tsird.drought_wapor_run`, `tsird.drought_tabia_wapor`, `tsird.drought_tabia_wapor_seasonal_reference` |
| `worldpop-global-2025-r2025a-v1` | WorldPop Ethiopia constrained 2025, 100 m | population | 0.000833° | EPSG:4326 | static | HTTPS download | static 2025 | `worldpop/raw/eth_pop_2025_CN_100m_R2025A_v1.tif` (159 MB) | `tsird.drought_population_run`, `tsird.drought_tabia_population` |
| `esa-worldcover-2021-v200` | ESA WorldCover 2021 v200, class 40 | land cover | 10 m (8.3e-5°) | EPSG:4326 | static | public COG tiles | static 2021 | `worldcover/2021-v200/` (2 tiles, 241 MB) | `tsird.drought_cropland_run`, `tsird.drought_tabia_cropland` |
| `tsird-tigray-roads-2006t` | TSIRD local ERA+TRRA roads 2006 | road lines | vector | EPSG:4326 | static | local shapefile `data/gold/atlas_4326/TigrayRoads2006t.shp` | static | — | `tsird.drought_road_accessibility_run`, `tsird.drought_tabia_road_accessibility` |
| FEWS NET FSC (`fews-net-ethiopia-*`) | FEWS NET Ethiopia IPC-compatible FSC | provider class polygons | provider-native polygons | EPSG:4326 | irregular | FDW GeoJSON (`fdw.fews.net/api/ipcphasemap/country/ET/<date>.geojson`) | issues 2026-01-01, 02-01, 04-01, 06-01, **07-01** | — | `tsird.drought_fews_net_context_run`, `tsird.drought_fews_net_context_feature` |
| ICPAC seasonal outlook | ICPAC | — | — | — | seasonal | catalogue probe only | **none retained** (`outlook/runs` → 0) | `outputs/igad-icpac-seasonal-probe.json` | `tsird.drought_seasonal_outlook_*` (empty) |
| C3S seasonal (ECMWF SEAS5.1) | Copernicus C3S CDS | precip | 0.5° test window | EPSG:4326 | monthly | CDS API | access and hindcast probes only; no raster retained | `outputs/c3s-*.json/.csv` | — |

Notes:

- **VERIFIED:** Resolutions and CRS come from TIFF headers parsed by a small Python reader: GeoKey 2048 = 4326, ModelPixelScale. Latest retained dates come from filenames and live API `run` objects.
- **VERIFIED:** Cadence mismatch. NDVI, SWI and WaPOR are 10-daily or dekadal products, but only **one dekad per month** is retained (NDVI and SWI on the 21st; WaPOR D3).
- **VERIFIED:** Live freshness per `model-readiness` (generated 2026-09-20T14:22Z): CHIRPS final age 50 d (> 45 d policy); CHIRPS prelim 15 d (> 10 d); NDVI 30 d, `degraded`; SWI 30 d, `degraded`; WaPOR 20 d (≤ 25 d).
- **INFERRED:** CHIRPS final "age 50 days" is partly an artifact. `source_latest_month` stores the **first** day of the month (`2026-08-01`), so a month becomes "stale" 45 days after its start, even when it is the newest month the provider has published. Evidence: `chirps-v3-final-monthly-probe.json` (2026-09-19) says August is the latest provider-available final month.

---

## 3. n8n orchestration and scheduling

### 3.1 What could and could not be read

- **UNKNOWN:** Live workflow export (`n8n export:workflow --all`), live active flags as of today, and **all execution history** (last run, last success, last failure, durations, recurring errors). n8n REST returned 401.
- **VERIFIED substitute A:** `n8n/workflows/.workflows-final-export.json`, an export of **27** workflows dated 2026-09-14 01:24. It contains no `credentials` blocks. Two superseded nodes reference `$env.DROUGHT_RUNNER_TOKEN` by name, not by value.
- **VERIFIED substitute B:** 17 tracked definitions `n8n/workflows/tsird-*.development.json` at `1f73a3d`, plus 2 more on `origin/main` (publishers).
- **VERIFIED substitute C:** Runner receipts in `data/drought/outputs/*.json`, rewritten by each scheduled run, with UTC mtimes. These act as a proxy for "last run".

### 3.2 Workflow inventory

All tracked source workflows follow the same pattern: optional Schedule trigger → HTTP POST to fixed runner endpoint (30 s timeout) → fixed Wait → HTTP GET `/runs/{job_id}` → Set node that records the receipt. No workflow sets `retryOnFail`, `continueOnFail`, an `errorWorkflow`, or any notification node. **VERIFIED** (parsed node parameters). Cron timezone is not set per workflow, so the instance timezone applies. **VERIFIED** (no `settings.timezone`). The documented instance timezone is `Africa/Addis_Ababa` (UTC+3). **VERIFIED** doc; the live setting is **UNKNOWN**, but receipt times are consistent with it: 03:30Z = 06:30 EAT.

| n8n ID | Workflow | Active in 09-14 export | Trigger / cron (EAT) | Runner endpoint(s) | Steps | Last on-disk receipt (UTC) | Status in receipt |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `Rv68djQkbK16AmSf` | CHIRPS rapid source probe v1 | **true** | `30 6 * * *` | `POST /runs/chirps-preliminary-pentad/development-test` | probe → wait 30 s → read → record | 2026-09-19 03:30:02 | `ready` (fresh pentad **not** summarized; no summary branch exists) |
| `Fzx2NRkkqoqv72zG` | CDSE NDVI source probe v1 | **true** | `45 6 * * *` | `POST /runs/ndvi-source-probe/...` | probe → wait 30 s → read → record | 2026-09-19 03:45:03 | `degraded` (2026-09-01 item, 18.2 d > 15 d) |
| `paMEAIeZkmLcgsav` | CDSE SWI source probe v1 | **true** | `50 6 * * *` | `POST /runs/swi-source-probe/...` | same | 2026-09-19 03:50:02 | `degraded` (17.7 d) |
| `ZmPT6StaKMtWlpNM` | WaPOR crop water-use v1 | **true** | `0 7 * * *` | `POST /runs/wapor-probe/...` → if `ready`: `POST /runs/wapor-tabia-summary/...` | probe → wait 10 s → read → IF ready → refresh → wait 60 s → read → record | 2026-09-19 04:00:11 | `ready` for **2026-09 D1**, but **no 2026-09 D1 artifact exists** (see §8) |
| `gHJ43eNNcRyMs1AF` | CHIRPS final monthly refresh v1 | **true** | `0 8 * * *` | `POST /runs/chirps-final-monthly-probe/...` → if ready: `POST /runs/chirps-final-monthly-refresh/...` | probe → wait 30 s → IF ready → refresh → wait 2 min → read → IF running → loop to wait | 2026-09-19 05:00:00 | `current` (Aug 2026 already loaded) |
| `WHt7tJ7U3DGQ4k8f` | Drought storage inventory v1 | **true** | `15 7 1 * *` | `POST /runs/storage-inventory/...` | request → wait 10 s → read → record | not written to disk (receipt lives in n8n only) | **UNKNOWN** |
| `2BbOfVHq1oLRa97T` | FEWS NET public classification discovery v1 | false in export; **`active: true` in tracked JSON** | `20 7 * * 1` | `POST /runs/fews-net-food-security-probe/...` | probe → wait 20 s → read → record | 2026-09-14 11:50:34. This is not the 04:20Z slot, so **INFERRED** a manual run. The next Monday slot is 2026-09-21. | `manual_data_contract_review_required` |
| — (not in 09-14 export) | ICPAC seasonal outlook probe v1 | tracked JSON: false | `10 7 * * 1` | `/runs/seasonal-outlook-probe/...` | probe only | 2026-09-12 01:53 | `manual_asset_review_required` |
| `ZDvgvlDyhe0cKnbu` | C3S seasonal access probe v1 | false | `30 8 15 * *` (not active) | `/runs/c3s-seasonal-access-probe/...` | probe | 2026-09-11 11:48 | `passed` |
| `vN4BwoVTqo2FFyLy` | C3S hindcast availability probe v1 | false | manual | `/runs/c3s-seasonal-hindcast-probe/...` | probe, wait 180 s | 2026-09-11 16:54 | `passed` |
| `YYBlS8H52zkn5Jyo` | C3S–CHIRPS skill pilot v1 | false | manual | `/runs/c3s-seasonal-skill-pilot/...` | wait 15 min | files present | — |
| `ELSwxyeccJKHOABP` | CDSE NDVI Tabia evidence v1 | false | manual | `/runs/ndvi-tabia-summary/...` | wait 60 s | — | — |
| `PASwXfD62W8RUO0p`, `dn0VQQlPtizHBv06` | CDSE SWI Tabia summary v1 (two copies) | false | manual | `/runs/swi-tabia-summary/...` | wait 60 s | — | — |
| `YJzb83QKoKVxvw1M`, `Ct6eeUGtyQ9HoaeT` | CDSE LST Tabia summary v1 (two copies) | false | manual | `/runs/lst-tabia-summary/...` | wait 60 s | — | — |
| `Q4inAt6KIrwZh6Xo` | CHIRPS final rainfall verification v1 (fixture) | false | manual | `/runs/observed-rainfall/development-test` | wait 60 s | — | — |
| `llf9vD94USCsxhQr`, `eVpYidLMyU02MLSW`, `szx3aFo5M83grg3y`, `eoGcHfWP8kdRiwyb`, `LbA5gOvfTqCEIuhF` | CHIRPS Tabia refresh v1–v5 | false | superseded | legacy | — | — | — |
| `ZpvgyY8PHVJiWYyt`, `2e0RMsFb6i9H2NIc`, `5ST6HQx47XwCKq5U`, `ihRWoOjxke2vgBg2`, `DY4xRP2n7VsQSTbDxzZHO` | legacy rapid / access checks / "My workflow" | false | — | — | — | — | — |
| (no ID) | **Automatic retained indicator publisher v1** (`origin/main` only) | tracked `active: false` | `30 10 * * *` | `executeCommand sh /workflows/tsird-drought-automatic-indicator-publisher-v1.sh --host …` (SFTP to VPS) | — | — | **UNKNOWN** whether imported or active live |
| (no ID) | **Drought Production Publisher v1** (`origin/main` only) | tracked `active: false` | manual | `executeCommand sh /workflows/tsird-drought-production-publisher-v1.sh --release-id … --host …` | — | — | **UNKNOWN** whether imported live |

Evidence: `.workflows-final-export.json`; `n8n/workflows/*.json` (parsed); `git show origin/main:n8n/workflows/...publisher...json`; `ls -la --time-style=+%FT%T data/drought/outputs`.

- **INFERRED:** Inputs and outputs. Scheduled workflows accept **no** inputs; each calls a fixed endpoint that takes no body. Outputs are (a) runner JSON receipts in `data/drought/outputs/`, (b) CSV and manifest artifacts, (c) DB loads via `load_*.py`, and (d) the n8n execution record. Reasoning: `runner.py` endpoint signatures at `1f73a3d`; `sendBody` unset on every node.
- **VERIFIED:** Idempotency. Loaders use `INSERT … ON CONFLICT` (2–3 per loader in `load_*.py`). Run IDs are deterministic from source period (e.g. `fao-wapor-v3-l2-202608-d3`). Probes compare the provider timestamp with local receipts before any download.
- **VERIFIED:** Concurrency. The runner rejects a second job with HTTP 409 while any job is `queued` or `running` (`runner.py`, every `start_*`). Job state is **in memory only** (`jobs: dict`), so it is lost on runner restart.
- **VERIFIED:** Logging. The runner stores `output_tail` (last 2–4 kB) in memory. `data/drought/logs/` holds one file (`chirps-2026-06-07.log`). There is no persistent runner log.
- **VERIFIED:** Notifications: none. There are no email or webhook nodes, and the registry doc says "no email, external webhook". n8n execution record and Pipeline Control are the only channels, and Pipeline Control is currently 503 (§8).
- **VERIFIED:** Auth. Only `POST /runs/observed-rainfall` checks `X-TSIRD-Drought-Token`. All `/development-test` start endpoints and `GET /runs/{job_id}` are unauthenticated within `tsird-network` (`runner.py`).

### 3.3 Schedule timeline (Africa/Addis_Ababa, UTC+3)

| Time (EAT) | UTC | Frequency | Workflow | Expected duration |
| --- | --- | --- | --- | --- |
| 06:30 | 03:30 | daily | CHIRPS rapid source probe | ≥ 30 s wait (**UNKNOWN** actual) |
| 06:45 | 03:45 | daily | NDVI source probe | ≥ 30 s |
| 06:50 | 03:50 | daily | SWI source probe | ≥ 30 s |
| 07:00 | 04:00 | daily | WaPOR probe (+ refresh if `ready`) | ≥ 10 s; ≥ 70 s with refresh (runner cap 60 min) |
| 07:10 | 04:10 | Mon | ICPAC outlook probe (inactive) | — |
| 07:15 | 04:15 | day 1 of month | Storage inventory | ≥ 10 s |
| 07:20 | 04:20 | Mon | FEWS NET discovery (active state **UNKNOWN**) | ≥ 20 s |
| 08:00 | 05:00 | daily | CHIRPS final monthly probe (+ refresh) | ≥ 30 s; refresh loops on 2 min waits (runner cap 2 h) |
| 08:30 | 05:30 | day 15 | C3S access probe (inactive) | — |
| 10:30 | 07:30 | daily | Automatic indicator publisher (`origin/main`, tracked inactive; live **UNKNOWN**) | — |

Dependency order:

- **INFERRED:** There is no explicit inter-workflow dependency. Serialization relies on 5–15 min spacing plus the runner's global 409 lock.
- **INFERRED:** A WaPOR refresh starting 07:00 that ran longer than 60 min would make the 08:00 CHIRPS probe receive 409. The workflow has no retry, so that day's CHIRPS check would be lost.
- **INFERRED:** The automatic publisher (10:30) logically depends on all morning source runs having completed, but nothing enforces it.

Receipts on 2026-09-20:

- **VERIFIED:** No receipt file was rewritten on 2026-09-20. All five daily receipts carry 2026-09-19 mtimes, although the 03:30–05:00Z slots had passed by audit time (14:18Z per `date -u`).
- **INFERRED:** The 2026-09-20 scheduled runs either did not fire or failed before the runner wrote receipts. **UNKNOWN:** the cause (host asleep, n8n or runner restart, or deactivation). n8n execution history is required.

---

## 4. File structure

### 4.1 Code tree (depth 1, sizes via `du -sh`)

**VERIFIED:**

```
tsird-atlas/                 (branch docs/dev-state-inventory-2026-09-20 @ 1f73a3d)
├── api/                160K  FastAPI (main.py 1,627 lines at 1f73a3d)
├── etl/                460K  Dockerfile, drought/ (47 Python modules, 5,756 lines)
├── db/                  84K  init/ (4 SQL), migrations/ (23 SQL, 2026-09-08 → 09-17)
├── infra/              2.1M  edge/, host-nginx/, mapserver/ (mapfiles, fonts, symbols)
├── ui/                 932K  web/ (index.html, src/, drought/, data/, static/)
├── n8n/                160K  workflows/ (17 tracked JSON + 27-workflow export)
├── docs/               832K  incl. docs/drought/ (27 docs + templates)
├── scripts/ 108K  tools/ 72K  config/ 32K  "Docker Projects"/ 75K
├── .worktrees/               19 linked worktrees (all "prunable" from this Linux view; Windows paths)
├── .git/                45M
├── data/               2.0G  (bind-mounted to /data)
└── data.local/          98M  (Git-ignored; db/tsird.sql 82 MB pg_dump 2026-09-08 16:33, legacy drought/)
```

### 4.2 Data tree

**VERIFIED**, `du -sh`:

```
data/
├── drought/                  ~1.75G
│   ├── raw/                  1.3G   cdse-clms-ndvi-v3/ (113, 194M) · cdse-clms-swi-v4/ (8) · cdse-clms-lst-v2/ (9) · fao-wapor-v3/ (208, 1.1G)
│   ├── cache/                11M    tabia-extent-v1/ (CHIRPS monthly 1991–2020 + 2026, months 01–08) · prelim-tabia-extent-v1/ · prelim-final-baseline-v1/ · c3s-skill-pilot/ (empty) · 62 legacy root-level CHIRPS 06/07 TIFs
│   ├── outputs/              21M    530 files: per-run CSV + manifest.json, probe receipts, backfill logs
│   ├── published/            9M     23 TIFs + current-evidence-manifest.json
│   ├── production-releases/  20M    2026-09-16T140000Z-localstage/, 2026-09-16T150000Z-publicshape/ (7 files each)
│   ├── worldcover/           230M   2021-v200/ (2 tiles)
│   ├── worldpop/             152M   raw/ (1 TIF)
│   └── logs/                 0      chirps-2026-06-07.log
├── gold/                     113M   atlas_4326/, dem/, slope/
├── raw/                      173M   raster/, vectors/
├── staging/                  936K   wms-tests/
└── processed/                0
```

### 4.3 Raster format, naming, CRS, retention

- **VERIFIED:** COG status. **No TSIRD-produced raster is a COG.** Published and cached rasters are striped (not tiled), single IFD (no overviews), DEFLATE, and lack the GDAL COG ghost header. WaPOR clips and `wapor-transpiration-current.tif` are tiled but single-IFD, so not COG. CDSE raw rasters use compression tag 32946 (Adobe/legacy Deflate). Only the ESA WorldCover source tiles are COG (7 IFDs + `LAYOUT=IFDS_BEFORE_DATA`). Evidence: TIFF IFD parser over `published/*.tif` and representative `raw/`, `cache/` files.
- **VERIFIED:** CRS. Every inspected raster is EPSG:4326.
- **VERIFIED:** Naming conventions:
  - CHIRPS final: `chirps-v3-<year>-<months>-baseline-<y0>-<y1>`.
  - CHIRPS prelim: `chirps-v3-prelim-<yyyymmp>-to-<yyyymmp>`.
  - CDSE: `cdse-clms-<product>-<vN>-<YYYYMMDDTHHMMSSZ>`.
  - WaPOR: `fao-wapor-v3-l2-<yyyymm>-d<n>`.
  - Stable display rasters: `*-current.tif` / `chirps-{current,rapid}-rainfall.tif`.
- **VERIFIED:** Retention. `docs/drought/storage-retention-policy.md` defines tiers (raw dynamic 180 days after validated replacement; cache 30 days; n8n executions 30 days). It states that **no archive or delete job exists**. No `unlink` or `DELETE` targets retained evidence (grep of `etl/drought/*.py`). The only unlinks are temporary or partial downloads and C3S test files. The only `DELETE FROM` statements rebuild the seasonal reference and FEWS NET features for the same ID.
- **VERIFIED:** Clipped and derived products. Clipped provider inputs go to `raw/<source>/` and `cache/*/`. Tabia summaries go to `outputs/*.csv` and PostGIS. Display rasters go to `published/`. Compact release packages go to `production-releases/`.

---

## 5. Database structure

### 5.1 Evidence basis

- **UNKNOWN:** A live `information_schema` / `pg_catalog` inventory. No `psql` access.
- **VERIFIED:** Schema-as-code in `db/migrations/*.sql` (23 files, 2026-09-08 → 2026-09-17, identical on `origin/main` for `db/`).
- **VERIFIED:** Pre-drought base schema from `data.local/db/tsird.sql` (pg_dump from PostgreSQL 16.4, file time 2026-09-08 16:33).
- **VERIFIED:** Live API behaviour confirms that the drought tables exist and are populated (the `latest` routes return 748 rows each).
- **UNKNOWN:** Whether every migration is applied live. There is no migration ledger table in the repository. **INFERRED** applied at least through `20260917`, because the live seasonal reference, replay, and FEWS NET routes return data.

### 5.2 Schemas

**VERIFIED** (dump):

- Schemas: `analysis`, `gold`, `ogr_system_tables`, `raw`, `staging`, `tsird`, `tsird_ref`, `public`.
- PostGIS and `postgis_raster` are installed **in schema `tsird`**, not `public` (dump: `CREATE EXTENSION postgis WITH SCHEMA tsird`). Geometry types appear as `tsird.geometry(...)`.

### 5.3 Base tables

**VERIFIED** (dump, rows = COPY line counts at 2026-09-08):

| Table | Key columns | Geometry (SRID) | Rows | Indexes |
| --- | --- | --- | --- | --- |
| `public.tigray_tabias_ws` | `gid` bigint, `"TABIA"`, `"WEREDA"`, `"T8ID"`, `"SQ_KM"`, `"HECTARES"`, `"ZONES"`, `tabia_tig`; **+ `tsird_tabia_id`, `tsird_boundary_version` added by migration** | `Polygon, 4326` | **748** | GiST on geometry; unique `tsird_tabia_id`; btree `"T8ID"` |
| `public.tigray_woredas_ws` | `gid`, `"WEREDA"`, `"ZONE_NAME"`, `"Wereda__Id"`, `"Tot_Popula"`, `woreda_tig`, `TRHB_*` | `Geometry, 4326` (mixed type) | **48** | GiST |
| `tsird.name_translation_ws` | `id`, `source_type`, `source_text`, `target_lang`, `target_text` | — | 725 | — |
| `gold.roads` | `road_id` | `MultiLineString, 4326` | 2,268 | GiST |
| `analysis.roads_utm37n` | `gid` | `MultiLineString, 32637` | 2,268 | GiST |
| `gold.aoi_ethiopia` / `staging.aoi_ethiopia` / `tsird_ref.aoi` | — | 4326 / 4326 / `MultiPolygon, 32637` | 1 each | GiST |
| `staging.bound01_src`, `staging.roads_src` | — | 20137 | 1 / 2,268 | GiST |
| `ogr_system_tables.metadata` | — | — | 2 | — |

### 5.4 Drought tables

All drought tables are in schema `tsird`. **VERIFIED** (migrations) for column definitions. Row counts are **VERIFIED** where an API or file shows them, otherwise **INFERRED** from on-disk artifacts, otherwise **UNKNOWN**.

| Table | Key / notable columns | Date range | Rows |
| --- | --- | --- | --- |
| `tabia_identity` | PK `tsird_tabia_id`; `boundary_set_version`, `source_feature_id`, `source_t8id`, `geometry_fingerprint`, `source_t8id_occurrences`, `review_required`; UNIQUE(`boundary_set_version`,`source_feature_id`) | — | **748** VERIFIED (readiness `canonical_tabias`) |
| `drought_source_catalog` | PK `source_id`; provider, product, access, license, `enabled` | — | UNKNOWN (≥ 13 seeded by migrations) |
| `drought_artifact_registry` | PK `artifact_id`; `artifact_type` CHECK; `status` CHECK; `boundary_set_version`; `quality_summary` jsonb; `provenance` jsonb; index (type,status,valid_to) | — | UNKNOWN (≥ 1 VERIFIED via rainfall `artifact`) |
| `drought_rainfall_run` / `drought_tabia_rainfall_condition` | run: `analysis_year`, `season_months smallint[]`, baseline years, `source_latest_month`; tabia: `rainfall_mm`, `baseline_median_mm`, `percentile`, `condition_class`, `grid_cell_count`, `coverage_pct`, `quality_status` (no CHECK) | 2026-01 → 2026-08 | **9 runs** VERIFIED (`observed-rainfall/runs`); INFERRED 6,732 Tabia rows |
| `drought_preliminary_rainfall_run` / `drought_tabia_preliminary_rainfall` | run: `period_start/end`, `pentad_count`, `source_latest_at`; tabia: `rainfall_mm`, `grid_cell_count`, `coverage_pct`, `quality_status`, + `baseline_median_mm`, `provisional_percentile`, `comparison_status` | latest 2026-08-06 → 09-05 | INFERRED 9 runs / 6,732 rows |
| `drought_ndvi_run` / `drought_tabia_ndvi` | run: `observation_start/end`, `native_resolution`, `requested_resolution_degrees`, `raster_path`, `raster_sha256`, `source_retrieved_at`, `status`, `seasonal_reference_candidate_only`; tabia: `ndvi_mean`, `ndvi_median`, `valid_pixel_count`, `grid_cell_count`, `coverage_pct`, `qflag_nonzero_count`, `quality_status` CHECK | 2018-01-21 → 2026-08-21 | INFERRED 113 runs / 84,524 rows |
| `drought_swi_run` / `drought_tabia_swi` | run: `observation_at`, …; tabia: `swi010/040/100_mean`, `qflag040_mean`, `valid_pixel_count`, `grid_cell_count`, `coverage_pct`, `quality_status` | 2026-01-21 → 2026-08-21 | INFERRED 8 runs / 5,984 rows |
| `drought_lst_run` / `drought_tabia_lst` | tabia: `lst_c_mean`, `errorbar_c_mean`, `ppp_mean`, `qflag_mean`, `valid_pixel_count`, `grid_cell_count`, `coverage_pct`, `quality_status` | 2026-01-21 → 2026-06-01 | INFERRED 9 runs / 6,732 rows |
| `drought_wapor_run` / `drought_tabia_wapor` | run: `mapset_code`, `aeti_mapset_code`, `source_period_start/end`, `source_revision` (`nrt`/`final`/`unknown`), paths, sha256, `source_urls`, `seasonal_reference_candidate_only`; tabia: `transpiration_mm`, `aeti_mm`, `valid_pixel_count`, `grid_cell_count`, `coverage_pct`, `quality_status`; index (run,tabia) | 2018-01 D3 → 2026-08 D3 | INFERRED 104 runs / 77,792 rows |
| `drought_population_run` / `drought_tabia_population` | `population_total`, `people_per_sq_km`, `valid_pixel_count`, `total_pixel_count`, `coverage_pct`, `quality_status`; FK to `public.tigray_tabias_ws(tsird_tabia_id)` | static | UNKNOWN (748/run expected) |
| `drought_cropland_run` / `drought_tabia_cropland` | `cropland_pct`, `cropland_area_ha`, pixel counts, `coverage_pct`, `quality_status` | static | UNKNOWN |
| `drought_road_accessibility_run` / `drought_tabia_road_accessibility` | `nearest_road_m`, `tigray_roads_2006_intersects`, `quality_status` | static | UNKNOWN |
| `drought_evidence_raster` | PK `evidence_id`; `source_id`, `run_id`, `evidence_kind` CHECK, observation window, `raster_paths` jsonb, `raster_sha256` jsonb, `boundary_set_version`, `status`; index (source,obs_end,created) | — | UNKNOWN |
| `drought_seasonal_outlook_run` / `_feature` | probability columns, `representation` (`native_grid`/`woreda_context`), GiST geometry | — | **0 runs** VERIFIED |
| `drought_priority_model_configuration` | PK `configuration_id`; `version`, `status`, `configuration` jsonb, `active_for_review` (unique partial index); trigger `prevent_published_priority_model_mutation()` | — | UNKNOWN (≥ 2; active `sarsrp-v0-1-draft-3` v3 VERIFIED) |
| `drought_priority_snapshot` | PK `snapshot_id`; `decision_kind`, `status`, `evidence_cutoff_at`, `boundary_set_version`, `source_run_ids`, `quality_gate`, `methodology` | Jan–Aug 2026 | **8 replays + 8 previews** VERIFIED |
| `drought_priority_tabia_assessment` | PK (snapshot, tabia); rainfall fields, deciles, `road_context`, `evidence_state`, `assessment_kind`, `priority_class` CHECK incl. `insufficient_evidence`, `priority_rank`, `triggered_rules`, `input_quality` jsonb | — | INFERRED 11,968 (16 × 748) |
| `drought_fews_net_context_run` / `_feature` | `issued_at`, `valid_from/to`, `source_url`; feature `geometry(Geometry,4326)`, `properties` jsonb, GiST | 2026-01-01 → 2026-07-01 | **5 runs** VERIFIED |
| `drought_seasonal_reference_run` / `drought_tabia_{ndvi,wapor}_seasonal_reference` | `candidate_start/end_year`, `method_version`, `minimum_valid_years`, `status`; per Tabia × month `valid_year_count`, median, p20, p80 | 2018–2025 | **8,952 rows each** VERIFIED (build receipt) |

- **VERIFIED:** Views: none are defined in migrations or the dump. **UNKNOWN** live.
- **VERIFIED:** Functions: one project function, `tsird.prevent_published_priority_model_mutation()`, plus PostGIS. **UNKNOWN** live.
- **VERIFIED:** FK inconsistency. Population, cropland and road Tabia tables reference `public.tigray_tabias_ws(tsird_tabia_id)`. All other indicator tables reference `tsird.tabia_identity(tsird_tabia_id)`.

### 5.5 Boundary tables and versions

- **VERIFIED:** Tabia boundaries: `public.tigray_tabias_ws`, 748 features, `tsird_boundary_version = 'tsird-tabias-v1'`. IDs are `tsird-tabia-v1-md5('TigraiTabiasNew'|T8ID|TABIA|WEREDA|geometry_md5)` (`20260908_add_tabia_identity.sql`). Live readiness reports `identity_version = expected_version = tsird-tabias-v1`.
- **VERIFIED:** Duplicates. 65 identities carry `review_required` (31 duplicated `T8ID` values). Evidence: live readiness and the dump.
- **VERIFIED:** Degenerate geometries. **Two Tabia features are 4-vertex slivers with ~0 km² area** while their `SQ_KM` attribute claims 16.32 and 13.56 km²:
  - "Menachek" (Degua Temben), id `tsird-tabia-v1-490fc743…`, bbox ≈ 0.001°. A second, real "Menachek" feature of 15.55 km² also exists.
  - "Debre Genet" (Kola Temben), id `tsird-tabia-v1-eaac4242…`.
  - Evidence: EWKB ring parsing of the dump; both IDs have `grid_cell_count = 0` in every NDVI and WaPOR run.
- **VERIFIED:** Woreda boundaries: `public.tigray_woredas_ws`, 48 features, geometry type `Geometry`. **No Woreda identity table, stable Woreda ID, or boundary version exists.** The API uses integer `gid` (`/boundaries/woreda/{int}`). The gazetteer returns a local feature ID.

---

## 6. Tabia-level coverage and quality metadata

This section is the most important. Methodology code is identical in `1f73a3d` and `origin/main` (§ "Critical finding"). Sample rows are the first live API row (`/map/api/drought/development/<ind>/latest?limit=748`, Tabia "A'arato", Enderta), captured 2026-09-20.

### 6.1 How every Tabia summary is computed

**VERIFIED** from code:

- All summaries use `rasterio.mask.mask(src, [geometry], crop=True, filled=False)` with the default `all_touched=False`. A pixel counts only if its **centre** falls inside the Tabia polygon. There is no area weighting and no fractional-pixel weighting. Evidence: `chirps_tabia_summary.py:119-138`, `chirps_prelim_tabia_summary.py:93-104`, `cdse_ndvi_tabia_summary.py:155-179`, `cdse_swi_tabia_summary.py:73-89`, `cdse_lst_tabia_summary.py:68-81`, `wapor_tabia_summary.py:165-212`.
- `quality_status = 'ok'` if `valid_count > 0` and `coverage_pct ≥ 90`. Otherwise `insufficient_grid_coverage`.
- The priority replay and calibration preview use the same 90 % rule (`build_priority_historical_replay.py: MIN_COVERAGE_PCT = 90.0`).

**`coverage_pct` means different things by source. INFERRED from code; VERIFIED empirically:**

| Source | Denominator (`grid_cell_count`) | Numerator (valid) | Effect |
| --- | --- | --- | --- |
| CHIRPS final and prelim | pixel centres inside polygon **after rasterio masks nodata** | same array's non-masked values | `valid == cells` always. **Coverage is binary: 100 or 0.** Verified: 5,472 rows = 100, 1,260 rows = 0, none in between (9 final runs). Identical for prelim. |
| WaPOR | pixel centres inside polygon after nodata mask | finite and ≠ nodata | Effectively binary: 77,584 rows = 100, 208 = 0 (104 runs). |
| NDVI, SWI, LST (Process API float rasters) | pixel centres inside polygon | finite and `dataMask > 0` | Genuine fraction. NDVI: 83,483 = 100, 691 ≥ 90, 124 < 90, 226 = 0. |

- **INFERRED:** For CHIRPS and WaPOR, `coverage_pct` cannot detect partial nodata or cloud loss inside a Tabia. It only distinguishes "at least one pixel centre" from "none".
- **VERIFIED:** CHIRPS `grid_cell_count` is **summed across months or pentads**. The sample shows 3 for a one-month run and 18 for a six-pentad run for the same Tabia. It is not a per-Tabia pixel footprint.

### 6.2 Field-by-field presence matrix

"Stored" means persisted in the Tabia summary table or CSV. The run table is noted where the field sits only at run level.

| Metadata item | CHIRPS final | CHIRPS prelim | NDVI | SWI | LST | WaPOR |
| --- | --- | --- | --- | --- | --- | --- |
| Observation date/period | run only (`analysis_year`, `season_months`, `source_latest_month`); manifest `observation_start/end` | run only (`period_start/end`) | run only (`observation_start/end`) | run only (`observation_at`) | run only (`observation_at`) | run only (`source_period_start/end`) |
| Source resolution | manifest only (`native_resolution`); **not in `drought_rainfall_run`** | manifest only | run `native_resolution`, `requested_resolution_degrees` | run `native_resolution` | run `native_resolution` | run `native_resolution` |
| Pixel count per Tabia | `grid_cell_count` (summed across months) | `grid_cell_count` (summed across pentads) | `grid_cell_count` + `valid_pixel_count` | both | both | both (min/max across T and AETI) |
| Valid-pixel fraction | `coverage_pct` (binary in practice) | `coverage_pct` (binary) | `coverage_pct` | `coverage_pct` | `coverage_pct` | `coverage_pct` (binary in practice) |
| Cloud/QA masking applied | **No** (no QA band) | **No** | **Partial:** `dataMask` applied; **QFLAG not applied**, only counted (`qflag_nonzero_count`) | **Partial:** `dataMask`; `qflag040_mean` stored, not applied | **Partial:** `dataMask`; `qflag_mean`, `errorbar_c_mean` stored, not applied | **No** (nodata only) |
| Nodata handling | rasterio nodata mask (implicit) | same | non-finite / `dataMask=0` excluded | same | same | explicit `raw != nodata` + non-finite |
| Pixels shared with neighbouring Tabias | **not stored** | **not stored** | **not stored** | **not stored** | **not stored** | **not stored** |
| Freshness | not stored per row; computed at request time by `model_readiness.py` from run dates | same | manifest `source_age_days`, `freshness_threshold_days`; run `status = degraded` | manifest `source_age_days` | manifest `source_age_days` | manifest `source_age_days` |
| Processing version | `source_version` (provider); **no TSIRD code/method version** | none | none (manifest `method` text) | none | none | none |
| Boundary version | manifest `boundary_set_version` (not in run table) | manifest | manifest (not in run table) | **absent** from manifest | **absent** | manifest |
| Row-level source file checksum | run manifest `raster_sha256` | receipt sha256 | run `raster_sha256` | run `raster_sha256` | run `raster_sha256` | run `transpiration_sha256`, `aeti_sha256` |

Evidence: migrations in §5.4; manifest key lists from `outputs/*.manifest.json`; the code lines cited in 6.1.

### 6.3 Sample row per indicator

**VERIFIED**, live API, 2026-09-20:

```json
CHIRPS final  (run chirps-v3-2026-8-baseline-1991-2020, status development)
{"tsird_tabia_id":"tsird-tabia-v1-827a5816dcf85be8ece0d93a85d1f560","tabia_name_en":"A'arato","woreda_name_en":"Enderta",
 "rainfall_mm":77.39,"baseline_median_mm":186.3,"percentile":6.7,"condition_class":"exceptionally_dry",
 "grid_cell_count":3,"coverage_pct":100,"quality_status":"ok"}

CHIRPS prelim (run chirps-v3-prelim-2026082-to-2026091)
{"rainfall_mm":40.96,"baseline_median_mm":153.12,"provisional_percentile":3.3,
 "comparison_status":"provisional_preliminary_vs_final","grid_cell_count":18,"coverage_pct":100,"quality_status":"ok"}

NDVI (run cdse-clms-ndvi-v3-20260821T000000Z, status degraded)
{"ndvi_mean":0.3568,"ndvi_median":0.352,"valid_pixel_count":902,"grid_cell_count":902,"coverage_pct":100,
 "qflag_nonzero_count":156,"quality_status":"ok"}

SWI (run cdse-clms-swi-v4-20260821T120000Z, status degraded)
{"swi010_mean":null,"swi040_mean":null,"swi100_mean":null,"qflag040_mean":null,
 "valid_pixel_count":0,"grid_cell_count":0,"coverage_pct":0,"quality_status":"insufficient_grid_coverage"}

LST (run cdse-clms-lst-v2-20260601T070000Z, status degraded)
{"lst_c_mean":null,"errorbar_c_mean":null,"ppp_mean":null,"qflag_mean":null,
 "valid_pixel_count":0,"grid_cell_count":2,"coverage_pct":0,"quality_status":"insufficient_grid_coverage"}

WaPOR (run fao-wapor-v3-l2-202608-d3)
{"transpiration_mm":0.621,"aeti_mm":1.639,"valid_pixel_count":7299,"grid_cell_count":7299,
 "coverage_pct":100,"quality_status":"ok"}
```

(The same Tabia ID and names apply to all six rows. They are omitted after the first row for brevity.)

### 6.4 Fields that do NOT exist anywhere

**VERIFIED** by absence in migrations, CSV headers and manifests:

1. A per-Tabia **count or fraction of source pixels shared with neighbouring Tabias** (or any pixel-to-Tabia overlap table).
2. A per-Tabia **area-weighted or fractional coverage**: the fraction of Tabia area covered by valid pixels, as opposed to a pixel-centre count.
3. The **Tabia polygon area** in any drought table. Only the source attribute `SQ_KM` exists, and it is wrong for the two slivers.
4. A **pixel-footprint-to-Tabia-area ratio** (Tabia area ÷ native pixel area).
5. A **per-row observation date**. Dates live only on the run.
6. A **per-row freshness** or age value.
7. A **TSIRD processing, method, or code version** on runs or rows. Only provider `source_version` exists (CHIRPS). There is no git SHA or `method_version`, except in the seasonal reference run.
8. **Boundary version** on the SWI and LST manifests, and on **any run table** except road, population and cropland.
9. **QA-flag-applied masks** for NDVI, SWI and LST. QA values are stored as diagnostics only.
10. **Cloud fraction** for NDVI and LST.
11. A **nodata-pixel count** separate from out-of-polygon pixels (CHIRPS, WaPOR).
12. A **`native_resolution` column on `drought_rainfall_run`** and on `drought_preliminary_rainfall_run`.
13. An explicit **"reason" code** per row for `insufficient_grid_coverage`. There is no distinction between "no pixel centre", "all pixels nodata", "below 90 %", and "degenerate geometry".
14. **Neighbour or fallback value** provenance (e.g. "value borrowed from nearest pixel").

### 6.5 How Tabias smaller than one source pixel are handled today

- **VERIFIED:** There is no special handling. A Tabia receives a value only if at least one source pixel **centre** lies inside it. If none does, the value is `NULL`, `grid_cell_count = 0`, `coverage_pct = 0`, and `quality_status = 'insufficient_grid_coverage'`. For CHIRPS final, `condition_class` is set to `'unavailable'`.
- **VERIFIED:** Counts (latest runs, live API and on-disk CSV):

| Source | Pixel ≈ area | Tabias with 0 pixel centres | Tabias with exactly 1 pixel centre | Notes |
| --- | --- | --- | --- | --- |
| CHIRPS final (Aug 2026) | 0.05° ≈ 30 km² | **140 / 748 (18.7 %)**, identical set in all 9 runs | **224** | Unavailable Tabias are 0.58–45 km² (median 7.6 km²). The smallest available Tabia is 3.6 km². |
| CHIRPS prelim | same | 140 | — | same set |
| SWI | ~0.1° ≈ 120 km² | **431** (0 cells); 435 non-ok | 252 | Unavailable Tabias range up to 180 km². |
| LST v2 | ~5 km ≈ 25 km² | — | — | 660 / 748 non-ok in the latest run, mostly `valid = 0` (cloud or `dataMask`). |
| NDVI | ~300 m ≈ 0.09 km² | **2** (the two degenerate slivers) | — | 3 non-ok in the latest run |
| WaPOR | ~100 m | **2** (same slivers) | — | 2 non-ok |

- **VERIFIED:** Geometry context from the dump: 10 Tabias < 1 km²; 224 < 30.6 km² (one CHIRPS pixel at ~14°N); 664 < 122 km² (one SWI pixel).
- **VERIFIED:** Downstream behaviour. The historical Priority Replay classifies exactly these **140 CHIRPS-unavailable Tabias as `insufficient_evidence`** in every one of the 8 monthly replays (`/priority/historical-replays`, e.g. Aug: critical 173, high 66, moderate 216, watch 153, insufficient_evidence 140). The rule is `quality_status <> 'ok' OR coverage_pct < 90 OR percentile IS NULL` (`build_priority_historical_replay.py:131-156`).
- **INFERRED:** Today "insufficient evidence" is effectively "no CHIRPS pixel centre inside the polygon". It does not reflect single-pixel dependence (224 Tabias), shared pixels, the two degenerate geometries (those two still obtain CHIRPS values if a pixel centre falls in their sliver; **UNKNOWN** which), or source staleness.
- **INFERRED:** Neighbouring small Tabias that share one CHIRPS pixel receive **identical** values but are treated as independent evidence. Reasoning: with pixel-centre assignment, one pixel belongs to exactly one Tabia. A Tabia with no centre gets nothing, and pixel sharing cannot occur in the stored counts. The risk is the reverse: large pixels can "belong" to one Tabia while covering much of its neighbours, and nothing records it.

---

## 7. API and frontend data contracts

### 7.1 Pages and the API calls they make

Page scripts are **VERIFIED** from `ui/web/drought/**` at `1f73a3d`, with URL strings extracted by regex. Served pages are **VERIFIED** 200. Because the served JS differs from the checkout (see "Critical finding"), the call lists below may be **incomplete for the running build (INFERRED)**.

| Route | Script(s) | API endpoints called (relative to `/map/api/`) |
| --- | --- | --- |
| `/map/` | `src/main.js` + controls | `gazetteer?q=`, WMS `/map/ogc`, `data/atlas-registry.json` |
| `/map/drought/` | `src/drought/DroughtDashboard.js`, `drought-workspace.js` | `drought/development/observed-rainfall/latest?limit=100`, `.../observed-rainfall/runs?limit=36`, `.../observed-rainfall/runs/{id}[/features]`, `.../preliminary-rainfall/latest?limit=748`, `.../ndvi|swi|lst|wapor/latest?limit=748`, `.../evidence/{source}/runs[/…]`, `.../history/{indicator}/{tabia_id}`, `.../model-readiness`, `.../priority/model-configuration`, `.../priority/calibration-previews`, `.../seasonal-outlook/*`, `boundaries/{type}/{id}`; **fixture `data/drought-intelligence.dev.json`** |
| `/map/drought/priority/` | `DroughtDashboard.js`, `priority-workspace.js` | all of the above + `.../priority/historical-replays[/{id}/features]`, `.../fews-net-context/runs[/…]` |
| `/map/drought/priority/model/` | `model-workspace.js` | `GET/POST .../priority/model-configuration`, `.../priority/scenario-laboratory/cases` |
| `/map/drought/priority/scenario/` | `scenario-workspace.js` | `.../priority/scenario-laboratory/cases` |
| `/map/drought/control/` | `control.js` | `.../drought/development/control` (**currently 503**) |
| `/map/drought/release/` | `release.js` | `drought/public/release` (**404 by design**: no approved `current.json`) |

### 7.2 Endpoint response shapes

**VERIFIED**, live GET, top-level keys:

| Endpoint | Status | Shape |
| --- | --- | --- |
| `drought/development/observed-rainfall/latest` | 200 | `{schema_version, environment, run{…}, artifact{artifact_id, native_resolution, geography_scope, quality_summary, provenance}, conditions[748 when limit=748]}` |
| `…/preliminary-rainfall/latest`, `…/ndvi/latest`, `…/swi/latest`, `…/lst/latest`, `…/wapor/latest` | 200 | `{schema_version, environment, run{…}, summaries[748]}` |
| `…/observed-rainfall/runs` | 200 | `{schema_version, environment, selection_note, runs[9]}` |
| `…/model-readiness` | 200 | `{schema_version, environment, generated_at, read_only, model, boundary{}, decision{status, reasons[], draft_matrix_allowed, publication_allowed, maximum_observed_stress_class}, sources[8], policy{}, seasonal_baseline_preflight{}}` |
| `…/priority/model-configuration` | 200 | `{schema_version, environment, read_only, editing_available, configuration{}, selection_note}` |
| `…/priority/historical-replays` | 200 | `{…, replays[8]}` with per-class counts |
| `…/priority/calibration-previews` | 200 | `{…, previews[8]}` |
| `…/priority/scenario-laboratory/cases` | 200 | `{…, snapshot, reference, safeguard, cases[16]}` |
| `…/fews-net-context/runs` | 200 | `{…, runs[5]}` |
| `…/seasonal-outlook/active` | 200 | `{…, available:false, variable, reason}` |
| `…/seasonal-outlook/runs` | 200 | `{…, runs[0]}` |
| `…/control` | **503** | `{detail}` |
| `drought/public/release` | 404 | `{detail}` |
| `gazetteer?q=Adwa` | 200 | `array[2]` of `{type, name_en, name_ti, bbox, id}` |

- **VERIFIED:** The live OpenAPI document lists **53 paths**. There are 20 `/drought/public/*` routes (`indicators`, `dashboard/overview`, `dashboard/indicator/{indicator}`, `dashboard/history/{indicator}/{tabia_id}`, `dashboard/priority/*`, `dashboard/fews-net/*`, `dashboard/geometry`, etc.) that are **not in the primary checkout**. Their shapes were not inspected in this audit (**UNKNOWN**).

### 7.3 Where fixture data remains

- **VERIFIED:** `ui/web/data/drought-intelligence.dev.json` has `"status":"development_fixture"`, `"update_status":"fixture"`, and 3 illustrative areas (Addi Alem, Baleda, Adi Haki) with invented `observed.value`, `outlook.probability`, `vulnerability.population_exposed` and `cropland_exposed_pct`.
- **VERIFIED:** It is still loaded by `DroughtDashboard.js` (`this.dataUrl = options.dataUrl || 'data/drought-intelligence.dev.json'`) and by both workspace scripts.
- **VERIFIED:** At `1f73a3d`, `fixtureLayer` is rendered only in the `outlook` and `vulnerability` modes (`DroughtDashboard.js:276-330, 692, 824-909`). The vulnerability panel ("Tabia exposure map") counts fixture areas (`this.data.areas`, line 692). The outlook panel first checks the real `seasonal-outlook` route and shows "No active provider release" (line 655).
- **UNKNOWN:** Whether the running build still uses the fixture. Served `DroughtDashboard.js` differs from every checked-out copy. `origin/main` adds `/drought/development/exposure/{measure}/features`.
- **VERIFIED:** The default `observedUrl` is `…/observed-rainfall/latest?limit=100`. The API default is also 100, with a maximum of 748. **INFERRED:** the dashboard's observed-rainfall list or table receives only the **first 100 Tabias alphabetically**. The map layer comes from WMS or run features and is unaffected.

---

## 8. Known issues and gaps

Ordered by operational impact.

1. **VERIFIED:** Running stack provenance unknown, and the checkout is stale. The primary checkout is 51 commits behind `origin/main`. The served code matches neither. There are 19 "prunable" worktrees, and one uncommitted real change (`docs/modules/01-accessibility.md`). Most "modified" files in `git status` are CRLF-only noise: 164 files shown dirty, 1 after `--ignore-cr-at-eol`.
2. **VERIFIED:** Pipeline Control is down. `/map/api/drought/development/control` returns 503 consistently, so `/map/drought/control/` cannot show storage, receipts or recent jobs. **INFERRED** cause: the runner `/control` call exceeds the API proxy's 5 s timeout (`api/main.py`, `urlopen(..., timeout=5)`) or raises an error, since `/readiness` on the same runner works. Response time ≈ 4.6 s. **UNKNOWN** without runner logs.
3. **VERIFIED:** No scheduled receipts on 2026-09-20 (§3.3). **UNKNOWN** cause.
4. **VERIFIED:** The WaPOR refresh is not producing artifacts. The 2026-09-19 probe reported `ready` for 2026-09 D1, the workflow's `ready` branch calls `wapor-tabia-summary`, and yet no `fao-wapor-v3-l2-202609-d1*` exists in `raw/` or `outputs/`. **UNKNOWN:** failure point. **INFERRED** contributing design issue: unlike CHIRPS final, the WaPOR workflow reads the job **once after 60 s**, with no "still running" loop, so a longer job is recorded as `running` and never followed up.
5. **VERIFIED:** CHIRPS rapid is stuck at `ready`. The probe reports a fresh pentad with no summary, but the active workflow has no summary branch by design. Rapid rainfall therefore stays at the 2026-09-05 window unless run manually.
6. **VERIFIED:** NDVI and SWI are `degraded`, and metadata-only by design. Latest retained is 2026-08-21, while CDSE has a 2026-09-01 item. No acquisition branch is active.
7. **VERIFIED:** LST is on a superseded product (v2). The latest retained snapshot is 2026-06-01, and 660/748 Tabias are non-ok.
8. **VERIFIED:** Two degenerate Tabia geometries exist (§5.5). No quality field or identity flag distinguishes them from ordinary Tabias.
9. **VERIFIED:** `coverage_pct` is semantically inconsistent across sources. It is binary for CHIRPS and WaPOR and a real fraction for CDSE (§6.1). The readiness gate averages it ("Mean Tabia coverage is below the readiness policy" for CHIRPS), which mixes counts of unavailable Tabias with coverage.
10. **VERIFIED:** Freshness uses the start of month for CHIRPS final (§2 note), which always reports the newest provider month as stale after 45 days.
11. **VERIFIED:** Tracked workflow JSON has drifted from live n8n in three ways:
    - The FEWS NET definition is `active: true` in Git, but inactive in the 09-14 export. Its registry row says "pending local n8n activation". Its live activation state is **UNKNOWN**.
    - The two publisher workflows exist only on `origin/main`. Their live import or activation state is **UNKNOWN**. They carry `executeCommand` nodes that reach the production VPS by SFTP/SSH.
    - Duplicate SWI and LST summary workflows exist in n8n (two IDs each).
12. **VERIFIED:** There is no retry, error workflow, or notification on any workflow. There is no persistent runner job log, because job state is in memory.
13. **VERIFIED:** Development routes, including an **unauthenticated `POST /drought/development/priority/model-configuration`**, are compiled into the same API image used by the production overlay. There is no environment gate in `api/main.py`. The edge Nginx has no `location` rule excluding `/map/api/drought/development/`. **INFERRED:** risk depends on whether the production DB contains these tables (not examined; out of scope).
14. **VERIFIED (at `1f73a3d`):** The dev fixture is still wired into the outlook and exposure modes. Its state in the running build is **UNKNOWN** (§7.3). Observed-rainfall `latest` is truncated to 100 by default.
15. **VERIFIED:** WMS `GetCapabilities` takes 10.2 s. `MS_DEBUGLEVEL=5` and `CPL_DEBUG=ON` are set on MapServer.
16. **VERIFIED:** No TSIRD raster is a COG (§4.3), and CDSE raw rasters use legacy Deflate tag 32946.
17. **VERIFIED:** Stray file `$null` at the repository root. It contains ripgrep error text from a PowerShell redirect. It is untracked.
18. **VERIFIED:** Documentation drift:
    - The master context says `docker-compose.local.yml` is Git-ignored; it is tracked.
    - The master context is anchored to `8848d9d`.
    - `n8n-storage-baseline.md` and the registry say "six active". The export shows six, but the tracked FEWS JSON implies seven.
19. **VERIFIED:** `data/drought/cache/` holds 62 legacy root-level CHIRPS June/July TIFs outside the `tabia-extent-v1/` convention. **INFERRED:** they are superseded by `tabia-extent-v1/`, because code writes only to subdirectories.
20. **VERIFIED:** Woreda has no stable identity or boundary version (§5.5).

---

## One-page summary

### What is solid

- **Tabia identity.** A deterministic, versioned `tsird_tabia_id` (`tsird-tabias-v1`) is used as the join key in every drought table, and duplicate-`T8ID` rows are flagged (65). All six indicators emit exactly 748 rows per run. **VERIFIED.**
- **Evidence history.** Deterministic run IDs, `ON CONFLICT` loaders, per-run raster SHA-256 and manifests. The retained history is:
  - CHIRPS final 1991–2020 baseline + Jan–Aug 2026.
  - NDVI and WaPOR monthly 2018-01 → 2026-08.
  - An 8-year candidate seasonal reference (8,952 rows per indicator).
  - FEWS NET issues Jan–Jul 2026.

  No automated deletion exists. **VERIFIED.**
- **Safety rails.** The runner accepts only fixed endpoints, holds a global single-job lock (409), has no host port, and has no Docker socket. The public release route stays unavailable (404) until an approved pointer exists. The priority model has a published-immutability trigger. **VERIFIED.**
- **Probe-gated acquisition.** Probes compare provider timestamps with local receipts before any download. Scheduled probes ran on time through 2026-09-19. **VERIFIED.**
- **Honest state reporting.** The readiness gate reports `not_ready` with explicit reasons. **VERIFIED.**

### What is fragile

- **Provenance.** Nobody can currently say which code the running containers were built from. The checkout is 51 commits behind `origin/main`, and 19 worktrees exist. **VERIFIED.**
- **Observability.** Pipeline Control returns 503. n8n history needs sign-in. Runner job state is in memory. No retries, error workflows or notifications exist. No receipts appeared on 2026-09-20, and the WaPOR `ready` → refresh path produced no artifact. **VERIFIED.**
- **Source currency.** Only CHIRPS final and WaPOR have automated acquisition. NDVI, SWI and CHIRPS rapid stop at probe. LST is on a superseded product. **VERIFIED.**
- **Quality semantics.** `coverage_pct` is binary for CHIRPS and WaPOR, `grid_cell_count` is summed over periods for CHIRPS, and QA flags are stored but never applied. **VERIFIED.**
- **Boundaries.** Two degenerate Tabia slivers exist, and Woredas have no versioned identity. **VERIFIED.**
- **Production exposure.** Development routes, including an unauthenticated configuration POST, ship in the shared API image. Two publisher workflows that reach the VPS exist in Git, and their live state is unknown. **VERIFIED / UNKNOWN.**

### What must exist before a Tabia-level "insufficient evidence" treatment can be built

These are the missing prerequisites. No fixes are proposed here.

1. **Known code baseline.** It must be recorded which commit and image the DEV stack runs. Every rule must be traceable to the code that produced the evidence.
2. **A per-row observation date and a per-row processing version.** This means a TSIRD `method_version` or code SHA, plus `boundary_set_version`, on every run table (currently missing for rainfall, prelim, NDVI, SWI and LST run tables, and absent from the SWI and LST manifests).
3. **A consistent, area-based coverage measure per Tabia per source.** It should give the fraction of the Tabia's area covered by valid pixels, not a pixel-centre count. It must be computed identically for all sources, with nodata, `dataMask` and QA exclusions counted separately.
4. **Tabia polygon area and native pixel area for each source.** Stored together, they give the Tabia-to-pixel size ratio. That ratio is the only way to detect "Tabia smaller than one pixel" rather than inferring it from `grid_cell_count = 0`.
5. **Pixel-sharing metadata.** For each Tabia and source, record the number of distinct source pixels intersecting it, and how many of those pixels also intersect other Tabias (or a pixel→Tabia overlap table). Today this is **not stored anywhere**.
6. **An explicit, enumerated insufficiency reason per row.** Candidate reasons: no pixel intersects; below the coverage threshold; all nodata or QA-masked; stale source; degraded run; geometry defect; baseline unavailable. This replaces the single `insufficient_grid_coverage`.
7. **Applied QA masking decisions** for NDVI, SWI and LST (which QFLAG values exclude a pixel), reviewed and versioned. Today the flags are only diagnostics.
8. **Per-row or per-run freshness computed consistently.** This requires an agreed observation reference date (period end rather than month start for CHIRPS).
9. **Boundary remediation decisions** for the two degenerate slivers and the 65 duplicate-`T8ID` identities, plus a stable Woreda identity and version if roll-up is intended.
10. **Reliable operational evidence.** Working Pipeline Control, readable n8n execution history, and persistent runner job logs. Without them, a Tabia marked "insufficient" because an acquisition silently failed cannot be told apart from one that is insufficient by geometry.
