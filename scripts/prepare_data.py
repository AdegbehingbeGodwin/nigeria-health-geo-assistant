"""
Step 1: turn raw files into small, clean data the assistant can read.

Run download_data.py first, then:   python scripts/prepare_data.py

Inputs (app/data/raw, filled by download_data.py and build_surveillance.py; not kept in git)
  GeoPoDe_NGA_Population_*.xlsx          Population by state and LGA (WorldPop & NPC bottom-up v2.0), manual download
  GRID3_NGA_Health_Facilities_v4_0.csv   Health facility points (GRID3 v4.0)
  surveillance.json                      NCDC situation-report figures (typed from PDFs)
  nga_adm1/adm2.geojson                  State and LGA boundaries (geoBoundaries, source GRID3)
  worldpop/*.tif                         WorldPop Global2 2026 population grids, 1 km, by age and sex
  dhs_state_indicators.json              DHS state indicators (NDHS 2023-24, DHS 2025-26)

Outputs (app/server/data; not kept in git)
  places.json            one record per state and LGA with every indicator joined
  catalog.json           what each dataset is, its version, coverage, CRS and caveats
  boundaries/*.geojson   LGA outlines per state, and states.geojson
  facilities/*.json      facility points per state, for the map
  surveillance.json      copied as-is

Spatial operations used:
attribute filter, spatial join, zonal statistics, nearest distance, aggregate, rate.
"""

import glob
import json
import re
import shutil
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from scipy.spatial import cKDTree

APP = Path(__file__).resolve().parents[1]
RAW = APP / "data" / "raw"
OUT = APP / "server" / "data"


def need(pattern: str) -> str:
    """Path of a required input in data/raw, or stop with what to run."""
    hits = sorted(glob.glob(str(RAW / pattern)))
    if not hits:
        raise SystemExit(f"Missing {RAW / pattern}\nRun: python scripts/download_data.py (it explains the one manual step).")
    return hits[-1]


for sub in ["facilities", "boundaries"]:
    (OUT / sub).mkdir(parents=True, exist_ok=True)

FCT = "Federal Capital Territory"
# Distances are measured in metres in ONE documented projection: azimuthal equidistant centred on Nigeria.
# Distance error is under 1% anywhere in the country. The model never chooses this; the code does.
DISTANCE_CRS = "+proj=aeqd +lat_0=9 +lon_0=8 +datum=WGS84 +units=m"
BANDS_KM = [2, 5, 10]


# ====================================================================================
# 1. NAMES: datasets spell places differently, so we match on a cleaned key
# ====================================================================================
def key(name) -> str:
    return re.sub(r"[^a-z]", "", str(name).lower())


STATE_FIX = {"Fct": FCT, "FCT, Abuja": FCT, "Abuja Federal Capital Territory": FCT, "FCT Abuja": FCT}
LGA_ALIASES = {"damban": "dambam", "birniwa": "biriniwa", "kirikasamma": "kirikasama",
               "garummallam": "garunmalam", "bagudu": "bagudo"}


def lga_key(name) -> str:
    k = key(name)
    return LGA_ALIASES.get(k, k)


unmatched = []  # reported, never silently dropped

# ====================================================================================
# 2. POPULATION TABLE (GeoPoDe)
# ====================================================================================
pop = pd.read_excel(need("GeoPoDe_NGA_Population_*.xlsx"), header=5)
pop["State"] = pop["State"].replace(STATE_FIX)
is_lga = pop["LGA"].notna() & (pop["LGA"] != "")
# Each LGA has 2 rows (in settlements + "Population Outside Settlements"): add them
lga_pop = pop[is_lga].groupby(["State", "LGA"], as_index=False)[["Female", "Male", "Total"]].sum()
state_pop = pop[~is_lga][["State", "Female", "Male", "Total"]]

# ====================================================================================
# 3. BOUNDARIES: give every LGA polygon its state with a spatial join
# ====================================================================================
adm1 = gpd.read_file(RAW / "nga_adm1.geojson")[["shapeName", "geometry"]].rename(columns={"shapeName": "state"})
adm1["state"] = adm1["state"].replace(STATE_FIX)
adm2 = gpd.read_file(RAW / "nga_adm2.geojson")[["shapeName", "geometry"]].rename(columns={"shapeName": "lga_gb"})
pts = adm2.copy()
pts["geometry"] = adm2.representative_point()          # a point guaranteed inside each LGA
adm2["state"] = gpd.sjoin(pts, adm1, predicate="within")["state"]

# match each polygon to a GeoPoDe LGA name
names = {(s, lga_key(l)): l for s, l in zip(lga_pop["State"], lga_pop["LGA"])}
adm2["lga"] = [names.get((s, lga_key(l))) for s, l in zip(adm2["state"], adm2["lga_gb"])]
for _, r in adm2[adm2["lga"].isna()].iterrows():
    unmatched.append(f"Boundary LGA '{r.lga_gb}' ({r.state}) has no GeoPoDe population row")
adm2 = adm2.dropna(subset=["lga"]).reset_index(drop=True)
adm2["id"] = np.arange(1, len(adm2) + 1)               # raster zone id (0 = outside every LGA)

# ====================================================================================
# 4. FACILITIES (GRID3) + spatial join check
# ====================================================================================
fac = pd.read_csv(need("GRID3_NGA_Health_Facilities_v4_*.csv"), low_memory=False,
                  usecols=["facility_name", "latitude", "longitude", "state_standard", "lga_standard",
                           "ward_standard", "facility_level", "facility_type", "facility_ownership", "functional"])
fac["state_standard"] = fac["state_standard"].replace(STATE_FIX)
fac["lga_key"] = fac["lga_standard"].map(lga_key)
fac = fac.fillna({"facility_level": "Not recorded", "facility_type": "Not recorded",
                  "facility_ownership": "Not recorded", "functional": "Not recorded"})
has_gps = fac["latitude"].notna() & fac["longitude"].notna()
fac["is_functional"] = fac["functional"].eq("Functional")

# Spatial join: which LGA polygon does each point actually fall in?
gfac = gpd.GeoDataFrame(fac[has_gps], geometry=gpd.points_from_xy(fac.loc[has_gps, "longitude"],
                                                                     fac.loc[has_gps, "latitude"]), crs=4326)
joined = gpd.sjoin(gfac, adm2[["state", "lga", "geometry"]], predicate="within", how="left")
joined = joined[~joined.index.duplicated()]
fac.loc[joined.index, "poly_key"] = joined["lga"].map(lga_key)
fac["outside_recorded_lga"] = has_gps & (fac["poly_key"] != fac["lga_key"])

# ====================================================================================
# 5. ZONAL STATISTICS: WorldPop 2026 grids summed inside each LGA polygon
# ====================================================================================
wp = RAW / "worldpop"
with rasterio.open(wp / "pop_total.tif") as src:
    transform, shape, raster_crs = src.transform, src.shape, src.crs


def grid(name):
    with rasterio.open(wp / f"{name}.tif") as s:
        a = s.read(1).astype("float64")
    a[a < 0] = 0                                          # nodata (-99999) -> 0
    return a


zones = rasterize(((g, i) for g, i in zip(adm2.geometry, adm2["id"])), out_shape=shape, transform=transform,
                  fill=0, dtype="int32")                  # each 1 km cell -> LGA id, by cell centre
total = grid("pop_total")
layers = {
    "total": total,
    "under5": sum(grid(f"{s}_{a:02d}") for s in "fm" for a in (0, 1)),
    "age5_14": sum(grid(f"{s}_{a:02d}") for s in "fm" for a in (5, 10)),
    "women15_49": sum(grid(f"f_{a:02d}") for a in range(15, 50, 5)),
    "age65plus": sum(grid(f"{s}_{a:02d}") for s in "fm" for a in (65, 70, 75, 80)),
}


def by_zone(arr):
    return np.bincount(zones.ravel(), weights=arr.ravel(), minlength=len(adm2) + 1)


zonal = {k: by_zone(v) for k, v in layers.items()}
outside_pop = zonal["total"][0]

# ====================================================================================
# 6. ACCESS: straight-line distance from every populated 1 km cell to the nearest facility
# ====================================================================================
to_m = Transformer.from_crs(4326, DISTANCE_CRS, always_xy=True)
rows, cols = np.nonzero(total > 0)
xs, ys = rasterio.transform.xy(transform, rows, cols)
cx, cy = to_m.transform(np.array(xs), np.array(ys))
cells = np.column_stack([cx, cy])


def nearest_km(points: pd.DataFrame):
    fx, fy = to_m.transform(points["longitude"].values, points["latitude"].values)
    d, _ = cKDTree(np.column_stack([fx, fy])).query(cells)
    return d / 1000


dist = {"any": nearest_km(fac[has_gps]), "functional": nearest_km(fac[has_gps & fac["is_functional"]])}
cell_pop, cell_zone = total[rows, cols], zones[rows, cols]
access = {}
for kind, d in dist.items():
    for km in BANDS_KM:
        w = np.where(d > km, cell_pop, 0)
        access[f"beyond_{km}km_{kind}"] = np.bincount(cell_zone, weights=w, minlength=len(adm2) + 1)


# ====================================================================================
# 7. BUILD ONE RECORD PER PLACE
# ====================================================================================
def facility_summary(df):
    return {
        "total": int(len(df)),
        "functional": int(df["is_functional"].sum()),
        "by_level": df["facility_level"].value_counts().to_dict(),
        "by_type": df["facility_type"].value_counts().head(8).to_dict(),
        "by_ownership": df["facility_ownership"].value_counts().to_dict(),
        "by_functional_status": df["functional"].value_counts().to_dict(),
        "wards_with_facilities": int(df["ward_standard"].nunique()),
    }


def record(kind, state, lga, gp, fdf, idx):
    """idx = LGA ids to add up (one for an LGA, many for a state)."""
    s = lambda arr: float(arr[idx].sum())
    wp_total = s(zonal["total"])
    f = facility_summary(fdf)
    per100k = lambda n: round(n / wp_total * 100_000, 1) if wp_total else None
    pct = lambda n: round(n / wp_total * 100, 1) if wp_total else None
    rec = {
        "type": kind, "state": state, "lga": lga,
        "population": {
            "worldpop_2026": {k: round(s(zonal[k]), -2) for k in zonal},
            "geopode": {"total": round(gp["Total"], -2), "female": round(gp["Female"], -2), "male": round(gp["Male"], -2)},
        },
        "facilities": f,
        "rates": {
            "facilities_per_100k": per100k(f["total"]),
            "functional_facilities_per_100k": per100k(f["functional"]),
            "people_per_facility": round(wp_total / f["total"]) if f["total"] else None,
        },
        "access": {
            f"pct_beyond_{km}km_{kind_}": pct(s(access[f"beyond_{km}km_{kind_}"]))
            for kind_ in ("any", "functional") for km in BANDS_KM
        } | {
            f"people_beyond_{km}km_{kind_}": round(s(access[f"beyond_{km}km_{kind_}"]), -2)
            for kind_ in ("any", "functional") for km in BANDS_KM
        },
        "data_quality": {
            "facilities_without_gps": int((fdf["latitude"].isna() | fdf["longitude"].isna()).sum()),
            "facilities_outside_recorded_lga_polygon": int(fdf["outside_recorded_lga"].sum()),
            "functional_status_not_recorded_pct": round(
                (~fdf["functional"].isin(["Functional", "Not-Functional", "Closed", "Partially Functional"])).mean() * 100, 1)
            if len(fdf) else None,
            "population_sources_differ_pct": round((gp["Total"] - wp_total) / wp_total * 100, 1) if wp_total else None,
        },
    }
    if kind == "lga":
        rec["centre"] = centres[idx[0]]
    return rec


centres = {i: [round(p.y, 4), round(p.x, 4)] for i, p in zip(adm2["id"], adm2.representative_point())}
places = []
for _, gp in state_pop.iterrows():
    st = gp["State"]
    ids = adm2.loc[adm2["state"] == st, "id"].to_numpy()
    rec = record("state", st, None, gp, fac[fac["state_standard"] == st], ids)
    c = adm1[adm1["state"] == st].representative_point().iloc[0]
    rec["centre"] = [round(c.y, 4), round(c.x, 4)]
    rec["lga_count"] = int(len(ids))
    places.append(rec)

for _, gp in lga_pop.iterrows():
    hit = adm2[(adm2["state"] == gp["State"]) & (adm2["lga"] == gp["LGA"])]
    if hit.empty:
        unmatched.append(f"GeoPoDe LGA '{gp['LGA']}' ({gp['State']}) has no boundary polygon")
        continue
    fdf = fac[(fac["state_standard"] == gp["State"]) & (fac["lga_key"] == lga_key(gp["LGA"]))]
    places.append(record("lga", gp["State"], gp["LGA"], gp, fdf, hit["id"].to_numpy()))

# ====================================================================================
# 8. DHS: state indicators (newest survey that has the indicator)
# ====================================================================================
dhs = json.loads((RAW / "dhs_state_indicators.json").read_text(encoding="utf-8"))
SURVEY_NAME = {"NG2025DHS": "Nigeria DHS 2025-26", "NG2024DHS": "Nigeria DHS 2023-24"}
dhs_by_state = {}
for r in sorted(dhs["rows"], key=lambda r: r["SurveyId"], reverse=True):     # 2025 first
    if not r["CharacteristicLabel"].startswith(".."):
        continue                                                              # skip zones
    st = STATE_FIX.get(r["CharacteristicLabel"][2:], r["CharacteristicLabel"][2:])
    if r["IndicatorId"] == "RH_DELP_C_DHF" and r["ByVariableLabel"] not in ("", "Five years preceding the survey"):
        continue
    label = dhs["indicators"][r["IndicatorId"]]
    dhs_by_state.setdefault(st, {}).setdefault(label, {
        "value": r["Value"], "survey": SURVEY_NAME[r["SurveyId"]],
        "ci_low": r.get("CILow"), "ci_high": r.get("CIHigh"), "denominator_weighted": r.get("DenominatorWeighted")})
for p in places:
    if p["type"] == "state":
        p["dhs"] = dhs_by_state.get(p["state"], {})

(OUT / "places.json").write_text(json.dumps(places), encoding="utf-8")

# ====================================================================================
# 9. MAP FILES
# ====================================================================================
for st, g in adm2.groupby("state"):
    g = g.copy()
    g["geometry"] = g.geometry.simplify(0.002)
    (OUT / "boundaries" / f"{key(st)}.geojson").write_text(g[["lga", "state", "geometry"]].to_json(), encoding="utf-8")
s1 = adm1.copy()
s1["geometry"] = s1.geometry.simplify(0.01)
(OUT / "boundaries" / "states.geojson").write_text(s1.to_json(), encoding="utf-8")

for st, sf in fac[has_gps].groupby("state_standard"):
    pts = sf[["facility_name", "latitude", "longitude", "lga_standard", "ward_standard",
              "facility_level", "facility_type", "functional"]].round(5)
    pts.columns = ["name", "lat", "lon", "lga", "ward", "level", "type", "status"]
    (OUT / "facilities" / f"{key(st)}.json").write_text(pts.to_json(orient="records"), encoding="utf-8")

shutil.copy(need("surveillance.json"), OUT / "surveillance.json")

# ====================================================================================
# 10. DATA CATALOG: the first thing the assistant reads
# ====================================================================================
total_wp = float(total.sum())
catalog = [
    {"name": "population_geopode", "title": "GeoPoDe population by state and LGA",
     "source": "WorldPop & National Population Commission, bottom-up gridded population estimates v2.0 (GeoPoDe table)",
     "geometry": "table (state, LGA)", "coverage": "37 states, 774 LGAs", "fields": "female, male, total",
     "caveats": ["Model estimate, not a census count (last census 2006).", "No age groups.",
                 "Year of the estimate is not stated in the file; treat as the bottom-up v2.0 vintage."]},
    {"name": "population_worldpop_2026", "title": "WorldPop Global2 population grids 2026",
     "source": "WorldPop Global2 R2025A v1, constrained, UN-adjusted, 1 km, DOI 10.5258/SOTON/WP00840",
     "geometry": "raster, 1 km cells, EPSG:4326", "coverage": "All Nigeria",
     "fields": "total, under5, age5_14, women15_49, age65plus (summed by LGA with zonal statistics)",
     "caveats": ["Top-down model: census totals spread over cells with a random forest.",
                 f"Cells are assigned to an LGA by their centre; {outside_pop / total_wp * 100:.2f}% of people fall in cells outside every LGA polygon (coastline) and are not counted.",
                 "Used as the DENOMINATOR for all rates because it matches the 2026 surveillance year."]},
    {"name": "health_facilities_grid3", "title": "GRID3 Nigeria Health Facilities v4.0",
     "source": "GRID3 NGA Health Facilities v4.0", "geometry": "points, EPSG:4326",
     "coverage": f"All 37 states, {len(fac):,} facilities, {int((~has_gps).sum())} without coordinates",
     "fields": "name, state, LGA, ward, level, type, ownership, functional status",
     "caveats": [f"Functional status is 'Unknown' or missing for {(~fac['functional'].isin(['Functional', 'Not-Functional', 'Closed', 'Partially Functional'])).mean() * 100:.0f}% of facilities; that is missing data, not closure.",
                 f"{int(fac['outside_recorded_lga'].sum()):,} facilities have coordinates outside the polygon of the LGA they are recorded in (spatial join check).",
                 "Private facilities may be under-listed."]},
    {"name": "access_distance", "title": "Population beyond 2/5/10 km of a facility",
     "source": "Computed here: WorldPop 2026 1 km cells x GRID3 facility points",
     "geometry": "derived per LGA/state", "crs_for_distance": DISTANCE_CRS,
     "method": "Straight-line distance from each populated 1 km cell centre to the nearest facility (any, or functional only), using a KD-tree in an equidistant projection; population summed by distance band.",
     "caveats": ["Straight-line, not travel time: real access is worse where roads are poor or rivers intervene.",
                 "1 km cells: distances are accurate to about +/-0.7 km.",
                 "Facilities across a state/LGA border count, because people cross borders for care."]},
    {"name": "boundaries", "title": "State and LGA boundaries",
     "source": "geoBoundaries gbOpen NGA ADM1/ADM2 (2022, source GRID3), simplified", "geometry": "polygons, EPSG:4326",
     "coverage": f"37 states, {len(adm2)} LGAs matched", "caveats": ["Different boundary sets give different populations for the same LGA (MAUP)."]},
    {"name": "dhs_indicators", "title": "DHS state-level health indicators",
     "source": "DHS Program API: Nigeria DHS 2025-26 (published Nov 2026) and NDHS 2023-24 (for indicators the newer survey lacks)",
     "geometry": "table (state)", "coverage": "37 states, state level only (no LGA)",
     "fields": list(dhs["indicators"].values()),
     "caveats": ["Survey estimates with confidence intervals; small state samples are uncertain.",
                 "State level only: do not apply to an individual LGA."]},
    {"name": "surveillance_ncdc", "title": "NCDC disease surveillance",
     "source": "NCDC situation reports (PDF), figures typed as printed", "geometry": "table (state; LGA where named)",
     "coverage": "Lassa fever, cholera, CSM, diphtheria, mpox, measles, yellow fever",
     "caveats": ["Reported by place of report, not residence.", "Latest state table is 2024-2025 for some diseases (see each disease's source).",
                 "Counts need a denominator: compare places with attack rate per 100,000."]},
]
(OUT / "catalog.json").write_text(json.dumps({"datasets": catalog, "unmatched_names": unmatched}, indent=1), encoding="utf-8")

print(f"Done: {sum(p['type'] == 'state' for p in places)} states, {sum(p['type'] == 'lga' for p in places)} LGAs, "
      f"{len(fac):,} facilities. WorldPop 2026 total {total_wp / 1e6:.1f}M. Unmatched: {unmatched or 'none'}")
