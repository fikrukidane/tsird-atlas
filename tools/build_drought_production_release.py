#!/usr/bin/env python3
"""Build one local-only compact TSIRD drought evidence release from read-only API outputs.

The script never downloads source rasters, contacts a production system, or
changes database state. It writes an unapproved `validated` release that must
pass the companion validator and receive a separate human approval before any
future publisher can stage it.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


API_PATHS = {
    "drought-evidence-summary.json": "/map/api/drought/development/evidence/rainfall/runs",
    "priority-replay-summary.json": "/map/api/drought/development/priority/historical-replays",
    "fews-net-context.json": "/map/api/drought/development/fews-net-context/runs",
}
WORKSPACE_PATHS = {
    "observed": "/map/api/drought/development/observed-rainfall/latest?limit=748",
    "rapid": "/map/api/drought/development/preliminary-rainfall/latest?limit=748",
    "vegetation": "/map/api/drought/development/ndvi/latest?limit=748",
    "vegetation_moisture": "/map/api/drought/development/hls-ndmi/latest?limit=748",
    "soil_water": "/map/api/drought/development/swi/latest?limit=748",
    "thermal": "/map/api/drought/development/lst/latest?limit=748",
    "water_use": "/map/api/drought/development/wapor/latest?limit=748",
}
OBSERVED_RUNS_PATH = "/map/api/drought/development/observed-rainfall/runs?limit=60"
OBSERVED_RUN_PATH = "/map/api/drought/development/observed-rainfall/runs/{run_id}?limit=748"
OBSERVED_FEATURE_PATH = "/map/api/drought/development/observed-rainfall/runs/{run_id}/features"
# These are retained, Tabia-level observations.  They are deliberately
# separate from the current-workspace payloads above: the public History
# controls need a compact record for every retained source run, not a copy of
# a raw raster or a development URL.
HISTORY_SOURCES = ("rapid", "ndvi", "vegetation_moisture", "swi", "lst", "wapor")
EVIDENCE_RUNS_PATH = "/map/api/drought/development/evidence/{source}/runs"
EVIDENCE_SUMMARY_PATH = "/map/api/drought/development/evidence/{source}/runs/{run_id}/summary"
EXPOSURE_MEASURES = ("population", "cropland", "road")
EXPOSURE_FEATURE_PATH = "/map/api/drought/development/exposure/{measure}/features"
REPLAY_PATH = "/map/api/drought/development/priority/historical-replays/{snapshot_id}/features"
FEWS_PATH = "/map/api/drought/development/fews-net-context/runs/{run_id}/features"
RELEASE_ID = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z(?:-[a-z0-9][a-z0-9-]*)?$")
REPLAY_CODE_BY_CLASS = {"critical": "C1", "high": "C2", "moderate": "C3", "watch": "C4"}


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def compact_release_id() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")


def request_json(api_base: str, path: str) -> dict[str, Any]:
    url = f"{api_base.rstrip('/')}{path}"
    try:
        with urlopen(url, timeout=30) as response:  # noqa: S310 -- fixed local API base is an explicit input
            if response.status != 200:
                raise RuntimeError(f"{url} returned HTTP {response.status}")
            data = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as error:
        raise RuntimeError(f"could not read required development API payload {path}: {error}") from error
    if not isinstance(data, dict):
        raise RuntimeError(f"development API payload {path} is not a JSON object")
    return data


def write_json(path: Path, data: dict[str, Any]) -> tuple[int, str]:
    encoded = (json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n").encode("utf-8")
    path.write_bytes(encoded)
    # Immutable release assets are compressed during the build. Production can
    # then serve the sidecar rather than compressing multi-megabyte JSON on a
    # constrained VPS. A zero mtime keeps a given JSON payload reproducible.
    with (path.parent / f"{path.name}.gz").open("wb") as handle:
        with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0) as compressed:
            compressed.write(encoded)
    return len(encoded), hashlib.sha256(encoded).hexdigest()


def observation_window(run: dict[str, Any], fallback: str) -> tuple[str, str]:
    start = run.get("observation_start") or run.get("source_latest_month") or run.get("issued_at") or fallback
    end = run.get("observation_end") or run.get("source_latest_month") or run.get("issued_at") or fallback
    return str(start)[:10], str(end)[:10]


def public_replay_geometry(payload: dict[str, Any]) -> dict[str, Any]:
    """Remove internal decision/action wording from a public replay geometry.

    The public release can retain observations and a neutral retrospective draft
    code, but must never ship a planning action, a priority label/rank, or
    rule text that could be read as an instruction.
    """
    features = payload.get("features")
    if payload.get("type") != "FeatureCollection" or not isinstance(features, list):
        raise RuntimeError("priority replay feature payload is not a FeatureCollection")
    allowed = {
        "tsird_tabia_id", "tabia_name_en", "woreda_name_en", "rainfall_mm",
        "baseline_median_mm", "rainfall_percentile", "population_decile",
        "cropland_decile", "accessibility_context", "evidence_state", "input_quality",
    }
    public_features = []
    for feature in features:
        if not isinstance(feature, dict) or not isinstance(feature.get("properties"), dict):
            raise RuntimeError("priority replay feature is malformed")
        properties = feature["properties"]
        public_properties = {key: properties[key] for key in allowed if key in properties}
        draft_class = properties.get("priority_class")
        public_properties["retrospective_draft_code"] = REPLAY_CODE_BY_CLASS.get(
            draft_class, "insufficient-evidence"
        )
        public_properties["interpretation_note"] = (
            "Retrospective retained evidence only; no operational recommendation."
        )
        public_features.append({
            "type": "Feature",
            "geometry": feature.get("geometry"),
            "properties": public_properties,
        })
    return {
        "type": "FeatureCollection",
        "schema_version": "tsird-public-retrospective-evidence-replay/v1",
        "source_snapshot_kind": payload.get("snapshot_kind"),
        "interpretation_boundary": (
            "Retrospective evidence replay only; not a forecast, official classification, "
            "allocation recommendation, or operational decision."
        ),
        "features": public_features,
    }


def public_replay_summary(payload: dict[str, Any]) -> dict[str, Any]:
    """Publish historical counts under neutral draft codes only."""
    replays = payload.get("replays")
    if not isinstance(replays, list):
        raise RuntimeError("priority replay index has no replay list")
    public_replays = []
    for replay in replays:
        if not isinstance(replay, dict):
            raise RuntimeError("priority replay index contains an invalid replay")
        public_replays.append({
            key: replay.get(key)
            for key in ("snapshot_id", "configuration_id", "configuration_version", "source_latest_month", "tabias")
        } | {
            "C1": replay.get("critical", 0),
            "C2": replay.get("high", 0),
            "C3": replay.get("moderate", 0),
            "C4": replay.get("watch", 0),
            "insufficient_evidence": replay.get("insufficient_evidence", 0),
        })
    return {
        "schema_version": "tsird-public-retrospective-evidence-replay-index/v1",
        "interpretation_boundary": (
            "Retrospective evidence replay only; C1-C4 are neutral stored draft codes, "
            "not priority decisions, forecasts, or operational recommendations."
        ),
        "replays": public_replays,
    }


def public_rainfall_index(payload: dict[str, Any]) -> dict[str, Any]:
    """Retain compact source metadata without a development raster URL."""
    runs = payload.get("runs")
    if not isinstance(runs, list):
        raise RuntimeError("rainfall evidence index has no run list")
    public_runs = []
    for run in runs:
        if not isinstance(run, dict):
            raise RuntimeError("rainfall evidence index contains an invalid run")
        provenance = run.get("provenance") if isinstance(run.get("provenance"), dict) else {}
        public_runs.append({
            key: run.get(key)
            for key in ("run_id", "evidence_kind", "native_resolution", "observation_start", "observation_end", "quality_summary")
        } | {
            "source_product": provenance.get("source_product"),
            "method": provenance.get("method"),
            "interpretation_boundary": "Retained rainfall evidence only; it does not create a drought class or combined score.",
        })
    return {"schema_version": "tsird-public-rainfall-evidence-index/v1", "runs": public_runs}


WORKSPACE_SUMMARY_FIELDS = {
    "observed": ("conditions", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "rainfall_mm", "baseline_median_mm", "percentile", "condition_class", "coverage_pct", "quality_status")),
    "rapid": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "rainfall_mm", "baseline_median_mm", "provisional_percentile", "comparison_status", "coverage_pct", "quality_status")),
    "vegetation": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "ndvi_mean", "ndvi_median", "coverage_pct", "quality_status")),
    "vegetation_moisture": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "ndmi_mean", "ndmi_median", "coverage_pct", "quality_status")),
    "soil_water": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "swi010_mean", "swi040_mean", "swi100_mean", "coverage_pct", "quality_status")),
    "thermal": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "lst_c_mean", "errorbar_c_mean", "coverage_pct", "quality_status")),
    "water_use": ("summaries", ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "zone_name_en", "transpiration_mm", "aeti_mm", "coverage_pct", "quality_status")),
}

HISTORY_ROW_FIELDS = (
    "tsird_tabia_id", "value", "baseline_median_mm", "percentile",
    "comparison_status", "coverage_pct", "quality_status",
    "reference_median", "reference_deviation_pct", "reference_year_count",
    "reference_status", "tabia_name_en", "woreda_name_en", "zone_name_en",
    # HLS history uses the generic value field for shared history routes, but
    # the dashboard's vegetation-moisture view also needs its indicator-native
    # field.  Retain both so historical HLS snapshots render the same way as
    # the current workspace and still work with the generic feature route.
    "ndmi_mean", "ndmi_median",
)


def public_observed_run_index(payload: dict[str, Any]) -> dict[str, Any]:
    runs = payload.get("runs")
    if not isinstance(runs, list):
        raise RuntimeError("observed rainfall run index has no run list")
    allowed = (
        "run_id", "source_product", "source_version", "analysis_year",
        "season_months", "baseline_year_start", "baseline_year_end",
        "source_latest_month", "record_count", "usable_count",
    )
    return {
        "schema_version": "tsird-public-observed-rainfall-runs/v1",
        "selection_note": "Historical selections are retained observations, not forecasts or model backtests.",
        "runs": [{key: run.get(key) for key in allowed if run.get(key) is not None}
                 for run in runs if isinstance(run, dict)],
    }


def public_observed_snapshot(payload: dict[str, Any]) -> dict[str, Any]:
    run = payload.get("run")
    conditions = payload.get("conditions")
    if not isinstance(run, dict) or not isinstance(conditions, list):
        raise RuntimeError("observed rainfall snapshot is incomplete")
    allowed_run = (
        "run_id", "source_product", "source_version", "status", "analysis_year",
        "season_months", "baseline_year_start", "baseline_year_end",
        "source_latest_month", "observation_start", "observation_end",
        "native_resolution",
    )
    allowed_condition = WORKSPACE_SUMMARY_FIELDS["observed"][1]
    return {
        "schema_version": "tsird-public-observed-rainfall/v1",
        "snapshot_kind": "archived_observation",
        "run": {key: run.get(key) for key in allowed_run if run.get(key) is not None},
        "artifact": {"native_resolution": run.get("native_resolution") or "Tabia summary"},
        "conditions": [
            {key: condition.get(key) for key in allowed_condition if key in condition}
            for condition in conditions if isinstance(condition, dict)
        ],
    }


def public_history_run_index(source: str, payload: dict[str, Any]) -> dict[str, Any]:
    runs = payload.get("runs")
    if not isinstance(runs, list):
        raise RuntimeError(f"{source} evidence index has no run list")
    allowed = (
        "run_id", "evidence_kind", "observation_start", "observation_end",
        "native_resolution", "status", "quality_summary", "run_scope",
        "tabia_count", "min_valid_observation_coverage_pct",
    )
    return {
        "schema_version": "tsird-public-evidence-runs/v1",
        "indicator": source,
        "selection_note": "Retained source observations only; a selected date does not create a forecast, class, or priority result.",
        "runs": [{key: run.get(key) for key in allowed if run.get(key) is not None}
                 for run in runs if isinstance(run, dict)],
    }


def public_history_snapshot(source: str, run: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    rows = payload.get("rows")
    if not isinstance(rows, list):
        raise RuntimeError(f"{source} retained summary has no rows")
    return {
        "schema_version": "tsird-public-evidence-snapshot/v1",
        "indicator": source,
        "run": {
            key: run.get(key) for key in (
                "run_id", "observation_start", "observation_end", "native_resolution", "status",
                "run_scope", "tabia_count", "source_collections",
                "min_valid_observation_coverage_pct", "processing_version",
            ) if run.get(key) is not None
        },
        "rows": [_public_history_row(source, row) for row in rows if isinstance(row, dict)],
    }


def _public_history_row(source: str, row: dict[str, Any]) -> dict[str, Any]:
    """Keep generic history fields plus the names/native value HLS needs.

    HLS snapshots are consumed by two routes: the shared historical feature
    route uses ``value``, while the vegetation-moisture dashboard renders the
    indicator-native ``ndmi_mean`` and Tabia labels.  Older packaging retained
    only the generic field, which made historical HLS rows appear unnamed and
    unavailable even though the retained IDs and values were present.
    """
    public_row = {key: row.get(key) for key in HISTORY_ROW_FIELDS if key in row}
    if source == "vegetation_moisture" and "ndmi_mean" not in public_row and "value" in public_row:
        public_row["ndmi_mean"] = public_row["value"]
    return public_row


def public_tabia_geometry(payload: dict[str, Any]) -> dict[str, Any]:
    features = payload.get("features")
    if payload.get("type") != "FeatureCollection" or not isinstance(features, list):
        raise RuntimeError("Tabia geometry payload is not a FeatureCollection")
    public_features = []
    for feature in features:
        properties = feature.get("properties") if isinstance(feature, dict) else None
        geometry = feature.get("geometry") if isinstance(feature, dict) else None
        tabia_id = properties.get("tsird_tabia_id") if isinstance(properties, dict) else None
        if not isinstance(tabia_id, str) or not isinstance(geometry, dict):
            raise RuntimeError("Tabia geometry feature is incomplete")
        public_features.append({
            "type": "Feature",
            "geometry": geometry,
            "properties": {
                key: properties[key] for key in (
                    "tsird_tabia_id", "tabia_name_en", "tabia_name_ti",
                    "woreda_name_en", "woreda_name_ti", "zone_name_en",
                )
                if key in properties
            },
        })
    return {"type": "FeatureCollection", "schema_version": "tsird-public-tabia-geometry/v1", "features": public_features}


EXPOSURE_PROPERTIES = {
    "population": ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "population_total", "people_per_sq_km", "coverage_pct", "quality_status"),
    "cropland": ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "cropland_pct", "cropland_area_ha", "coverage_pct", "quality_status"),
    "road": ("tsird_tabia_id", "tabia_name_en", "woreda_name_en", "nearest_road_m", "tigray_roads_2006_intersects", "quality_status"),
}


def public_exposure_features(measure: str, payload: dict[str, Any], expected_tabia_ids: set[str]) -> dict[str, Any]:
    """Retain one static Tabia exposure baseline for the public workspace.

    Exposure remains three independently displayed source summaries.  This
    strips the development response envelope while preserving the exact
    properties and boundaries used by the shared dashboard and its palette.
    """
    features = payload.get("features")
    if measure not in EXPOSURE_PROPERTIES or payload.get("type") != "FeatureCollection" or not isinstance(features, list):
        raise RuntimeError(f"{measure} exposure payload is not a FeatureCollection")
    public_features = []
    ids: set[str] = set()
    for feature in features:
        properties = feature.get("properties") if isinstance(feature, dict) else None
        geometry = feature.get("geometry") if isinstance(feature, dict) else None
        tabia_id = properties.get("tsird_tabia_id") if isinstance(properties, dict) else None
        if not isinstance(tabia_id, str) or not isinstance(geometry, dict):
            raise RuntimeError(f"{measure} exposure feature is incomplete")
        ids.add(tabia_id)
        public_features.append({
            "type": "Feature",
            "id": tabia_id,
            "geometry": geometry,
            "properties": {key: properties[key] for key in EXPOSURE_PROPERTIES[measure] if key in properties},
        })
    if ids != expected_tabia_ids:
        raise RuntimeError(f"{measure} exposure does not cover the released Tabia boundary set")
    metadata = payload.get("metadata") if isinstance(payload.get("metadata"), dict) else {}
    return {
        "type": "FeatureCollection",
        "schema_version": "tsird-public-tabia-exposure/v1",
        "metadata": {key: metadata[key] for key in ("measure", "run_id", "reference_year", "source_release", "cropland_class", "native_resolution", "source_product", "method") if key in metadata},
        "features": public_features,
    }


def public_workspace_summary(payloads: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Retain only per-Tabia display summaries for the public workspace.

    This deliberately strips development environment markers, raw-raster URLs,
    source-download receipts, grid-cell detail and unbounded provenance.  Map
    geometry remains in the separately sanitised replay GeoJSON, allowing the
    browser to join these compact summaries by stable Tabia ID.
    """
    indicators = {}
    for indicator, payload in payloads.items():
        list_key, fields = WORKSPACE_SUMMARY_FIELDS[indicator]
        rows = payload.get(list_key)
        run = payload.get("run")
        if not isinstance(rows, list) or not isinstance(run, dict):
            raise RuntimeError(f"{indicator} workspace payload is incomplete")
        public_run = {
            key: run.get(key)
            for key in (
                "run_id", "source_product", "source_version", "status",
                "analysis_year", "season_months", "period_start", "period_end",
                "observation_start", "observation_end", "source_period_start",
                "source_period_end", "native_resolution", "run_scope",
                "source_collections", "min_valid_observation_coverage_pct",
            )
            if run.get(key) is not None
        }
        if indicator == "vegetation_moisture":
            # Do not carry a development-state marker into public evidence.
            # The UI supplies the stronger experimental/non-operational notice.
            public_run["status"] = "experimental retained evidence"
            public_run["run_scope"] = "experimental_public"
        indicators[indicator] = {
            "run": public_run,
            "summaries": [
                {field: row.get(field) for field in fields if field in row}
                for row in rows if isinstance(row, dict)
            ],
        }
    return {
        "schema_version": "tsird-public-drought-workspace/v1",
        "interpretation_boundary": (
            "Approved retained indicator summaries only. They are separate evidence views, "
            "not a combined drought class, food-security classification, forecast, allocation "
            "recommendation, or operational decision."
        ),
        "indicators": indicators,
    }


def public_fews_index(payload: dict[str, Any], asset_ids: dict[str, str]) -> dict[str, Any]:
    """Publish retained provider-issue metadata and its approved asset link only."""
    runs = payload.get("runs")
    if not isinstance(runs, list):
        raise RuntimeError("FEWS NET context index has no run list")
    public_runs = []
    for run in runs:
        if not isinstance(run, dict):
            raise RuntimeError("FEWS NET context index contains an invalid run")
        run_id = run.get("run_id")
        if not isinstance(run_id, str) or run_id not in asset_ids:
            raise RuntimeError("FEWS NET context issue has no public geometry asset")
        public_runs.append({
            key: run.get(key)
            for key in ("run_id", "issued_at", "feature_count", "source_product", "source_version")
            if run.get(key) is not None
        } | {"asset_id": asset_ids[run_id]})
    return {
        "schema_version": "tsird-public-fews-net-context-index/v1",
        "selection_note": "Provider-native Food Security Classification context only; no provider classification is transferred to a Tabia.",
        "runs": public_runs,
    }


def safe_asset_suffix(value: str) -> str:
    suffix = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    if not suffix:
        raise RuntimeError("release asset identifier cannot be made safe")
    return suffix


def asset_record(
    asset_id: str,
    kind: str,
    filename: str,
    file_info: tuple[int, str],
    source: str,
    start: str,
    end: str,
    processing_version: str,
    boundary: str,
) -> dict[str, Any]:
    size, checksum = file_info
    return {
        "asset_id": asset_id,
        "kind": kind,
        "relative_path": filename,
        "byte_size": size,
        "sha256": checksum,
        "source": source,
        "source_observation_start": start,
        "source_observation_end": end,
        "retrieved_at": utc_now(),
        "processing_version": processing_version,
        "quality_state": "validated",
        "interpretation_boundary": boundary,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-base", default="http://127.0.0.1:18080", help="development API origin")
    parser.add_argument("--output-root", type=Path, required=True, help="ignored local release root")
    parser.add_argument("--prepared-by", required=True, help="local preparer identity recorded in the manifest")
    parser.add_argument("--release-id", default=None, help="optional UTC release ID; defaults to current UTC time")
    args = parser.parse_args()

    release_id = args.release_id or compact_release_id()
    if not RELEASE_ID.fullmatch(release_id):
        print("ERROR: release ID must be compact UTC timestamp, optionally followed by lowercase suffix", file=sys.stderr)
        return 2
    release_dir = args.output_root / release_id
    if release_dir.exists():
        print(f"ERROR: release directory already exists: {release_dir}", file=sys.stderr)
        return 2

    payloads = {filename: request_json(args.api_base, path) for filename, path in API_PATHS.items()}
    workspace_payloads = {name: request_json(args.api_base, path) for name, path in WORKSPACE_PATHS.items()}
    observed_runs_payload = request_json(args.api_base, OBSERVED_RUNS_PATH)
    observed_runs = observed_runs_payload.get("runs")
    if not isinstance(observed_runs, list) or not observed_runs:
        print("ERROR: observed rainfall snapshot index has no retained run", file=sys.stderr)
        return 2
    observed_asset_ids: dict[str, str] = {}
    for index, observed_run in enumerate(observed_runs):
        run_id = observed_run.get("run_id") if isinstance(observed_run, dict) else None
        if not isinstance(run_id, str):
            print("ERROR: observed rainfall snapshot is missing its run ID", file=sys.stderr)
            return 2
        asset_id = f"observed-rainfall-run-{safe_asset_suffix(run_id)}"
        observed_asset_ids[run_id] = asset_id
        payloads[f"{asset_id}.json"] = public_observed_snapshot(
            request_json(args.api_base, OBSERVED_RUN_PATH.format(run_id=run_id))
        )
        if index == 0:
            payloads["tabia-geometry.json"] = public_tabia_geometry(
                request_json(args.api_base, OBSERVED_FEATURE_PATH.format(run_id=run_id))
            )
    payloads["observed-rainfall-runs.json"] = public_observed_run_index(observed_runs_payload)

    history_asset_ids: dict[str, dict[str, str]] = {}
    history_indexes: dict[str, dict[str, Any]] = {}
    history_runs: dict[str, list[dict[str, Any]]] = {}
    for source in HISTORY_SOURCES:
        hls = source == "vegetation_moisture"
        index_payload = request_json(
            args.api_base,
            "/map/api/drought/development/hls-ndmi/runs?limit=60" if hls else EVIDENCE_RUNS_PATH.format(source=source),
        )
        runs = index_payload.get("runs")
        if not isinstance(runs, list) or not runs:
            print(f"ERROR: {source} evidence index has no retained run", file=sys.stderr)
            return 2
        history_runs[source] = [run for run in runs if isinstance(run, dict)]
        if not history_runs[source]:
            print(f"ERROR: {source} evidence index is malformed", file=sys.stderr)
            return 2
        history_indexes[source] = public_history_run_index(source, index_payload)
        history_asset_ids[source] = {}
        for run in history_runs[source]:
            run_id = run.get("run_id")
            if not isinstance(run_id, str):
                print(f"ERROR: {source} retained run is missing its run ID", file=sys.stderr)
                return 2
            asset_id = f"evidence-{source}-run-{safe_asset_suffix(run_id)}"
            history_asset_ids[source][run_id] = asset_id
            snapshot_payload = request_json(
                args.api_base,
                f"/map/api/drought/development/hls-ndmi/latest?limit=748&run_id={run_id}" if hls else EVIDENCE_SUMMARY_PATH.format(source=source, run_id=run_id),
            )
            if hls:
                snapshot_payload = {"rows": [{**row, "value": row.get("ndmi_mean")} for row in snapshot_payload.get("summaries", [])]}
            payloads[f"{asset_id}.json"] = public_history_snapshot(
                source,
                run,
                snapshot_payload,
            )
        payloads[f"evidence-{source}-runs.json"] = history_indexes[source]
    replays = payloads["priority-replay-summary.json"].get("replays")
    fews_runs = payloads["fews-net-context.json"].get("runs")
    rainfall_runs = payloads["drought-evidence-summary.json"].get("runs")
    if not isinstance(replays, list) or not replays:
        print("ERROR: priority replay index has no retained replay", file=sys.stderr)
        return 2
    if not isinstance(fews_runs, list) or not fews_runs:
        print("ERROR: FEWS NET context index has no retained issue", file=sys.stderr)
        return 2
    if not isinstance(rainfall_runs, list) or not rainfall_runs:
        print("ERROR: rainfall evidence index has no retained run", file=sys.stderr)
        return 2

    latest_replay = replays[0]
    latest_fews = fews_runs[0]
    replay_id = latest_replay.get("snapshot_id")
    fews_id = latest_fews.get("run_id")
    if not isinstance(replay_id, str) or not isinstance(fews_id, str):
        print("ERROR: retained replay or FEWS NET issue is missing its ID", file=sys.stderr)
        return 2
    replay_asset_ids: dict[str, str] = {}
    fews_asset_ids: dict[str, str] = {}
    for index, replay in enumerate(replays):
        snapshot_id = replay.get("snapshot_id") if isinstance(replay, dict) else None
        if not isinstance(snapshot_id, str):
            print("ERROR: retained replay is missing its snapshot ID", file=sys.stderr)
            return 2
        asset_id = "priority-replay-latest" if index == 0 else f"priority-replay-snapshot-{safe_asset_suffix(snapshot_id)}"
        filename = "priority-replay-latest.geojson" if index == 0 else f"{asset_id}.geojson"
        replay_asset_ids[snapshot_id] = asset_id
        payloads[filename] = request_json(args.api_base, REPLAY_PATH.format(snapshot_id=snapshot_id))
    for index, fews_run in enumerate(fews_runs):
        run_id = fews_run.get("run_id") if isinstance(fews_run, dict) else None
        if not isinstance(run_id, str):
            print("ERROR: retained FEWS NET issue is missing its ID", file=sys.stderr)
            return 2
        asset_id = "fews-net-context-latest" if index == 0 else f"fews-net-context-issue-{safe_asset_suffix(run_id)}"
        filename = "fews-net-context-latest.geojson" if index == 0 else f"{asset_id}.geojson"
        fews_asset_ids[run_id] = asset_id
        payloads[filename] = request_json(args.api_base, FEWS_PATH.format(run_id=run_id))

    # Build a public-facing shape before writing any release file. The compact
    # release must not contain development API links, source-raster pointers,
    # operational planning actions, priority labels/ranks, or trigger text.
    payloads["drought-evidence-summary.json"] = public_rainfall_index(
        payloads["drought-evidence-summary.json"]
    )
    replay_summary = public_replay_summary(payloads["priority-replay-summary.json"])
    for replay in replay_summary["replays"]:
        replay["asset_id"] = replay_asset_ids[replay["snapshot_id"]]
    payloads["priority-replay-summary.json"] = replay_summary
    payloads["fews-net-context.json"] = public_fews_index(payloads["fews-net-context.json"], fews_asset_ids)
    for filename in [name for name in payloads if name.startswith("priority-replay-") and name.endswith(".geojson")]:
        payloads[filename] = public_replay_geometry(payloads[filename])
    payloads["drought-workspace-latest.json"] = public_workspace_summary(workspace_payloads)

    release_dir.mkdir(parents=True)
    written = {filename: write_json(release_dir / filename, payload) for filename, payload in payloads.items()}

    rainfall_start, rainfall_end = observation_window(rainfall_runs[0], "1970-01-01")
    replay_start, replay_end = observation_window(latest_replay, "1970-01-01")
    fews_start, fews_end = observation_window(latest_fews, "1970-01-01")
    common_boundary = "Experimental retained evidence only; not an official forecast, food-security classification, allocation recommendation, or operational decision product."
    assets = [
        asset_record("drought-evidence-summary", "drought_evidence_summary", "drought-evidence-summary.json", written["drought-evidence-summary.json"], "TSIRD retained CHIRPS rainfall evidence index", rainfall_start, rainfall_end, payloads["drought-evidence-summary.json"].get("schema_version", "unknown"), f"{common_boundary} It does not create a drought class or combined score."),
        asset_record("drought-workspace-latest", "vector_display_summary", "drought-workspace-latest.json", written["drought-workspace-latest.json"], "TSIRD approved Tabia evidence summaries", rainfall_start, rainfall_end, payloads["drought-workspace-latest.json"].get("schema_version", "unknown"), f"{common_boundary} Indicators remain separate, and this compact summary excludes raw rasters, source archives, workflow state, and development controls."),
        asset_record("tabia-geometry", "vector_display_summary", "tabia-geometry.json", written["tabia-geometry.json"], "TSIRD Tabia boundary geometry for retained evidence display", rainfall_start, rainfall_end, payloads["tabia-geometry.json"].get("schema_version", "unknown"), f"{common_boundary} Boundary geometry joins only to released Tabia evidence summaries."),
        asset_record("observed-rainfall-runs", "drought_evidence_summary", "observed-rainfall-runs.json", written["observed-rainfall-runs.json"], "TSIRD retained observed rainfall snapshot index", rainfall_start, rainfall_end, payloads["observed-rainfall-runs.json"].get("schema_version", "unknown"), f"{common_boundary} Historical selections remain archived observations."),
        asset_record("priority-replay-summary", "priority_replay_summary", "priority-replay-summary.json", written["priority-replay-summary.json"], "TSIRD retained historical replay index", replay_start, replay_end, payloads["priority-replay-summary.json"].get("schema_version", "unknown"), "Historical replay from retained evidence; not an as-issued forecast, official classification, allocation recommendation, or operational decision."),
        asset_record("priority-replay-latest", "priority_replay_summary", "priority-replay-latest.geojson", written["priority-replay-latest.geojson"], "TSIRD retained historical replay GeoJSON", replay_start, replay_end, payloads["priority-replay-latest.geojson"].get("schema_version", "unknown"), "Historical replay geometry and stored draft evidence trace; not an as-issued forecast, official classification, allocation recommendation, or operational decision."),
        asset_record("fews-net-context-index", "fews_net_native_context", "fews-net-context.json", written["fews-net-context.json"], "FEWS NET retained Ethiopia provider issue index", fews_start, fews_end, payloads["fews-net-context.json"].get("schema_version", "unknown"), "Provider-native external context only; no provider classification is transferred to a Tabia and it does not affect TSIRD scoring."),
        asset_record("fews-net-context-latest", "fews_net_native_context", "fews-net-context-latest.geojson", written["fews-net-context-latest.geojson"], "FEWS NET retained Ethiopia provider-native FSC geometry", fews_start, fews_end, payloads["fews-net-context-latest.geojson"].get("schema_version", "unknown"), "Provider-native external context only; no provider classification is transferred to a Tabia and it does not affect TSIRD scoring."),
    ]
    for run in observed_runs:
        run_id = run["run_id"]
        asset_id = observed_asset_ids[run_id]
        filename = f"{asset_id}.json"
        start, end = observation_window(run, rainfall_start)
        assets.append(asset_record(asset_id, "vector_display_summary", filename, written[filename], "TSIRD retained observed rainfall Tabia snapshot", start, end, payloads[filename].get("schema_version", "unknown"), f"{common_boundary} Historical snapshot is an archived observation, not a forecast or a past decision product."))
    for source, runs in history_runs.items():
        index_filename = f"evidence-{source}-runs.json"
        newest_start, newest_end = observation_window(runs[0], rainfall_start)
        assets.append(asset_record(f"evidence-{source}-runs", "drought_evidence_summary", index_filename, written[index_filename], f"TSIRD retained {source} evidence index", newest_start, newest_end, payloads[index_filename].get("schema_version", "unknown"), f"{common_boundary} Retained source observations remain separate."))
        for run in runs:
            run_id = run["run_id"]
            asset_id = history_asset_ids[source][run_id]
            filename = f"{asset_id}.json"
            start, end = observation_window(run, newest_start)
            assets.append(asset_record(asset_id, "vector_display_summary", filename, written[filename], f"TSIRD retained {source} Tabia snapshot", start, end, payloads[filename].get("schema_version", "unknown"), f"{common_boundary} Retained source observation only; it does not create a class, forecast, or priority result."))
    for replay in replays[1:]:
        snapshot_id = replay["snapshot_id"]
        asset_id = replay_asset_ids[snapshot_id]
        filename = f"{asset_id}.geojson"
        start, end = observation_window(replay, replay_start)
        assets.append(asset_record(asset_id, "priority_replay_summary", filename, written[filename], "TSIRD retained historical replay GeoJSON", start, end, payloads[filename].get("schema_version", "unknown"), "Historical replay geometry and stored draft evidence trace; not an as-issued forecast, official classification, allocation recommendation, or operational decision."))
    for fews_run in fews_runs[1:]:
        run_id = fews_run["run_id"]
        asset_id = fews_asset_ids[run_id]
        filename = f"{asset_id}.geojson"
        start, end = observation_window(fews_run, fews_start)
        assets.append(asset_record(asset_id, "fews_net_native_context", filename, written[filename], "FEWS NET retained Ethiopia provider-native FSC geometry", start, end, payloads[filename].get("schema_version", "unknown"), "Provider-native external context only; no provider classification is transferred to a Tabia and it does not affect TSIRD scoring."))
    status = {
        "schema_version": "tsird-drought-production-release-status/v1",
        "environment": "local-staging",
        "release_id": release_id,
        "state": "validated",
        "generated_at": utc_now(),
        "note": "Local staging release only. It is not uploaded, served or approved for promotion.",
        "latest_replay_snapshot_id": replay_id,
        "latest_fews_net_run_id": fews_id,
    }
    written["status.json"] = write_json(release_dir / "status.json", status)
    assets.append(asset_record("release-status", "public_status", "status.json", written["status.json"], "TSIRD local release builder", replay_start, replay_end, status["schema_version"], "Release provenance/status only; it is not a data-quality certification or operational decision."))
    manifest = {
        "schema_version": "tsird-drought-production-release/v1",
        "release_id": release_id,
        "release_state": "validated",
        "prepared_by": args.prepared_by,
        "prepared_at": utc_now(),
        "previous_release_id": None,
        "public_scope": common_boundary,
        "assets": assets,
    }
    write_json(release_dir / "manifest.json", manifest)
    print(json.dumps({"release_directory": str(release_dir), "release_id": release_id, "assets": len(assets)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
