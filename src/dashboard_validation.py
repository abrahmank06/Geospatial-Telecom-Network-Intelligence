"""Read-back and conservation checks for the static dashboard snapshot."""
import gzip
import hashlib
import json

import numpy as np
import pandas as pd
import shapely


def require(checks, name, condition, detail=None):
    checks[name] = dict(status="PASS" if condition else "FAIL", detail=detail)
    if not condition:
        raise ValueError(f"{name} failed: {detail}")


def reject(token):
    raise ValueError(f"Invalid JSON number {token}")


def close(a,b):
    return np.allclose(a,b,rtol=1e-9,atol=1e-7,equal_nan=True)


def validate(folder, manifest, frames, checks, contract, audit):
    def check(name, condition, detail=None):
        require(checks,name,condition,detail)

    disk = json.loads((folder/"manifest.json").read_bytes(),parse_constant=reject)
    check("Manifest round trip",disk == manifest and disk["crs"]=="EPSG:4326")
    assets = disk["assets"]
    paths = {entry["path"] for entry in assets.values()}
    check("Manifest file coverage",paths == {p.relative_to(folder).as_posix() for p in folder.rglob("*")
          if p.is_file() and p.name!="manifest.json"} and disk["chunk_index"] in paths)
    tables = {}
    index = {row["path"]:row for row in json.loads((folder/disk["chunk_index"]).read_bytes())}
    footprint_ids = {}
    reference = frames["footprints"].set_index("source_quadkey").pakistan_geometry
    for name,entry in assets.items():
        path = entry["path"]
        raw = (folder/path).read_bytes()
        check("Integrity "+name,hashlib.sha256(raw).hexdigest()==entry["sha256"] and len(raw)==entry["bytes"]
              and len(gzip.compress(raw,6,mtime=0))==entry["gzip_bytes"] and set(entry["dependencies"])<=set(assets))
        obj = json.loads(raw,parse_constant=reject)
        if path.endswith(".geojson"):
            features = obj["features"]
            props = pd.DataFrame([f["properties"] for f in features])
            shapes = shapely.from_geojson([json.dumps(f["geometry"]) for f in features])
            bbox = shapely.total_bounds(shapes)
            check("Geography "+name, obj["type"]=="FeatureCollection" and len(features)==entry["count"]
                  and shapely.is_valid(shapes).all() and not shapely.is_empty(shapes).any()
                  and bbox[0]>=-180 and bbox[1]>=-90 and bbox[2]<=180 and bbox[3]<=90)
            if name.startswith("footprints/"):
                chunk = index[path]
                ids = props.source_quadkey
                check("Clipped footprint "+name,ids.is_unique and not footprint_ids.keys() & set(ids)
                      and chunk["count"]==len(ids) and chunk["bytes"]==len(raw)
                      and close(chunk["bbox"],bbox) and shapely.equals_exact(shapes,reference.loc[ids].array,0).all())
                footprint_ids.update(dict.fromkeys(ids,chunk["district_id"]))
            else:
                check(name+" boundaries",props.equals(frames[name].drop(columns="geometry"))
                      and shapely.equals_exact(shapes,frames[name].geometry.array,0).all())
                tables[name]=props
            continue
        if name=="methodology":
            check("Methodology",entry["count"]==1 and obj["period"]==disk["period"]
                  and obj["snapshot"]==disk["snapshot"] and obj["investigation"]["quarter"]==disk["period"])
            config = obj["investigation"]
            continue
        table = pd.DataFrame(obj["rows"],columns=obj["columns"]) if name=="centroids" else pd.DataFrame(obj)
        check(name+" count",len(table)==entry["count"],len(table))
        if name in frames:
            original = frames[name]
            expected = original.astype(object).where(original.notna(),None).to_numpy().tolist()
            actual = obj["rows"] if name=="centroids" else [list(row.values()) for row in obj]
            check(name+" values and nulls",table.columns.equals(original.columns) and actual==expected)
            key = "quadkey" if name=="centroids" else contract["datasets"][name]["primary_key"]
            check(name+" string keys",table[key].is_unique and table[key].map(lambda x:isinstance(x,str)).all())
            if "centroid_lon" in table:
                check(name+" coordinates",table.centroid_lon.between(-180,180).all()
                      and table.centroid_lat.between(-90,90).all())
        tables[name]=table

    p,c,t,d,e = [tables[k] for k in ["units","children","evidence","primary","exploratory"]]
    selected = p.meets_modelling_threshold
    eligible = c.adaptive_key.isin(t.quadkey)
    dm,em = c.d_hotspot_id.notna(),c.e_hotspot_id.notna()
    regions = tables["districts"].set_index("shapeID").ADM1_ID
    check("District chunk index",len(index)==len(tables["chunk_index"]) and
          set(index)=={x for x in paths if x.startswith("footprints/")} and
          footprint_ids==dict(zip(c.source_quadkey,c.district_id)))
    check("Administrative keys",set(c.district_id)|set(p.district_id)<=set(regions.index)
          and set(regions)==set(tables["regions"].shapeID)
          and p.district_id.map(regions).equals(tables["centroids"].region_id))
    check("Parent keys",set(c.adaptive_key)==set(p.quadkey) and set(t.quadkey)==set(p.loc[selected,"quadkey"]))
    check("Unclassified parents",p.network_profile.isna().equals(~selected)
          and not c.loc[~eligible,["d_hotspot_id","e_hotspot_id"]].notna().any().any())
    check("Hotspot keys",set(c.d_hotspot_id.dropna())==set(d.hotspot_id)==set(tables["d_stability"].hotspot_id)
          and set(c.e_hotspot_id.dropna())==set(e.hotspot_id))
    support = tables["e_support"].set_index("quadkey").hotspot_id
    check("E support links",c.adaptive_key.map(support).fillna("").eq(c.e_hotspot_id.fillna("")).all())
    check("Map model nulls",tables["centroids"].network_profile.isna().equals(~selected))
    check("Contextual missing evidence",t.loc[t.ifc_percentile.isna(),
          ["ifc_anomaly_score","ifc_top_5_flag","ifc_contextual_adverse"]].isna().all().all())
    cases = [
        ("children",len(c),57105),("parents",len(p),28202),("eligible parents",len(t),14662),
        ("eligible children",eligible.sum(),39044),("lower",p.network_profile.eq("Lower Network Performance").sum(),6559),
        ("higher",p.network_profile.eq("Higher Network Performance").sum(),8103),
        ("D",len(d),213),("D children",dm.sum(),12006),("E",len(e),146),("E children",em.sum(),14824),
        ("shared",(dm&em).sum(),11212),("IF-A",t.anomaly_flag.sum(),734),("adverse",t.adverse_anomaly.sum(),291),
        ("isolated",t.tag_isolated.sum(),86),("Pareto parents",t.pareto_raw.sum(),133),("Pareto D",d.pareto_raw.sum(),53)]
    for label,frame,expected in [("parents",t,5686),("hotspots",d,191)]:
        cols = [v["column"] for v in config[label].values()]
        cases.append(("tagged "+label,frame[cols].eq(True).any(axis=1).sum(),expected))
        source = frames["evidence" if label=="parents" else "primary"]
        key = "quadkey" if label=="parents" else "hotspot_id"
        for col in cols + list(frame.filter(regex="^pareto_")):
            ids = set(frame.loc[frame[col].eq(True),key])
            check(label+" "+col, ids==set(source.loc[source[col].eq(True),key])
                  and frame[col].isna().equals(source[col].isna()),len(ids))
    for name,value,target in cases:
        check("Reference "+name,value==target,dict(actual=int(value),expected=target))
    check("Isolated rule",t.tag_isolated.eq(t.adverse_anomaly & t.d_member_child_fraction.eq(0)
          & t.e_member_child_fraction.eq(0)).all())
    check("Jhal Magsi sensitivity",t.loc[t.quadkey=="12303133111101","child_removal_warning"].tolist()==[True])
    check("Unknown exposure",set(t.loc[t.tag_high_exposure.isna(),"quadkey"])==
          set(p.loc[selected & p.population.isna(),"quadkey"])==set(t.loc[t.pareto_raw.isna(),"quadkey"]))
    groups = c.groupby("adaptive_key")
    totals = groups[["population","pakistan_area_km2","tests"]].sum(min_count=1).loc[p.quadkey]
    for k in totals:
        check("Parent conservation "+k, close(totals[k],p[k]))
    check("Child counts",close(groups.size().loc[p.quadkey],p.measured_child_tiles))
    for k in ["avg_d_mbps","avg_u_mbps","avg_lat_ms"]:
        means = (c[k]*c.tests).groupby(c.adaptive_key).sum()/groups.tests.sum()
        check("Test weighting "+k,close(means.loc[p.quadkey],p[k]))
    district_area = c.groupby(["adaptive_key","district_id"]).pakistan_area_km2.sum()
    dominant = district_area.groupby(level=0).idxmax().map(lambda pair:pair[1])
    check("Cross-district attribution",dominant.loc[p.quadkey].tolist()==p.district_id.tolist(),
          int(groups.district_id.nunique().gt(1).sum()))
    for method,hotspots,flag in [("d",d,dm),("e",e,em)]:
        col = method+"_hotspot_id"
        ids = hotspots.hotspot_id
        grouped = c[flag].groupby(col)
        members = c[flag].drop_duplicates([col,"adaptive_key"])
        counts = grouped.adaptive_key.nunique().loc[ids]
        adverse = members.adaptive_key.map(t.set_index("quadkey").adverse_anomaly).groupby(members[col]).sum().loc[ids]
        check(method+" membership and warning",close(counts,hotspots.distinct_parents if method=="d" else hotspots.distinct_adaptive_parents)
              and close(grouped.size().loc[ids],hotspots.original_measured_tiles)
              and close(adverse,hotspots.adverse_parents) and close(100*adverse/counts,hotspots.adverse_pct)
              and close(counts<10,hotspots.support_warning_lt10))
        check(method+" coverage",close(grouped.population.sum(min_count=1).loc[ids],hotspots.population)
              and close(grouped.pakistan_area_km2.sum().loc[ids],hotspots.measured_area_km2))
        check(method+" membership fractions",close(flag.groupby(c.adaptive_key).mean().loc[t.quadkey],
              t[method+"_member_child_fraction"]))
    for label,left,right in [("D E",dm,em),("multiple tags",c.adaptive_key.isin(t[t.tag_multi_metric].quadkey),
                            c.adaptive_key.isin(t[t.tag_verify].quadkey))]:
        union = pd.concat([c[left],c[right]]).drop_duplicates("source_quadkey")
        check(label+" unique coverage",(left&right).any() and len(union)==(left|right).sum()
              and all(close(union[k].sum(),c.loc[left|right,k].sum()) for k in ["population","pakistan_area_km2"]),len(union))
    summary = tables["overview"]
    national = summary[summary.scope=="national"].iloc[0]
    check("National denominators",close(national.boundary_area,audit["statistics"]["national_area_km2"])
          and national.national_population>national.population and summary.loc[summary.scope!="national","national_population"].isna().all())
    check("National tag frequencies",all(national[label+"_tags"]==audit["statistics"][label+"_tags"]
          for label in ["parents","hotspots"]))
    check("Summary keys",not summary.duplicated(["scope","id"]).any() and set(summary[summary.scope=="district"].id)==set(regions.index)
          and set(summary[summary.scope=="region"].id)==set(regions) and summary[summary.scope=="national"].id.tolist()==["PAK"])
    for row in summary.itertuples():
        districts = regions.index if row.scope=="national" else [row.id] if row.scope=="district" else regions[regions==row.id].index
        local = p[p.district_id.isin(districts)]
        tiles = c[c.district_id.isin(districts)]
        scores = t[t.quadkey.isin(local.quadkey)]
        clusters = d[d.hotspot_id.isin(tiles.d_hotspot_id)]
        included = tiles[tiles.adaptive_key.isin(t.quadkey)]
        valid = (len(local)==row.parents and len(scores)==row.eligible and len(tiles)==row.measured_children
                 and len(included)==row.eligible_children and row.primary_count==len(clusters)
                 and row.adverse==scores.adverse_anomaly.sum() and row.missing_population==tiles.population.isna().sum()
                 and row.reliability==local.observation_reliability.value_counts().to_dict()
                 and row.lower==local.network_profile.eq("Lower Network Performance").sum()
                 and row.higher==local.network_profile.eq("Higher Network Performance").sum())
        for prefix,subset in [("",tiles),("eligible_",included)]:
            valid &= close(getattr(row,prefix+"population"),subset.population.sum(min_count=1))
            valid &= close(getattr(row,prefix+"area"),subset.pakistan_area_km2.sum())
        for kind,subset in [("parents",scores),("hotspots",clusters)]:
            valid &= all(getattr(row,kind+"_tags")[tag]==subset[spec["column"]].sum() for tag,spec in config[kind].items())
        check("Summary "+row.scope+" "+row.id,valid)
