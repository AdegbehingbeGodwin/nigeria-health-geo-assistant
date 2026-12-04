"""
Step 0: fetch the open datasets used for triangulation.
Everything lands in  app/data/raw/  (ignored by git, so the code stays small and the data stays fresh).

  1. LGA + state boundaries        geoBoundaries gbOpen NGA ADM1/ADM2 (source: GRID3), simplified
  2. Population grids 2026, 1 km   WorldPop Global2 R2025A, constrained, UN-adjusted:
                                     total population + the age/sex bands we need
  3. Health & household indicators DHS Program API, state level (NDHS 2023-24 and DHS 2025-26)
  4. Health facilities             GRID3 NGA Health Facilities v4.0 (GRID3 data hub, CSV)
  5. Population by state and LGA   GeoPoDe table: MANUAL download (no public API), see the message at the end

Run:  python scripts/download_data.py      (about 135 MB, a few minutes; files you already have are skipped)
Then: python scripts/build_surveillance.py  and  python scripts/prepare_data.py
"""

import glob
import json
from pathlib import Path

import requests

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
(RAW / "worldpop").mkdir(parents=True, exist_ok=True)


def fetch(url: str, dest: Path, **params):
    if dest.exists() and dest.stat().st_size > 0:
        print("  have", dest.name)
        return
    print("  get ", dest.name)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with requests.get(url, params=params or None, stream=True, timeout=300) as r:
        r.raise_for_status()
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    tmp.replace(dest)  # only a complete file gets the real name


# ---------- 1. Boundaries ----------
print("Boundaries (geoBoundaries)")
for level in ["ADM1", "ADM2"]:
    dest = RAW / f"nga_{level.lower()}.geojson"
    if not dest.exists():
        meta = requests.get(f"https://www.geoboundaries.org/api/current/gbOpen/NGA/{level}/", timeout=60).json()
        fetch(meta["simplifiedGeometryGeoJSON"], dest)
    else:
        print("  have", dest.name)

# ---------- 2. WorldPop 2026 grids ----------
print("WorldPop Global2 2026, 1 km")
YEAR = 2026
POP = (f"https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/{YEAR}/NGA/v1/1km_ua/constrained/"
       f"nga_pop_{YEAR}_CN_1km_R2025A_UA_v1.tif")
fetch(POP, RAW / "worldpop" / "pop_total.tif")

AGE = (f"https://data.worldpop.org/GIS/AgeSex_structures/Global_2015_2030/R2025A/{YEAR}/NGA/v1/1km_ua/constrained/"
       "nga_{sex}_{age:02d}_" f"{YEAR}_CN_1km_R2025A_UA_v1.tif")
# Age bands are named by their first year: 00 = under 1, 01 = 1-4, 05 = 5-9, 10 = 10-14, ... 80 = 80+
bands = [(s, a) for s in "fm" for a in (0, 1, 5, 10, 65, 70, 75, 80)] + [("f", a) for a in range(15, 50, 5)]
for sex, age in bands:
    fetch(AGE.format(sex=sex, age=age), RAW / "worldpop" / f"{sex}_{age:02d}.tif")

# ---------- 3. DHS state indicators ----------
print("DHS Program API")
INDICATORS = {
    "CH_VACC_C_DP3": "Children 12-23 months with DPT3 (%)",
    "CH_VACC_C_MSL": "Children 12-23 months with measles vaccine (%)",
    "CH_VACC_C_NON": "Children 12-23 months with no vaccinations, zero-dose (%)",
    "CN_NUTS_C_HA2": "Children under 5 stunted (%)",
    "CM_ECMR_C_U5M": "Under-five mortality rate (deaths per 1,000 live births)",
    "ML_NETP_H_ITN": "Households with at least one insecticide-treated net (%)",
    "WS_SRCE_H_IMP": "Households using an improved water source (%)",
    "WS_TLET_H_IMP": "Households with improved sanitation (%)",
    "RH_DELP_C_DHF": "Births delivered in a health facility (%)",
}
dhs = RAW / "dhs_state_indicators.json"
if dhs.exists():
    print("  have", dhs.name)
else:
    rows = []
    for survey in ["NG2025DHS", "NG2024DHS"]:
        r = requests.get("https://api.dhsprogram.com/rest/dhs/data", timeout=120, params={
            "countryIds": "NG", "surveyIds": survey, "indicatorIds": ",".join(INDICATORS),
            "breakdown": "subnational", "f": "json", "perpage": 5000})
        r.raise_for_status()
        rows += r.json()["Data"]
    dhs.write_text(json.dumps({"indicators": INDICATORS, "rows": rows}), encoding="utf-8")
    print(f"  {len(rows)} DHS rows")

# ---------- 4. GRID3 health facilities ----------
print("GRID3 NGA Health Facilities v4.0")
# Item id from the GRID3 data hub (https://data.grid3.org), layer 0 = facility points
GRID3_ITEM = "9df52e12d0b5422f8f73c44d0dc91f8b"
fetch(f"https://data.grid3.org/api/download/v1/items/{GRID3_ITEM}/csv", RAW / "GRID3_NGA_Health_Facilities_v4_0.csv",
      layers=0)

# ---------- 5. GeoPoDe population table (manual) ----------
print("GeoPoDe population by state and LGA")
if glob.glob(str(RAW / "GeoPoDe_NGA_Population_*.xlsx")):
    print("  have GeoPoDe table")
else:
    print(f"""
  MANUAL STEP: GeoPoDe has no public download API.
    1. Open https://geopode.world and choose Nigeria.
    2. Source: "WorldPop and National Population Commission of Nigeria, bottom-up gridded
       population estimates for Nigeria, version 2.0"; ages 0 to 100; all states, by LGA.
    3. Export to Excel and save the file (keep its name, GeoPoDe_NGA_Population_<date>.xlsx) in:
       {RAW}
""")

print("Done ->", RAW)
