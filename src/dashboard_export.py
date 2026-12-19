"""Build the local, static PakConnect release with python -m src.dashboard_export."""
import csv
import gzip
import hashlib
import json
from contextlib import contextmanager
from pathlib import Path
from shutil import rmtree
from time import perf_counter
from uuid import uuid4

import geopandas as gpd
import pandas as pd

from .dashboard_validation import validate, require

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / "dashboard_planning"
OUT = ROOT / "dashboard_export"
VERSION = "2025Q1-v1"
CONTRACT = json.loads((PLAN / "data_contracts.json").read_text(encoding="utf8"))
SOURCES = {k: ROOT / path for k, path in CONTRACT["sources"].items()}
MAP = ["quadkey", "centroid_lon", "centroid_lat", "district_id", "region_id",
       "meets_modelling_threshold", "network_profile", "avg_d_mbps", "avg_u_mbps",
       "avg_lat_ms", "observation_reliability"]
INITIAL = ["manifest", "overview", "centroids", "regions"]
DEPENDENCIES = {
    "evidence": ["units"], "children": ["units", "districts"],
    "e_support": ["exploratory", "units"], "d_stability": ["primary"],
    "D_sensitivity": ["primary"], "E_sensitivity": ["exploratory"],
    "districts": ["regions"], "chunk_index": ["districts"],
}


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def hashes(manifest):
    result = {}
    for name in manifest:
        with (ROOT / name).open("rb") as stream:
            result[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    return result


def project(name):
    spec = CONTRACT["datasets"][name]
    fields = spec["fields"]
    alias = next(iter(fields.values()))["source"].split(".")[0]
    path = SOURCES[alias]
    columns = list(fields)
    if path.suffix == ".csv":
        frame = pd.read_csv(path, dtype={"quadkey": str})
        if name == "e_anomaly":
            frame = frame[frame.method == "E exploratory"]
    elif path.suffix == ".geojson":
        frame = gpd.read_file(path)
    else:
        if name == "evidence":
            columns.extend(["ifc_anomaly_score", "ifc_top_5_flag"])
        frame = gpd.read_parquet(path, columns=columns) if name == "footprints" else pd.read_parquet(path, columns=columns)
    if name == "e_support":
        frame = frame[frame.hotspot_id.notna()]
    frame = frame[columns].copy()
    key = spec["primary_key"]
    if frame[key].isna().any() or not frame[key].is_unique or not frame[key].map(lambda x: isinstance(x, str)).all():
        raise ValueError(f"Invalid source key {name}.{key}")
    for col, field in fields.items():
        values = frame[col]
        if not field["nullable"] and values.isna().any():
            raise ValueError(f"Missing {name}.{col}")
        if field["type"] == "geometry":
            if values.crs.to_epsg() != 4326 or not values.is_valid.all() or values.is_empty.any():
                raise ValueError(f"Invalid geometry in {name}")
        elif field["allowed"] and not values.dropna().isin(field["allowed"]).all():
            raise ValueError(f"Unexpected category in {name}.{col}")
    return frame.reset_index(drop=True)


def tables():
    frames = {k: project(k) for k in CONTRACT["datasets"] if k not in ("overview", "methodology")}
    units = frames["units"]
    districts = frames["districts"].set_index("shapeID")
    frames["centroids"] = units.assign(region_id=units.district_id.map(districts.ADM1_ID))[MAP]
    evidence = frames["evidence"]
    cases = frames.pop("cases").set_index("quadkey")
    evidence["removal_below_threshold_count"] = evidence.quadkey.map(
        cases.leave_one_out_below_reporting_score).astype("Int64")
    evidence["child_removal_warning"] = evidence.removal_below_threshold_count.gt(0)
    for flag in ["ifc_contextual_adverse", "ifc_top_5_flag"]:
        evidence[flag] = evidence[flag].astype("boolean").mask(evidence.ifc_percentile.isna())
    exp = frames["exploratory"].merge(frames.pop("e_anomaly"), on="hotspot_id", how="left", validate="1:1")
    exp["support_warning_lt10"] = exp.distinct_adaptive_parents.lt(10)
    members = frames["e_support"].merge(units[["quadkey", "observation_reliability"]], on="quadkey", validate="1:1")
    for level in ["Low", "Moderate", "Higher"]:
        counts = members.observation_reliability.eq(level).groupby(members.hotspot_id).sum()
        exp["distinct_parents_" + level.lower()] = exp.hotspot_id.map(counts)
    frames["exploratory"] = exp
    return frames


def overview(frames, config, national_population):
    units, children = frames["units"], frames["children"]
    evidence = frames["evidence"].set_index("quadkey")
    primary = frames["primary"].set_index("hotspot_id")
    districts = frames["districts"].to_crs(6933)
    names = dict(zip(districts.shapeID, districts.shapeName))
    names.update(dict(zip(frames["regions"].shapeID, frames["regions"].shapeName)))
    names["PAK"] = "Pakistan"
    scopes = [("national", "PAK", districts)]
    for scope, field in [("region", "ADM1_ID"), ("district", "shapeID")]:
        scopes.extend((scope, k, group) for k, group in districts.groupby(field))
    eligible = children.adaptive_key.isin(evidence.index)
    result = []
    for scope, key, shapes in scopes:
        parents = units[units.district_id.isin(shapes.shapeID)]
        measured = children[children.district_id.isin(shapes.shapeID)]
        included = measured[eligible.loc[measured.index]]
        scored = evidence.loc[parents.loc[parents.meets_modelling_threshold, "quadkey"]]
        clusters = primary.loc[measured.d_hotspot_id.dropna().unique()]
        row = dict(scope=scope, id=key, name=names[key], parents=len(parents), eligible=len(scored),
                   lower=int(parents.network_profile.eq("Lower Network Performance").sum()),
                   higher=int(parents.network_profile.eq("Higher Network Performance").sum()),
                   adverse=int(scored.adverse_anomaly.sum()), primary_count=len(clusters),
                   measured_children=len(measured), eligible_children=len(included),
                   missing_population=int(measured.population.isna().sum()),
                   boundary_area=shapes.geometry.union_all().area / 1e6,
                   national_population=national_population if scope == "national" else None,
                   reliability=parents.observation_reliability.value_counts().to_dict())
        for prefix, subset in [("", measured), ("eligible_", included)]:
            row[prefix+"area"] = float(subset.pakistan_area_km2.sum())
            total = subset.population.sum(min_count=1)
            row[prefix+"population"] = None if pd.isna(total) else float(total)
        for kind, subset in [("parents", scored), ("hotspots", clusters)]:
            row[kind+"_tags"] = {tag: int(subset[rule["column"]].sum()) for tag, rule in config[kind].items()}
        result.append(row)
    return result


def methodology(config, audit):
    d, e, forest = [load(SOURCES[k]) for k in ("D", "E", "IF")]
    return dict(snapshot=VERSION, period="2025Q1", publication="Pending permission from all sources",
        sources=["Ookla mobile performance tiles, Q1 2025", "WorldPop Pakistan 2025 CN 100m R2024B v1",
                 "geoBoundaries Pakistan ADM1 and ADM2, local edition date unverified"],
        reliability={"description": "More tests and devices provide stronger measurement support.",
            "minimum_tests_and_device_upper_bound": {"Low": [5,3], "Moderate": [20,5], "Higher": [50,10]},
            "rule": "Use the highest level meeting both minima. Below Low is Very low and unclassified. Repeated devices can contribute to multiple tiles."},
        aggregation="Keep Moderate+ at zoom 16, group remaining children at 15 with the same rule, then group residuals at 14. Model Low+ parents. Count each clipped child once.",
        population="Estimated residents within measured footprints. These estimates describe residents, not subscribers. National population uses raster pixel centres within the district union. Footprint estimates use area weighting. Null means unknown.",
        models={"KMeans": {"description": "Lower and Higher Network Performance compare measured locations within this sample. Neither establishes a service failure.",
            "features": ["log1p download Mbps", "upload Mbps", "log1p latency ms"], "standardized": True, "k": 2, "silhouette": 0.290},
            "D": {"description": "Primary groups of nearby lower-performing measurements with distinct parent support.",
                  **{k:d[k] for k in ["epsilon_km","min_distinct_parents","distance_metric","border_rule"]}},
            "E": {"description": "Exploratory groups that allow measurement density to vary.",
                  **{k:e[k] for k in ["min_cluster_size","min_samples","cluster_selection_method","metric","min_samples_counts_self"]}},
            "IF": {"description": "IF-A flags unusual performance in the top 5% screening budget. IF-C compares similar population densities.",
                   "features": {k: forest["feature_columns"][k] for k in ["IF-A", "IF-C"]},
                   **{k:forest[k] for k in ["primary","complementary","forest_parameters","context_reference","missing_density","new_footprint_gap"]}}},
        investigation=config,
        pareto={"description":"These are trade-offs for review. Keep each group separate.",
                "raw":"Minimize download and upload, maximize latency and estimated residents.",
                "mean":"Maximize mean adverse percentile and estimated residents.",
                "max":"Maximize maximum adverse percentile and estimated residents.",
                "concentration":"D only. Add higher parent concentration to raw objectives."},
        caveats=["Testing is geographically uneven. Unmeasured areas have unknown performance.",
                 "Fewer than ten contributing parents makes percentages sensitive to individual observations.",
                 "The Jhal Magsi case is sensitive to removal of an individual child.",
                 "Locations, tags and hotspot methods overlap. Counts of tags are descriptive.",
                 "Tag ranks use separate parent and D references. Severity summaries retain the parent reference."],
        validation={"stage1":audit["status_counts"],"release":"See manifest.json validation"})


def metadata(path, payload, count, deps):
    return dict(path=path, count=count, bytes=len(payload), gzip_bytes=len(gzip.compress(payload,6,mtime=0)),
                sha256=hashlib.sha256(payload).hexdigest(), dependencies=deps)


def release(folder, frames, audit):
    assets = {}
    def emit(name, obj, count, suffix=".json", deps=None):
        path = name + suffix
        raw = encode(obj)
        (folder / path).write_bytes(raw)
        assets[name] = metadata(path, raw, count, DEPENDENCIES.get(name, []) if deps is None else deps)

    config = load(SOURCES["config"])
    summaries = overview(frames, config, load(SOURCES["D"])["national_population"])
    emit("overview", summaries, len(summaries))
    emit("methodology", methodology(config, audit), 1)
    for name, frame in frames.items():
        if name == "footprints":
            continue
        if name in ["regions","districts"]:
            emit(name, json.loads(frame.to_json(drop_id=True)), len(frame), ".geojson")
        elif name == "centroids":
            rows = frame.astype(object).where(frame.notna(), None).to_numpy().tolist()
            emit(name, dict(columns=MAP, rows=rows), len(frame))
        else:
            emit(name, frame.astype(object).where(frame.notna(), None).to_dict("records"), len(frame))
    (folder / "footprints").mkdir()
    footprints = frames["footprints"].set_geometry("pakistan_geometry")
    by_id = frames["children"].set_index("source_quadkey").district_id
    index = []
    for district, group in footprints.groupby(footprints.source_quadkey.map(by_id)):
        if not district.isalnum():
            raise ValueError("Invalid chunk identifier")
        name = "footprints/" + district
        geo = json.loads(group.to_json(drop_id=True))
        emit(name, geo, len(group), ".geojson", ["children"])
        index.append(dict(district_id=district, bbox=group.total_bounds.tolist(), path=assets[name]["path"],
                          count=len(group), bytes=assets[name]["bytes"]))
    emit("chunk_index", index, len(index))
    manifest = dict(snapshot=VERSION, schema_version="1.0.0", period="2025Q1", crs="EPSG:4326",
                    publication="Pending permission for Ookla, WorldPop and geoBoundaries",
                    validation="PASS with warnings", chunk_index="chunk_index.json", assets=assets)
    (folder / "manifest.json").write_bytes(encode(manifest))
    return manifest

def reports(folder, manifest, elapsed, checks):
    entries = dict(manifest["assets"])
    entries["manifest"] = metadata("manifest.json", (folder / "manifest.json").read_bytes(), 1, [])
    def size(names, field):
        return sum(entries[k][field] for k in names)

    with (OUT / "export_benchmarks.csv").open("w", newline="", encoding="utf8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["dataset","path","records","bytes","gzip_bytes","initial"])
        for key, row in entries.items():
            writer.writerow([key,row["path"],row["count"],row["bytes"],row["gzip_bytes"],key in INITIAL])
        for key, names in [("initial",INITIAL),("total",entries)]:
            writer.writerow([key,"","",size(names,"bytes"),size(names,"gzip_bytes"),""])
    total = size(entries,"bytes")
    chunks = pd.Series([v["bytes"] for k,v in entries.items() if k.startswith("footprints/")])
    baseline = load(SOURCES["audit"])["benchmarks"]["units"][0]
    reduction = 100 * (1 - entries["centroids"]["bytes"] / baseline)
    lines = ["# PakConnect local export · " + VERSION, "",
             f"Build and read-back took {elapsed:.2f} seconds including integrity checks.",
             f"Verified {len(entries)} files. {sum(v['status']=='PASS' for v in checks.values())} checks passed. See [warnings](export_validation.json) before publication.",
             "", "| Dataset | Raw bytes | Estimated gzip bytes |","|---|---:|---:|"]
    for key, names in [("Full release",entries),("Overview including manifest",INITIAL)] + [
            (name,[name]) for name in entries if not name.startswith("footprints/")]:
        lines.append(f"| {key} | {size(names,'bytes'):,} | {size(names,'gzip_bytes'):,} |")
    lines.extend(["",f"Centroids are {reduction:.1f}% smaller than the Stage 1 units benchmark of {baseline:,} bytes.",
                  f"The {len(chunks)} district chunks range from {chunks.min():,} to {chunks.max():,} bytes with median {chunks.median():,.0f}.",
                  f"The 100 MB planning target leaves {(100_000_000-total)/1e6:.2f} MB for application assets.",
                  "Gzip level 6 is an offline transfer estimate. Actual hosting, network, browser memory and rendering have not been tested.",
                  "All files are plain JSON or GeoJSON. Publication permissions remain unresolved. See [benchmarks](export_benchmarks.csv) for each file."])
    (OUT / "export_report.md").write_text("\n".join(lines)+"\n",encoding="utf8")


@contextmanager
def staging_directory():
    # On Windows, TemporaryDirectory creates an owner-only ACL that can
    # survive promotion. Inherit dashboard_export's permissions instead.
    staging = OUT / (".staging-" + uuid4().hex)
    staging.mkdir()
    try:
        yield staging
    finally:
        # Keep the recovery copy if promotion and rollback both failed.
        if not (staging / "previous").exists() or (OUT / VERSION).exists():
            rmtree(staging)


def main():
    start = perf_counter()
    OUT.mkdir(exist_ok=True)
    audit = load(SOURCES["audit"])
    protected = audit["protected_sha256"]
    before = hashes(protected)
    checks = {}
    log = {"protected_before":before,"checks":checks}
    try:
        require(checks, "Stage 1 manifest", before == protected and not audit["status_counts"].get("FAIL"))
        frames = tables()
        with staging_directory() as temp:
            folder = temp / VERSION
            folder.mkdir()
            manifest = release(folder, frames, audit)
            validate(folder, manifest, frames, checks, CONTRACT, audit)
            after = hashes(protected)
            log["changed"] = [k for k in before if before[k]!=after[k]]
            require(checks, "Protected files after export", before == after, len(before))
            for name, message in audit["checks"].items():
                if message["status"]=="WARN":
                    checks[name] = dict(message, detail=message["detail"].replace("1 m?", "1 m²"))
            elapsed = perf_counter()-start
            log["seconds"] = elapsed
            target = OUT / VERSION
            backup = temp / "previous"
            if target.exists():
                if not (target / "manifest.json").exists() or load(target / "manifest.json")["snapshot"] != VERSION:
                    raise ValueError("Unexpected release directory")
                previous = load(target / "manifest.json")["assets"]
                existing = {p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file()}
                if existing != {"manifest.json"} | {a["path"] for a in previous.values()}:
                    raise ValueError("Previous release contains unexpected or missing files")
                for item in previous.values():
                    if hashlib.sha256((target / item["path"]).read_bytes()).hexdigest() != item["sha256"]:
                        raise ValueError("Previous release has local edits: " + item["path"])
                target.rename(backup)
            try:
                folder.rename(target)
            except Exception:
                if backup.exists():
                    backup.rename(target)
                raise
            reports(target, manifest, elapsed, checks)
            print(f"Verified {target} in {elapsed:.2f}s")
    except Exception as exc:
        log["checks"]["export"] = {"status":"FAIL","detail":str(exc)}
        raise
    finally:
        (OUT / "export_validation.json").write_text(json.dumps(log,indent=2),encoding="utf8")


if __name__ == "__main__":
    main()
