#!/usr/bin/env node
/*
 * Fixed-purpose automatic publisher for retained TSIRD indicator evidence.
 * It deliberately accepts only a verified VPS host.  All API paths, raster
 * names, local staging paths, SSH identities and remote action are fixed.
 */
"use strict";

const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const FRESHNESS_CONTRACT = require("./drought-indicator-freshness-contract.json");

const API_BASE = "http://tsird-edge:8080";
const STAGING_ROOT = "/home/node/.n8n/tsird-drought-indicator-staging";
const NATIVE_ROOT = "/opt/tsird-drought-native-rasters";
const KEY_ROOT = "/home/node/.n8n/tsird-drought-publisher-keys";
const UPLOAD_USER = "tsird-release-upload";
const ACTIVATE_USER = "tsird-release-activate";
const INDICATORS = {
  observed: "/map/api/drought/development/observed-rainfall/latest?limit=748",
  rapid: "/map/api/drought/development/preliminary-rainfall/latest?limit=748",
  vegetation: "/map/api/drought/development/ndvi/latest?limit=748",
  vegetation_moisture: "/map/api/drought/development/hls-ndmi/latest?limit=748",
  soil_water: "/map/api/drought/development/swi/latest?limit=748",
  thermal: "/map/api/drought/development/lst/latest?limit=748",
  water_use: "/map/api/drought/development/wapor/latest?limit=748",
};
const RASTERS = [
  ["native-raster-chirps", "chirps-current-rainfall.tif", "TSIRD display-ready CHIRPS final rainfall native grid", "observed"],
  ["native-raster-rapid", "chirps-rapid-rainfall.tif", "TSIRD display-ready CHIRPS preliminary rainfall native grid", "rapid"],
  ["native-raster-ndvi", "ndvi-current.tif", "TSIRD display-ready Copernicus NDVI native grid", "vegetation"],
  ["native-raster-swi", "swi040-current.tif", "TSIRD display-ready Copernicus SWI-040 native grid", "soil_water"],
  ["native-raster-lst", "lst-current.tif", "TSIRD display-ready Copernicus LST native grid", "thermal"],
  ["native-raster-wapor", "wapor-transpiration-current.tif", "TSIRD display-ready FAO WaPOR transpiration native grid", "water_use"],
];
const SUMMARY_FIELDS = {
  observed: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "rainfall_mm", "baseline_median_mm", "percentile", "condition_class", "coverage_pct", "quality_status"],
  rapid: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "rainfall_mm", "baseline_median_mm", "provisional_percentile", "comparison_status", "coverage_pct", "quality_status"],
  vegetation: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "ndvi_mean", "ndvi_median", "coverage_pct", "quality_status"],
  vegetation_moisture: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "ndmi_mean", "ndmi_median", "coverage_pct", "quality_status"],
  soil_water: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "swi010_mean", "swi040_mean", "swi100_mean", "coverage_pct", "quality_status"],
  thermal: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "lst_c_mean", "errorbar_c_mean", "coverage_pct", "quality_status"],
  water_use: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "transpiration_mm", "aeti_mm", "coverage_pct", "quality_status"],
};
const HISTORY_SOURCES = ["rapid", "ndvi", "vegetation_moisture", "swi", "lst", "wapor"];
const HISTORY_FIELDS = ["tsird_tabia_id", "value", "baseline_median_mm", "percentile", "comparison_status", "coverage_pct", "quality_status", "reference_median", "reference_deviation_pct", "reference_year_count", "reference_status", "tabia_name_en", "woreda_name_en", "zone_name_en"];
const EXPOSURE_MEASURES = ["population", "cropland", "road"];
const EXPOSURE_PROPERTIES = {
  population: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "population_total", "people_per_sq_km", "coverage_pct", "quality_status"],
  cropland: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "cropland_pct", "cropland_area_ha", "coverage_pct", "quality_status"],
  road: ["tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "nearest_road_m", "tigray_roads_2006_intersects", "quality_status"],
};
const MAPSHAPER_VERSION = "mapshaper@0.7.83";
const DISPLAY_SIMPLIFICATION_INTERVAL_METERS = 75;
const DISPLAY_VERTEX_FLOOR = 4;
const KNOWN_SOURCE_FLOOR_TABIA_IDS = new Set([
  "tsird-tabia-v1-eaac4242a1fc0b5b3399463efb3e4ccd", // Debre Genet, Kola Temben
  "tsird-tabia-v1-490fc743c6304faac0849b61ae167eb5", // Menachek, Degua Temben
]);
// This version participates in the persistent release fingerprint. A delivery
// contract change must produce one replacement package even if observations
// have not changed; otherwise an old display representation would persist.
const DISPLAY_GEOMETRY_CONTRACT_VERSION = "topojson-interval-75m-v1";

const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
// Match the VPS forced-command contract: ISO date separators remain while
// time colons are removed for a filesystem-safe identifier.
const compactId = () => now().replace(/:/g, "").replace("Z", "Z-indicators");
const sha256 = (filename) => crypto.createHash("sha256").update(fs.readFileSync(filename)).digest("hex");
const jsonBytes = (data) => Buffer.from(`${JSON.stringify(data)}\n`, "utf8");
const writeJson = (filename, data) => {
  const bytes = jsonBytes(data);
  fs.writeFileSync(filename, bytes);
  // The release-ID route serves this prebuilt sidecar directly. Keep the
  // compression work off the constrained VPS and preserve deterministic bytes.
  fs.writeFileSync(`${filename}.gz`, zlib.gzipSync(bytes, {mtime: 0}));
  return [bytes.length, sha256(filename)];
};
const fail = (message) => { throw new Error(message); };
function windowFor(run) {
  const start = run.observation_start || run.source_period_start || run.period_start || run.source_latest_month;
  const end = run.observation_end || run.source_period_end || run.period_end || run.source_latest_month;
  if (typeof start !== "string" || typeof end !== "string") fail("indicator run lacks a source-observation window");
  return [start.slice(0, 10), end.slice(0, 10)];
}
function freshnessFor(payloads) {
  if (!FRESHNESS_CONTRACT || FRESHNESS_CONTRACT.schema_version !== "tsird-drought-indicator-freshness-contract/v1" || !Array.isArray(FRESHNESS_CONTRACT.sources)) fail("indicator freshness contract is invalid");
  return FRESHNESS_CONTRACT.sources.map((source) => {
    const payload = payloads[source.key];
    if (!payload || !payload.run) fail(`${source.key} has no run metadata for freshness`);
    const [, end] = windowFor(payload.run);
    const observed = new Date(`${end}T00:00:00Z`);
    if (Number.isNaN(observed.valueOf())) fail(`${source.key} has an invalid source-observation end date`);
    const shift = (days) => new Date(observed.valueOf() + Number(days) * 86400000).toISOString().slice(0, 10);
    return {
      source_key: source.key,
      label: source.label,
      source_observation_end: end,
      expected_next: shift(source.expected_after_days),
      stale_after: shift(source.stale_after_days),
      automation_state: source.automation_state,
    };
  });
}
function asset(id, kind, relativePath, size, checksum, source, start, end, version, boundary) {
  return { asset_id:id, kind, relative_path:relativePath, byte_size:size, sha256:checksum, source,
    source_observation_start:start, source_observation_end:end, retrieved_at:now(), processing_version:version,
    quality_state:"validated", interpretation_boundary:boundary };
}
async function getJson(endpoint) {
  const response = await fetch(`${API_BASE}${endpoint}`, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) fail(`development API ${endpoint} returned HTTP ${response.status}`);
  const payload = await response.json();
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) fail(`development API ${endpoint} is not an object`);
  return payload;
}
function usable(payload, name) {
  const run = payload.run;
  const rows = name === "observed" ? payload.conditions : payload.summaries;
  if (!run || typeof run !== "object" || !Array.isArray(rows) || !rows.length) fail(`${name} has no complete retained Tabia evidence`);
  if (name === "vegetation_moisture" && (run.run_scope !== "full_development" || rows.length !== 748)) {
    fail("vegetation_moisture must be a full 748-Tabia development run before public packaging");
  }
  if (["failed", "unavailable"].includes(String(run.status || "").toLowerCase())) fail(`${name} source state is not publishable`);
  if (!rows.some((row) => row && ["ok", "validated"].includes(String(row.quality_status || "").toLowerCase()) &&
    (row.coverage_pct == null || Number(row.coverage_pct) >= 90))) fail(`${name} contains no quality-approved Tabia summaries`);
}
function publicWorkspace(payloads) {
  const indicators = {};
  for (const [name, payload] of Object.entries(payloads)) {
    const run = payload.run;
    const rows = name === "observed" ? payload.conditions : payload.summaries;
    const publicRun = {};
    for (const key of ["run_id", "source_product", "source_version", "status", "analysis_year", "season_months", "period_start", "period_end", "observation_start", "observation_end", "source_period_start", "source_period_end", "native_resolution", "pentad_count", "run_scope", "source_collections", "min_valid_observation_coverage_pct"]) if (run[key] != null) publicRun[key] = run[key];
    if (name === "vegetation_moisture") {
      publicRun.status = "experimental retained evidence";
      publicRun.run_scope = "experimental_public";
    }
    indicators[name] = { run: publicRun, summaries: rows.filter((row) => row && typeof row === "object").map((row) => {
      const safe = {}; for (const field of SUMMARY_FIELDS[name]) if (Object.hasOwn(row, field)) safe[field] = row[field]; return safe;
    })};
  }
  return { schema_version:"tsird-public-drought-workspace/v1",
    interpretation_boundary:"Approved retained indicator summaries only. They are separate evidence views, not a combined drought class, food-security classification, forecast, allocation recommendation, or operational decision.", indicators };
}
const safeSuffix = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function observedIndex(payload) {
  if (!Array.isArray(payload.runs)) fail("observed rainfall snapshot index is invalid");
  const fields = ["run_id", "source_product", "source_version", "analysis_year", "season_months", "baseline_year_start", "baseline_year_end", "source_latest_month", "record_count", "usable_count"];
  return {schema_version:"tsird-public-observed-rainfall-runs/v1", selection_note:"Historical selections are retained observations, not forecasts or model backtests.", runs:payload.runs.filter((run) => run && typeof run === "object").map((run) => { const safe={}; for (const field of fields) if (run[field] != null) safe[field]=run[field]; return safe; })};
}
function observedSnapshot(payload) {
  if (!payload.run || !Array.isArray(payload.conditions)) fail("observed rainfall snapshot is invalid");
  const run = {}; for (const field of ["run_id", "source_product", "source_version", "status", "analysis_year", "season_months", "baseline_year_start", "baseline_year_end", "source_latest_month", "observation_start", "observation_end", "native_resolution"]) if (payload.run[field] != null) run[field]=payload.run[field];
  return {schema_version:"tsird-public-observed-rainfall/v1", snapshot_kind:"archived_observation", run, artifact:{native_resolution:run.native_resolution || "Tabia summary"}, conditions:payload.conditions.filter((row) => row && typeof row === "object").map((row) => { const safe={}; for (const field of SUMMARY_FIELDS.observed) if (Object.hasOwn(row,field)) safe[field]=row[field]; return safe; })};
}
function historyIndex(source, payload) {
  if (!Array.isArray(payload.runs)) fail(`${source} evidence index is invalid`);
  const fields = ["run_id", "evidence_kind", "observation_start", "observation_end", "native_resolution", "status", "quality_summary"];
  return {schema_version:"tsird-public-evidence-runs/v1", indicator:source, selection_note:"Retained source observations only; a selected date does not create a forecast, class, or priority result.", runs:payload.runs.filter((run) => run && typeof run === "object").map((run) => { const safe={}; for (const field of fields) if (run[field] != null) safe[field]=run[field]; return safe; })};
}
function historySnapshot(source, run, payload) {
  if (!Array.isArray(payload.rows)) fail(`${source} summary is invalid`);
  const publicRun={}; for (const field of ["run_id", "observation_start", "observation_end", "native_resolution", "status"]) if (run[field] != null) publicRun[field]=run[field];
  return {schema_version:"tsird-public-evidence-snapshot/v1", indicator:source, run:publicRun, rows:payload.rows.filter((row) => row && typeof row === "object").map((row) => { const safe={}; for (const field of HISTORY_FIELDS) if (Object.hasOwn(row,field)) safe[field]=row[field]; return safe; })};
}
function roundDisplayCoordinates(value, precision = 5) {
  if (typeof value === "number") return Number(value.toFixed(precision));
  return Array.isArray(value) ? value.map((item) => roundDisplayCoordinates(item, precision)) : value;
}
function tabiaGeometry(payload) {
  if (!payload || payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) fail("Tabia geometry is invalid");
  return {type:"FeatureCollection", schema_version:"tsird-public-tabia-geometry/v1", features:payload.features.map((feature) => {
    if (!feature || !feature.geometry || !feature.properties || typeof feature.properties.tsird_tabia_id !== "string") fail("Tabia geometry feature is invalid");
    const properties={}; for (const field of ["tsird_tabia_id", "tabia_name_en", "tabia_name_ti", "woreda_name_en", "woreda_name_ti", "zone_name_en"]) if (Object.hasOwn(feature.properties,field)) properties[field]=feature.properties[field];
    return {type:"Feature",geometry:{...feature.geometry, coordinates:roundDisplayCoordinates(feature.geometry.coordinates)},properties};
  })};
}
function geometryIds(payload) {
  if (!payload || payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) fail("Tabia geometry is invalid");
  const ids = new Set();
  for (const feature of payload.features) {
    const id = feature && feature.properties && feature.properties.tsird_tabia_id;
    if (typeof id !== "string" || !feature.geometry || !feature.geometry.coordinates || ids.has(id)) fail("Tabia geometry feature is invalid");
    ids.add(id);
  }
  return ids;
}
function ringVertexCount(ring) {
  if (!Array.isArray(ring) || !ring.length) fail("Tabia geometry contains an invalid polygon ring");
  const count = ring.length > 1 && JSON.stringify(ring[0]) === JSON.stringify(ring[ring.length - 1]) ? ring.length - 1 : ring.length;
  if (count < 3) fail("Tabia geometry contains a degenerate polygon ring");
  return count;
}
function featureVertexCount(feature) {
  const geometry = feature && feature.geometry;
  if (!geometry || typeof geometry !== "object") fail("Tabia geometry feature is invalid");
  let rings;
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) rings = geometry.coordinates;
  else if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) rings = geometry.coordinates.flat();
  else fail("Tabia geometry contains a non-polygon feature");
  return rings.reduce((total, ring) => total + ringVertexCount(ring), 0);
}
function displayVertexStatistics(geometry) {
  if (!geometry || !Array.isArray(geometry.features) || !geometry.features.length) fail("Tabia geometry has no features for vertex statistics");
  const values = geometry.features.map(featureVertexCount).sort((left, right) => left - right);
  const midpoint = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[midpoint] : (values[midpoint - 1] + values[midpoint]) / 2;
  return {feature_count:values.length, minimum_vertices:values[0], median_vertices:median, maximum_vertices:values[values.length - 1], floor_vertices:DISPLAY_VERTEX_FLOOR, floor_feature_count:values.filter((value) => value <= DISPLAY_VERTEX_FLOOR).length};
}
function floorTabiaIds(geometry) {
  if (!geometry || !Array.isArray(geometry.features)) fail("Tabia geometry has no features");
  const ids = new Set();
  for (const feature of geometry.features) {
    const id = feature && feature.properties && feature.properties.tsird_tabia_id;
    if (typeof id !== "string") fail("Tabia geometry feature is invalid");
    if (featureVertexCount(feature) <= DISPLAY_VERTEX_FLOOR) ids.add(id);
  }
  return ids;
}
function mapshaperBin() {
  const configured = process.env.TSIRD_MAPSHAPER_BIN;
  const bundled = path.join(__dirname, "node_modules", ".bin", "mapshaper");
  // A Windows bind mount preserves package files but may not preserve npm's
  // POSIX .bin symlink. The package's own Node entry point is equivalent and
  // works in the Linux n8n container without broadening the executable path.
  const packageEntry = path.join(__dirname, "node_modules", "mapshaper", "bin", "mapshaper");
  for (const candidate of [configured, bundled, packageEntry]) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  fail(`topology-preserving display simplifier is unavailable; install ${MAPSHAPER_VERSION} beside the publisher before activating the workflow`);
}
function simplifyDisplayGeometry(geometry, releaseDir) {
  const expected = geometryIds(geometry);
  const sourceFloorIds = floorTabiaIds(geometry);
  if ([...sourceFloorIds].some((id) => !KNOWN_SOURCE_FLOOR_TABIA_IDS.has(id))) fail("Tabia geometry contains an unrecognised low-vertex source boundary");
  const sourcePath = path.join(releaseDir, ".tabia-geometry-source.json");
  const outputPath = path.join(releaseDir, ".tabia-geometry-simplified.json");
  fs.writeFileSync(sourcePath, jsonBytes(geometry), {mode:0o600});
  try {
    childProcess.execFileSync(mapshaperBin(), [sourcePath, "-simplify", `interval=${DISPLAY_SIMPLIFICATION_INTERVAL_METERS}m`, "keep-shapes", "-o", "format=geojson", "precision=0.00001", outputPath], {stdio:"pipe"});
    const simplified = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    const actual = geometryIds(simplified);
    if (actual.size !== expected.size || [...actual].some((id) => !expected.has(id))) fail("topology-preserving display simplifier changed the released Tabia identity set");
    const simplifiedFloorIds = floorTabiaIds(simplified);
    if ([...simplifiedFloorIds].some((id) => !sourceFloorIds.has(id))) fail("topology-preserving display simplification introduced one or more low-vertex Tabias; choose a more faithful interval");
    const vertexStatistics = displayVertexStatistics(simplified);
    Object.assign(vertexStatistics, {preexisting_floor_feature_count:simplifiedFloorIds.size, preexisting_floor_tabia_ids:[...simplifiedFloorIds].sort(), introduced_floor_feature_count:0});
    simplified.schema_version = geometry.schema_version || "tsird-public-tabia-geometry/v1";
    simplified.display_coordinate_precision = 5;
    simplified.display_simplification = {engine:MAPSHAPER_VERSION, method:"interval", interval_meters:DISPLAY_SIMPLIFICATION_INTERVAL_METERS, topology:"shared Tabia arcs retained together with keep-shapes"};
    simplified.display_vertex_statistics = vertexStatistics;
    simplified.display_geometry_note = "Display-only geometry simplified with shared Tabia topology and five-decimal output precision; analytical PostGIS boundaries are unchanged.";
    return simplified;
  } catch (error) {
    if (error && error.code === "ENOENT") fail(`topology-preserving display simplifier is unavailable; install ${MAPSHAPER_VERSION} beside the publisher before activating the workflow`);
    fail(`topology-preserving display simplification failed: ${error && (error.stderr || error.message) ? String(error.stderr || error.message).trim() : "unknown error"}`);
  } finally {
    fs.rmSync(sourcePath, {force:true});
    fs.rmSync(outputPath, {force:true});
  }
}
function encodeDisplayTopology(geometry, releaseDir) {
  const sourcePath = path.join(releaseDir, ".tabia-geometry-display-source.json");
  const outputPath = path.join(releaseDir, ".tabia-geometry-display.topojson");
  fs.writeFileSync(sourcePath, jsonBytes(geometry), {mode:0o600});
  try {
    childProcess.execFileSync(mapshaperBin(), [sourcePath, "-o", "format=topojson", outputPath], {stdio:"pipe"});
    const topology = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    if (!topology || topology.type !== "Topology" || !topology.objects || typeof topology.objects !== "object") fail("TopoJSON display encoding produced invalid topology");
    for (const key of ["schema_version", "display_coordinate_precision", "display_simplification", "display_vertex_statistics", "display_geometry_note"]) topology[key] = geometry[key];
    return topology;
  } catch (error) {
    if (error && error.code === "ENOENT") fail(`topology-preserving display simplifier is unavailable; install ${MAPSHAPER_VERSION} beside the publisher before activating the workflow`);
    fail(`TopoJSON display encoding failed: ${error && (error.stderr || error.message) ? String(error.stderr || error.message).trim() : "unknown error"}`);
  } finally {
    fs.rmSync(sourcePath, {force:true});
    fs.rmSync(outputPath, {force:true});
  }
}
function publicExposure(measure, payload, expectedTabiaIds) {
  if (!EXPOSURE_PROPERTIES[measure] || payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) fail(`${measure} exposure payload is not a FeatureCollection`);
  const ids = new Set();
  const features = payload.features.map((feature) => {
    const properties = feature && feature.properties;
    const geometry = feature && feature.geometry;
    const tabiaId = properties && properties.tsird_tabia_id;
    if (typeof tabiaId !== "string" || !geometry || typeof geometry !== "object") fail(`${measure} exposure feature is incomplete`);
    ids.add(tabiaId);
    const safe = {}; for (const key of EXPOSURE_PROPERTIES[measure]) if (Object.hasOwn(properties, key)) safe[key] = properties[key];
    return {type:"Feature", id:tabiaId, geometry, properties:safe};
  });
  if (ids.size !== expectedTabiaIds.size || [...ids].some((id) => !expectedTabiaIds.has(id))) fail(`${measure} exposure does not cover the released Tabia boundary set`);
  const metadata = payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {};
  const safeMetadata = {}; for (const key of ["measure", "run_id", "reference_year", "source_release", "cropland_class", "native_resolution", "source_product", "method"]) if (Object.hasOwn(metadata, key)) safeMetadata[key] = metadata[key];
  return {type:"FeatureCollection", schema_version:"tsird-public-tabia-exposure/v1", metadata:safeMetadata, features};
}
async function main() {
  const host = process.argv[2] || "";
  if (!/^[A-Za-z0-9.-]+$/.test(host)) fail("production host is invalid");
  for (const required of ["node", "sftp", "ssh", "mktemp"]) {
    try { childProcess.execFileSync("sh", ["-c", `command -v ${required}`], { stdio:"ignore" }); } catch { fail(`required command unavailable: ${required}`); }
  }
  for (const required of [path.join(KEY_ROOT, "tsird-drought-release-upload"), path.join(KEY_ROOT, "tsird-drought-release-activate"), path.join(KEY_ROOT, "known_hosts")]) if (!fs.existsSync(required)) fail(`missing controlled publisher input: ${required}`);
  const payloads = {};
  for (const [name, endpoint] of Object.entries(INDICATORS)) { payloads[name] = await getJson(endpoint); usable(payloads[name], name); }
  const rainfall = await getJson("/map/api/drought/development/evidence/rainfall/runs");
  if (!Array.isArray(rainfall.runs) || !rainfall.runs.length || !rainfall.runs[0] || typeof rainfall.runs[0] !== "object") fail("final rainfall evidence index is incomplete");
  const boundary = "Automatically published retained indicator evidence only. Each source is shown separately; it is not a combined drought class, food-security classification, forecast, allocation recommendation, or operational decision.";
  const workspace = publicWorkspace(payloads);
  const observedRunsRaw = await getJson("/map/api/drought/development/observed-rainfall/runs?limit=60");
  const observedRuns = observedIndex(observedRunsRaw);
  if (!observedRuns.runs.length) fail("observed rainfall snapshot index is empty");
  const observedSnapshots = {};
  let geometry = null;
  for (const run of observedRuns.runs) {
    const runId = run.run_id; if (typeof runId !== "string" || !safeSuffix(runId)) fail("observed rainfall run ID is invalid");
    observedSnapshots[runId] = observedSnapshot(await getJson(`/map/api/drought/development/observed-rainfall/runs/${encodeURIComponent(runId)}?limit=748`));
    if (!geometry) geometry = tabiaGeometry(await getJson(`/map/api/drought/development/observed-rainfall/runs/${encodeURIComponent(runId)}/features`));
  }
  const expectedTabiaIds = geometryIds(geometry);
  if (!expectedTabiaIds.size) fail("released Tabia geometry is incomplete");
  const exposures = {};
  for (const measure of EXPOSURE_MEASURES) exposures[measure] = publicExposure(measure, await getJson(`/map/api/drought/development/exposure/${measure}/features`), expectedTabiaIds);
  const histories = {};
  for (const source of HISTORY_SOURCES) {
    const hls = source === "vegetation_moisture";
    const index = historyIndex(source, await getJson(hls ? "/map/api/drought/development/hls-ndmi/runs?limit=60" : `/map/api/drought/development/evidence/${source}/runs`));
    if (!index.runs.length) fail(`${source} evidence index is empty`);
    const snapshots = {};
    for (const run of index.runs) {
      const runId = run.run_id; if (typeof runId !== "string" || !safeSuffix(runId)) fail(`${source} run ID is invalid`);
      const payload = hls
        ? await getJson(`/map/api/drought/development/hls-ndmi/latest?limit=748&run_id=${encodeURIComponent(runId)}`)
        : await getJson(`/map/api/drought/development/evidence/${source}/runs/${encodeURIComponent(runId)}/summary`);
      const normalized = hls
        ? { rows: (payload.summaries || []).map((row) => ({...row, value: row.ndmi_mean})) }
        : payload;
      snapshots[runId] = historySnapshot(source, run, normalized);
    }
    histories[source] = {index, snapshots};
  }
  const publicRainfall = { schema_version:"tsird-public-rainfall-evidence-index/v1", runs: rainfall.runs.map((run) => ({
    run_id:run.run_id, evidence_kind:run.evidence_kind, native_resolution:run.native_resolution,
    observation_start:run.observation_start, observation_end:run.observation_end, quality_summary:run.quality_summary,
    source_product:run.provenance && run.provenance.source_product, method:run.provenance && run.provenance.method,
    interpretation_boundary:"Retained rainfall evidence only; it does not create a drought class or combined score." })) };
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify({workspace, publicRainfall, observedRuns, observedSnapshots, geometry, histories, exposures, display_geometry_contract:DISPLAY_GEOMETRY_CONTRACT_VERSION, rasters:RASTERS.map((entry) => [entry[1], sha256(path.join(NATIVE_ROOT, entry[1]))])})).digest("hex");
  fs.mkdirSync(STAGING_ROOT, {recursive:true, mode:0o700});
  const receiptFile = path.join(STAGING_ROOT, "last-successful-fingerprint.json");
  if (fs.existsSync(receiptFile)) { try { if (JSON.parse(fs.readFileSync(receiptFile, "utf8")).fingerprint === fingerprint) { console.log(JSON.stringify({status:"current", note:"No retained indicator or native raster change; public pointer was not moved."})); return; } } catch {} }
  const releaseId = compactId(); const releaseDir = path.join(STAGING_ROOT, releaseId); fs.mkdirSync(releaseDir, {mode:0o700});
  try {
    geometry = simplifyDisplayGeometry(geometry, releaseDir);
    const displayGeometry = encodeDisplayTopology(geometry, releaseDir);
    const written = {};
    written["drought-evidence-summary.json"] = writeJson(path.join(releaseDir, "drought-evidence-summary.json"), publicRainfall);
    written["drought-workspace-latest.json"] = writeJson(path.join(releaseDir, "drought-workspace-latest.json"), workspace);
    written["tabia-geometry.json"] = writeJson(path.join(releaseDir, "tabia-geometry.json"), geometry);
    written["tabia-geometry-display.topojson"] = writeJson(path.join(releaseDir, "tabia-geometry-display.topojson"), displayGeometry);
    written["observed-rainfall-runs.json"] = writeJson(path.join(releaseDir, "observed-rainfall-runs.json"), observedRuns);
    for (const [measure, features] of Object.entries(exposures)) written[`exposure-${measure}.json`] = writeJson(path.join(releaseDir, `exposure-${measure}.json`), features);
    for (const [runId, snapshot] of Object.entries(observedSnapshots)) written[`observed-rainfall-run-${safeSuffix(runId)}.json`] = writeJson(path.join(releaseDir, `observed-rainfall-run-${safeSuffix(runId)}.json`), snapshot);
    for (const [source, history] of Object.entries(histories)) {
      written[`evidence-${source}-runs.json`] = writeJson(path.join(releaseDir, `evidence-${source}-runs.json`), history.index);
      for (const [runId, snapshot] of Object.entries(history.snapshots)) written[`evidence-${source}-run-${safeSuffix(runId)}.json`] = writeJson(path.join(releaseDir, `evidence-${source}-run-${safeSuffix(runId)}.json`), snapshot);
    }
    const status = {schema_version:"tsird-drought-automatic-indicator-release-status/v1", environment:"development-to-production", release_id:releaseId, release_state:"auto-validated", release_channel:"indicator-evidence", generated_at:now(), note:"Published automatically only after complete source-specific Tabia quality and coverage checks. The existing public indicator release remains current when checks fail."};
    written["status.json"] = writeJson(path.join(releaseDir, "status.json"), status);
    const [start, end] = windowFor(payloads.observed.run);
    const assets = [
      asset("drought-evidence-summary", "drought_evidence_summary", "drought-evidence-summary.json", ...written["drought-evidence-summary.json"], "TSIRD retained CHIRPS rainfall evidence index", start, end, publicRainfall.schema_version, boundary),
      asset("drought-workspace-latest", "vector_display_summary", "drought-workspace-latest.json", ...written["drought-workspace-latest.json"], "TSIRD retained Tabia indicator summaries", start, end, workspace.schema_version, boundary),
      asset("tabia-geometry", "vector_display_summary", "tabia-geometry.json", ...written["tabia-geometry.json"], "TSIRD Tabia boundary geometry for retained evidence display", start, end, geometry.schema_version, `${boundary} Boundary geometry joins only to released Tabia evidence summaries.`),
      asset("tabia-geometry-display", "vector_display_summary", "tabia-geometry-display.topojson", ...written["tabia-geometry-display.topojson"], "TSIRD shared-arc Tabia display geometry for retained evidence", start, end, geometry.schema_version, `${boundary} Shared-arc display geometry only; analytical PostGIS boundaries are unchanged.`),
      asset("observed-rainfall-runs", "drought_evidence_summary", "observed-rainfall-runs.json", ...written["observed-rainfall-runs.json"], "TSIRD retained observed rainfall snapshot index", start, end, observedRuns.schema_version, `${boundary} Historical selections remain archived observations.`),
      asset("release-status", "public_status", "status.json", ...written["status.json"], "TSIRD automated indicator validator", start, end, status.schema_version, "Publication provenance only; it is not a scientific certification or operational decision."),
    ];
    const exposureSources = {population:"WorldPop 2025 Tabia population baseline", cropland:"ESA WorldCover 2021 Tabia cropland baseline", road:"TSIRD Tigray Roads 2006 Tabia road-proximity baseline"};
    for (const measure of EXPOSURE_MEASURES) assets.push(asset(`exposure-${measure}`, "vector_display_summary", `exposure-${measure}.json`, ...written[`exposure-${measure}.json`], exposureSources[measure], start, end, exposures[measure].schema_version, "Static Tabia context shown separately; it is not a composite risk, food-security classification, allocation recommendation, or operational decision."));
    for (const run of observedRuns.runs) {
      const filename=`observed-rainfall-run-${safeSuffix(run.run_id)}.json`; const [runStart,runEnd]=windowFor(run);
      assets.push(asset(`observed-rainfall-run-${safeSuffix(run.run_id)}`, "vector_display_summary", filename, ...written[filename], "TSIRD retained observed rainfall Tabia snapshot", runStart, runEnd, observedSnapshots[run.run_id].schema_version, `${boundary} Historical snapshot is an archived observation, not a forecast or a past decision product.`));
    }
    for (const [source, history] of Object.entries(histories)) {
      const indexFilename=`evidence-${source}-runs.json`; const [historyStart,historyEnd]=windowFor(history.index.runs[0]);
      assets.push(asset(`evidence-${source}-runs`, "drought_evidence_summary", indexFilename, ...written[indexFilename], `TSIRD retained ${source} evidence index`, historyStart, historyEnd, history.index.schema_version, `${boundary} Retained source observations remain separate.`));
      for (const run of history.index.runs) { const filename=`evidence-${source}-run-${safeSuffix(run.run_id)}.json`; const [runStart,runEnd]=windowFor(run); assets.push(asset(`evidence-${source}-run-${safeSuffix(run.run_id)}`, "vector_display_summary", filename, ...written[filename], `TSIRD retained ${source} Tabia snapshot`, runStart, runEnd, history.snapshots[run.run_id].schema_version, `${boundary} Retained source observation only; it does not create a class, forecast, or priority result.`)); }
    }
    for (const [id, filename, source, indicator] of RASTERS) {
      const sourcePath = path.join(NATIVE_ROOT, filename); const st = fs.lstatSync(sourcePath);
      if (!st.isFile() || st.isSymbolicLink()) fail(`native display raster is missing or unsafe: ${filename}`);
      // The production ingress is setgid to the activation-only group. Keep
      // staged files group-readable so that account can verify and atomically
      // activate them, while neither account receives general shell access.
      const target = path.join(releaseDir, filename); fs.copyFileSync(sourcePath, target); fs.chmodSync(target, 0o640);
      const [rasterStart, rasterEnd] = windowFor(payloads[indicator].run);
      assets.push(asset(id, "native_evidence_raster", filename, fs.statSync(target).size, sha256(target), source, rasterStart, rasterEnd, String(payloads[indicator].run.schema_version || payloads[indicator].run.run_id || "unknown"), boundary));
    }
    const manifest = {schema_version:"tsird-drought-production-release/v1", release_id:releaseId, release_state:"auto-validated", release_channel:"indicator-evidence", prepared_by:"TSIRD automated indicator validation", prepared_at:now(), previous_release_id:null, public_scope:boundary, freshness:freshnessFor(payloads), display_geometry:{asset_id:"tabia-geometry-display",format:"topojson",simplification:geometry.display_simplification,vertex_statistics:geometry.display_vertex_statistics}, assets};
    writeJson(path.join(releaseDir, "manifest.json"), manifest);
    const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "tsird-indicator-publisher-"));
    try {
      const uploadKey = path.join(runtime,"upload_key"), activateKey = path.join(runtime,"activate_key"), knownHosts = path.join(runtime,"known_hosts");
      fs.copyFileSync(path.join(KEY_ROOT,"tsird-drought-release-upload"), uploadKey); fs.copyFileSync(path.join(KEY_ROOT,"tsird-drought-release-activate"), activateKey); fs.copyFileSync(path.join(KEY_ROOT,"known_hosts"), knownHosts);
      for (const item of [uploadKey, activateKey, knownHosts]) fs.chmodSync(item,0o600);
      const filenames = ["manifest.json", "manifest.json.gz", ...assets.flatMap((item) => (
        /\.(json|geojson|topojson)$/i.test(item.relative_path)
          ? [item.relative_path, `${item.relative_path}.gz`]
          : [item.relative_path]
      ))].sort();
      const batch = [`mkdir /incoming/${releaseId}`, ...filenames.map((filename) => `put ${path.join(releaseDir, filename)} /incoming/${releaseId}/${filename}`)].join("\n") + "\n";
      const batchFile = path.join(runtime,"upload.batch"); fs.writeFileSync(batchFile,batch,{mode:0o600});
      const options = ["-o","BatchMode=yes","-o","IdentitiesOnly=yes","-o","StrictHostKeyChecking=yes","-o",`UserKnownHostsFile=${knownHosts}`,"-o","GlobalKnownHostsFile=/dev/null"];
      childProcess.execFileSync("sftp", [...options,"-i",uploadKey,"-b",batchFile,`${UPLOAD_USER}@${host}`], {stdio:"inherit"});
      childProcess.execFileSync("ssh", [...options,"-i",activateKey,`${ACTIVATE_USER}@${host}`,`activate-indicators ${releaseId}`], {stdio:"inherit"});
      fs.writeFileSync(receiptFile, JSON.stringify({fingerprint,release_id:releaseId,published_at:now()})+"\n", {mode:0o600});
      console.log(JSON.stringify({status:"published",release_id:releaseId,assets:assets.length}));
    } finally { fs.rmSync(runtime,{recursive:true,force:true}); }
  } catch (error) { fs.rmSync(releaseDir,{recursive:true,force:true}); throw error; }
}
main().catch((error) => { console.error(`ERROR: ${error.message}`); process.exit(2); });
