import json, os
from pathlib import Path

# The figures below are typed from the NCDC PDFs, so this script needs no download.
OUT = Path(__file__).resolve().parents[1] / "data" / "raw" / "surveillance.json"
SR = "https://ncdc.gov.ng/themes/common/files/sitreps/"
WER_URL = "https://ncdc.gov.ng/themes/common/docs/wers/700_1791361960.pdf"
WER_TITLE = "NCDC Weekly Epidemiological Report, Volume 16 No. 34 (issued 14 Sept 2026)"
WER_PERIOD = "Week 34: 17-23 August 2026 (year to date: weeks 1-34)"

STATES = ["Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta",
          "Ebonyi","Edo","Ekiti","Enugu","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara",
          "Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara",
          "Federal Capital Territory"]

def norm(s):
    k = s.strip().lower().replace("-", " ")
    if k in ("fct", "fct, abuja", "fct abuja"):
        return "Federal Capital Territory"
    for st in STATES:
        if st.lower() == k:
            return st
    raise ValueError("unknown state " + s)

def row(state, suspected=None, confirmed=None, deaths=None, share=None, lgas=None, **extra):
    d = {"state": norm(state), "suspected": suspected, "confirmed": confirmed, "deaths": deaths,
         "share_pct": share, "lgas": lgas or []}
    d.update(extra)
    return d

def wer(year_now, year_prev, week=None):
    d = {"source": {"title": WER_TITLE, "url": WER_URL, "period": WER_PERIOD, "publisher": "NCDC"},
         "ytd_2026": dict(zip(["suspected", "confirmed", "deaths", "cfr_pct"], year_now)),
         "ytd_2025_same_period": dict(zip(["suspected", "confirmed", "deaths", "cfr_pct"], year_prev))}
    if week:
        d["week_34"] = week
    return d

diseases = []

# ---------------- LASSA ----------------
lassa_rows = [
    # state, suspected, confirmed, probable, hcw, deaths
    ("Ondo", 2910, 459, None, 13, 95), ("Bauchi", 1298, 288, 1, 5, 39), ("Taraba", 404, 138, None, 3, 46),
    ("Edo", 2143, 125, None, None, 28), ("Benue", 477, 63, 2, 15, 16), ("Plateau", 202, 34, 3, 2, 11),
    ("Ebonyi", 338, 26, None, 3, 14), ("Nasarawa", 295, 18, None, 7, 3), ("Kogi", 78, 15, None, None, 7),
    ("Kaduna", 97, 13, None, None, 3), ("Kano", 107, 8, None, 3, 1), ("Gombe", 76, 7, None, None, 4),
    ("Oyo", 140, 6, None, 3, 1), ("Katsina", 23, 5, None, None, 4), ("FCT", 66, 3, None, None, None),
    ("Kebbi", 11, 3, None, None, 1), ("Jigawa", 53, 3, None, None, 2), ("Zamfara", 26, 2, None, None, None),
    ("Cross River", 42, 2, None, None, 1), ("Ogun", 40, 2, None, None, 1), ("Akwa Ibom", 6, 1, None, None, None),
    ("Niger", 14, 1, None, None, None), ("Kwara", 15, 1, None, None, None), ("Anambra", 23, 1, None, None, None),
    ("Lagos", 101, 1, None, None, 1), ("Enugu", 68, 1, None, None, None),
    ("Ekiti", 60, None, None, None, None), ("Imo", 11, None, None, None, None), ("Sokoto", 6, None, None, None, None),
    ("Yobe", 10, None, None, None, None), ("Delta", 42, None, None, None, None), ("Rivers", 11, None, None, None, None),
    ("Osun", 20, None, None, None, None), ("Bayelsa", 10, None, None, None, None), ("Abia", 11, None, None, None, None),
    ("Borno", 23, None, None, None, None), ("Adamawa", 7, None, None, None, None),
]
lassa_share = {"Ondo": 37, "Bauchi": 24, "Taraba": 11, "Edo": 10, "Benue": 5}
lassa_week46 = {"Ondo": (39, 8), "Bauchi": (32, 12), "Taraba": (3, None), "Edo": (58, 1), "Benue": (6, 1),
                "Plateau": (2, None), "Ebonyi": (2, None), "Nasarawa": (5, None), "Kogi": (1, None), "Borno": (3, None)}
by_state = []
for st, s, c, p, h, dth in lassa_rows:
    w = lassa_week46.get(st)
    by_state.append(row(st, s, c if c is not None else 0, dth if dth is not None else 0, lassa_share.get(st),
                        probable=p if p is not None else 0, health_workers_infected=h if h is not None else 0,
                        week46_suspected=w[0] if w else 0, week46_confirmed=(w[1] or 0) if w else 0))

diseases.append({
    "id": "lassa", "name": "Lassa fever",
    "source": {"title": "Lassa Fever Situation Report, Epi Week 46 2026", "url": SR + "08bd7a42c6a5d8148a7dbf0ca72e37a7.pdf",
               "epi_week": "46 (cumulative weeks 1-46, 2026)", "period": "9-15 November 2026", "publisher": "NCDC"},
    "national": {"suspected": 9264, "confirmed": 1226, "deaths": 278, "cfr_pct": 22.7, "states_affected": 26,
                 "lgas_affected": 122, "probable": 6,
                 "current_week": {"suspected": 151, "confirmed": 22, "probable": 0, "deaths": 0, "cfr_pct": 0.0,
                                  "states_affected": 4, "lgas_affected": 8},
                 "comparison_last_year": "2025 cumulative (week 46): 8,679 suspected, 995 confirmed, 7 probable, 184 deaths, CFR 18.5%, 21 states, 102 LGAs. Suspected and confirmed cases increased in 2026 vs the same period in 2025; CFR 22.7% is higher than 18.5% in 2025."},
    "by_state": by_state,
    "top_lgas": [],
    "demographics": {"age": "Predominant age group 21-30 years (range 1 to 93 years; median age 30 years)",
                     "sex": "Male-to-female ratio for confirmed cases 1:0.9",
                     "health_workers": "54 health care workers affected cumulatively in 2026; no new health care worker affected in week 46"},
    "about": {"transmission": "Mainly from food or household items contaminated with urine or faeces of infected rats (Mastomys), or direct contact with rats; person-to-person spread occurs, mainly in health facilities with poor infection control.",
              "symptoms": "Incubation 2-21 days; gradual onset of fever, weakness, headache and malaise; about 80% of infections are mild or asymptomatic, severe cases can cause bleeding.",
              "prevention": "Keep rodents out of homes, store food in rodent-proof containers, dispose of rubbish away from the home, cook food thoroughly; health workers use standard plus extra infection-control precautions.",
              "risk_groups": "Health and laboratory workers, family members caring for the sick, pregnant women (high death rates late in pregnancy), people in rodent-infested communities.",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/lassa-fever"},
    "notes": [
        "Hotspots: 87% of confirmed cases from 5 states (Ondo 37%, Bauchi 24%, Taraba 11%, Edo 10%, Benue 5%); 13% from the other 21 states.",
        "Week 46 new confirmed cases (22) came from Bauchi, Ondo, Edo and Benue; up from 18 in week 45.",
        "No LGA names listed in the report (only a map of LGA attack rates).",
        "Contact tracing (2026 cumulative): 2,230 contacts listed, 2,125 completed follow-up, 102 under follow-up, 110 symptomatic, 49 positive, 3 lost to follow-up; 948 cases managed at treatment centres.",
        "Response: national multisectoral TWG coordinating; national Lassa fever IMS de-activated to alert mode; Lassa Fever Strategic Plan 2026-2030 and Clinical Management Guidelines 2nd edition finalised; IPC ring strategy, healthcare worker protection plan, RRT deployment to 7 high-burden states.",
        "Challenges: late presentation raising CFR, high treatment cost, poor environmental sanitation and low awareness in high-burden communities.",
        "Blank cells in the report's state table are recorded as 0 (state column totals match the national totals: 1,226 confirmed, 278 deaths). States with suspected but no confirmed cases are included with confirmed 0.",
        "CFR is for confirmed cases only. The NCDC sitreps listing labels this file 'Week 45 | 091126' but the PDF itself is the Epi Week 46 report (9-15 Nov 2026)."
    ]
})

# ---------------- CHOLERA ----------------
ch = [("Abia", 44, 1), ("Adamawa", 1, 0), ("Akwa-Ibom", 28, 0), ("Bauchi", 17, 5), ("Bayelsa", 763, 1), ("Benue", 28, 2),
      ("Borno", 3, 0), ("Delta", 33, 4), ("Ekiti", 8, 0), ("Enugu", 3, 0), ("Gombe", 10, 0), ("Imo", 8, 0),
      ("Katsina", 21, 0), ("Kebbi", 11, 0), ("Kogi", 12, 3), ("Lagos", 3, 0), ("Nasarawa", 5, 0), ("Niger", 33, 3),
      ("Ondo", 2, 0), ("Osun", 4, 0), ("Oyo", 2, 0), ("Rivers", 107, 9), ("Sokoto", 1, 0), ("Taraba", 1, 0), ("Yobe", 1, 0)]
ch_share = {"Bayelsa": 66, "Rivers": 9, "Abia": 4, "Niger": 3, "Delta": 3, "Benue": 2, "Akwa Ibom": 2, "Katsina": 2, "Bauchi": 1}
ch_lgas = [("Southern Ijaw", "Bayelsa", 228, 20), ("Nembe", "Bayelsa", 208, 18), ("Ekeremor", "Bayelsa", 88, 8),
           ("Ogbia", "Bayelsa", 67, 6), ("Andoni", "Rivers", 60, 5), ("Yenegoa", "Bayelsa", 57, 5), ("Brass", "Bayelsa", 51, 4),
           ("Akuku Toru", "Rivers", 47, 4), ("Sagbama", "Bayelsa", 44, 4), ("Umuahia North", "Abia", 30, 3),
           ("Borgu", "Niger", 28, 2), ("Makurdi", "Benue", 26, 2), ("Kolokuma/Opokuma", "Bayelsa", 20, 2), ("Patani", "Delta", 19, 2)]
by_state = []
for st, s, d in ch:
    n = norm(st)
    by_state.append(row(st, s, None, d, ch_share.get(n), [l for l, lst, _, _ in ch_lgas if lst == n]))
diseases.append({
    "id": "cholera", "name": "Cholera",
    "source": {"title": "Cholera Situation Report, Monthly Epidemiological Report 2, Epi Week 9 2025", "url": SR + "2bfedb8db1fddf6d05a6f341a0dc71e5.pdf",
               "epi_week": "9 (cumulative weeks 1-9, 2025)", "period": "3 February - 2 March 2025 (data as at midnight 2 March 2025)", "publisher": "NCDC"},
    "national": {"suspected": 1149, "confirmed": None, "deaths": 28, "cfr_pct": 2.4, "states_affected": 25, "lgas_affected": 66,
                 "comparison_last_year": "Weeks 1-9: 2024 = 1,129 suspected, 16 deaths, CFR 1.4%; 2025 = 1,149 suspected, 28 deaths, CFR 2.4% (suspected cases +2%, deaths +75%).",
                 "deaths_basis": "Deaths and CFR are among suspected cases (no confirmed-case count reported)"},
    "by_state": by_state,
    "top_lgas": [{"lga": l, "state": s, "suspected": n, "share_pct": p} for l, s, n, p in ch_lgas],
    "demographics": {"age": "Age group <5 years most affected, followed by 5-14 years", "sex": "50% male, 50% female (suspected cases)", "health_workers": None},
    "about": {"transmission": "Eating or drinking food or water contaminated with Vibrio cholerae; infected people shed the bacteria in faeces for 1-10 days.",
              "symptoms": "Incubation 12 hours to 5 days; acute severe watery diarrhoea that can cause rapid dehydration and death; many infections are asymptomatic.",
              "prevention": "Safe drinking water, sanitation and hygiene (handwashing, ending open defecation), oral cholera vaccine; prompt oral rehydration (ORS).",
              "risk_groups": "Communities without safe water and sanitation, displaced people, flood/conflict-affected areas, urban slums; young children (most affected age group in Nigeria).",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/cholera"},
    "notes": [
        "This is the latest cholera situation report on the NCDC sitreps page (Epi Week 9, 2025). For more recent national totals see latest_national_update (NCDC Weekly Epidemiological Report, week 34 2026).",
        "Hotspot: Bayelsa (763 cases, 66% of national); Southern Ijaw LGA alone 228 cases (20%).",
        "Week 9 2025: 2 new suspected cases (Osun 1, Bauchi 1), 0 deaths. February (weeks 6-9): 173 suspected, 12 deaths, CFR 6.9%.",
        "Testing weeks 1-9: 115 RDTs (40% positive), 87 stool cultures (32% positive) as reported in Table 7.",
        "Response: national multi-sectoral Cholera TWG coordinating, EOC activated, WASH (water chlorination, hygiene promotion), oral cholera vaccination via ICG requests (NPHCDA), risk communication; state EOC activated in Lagos.",
        "Challenges: open defecation, lack of potable water, poor hygiene, shortage of Ringer's lactate/ORS, late reporting.",
        "State deaths shown as '-' in the report are recorded as 0 (CFR 0.0%); state deaths sum to the national 28."
    ],
    "latest_national_update": wer([3676, 2528, 58, 1.6], [1031, 302, 23, 2.2],
                                  {"suspected": 154, "confirmed": 125, "deaths": 3, "states_affected": 3, "lgas_affected": 10,
                                   "note": "Summary page shows 124 confirmed for week 34; cholera section table shows 125. CFR for cholera in the WER is for total (suspected+confirmed) cases. No state breakdown given."})
})

# ---------------- CSM ----------------
csm = [  # state, suspected, deaths, confirmed
    ("Kebbi", 1423, 82, 25), ("Sokoto", 450, 47, 41), ("Katsina", 302, 30, 14), ("Yobe", 165, 16, 34), ("Jigawa", 160, 4, 23),
    ("Borno", 84, 11, 3), ("Bauchi", 81, 9, 5), ("Gombe", 77, 11, 37), ("Adamawa", 38, 1, 7), ("Kano", 38, 5, 1),
    ("Oyo", 23, 1, 0), ("Plateau", 20, 3, 1), ("Zamfara", 16, 4, 0), ("Kaduna", 8, 0, 0), ("Ebonyi", 8, 0, 0), ("Ondo", 5, 1, 0),
    ("Anambra", 4, 0, 0), ("Bayelsa", 2, 0, 0), ("Osun", 2, 0, 0), ("Niger", 2, 0, 1), ("Benue", 1, 0, 0), ("Ekiti", 1, 0, 0),
    ("Fct", 1, 0, 0), ("Akwa-Ibom", 1, 0, 0)]
csm_lgas = [("Kebbi", "Gwandu", 719, 37), ("Sokoto", "Tambuwal", 402, 41), ("Kebbi", "Aleiro", 385, 22), ("Kebbi", "Jiga", 246, 22),
            ("Yobe", "Nguru", 85, 6), ("Katsina", "Katsina", 69, 2), ("Katsina", "Kankia", 56, 10), ("Borno", "Maiduguri", 55, 4),
            ("Yobe", "Fune", 33, 3), ("Bauchi", "Bauchi", 33, 4), ("Jigawa", "Sule Tankarkar", 25, 0), ("Katsina", "Katsina", 25, 1),
            ("Gombe", "Ringim", 23, 0), ("Bauchi", "Gamawa", 20, 0), ("Jigawa", "Jahun", 19, 0), ("Gombe", "Kaltungo", 19, 1),
            ("Borno", "Askira/Uba", 16, 6), ("Katsina", "Mai'adua", 14, 6), ("Adamawa", "Yola South", 14, 0), ("Jigawa", "Birnin Kudu", 13, 2),
            ("Gombe", "Nafada", 13, 5), ("Yobe", "Fika", 12, 1), ("Jigawa", "Gwiwa", 11, 2), ("Katsina", "Baure", 11, 3),
            ("Bauchi", "Zaki", 11, 0), ("Adamawa", "Yola North", 11, 1)]
by_state = []
for st, s, d, c in csm:
    n = norm(st)
    lg = []
    for lst, l, _, _ in csm_lgas:
        if lst == n and l not in lg:
            lg.append(l)
    by_state.append(row(st, s, c, d, None, lg))
diseases.append({
    "id": "csm", "name": "Cerebrospinal Meningitis (CSM)",
    "source": {"title": "Cerebrospinal Meningitis Situation Report, Report 8, Epi Week 14 2025", "url": SR + "762f7a36bf4a3344ad6f7bf990b3b71b.pdf",
               "epi_week": "14 (cumulative season: week 40 of 2024 - week 14 of 2025)", "period": "31 March - 6 April 2025 (data as at midnight 6 April 2025)", "publisher": "NCDC"},
    "national": {"suspected": 2911, "confirmed": 192, "deaths": 225, "cfr_pct": 7.7, "states_affected": 24, "lgas_affected": 173,
                 "current_week": {"suspected": 296, "confirmed": 25, "deaths": 10, "cfr_pct": 3.4, "states_affected": 6, "lgas_affected": 18},
                 "comparison_last_year": "Weeks 40-14: 2023/2024 season = 3,644 suspected, 306 deaths, CFR 8.4%; 2024/2025 = 2,911 suspected, 255 deaths (as printed in Table 3), CFR 7.7%; suspected -20.12%, deaths -16.67%.",
                 "deaths_basis": "Deaths and CFR are among suspected cases"},
    "by_state": by_state,
    "top_lgas": [{"lga": l, "state": s, "suspected": n, "deaths": d} for s, l, n, d in csm_lgas],
    "demographics": {"age": "Age group 5-14 years remains most affected", "sex": "60% of suspected cases are male", "health_workers": None,
                     "serotypes": "Of 192 confirmed: NmC 61%, NmW 33%, Spn 4%, NmX 2%, Hib 0.5%"},
    "about": {"transmission": "Bacteria (meningococcus, pneumococcus, Haemophilus influenzae) spread person to person through respiratory droplets and throat secretions; outbreaks peak in the dry, dusty harmattan season across the African meningitis belt (northern Nigeria).",
              "symptoms": "Sudden fever, neck stiffness, headache, confusion/altered consciousness, sensitivity to light, vomiting; in infants a bulging fontanelle; meningococcal sepsis can cause a non-blanching rash.",
              "prevention": "Vaccination (meningococcal conjugate vaccines including multivalent MenACWYX/Men5CV, pneumococcal and Hib vaccines), reactive vaccination campaigns, antibiotics for close contacts, avoiding overcrowding and improving ventilation.",
              "risk_groups": "Children and young people (5-14 years most affected in Nigeria), people in crowded settings, people with weakened immunity or HIV.",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/meningitis"},
    "notes": [
        "Latest CSM situation report on the NCDC sitreps page is Epi Week 14, 2025 (2024/2025 season). See latest_national_update for 2026 year-to-date totals.",
        "Hotspots: 97% of suspected cases from 10 states - Kebbi (1,423), Sokoto (450), Katsina (302), Yobe (165), Jigawa (160), Borno (84), Bauchi (81), Gombe (77), Adamawa (38), Kano (38).",
        "Week 14: LGAs Gwandu, Aliero, Jega (Kebbi) and Tambuwal (Sokoto) crossed the epidemic threshold.",
        "406 samples collected this season, 192 confirmed (47% positivity).",
        "Response: national multi-sectoral CSM EOC at NCDC with FMOH, NPHCDA, NIMET; NRRT deployed to Katsina, Kebbi and Sokoto; reactive vaccination planned via ICG in Jigawa, Kebbi and Sokoto; state EOCs activated in Jigawa, Yobe, Gombe, Katsina, Kebbi and Sokoto.",
        "By-state figures are from Table 6 (all 24 states). Table 4 gives Kebbi deaths as 81 vs 82 in Table 6. State suspected values in Table 6 sum to 2,912 vs the printed total 2,911. Table 3 prints 255 deaths for 2024/2025 vs 225 elsewhere in the report. Values recorded exactly as printed.",
        "LGA table (Table 5) covers week 40 2024 - week 13 2025 and is reproduced as printed: it lists 'Katsina, Katsina' twice (69 and 25 cases), 'Jiga' (likely Jega) and pairs 'Ringim' with Gombe (Ringim is a Jigawa LGA)."
    ],
    "latest_national_update": wer([1634, 0, 104, 6.4], [4570, 82, 316, 6.9],
                                  {"suspected": 0, "confirmed": 0, "deaths": 0, "states_affected": 0, "lgas_affected": 0,
                                   "note": "No CSM case reported in week 34 2026. WER CFR for CSM is for total (suspected+confirmed) cases. No state breakdown given."})
})

# ---------------- DIPHTHERIA ----------------
dp = [("Kano", 31171, 24687, 79, 1246, 5), ("Yobe", 6682, 3159, 47, 129, 4), ("Katsina", 5714, 2589, 45, 184, 7),
      ("Borno", 7274, 5077, 70, 233, 5), ("Bauchi", 5406, 4139, 77, 213, 5), ("Kaduna", 1876, 156, 8, 21, 14),
      ("Jigawa", 539, 86, 16, 18, 21), ("Sokoto", 481, 146, 30, 27, 19), ("Gombe", 369, 22, 6, 1, 5), ("Lagos", 306, 27, 9, 11, 41),
      ("Zamfara", 288, 21, 7, 0, 0), ("Imo", 200, 71, 36, 3, 4), ("Plateau", 215, 137, 64, 28, 21), ("FCT", 202, 31, 15, 7, 23),
      ("Oyo", 217, 4, 2, 2, 50), ("Adamawa", 118, 33, 28, 11, 33), ("Nasarawa", 114, 6, 5, 2, 33), ("Taraba", 90, 2, 2, 0, 0),
      ("Kebbi", 97, 5, 5, 0, 0), ("Kogi", 76, 0, 0, 0, 0), ("Ekiti", 36, 1, 3, 1, 100), ("Edo", 70, 15, 21, 4, 27),
      ("Niger", 137, 3, 2, 1, 33), ("Abia", 29, 3, 10, 1, 33), ("Anambra", 32, 14, 44, 0, 0), ("Osun", 16, 3, 19, 1, 33),
      ("Bayelsa", 15, 0, 0, 0, 0), ("Ogun", 65, 8, 12, 2, 25), ("Rivers", 14, 3, 21, 2, 67), ("Enugu", 12, 1, 8, 0, 0),
      ("Akwa Ibom", 10, 4, 40, 0, 0), ("Delta", 49, 6, 12, 3, 50), ("Ondo", 2, 0, 0, 0, 0), ("Benue", 1, 0, 0, 0, 0),
      ("Cross river", 1, 1, 100, 0, 0), ("Ebonyi", 1, 0, 0, 0, 0), ("Kwara", 5, 0, 0, 0, 0)]
by_state = [row(st, s, c, d, None, pct_confirmed=pc, cfr_pct=cfr) for st, s, c, pc, d, cfr in dp]
diseases.append({
    "id": "diphtheria", "name": "Diphtheria",
    "source": {"title": "Diphtheria Situation Report, Epi Week 3 2026", "url": SR + "9ccc2c1b2bd1a865959365aab4ce892b.pdf",
               "epi_week": "3 (cumulative weeks 1-3, 2026)", "period": "12-18 January 2026", "publisher": "NCDC"},
    "national": {"suspected": 360, "confirmed": 318, "deaths": 8, "cfr_pct": 2.5, "states_affected": 3, "lgas_affected": 13,
                 "current_week": {"suspected": 36, "confirmed": 34, "deaths": 0, "cfr_pct": 0, "states_affected": 1, "lgas_affected": 3},
                 "comparison_last_year": "Weeks 1-3: 2025 = 728 suspected, 482 confirmed, 28 deaths, CFR 5.8%, 10 states, 58 LGAs; 2024 = 1,712 suspected, 853 confirmed, 20 deaths, CFR 1.7%, 6 states, 55 LGAs.",
                 "cumulative_since_2022": {"period": "Epi week 19 2022 - Epi week 3 2026", "suspected": 61930, "confirmed": 40460, "deaths": 2151, "cfr_pct": 5.3,
                                           "states_with_suspected": 37, "lgas_with_suspected": 450, "states_with_confirmed": 31, "lgas_with_confirmed": 300,
                                           "confirmed_breakdown": "612 lab confirmed, 987 epid-linked, 38,861 clinically compatible; 17,020 discarded; 4,450 pending"}},
    "by_state_period": "Cumulative Epi week 19 2022 - Epi week 3 2026 (Table 2: 'Distribution of diphtheria cases and deaths in Nigeria, 2022-2026'); the report gives no 2026-only state table",
    "by_state": by_state,
    "top_lgas": [],
    "demographics": {"age": "Since 2022, 26,226 (64.8%) of confirmed cases were children aged 1-14 years; 2026 age-sex pyramid shows most confirmed cases aged 1-14 (largest group 5-9 years)",
                     "sex": "2026 confirmed cases: female 56.6%, male 43.4%",
                     "health_workers": None,
                     "vaccination": "2026 confirmed cases: 99.1% unvaccinated, 0.9% unknown. Since 2022 only 5,974 (14.3%) of 40,460 confirmed cases were fully vaccinated with a diphtheria toxoid-containing vaccine."},
    "about": {"transmission": "Spread person to person through respiratory droplets from coughs and sneezes, and contact with infected skin lesions; asymptomatic carriers can transmit.",
              "symptoms": "Incubation about 2-5 days; sore throat, fever, swollen neck glands ('bull neck'), weakness and a grey adherent membrane on the tonsils/throat/nose that can block breathing; toxin can damage the heart and nerves.",
              "prevention": "Routine childhood vaccination with diphtheria toxoid-containing vaccines (pentavalent) plus boosters; reactive vaccination; early isolation and treatment with diphtheria antitoxin (DAT) and antibiotics (e.g. erythromycin); prophylaxis for contacts.",
              "risk_groups": "Unvaccinated or under-vaccinated people, especially children; children under 5 have the highest risk of death.",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/diphtheria"},
    "notes": [
        "Latest diphtheria situation report on the NCDC sitreps page is Epi Week 3, 2026. See latest_national_update for 2026 totals to week 34.",
        "Hotspots (cumulative since 2022): Kano (31,171 suspected), Borno (7,274), Yobe (6,682), Katsina (5,714), Bauchi (5,406), Kaduna (1,876), Sokoto (481) account for 94.6% of suspected cases; Kano, Yobe, Bauchi, Katsina, Borno, Plateau, Sokoto and Kaduna account for 99.1% of confirmed cases.",
        "Week 3 2026: 36 suspected from 1 state/3 LGAs; 34 confirmed (all clinically compatible), 2 pending, 0 deaths.",
        "Response: weekly national Diphtheria EOC, reactive vaccination in affected states, routine immunization intensification, distribution of DAT and erythromycin, lab network expansion.",
        "Challenges: delayed reporting from states, shortage of IV erythromycin and case managers, limited lab reagents.",
        "by_state uses the report's 2022-2026 cumulative table; 'pct_confirmed' = % of suspected cases confirmed; 'cfr_pct' = CFR among confirmed, as printed. State names 'FCT' and 'Cross river' normalised.",
        "CFR is for confirmed cases only."
    ],
    "latest_national_update": wer([18334, 14282, 731, 4.0], [15836, 10829, 1197, 7.6],
                                  {"suspected": 639, "confirmed": 415, "deaths": 58, "states_affected": 12, "lgas_affected": 80,
                                   "note": "Week 34: 11 states + FCT, 80 LGAs. Diphtheria was an ongoing incident (national EOC activated). WER CFR for diphtheria is for total cases. No state breakdown given."})
})

# ---------------- MPOX ----------------
diseases.append({
    "id": "mpox", "name": "Mpox",
    "source": {"title": "Serial Update on Mpox in Nigeria, Number 20, Epi Week 44 2024", "url": SR + "7363fe551ef3d26d7bf30d10c1994611.pdf",
               "epi_week": "44 (cumulative weeks 1-44, 2024)", "period": "28 October - 3 November 2024 (dated 3 November 2024)", "publisher": "NCDC"},
    "national": {"suspected": 1484, "confirmed": 124, "deaths": 0, "cfr_pct": 0, "states_affected": 29, "lgas_affected": 72,
                 "states_affected_note": "Confirmed cases in 28 states + FCT; suspected cases in all 36 states + FCT",
                 "current_week": {"suspected": 42, "confirmed": 6, "deaths": 0, "negative": 38, "states_with_suspected": "18 states + FCT", "states_with_confirmed": 4},
                 "co_infection_mpox_vzv": 42,
                 "comparison_last_year": "2023: 1,182 suspected, 98 confirmed, 2 deaths, CFR 2%, 25 states + FCT, 65 LGAs. Earlier years: 2022 = 2,123 suspected, 762 confirmed, 7 deaths, CFR 0.9%, 34 states + FCT, 238 LGAs; 2021 = 98 suspected, 34 confirmed, 0 deaths, 8 states + FCT, 25 LGAs."},
    "by_state_period": "Week 44 2024 only (the report gives no cumulative state breakdown)",
    "by_state": [row("Lagos", None, 3, None), row("Ogun", None, 1, None), row("Delta", None, 1, None), row("Rivers", None, 1, None)],
    "top_lgas": [],
    "demographics": {"age": None, "sex": "Confirmed cases weeks 1-44 2024: male 78, female 46 (63% male, 37% female)", "health_workers": None},
    "about": {"transmission": "Close physical contact with an infected person (skin-to-skin, including sexual contact, face-to-face respiratory contact), contaminated objects, or infected animals (rodents, primates).",
              "symptoms": "Fever, headache, back pain, muscle aches, swollen lymph nodes, followed by a rash/skin lesions (often starting on the face, spreading to palms and soles), usually lasting 2-4 weeks.",
              "prevention": "Avoid close contact with people who have rashes/lesions, hand hygiene, protective gear when caring for patients, avoid contact with wild animals and cook meat thoroughly, vaccination for at-risk groups, isolation of cases.",
              "risk_groups": "Household and close contacts, health workers, people with multiple sexual partners and sex workers, children, pregnant people and immunocompromised people (including people with advanced HIV).",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/mpox (prevention points also from the NCDC report)"},
    "notes": [
        "Latest mpox report on the NCDC sitreps page is Serial Update No. 20, Epi Week 44 2024. See latest_national_update for 2026 totals to week 34 (no state breakdown).",
        "Week 44 2024 confirmed cases: Lagos 3, Ogun 1, Delta 1, Rivers 1.",
        "Response: weekly Mpox EOC meetings; lab optimisation; continental mpox vaccine deployment planning and training of state personnel; mpox/HIV enhanced surveillance.",
        "CFR is for confirmed cases only."
    ],
    "latest_national_update": wer([526, 42, 0, 0], [1091, 281, 3, 0.3],
                                  {"suspected": 11, "confirmed": 0, "deaths": 0, "states_affected": 4, "lgas_affected": 8,
                                   "note": "Mpox was an ongoing incident in week 34 2026 (national EOC activated). No state breakdown given."})
})

# ---------------- MEASLES ----------------
ms = [("ADAMAWA", 202, 168, 83.2, 17, 16), ("BAUCHI", 536, 426, 79.5, 19, 18), ("BENUE", 31, 4, 12.9, 12, 4),
      ("BORNO", 2686, 2672, 99.5, 26, 26), ("FCT, ABUJA", 26, 21, 80.8, 3, 3), ("GOMBE", 63, 38, 60.3, 8, 8),
      ("JIGAWA", 376, 291, 77.4, 25, 25), ("KADUNA", 105, 54, 51.4, 17, 13), ("KANO", 263, 250, 95.1, 30, 29),
      ("KATSINA", 455, 401, 88.1, 34, 33), ("KEBBI", 465, 309, 66.5, 20, 20), ("KOGI", 105, 46, 43.8, 19, 15),
      ("KWARA", 121, 52, 43.0, 16, 14), ("NASARAWA", 26, 21, 80.8, 5, 3), ("NIGER", 179, 131, 73.2, 15, 13),
      ("PLATEAU", 70, 40, 57.1, 9, 8), ("SOKOTO", 342, 322, 94.2, 15, 15), ("TARABA", 43, 40, 93.0, 11, 11),
      ("YOBE", 789, 763, 96.7, 16, 16), ("ZAMFARA", 1200, 1182, 98.5, 15, 15),
      ("ABIA", 129, 11, 8.5, 16, 7), ("AKWA IBOM", 188, 47, 25.0, 30, 19), ("ANAMBRA", 106, 11, 10.4, 19, 6),
      ("BAYELSA", 32, 9, 28.1, 6, 4), ("CROSS RIVER", 68, 33, 48.5, 12, 9), ("DELTA", 106, 13, 12.3, 25, 10),
      ("EBONYI", 30, 15, 50.0, 6, 5), ("EDO", 98, 18, 18.4, 18, 9), ("EKITI", 329, 49, 14.9, 16, 15),
      ("ENUGU", 75, 10, 13.3, 8, 5), ("IMO", 252, 42, 16.7, 27, 20), ("LAGOS", 214, 32, 15.0, 19, 12),
      ("OGUN", 300, 34, 11.3, 21, 16), ("ONDO", 309, 36, 11.7, 21, 13), ("OSUN", 177, 27, 15.3, 30, 13),
      ("OYO", 313, 49, 15.7, 32, 20), ("RIVERS", 85, 14, 16.5, 18, 5)]
outbreak_lgas = {"Cross River": ["Biase"], "Kebbi": ["Ngaski", "Shanga", "Arewa Dandi", "Jega", "Kalgo"], "Sokoto": ["Yabo", "Tureta"],
                 "Yobe": ["Machina"], "Kaduna": ["Kauru"], "Taraba": ["Fika"]}
sept_susp = {"Ekiti": 45, "Kebbi": 44, "Ondo": 32, "Akwa Ibom": 32, "Borno": 26, "Oyo": 25, "Kano": 24}
by_state = []
for st, s, c, pc, ls, lc in ms:
    n = norm(st)
    by_state.append(row(st, s, c, None, None, outbreak_lgas.get(n, []), pct_confirmed=pc,
                        lgas_with_suspected=ls, lgas_with_confirmed=lc, september_suspected=sept_susp.get(n),
                        zone="North" if ms.index((st, s, c, pc, ls, lc)) < 20 else "South"))
diseases.append({
    "id": "measles", "name": "Measles",
    "source": {"title": "Measles Situation Report, September 2026", "url": SR + "95831863530c84c93d8b291198722371.pdf",
               "epi_week": "Monthly report, September 2026 (listed on NCDC sitreps page as 'Week 40')", "period": "January - September 2026 (cumulative); current month September 2026", "publisher": "NCDC"},
    "national": {"suspected": 10894, "confirmed": 7681, "deaths": 119, "cfr_pct": 1.55, "states_affected": 37, "lgas_affected": 646,
                 "current_month": {"suspected": 373, "confirmed": 214, "deaths": 1, "cfr_pct": 0.47, "states_affected": 26, "lgas_affected": 97},
                 "confirmed_breakdown": "913 lab-confirmed, 2,845 epid-linked, 3,923 clinically compatible; 3,109 discarded; 104 pending",
                 "comparison_last_year": "Jan-Sep 2025: 26,438 suspected, 19,193 confirmed, 76 deaths, CFR 0.40%, 36 states + FCT, 545 LGAs."},
    "by_state": by_state,
    "top_lgas": [{"lga": l, "state": s, "status": "new outbreak (September 2026)"} for s, l in
                 [("Cross River", "Biase"), ("Kebbi", "Ngaski"), ("Kebbi", "Shanga"), ("Sokoto", "Yabo"), ("Yobe", "Machina")]] +
                [{"lga": l, "state": s, "status": "ongoing outbreak (as of September 2026)"} for s, l in
                 [("Kaduna", "Kauru"), ("Kebbi", "Arewa Dandi"), ("Kebbi", "Jega"), ("Kebbi", "Kalgo"), ("Sokoto", "Tureta"), ("Taraba", "Fika")]],
    "demographics": {"age": "Age group 9-59 months accounted for over 61.20% of confirmed cases in 2026 (48.96% in 2025)", "sex": None, "health_workers": None},
    "about": {"transmission": "Highly contagious virus spread through respiratory droplets and airborne particles from coughing/sneezing; can stay infectious in the air or on surfaces for up to 2 hours.",
              "symptoms": "High fever, cough, runny nose, red watery eyes, then a body-wide rash; complications include pneumonia, diarrhoea, blindness and encephalitis.",
              "prevention": "Two doses of measles-containing vaccine (routine immunization plus supplementary campaigns); vitamin A for cases.",
              "risk_groups": "Unvaccinated young children (especially malnourished or immunocompromised) and pregnant people.",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/measles"},
    "notes": [
        "Hotspots Jan-Sep 2026: Borno (2,686 suspected), Zamfara (1,200), Yobe (789), Bauchi (536), Katsina (455), Jigawa (376), Sokoto (342), Ekiti (329), Oyo (313) = 68.76% of suspected cases.",
        "September 2026: Ekiti (45), Kebbi (44), Ondo (32), Akwa Ibom (32), Borno (26), Oyo (25), Kano (24) = 61.13% of 373 suspected cases; 144 LGAs in 28 states reported at least one suspected case.",
        "Outbreaks: 81 LGAs across 27 states recorded a measles outbreak in 2026 as of end of September; 70 LGAs in 25 states have ended their outbreak.",
        "North: 8,083 suspected / 7,231 confirmed (89.5%); South: 2,811 suspected / 450 confirmed (16.0%).",
        "Response: biweekly measles TWG, outbreak response capacity building (Kwara, Benue, Niger), national measles-rubella SIA planning, testing in eight reference laboratories.",
        "State deaths not reported (null). by_state 'pct_confirmed' is % of the state's suspected cases that were confirmed, not share of national total. 'lgas' lists only LGAs named as new or ongoing outbreaks.",
        "LGA counts differ within the report: Table 1 gives 646 LGAs (confirmed cases); Table 2 gives 656 LGAs with suspected and 493 with confirmed cases.",
        "The NCDC WER week 34 2026 lists measles 2026 year-to-date as 7,906 suspected and 0 confirmed, which is inconsistent with this sitrep (7,681 confirmed Jan-Sep); the WER confirmed figure likely reflects pending harmonisation."
    ],
    "latest_national_update": wer([7906, 0, 0, 0], [25283, 18680, 152, 0.6],
                                  {"suspected": 52, "confirmed": 0, "deaths": 0, "states_affected": 13, "lgas_affected": 26,
                                   "note": "Older than the September 2026 sitrep; included for completeness only."})
})

# ---------------- YELLOW FEVER ----------------
yf = [("Abia", 24, 11, 1), ("Adamawa", 24, 12, 0), ("Akwa Ibom", 25, 17, 0), ("Anambra", 51, 19, 1), ("Bauchi", 44, 15, 0),
      ("Bayelsa", 11, 5, 0), ("Benue", 36, 12, 0), ("Borno", 42, 18, 0), ("Cross River", 15, 9, 0), ("Delta", 8, 8, 0),
      ("Ebonyi", 5, 5, 0), ("Edo", 30, 14, 1), ("Ekiti", 28, 13, 0), ("Enugu", 32, 14, 0), ("FCT Abuja", 6, 3, 0),
      ("Gombe", 13, 7, 0), ("Imo", 20, 14, 0), ("Jigawa", 134, 24, 0), ("Kaduna", 8, 6, 0), ("Kano", 12, 7, 0),
      ("Katsina", 107, 29, 0), ("Kebbi", 22, 11, 0), ("Kogi", 27, 12, 0), ("Kwara", 33, 13, 0), ("Lagos", 5, 5, 0),
      ("Nasarawa", 16, 8, 0), ("Niger", 26, 9, 0), ("Ogun", 21, 11, 0), ("Ondo", 58, 12, 0), ("Osun", 11, 9, 0),
      ("Oyo", 24, 15, 0), ("Plateau", 36, 11, 0), ("Rivers", 19, 10, 0), ("Sokoto", 9, 3, 0), ("Taraba", 22, 11, 0),
      ("Yobe", 6, 4, 0), ("Zamfara", 12, 6, 0)]
yf_lga = {"Abia": ["Isiala-Ngwa South"], "Anambra": ["Aguata"], "Edo": ["Oredo"]}
yf_presumptive = {"Bauchi": 1, "Jigawa": 1, "Oyo": 1, "Rivers": 2}
yf_may = {"Abia": 5, "Adamawa": 2, "Akwa Ibom": 3, "Anambra": 14, "Bauchi": 2, "Bayelsa": 2, "Benue": 4, "Borno": 4, "Delta": 1,
          "Ebonyi": 1, "Edo": 11, "Ekiti": 7, "Enugu": 4, "Imo": 2, "Jigawa": 12, "Kaduna": 1, "Kano": 1, "Katsina": 6, "Kogi": 1,
          "Kwara": 8, "Ogun": 2, "Ondo": 9, "Osun": 1, "Oyo": 4, "Plateau": 6, "Rivers": 3, "Sokoto": 2, "Taraba": 2, "Yobe": 2}
by_state = []
for st, s, ls, c in yf:
    n = norm(st)
    by_state.append(row(st, s, c, 0, None, yf_lga.get(n, []), lgas_with_suspected=ls,
                        igm_positive_or_inconclusive=yf_presumptive.get(n, 0), may_2025_suspected=yf_may.get(n, 0)))
diseases.append({
    "id": "yellow_fever", "name": "Yellow fever",
    "source": {"title": "Yellow Fever Situation Report, Serial Number 005, May 2025 Monthly Sitrep", "url": SR + "a562e2afabc625712c8202f5c215feeb.pdf",
               "epi_week": "20-24 (cumulative 1 January - 31 May 2025)", "period": "1-31 May 2025 (as at 31 May 2025)", "publisher": "NCDC"},
    "national": {"suspected": 1022, "confirmed": 3, "deaths": 0, "cfr_pct": 0, "states_affected": 3, "lgas_affected": 3,
                 "states_with_suspected": 37, "lgas_with_suspected": 412,
                 "current_month": {"suspected": 122, "confirmed": 0, "deaths": 0, "states_with_suspected": 29, "lgas_with_suspected": 94},
                 "comparison_last_year": None},
    "by_state": by_state,
    "top_lgas": [{"lga": "Isiala-Ngwa South", "state": "Abia", "confirmed": 1}, {"lga": "Aguata", "state": "Anambra", "confirmed": 1},
                 {"lga": "Oredo", "state": "Edo", "confirmed": 1}],
    "demographics": {"age": "796 (77.9%) suspected cases aged 30 years and below",
                     "sex": "Male-to-female ratio 1.1:1 for suspected cases (males 544, 53.2%; females 478, 46.7%)",
                     "health_workers": None,
                     "vaccination": "59 (6.6%) of 1,022 suspected cases received at least one dose of yellow fever vaccine"},
    "about": {"transmission": "Viral disease spread by bites of infected Aedes (and Haemagogus) mosquitoes, which bite mainly during the day; not spread person to person.",
              "symptoms": "Incubation 3-6 days; fever, headache, muscle pain, nausea, vomiting, fatigue; about 15% progress to a toxic phase with jaundice, bleeding and organ failure.",
              "prevention": "A single dose of yellow fever vaccine gives lifelong protection (routine immunization and preventive mass campaigns); mosquito control - remove standing water, larvicides, protective clothing and repellents.",
              "risk_groups": "Unvaccinated people living in or travelling to endemic areas (Nigeria is high-risk), including rural farming communities and outdoor workers.",
              "about_source": "https://www.who.int/news-room/fact-sheets/detail/yellow-fever"},
    "notes": [
        "Latest yellow fever situation report on the NCDC sitreps page is the May 2025 monthly sitrep (Serial 005). See latest_national_update for 2026 totals to week 34.",
        "3 confirmed cases (IP Dakar), 1 each in Abia (Isiala-Ngwa South), Anambra (Aguata) and Edo (Oredo); no deaths (CFR 0%).",
        "Lab network results: 5 IgM-positive or inconclusive samples as printed in Table 1 (Bauchi 1, Jigawa 1, Oyo 1, Rivers 2); highlights text mentions 3 presumptive positives (UBTH Benin 2, GSSH Gombe 1) and 1 inconclusive (YDMH Kaduna, case from Jigawa), shipped to IP Dakar.",
        "Highest suspected burden: Jigawa (134), Katsina (107), Ondo (58), Anambra (51), Bauchi (44), Borno (42).",
        "Report inconsistencies recorded as printed: highlights say no confirmed case in May but also that 3 confirmed cases were recorded 'within the reporting month'; text says 413 LGAs, Table 1 says 412; text says '36 states including the FCT' though 37 jurisdictions (36 states + FCT) are listed.",
        "Response: multi-agency Yellow Fever TWG coordination; off-site support to Abia and Edo; sample transport to regional reference labs; SORMAS updates.",
        "states_affected/lgas_affected refer to confirmed cases; deaths per state recorded as 0 ('-' in the table, national deaths 0)."
    ],
    "latest_national_update": wer([1270, 8, 0, 0], [1591, 5, 6, 0.4],
                                  {"suspected": 21, "confirmed": 0, "deaths": 0, "states_affected": 8, "lgas_affected": 11,
                                   "note": "WER CFR for yellow fever is for total cases. No state breakdown given."})
})

data = {"generated": "2026-11-27",
        "notes": [
            "All figures transcribed from NCDC (Nigeria Centre for Disease Control and Prevention) PDFs listed at https://ncdc.gov.ng/diseases/sitreps and https://ncdc.gov.ng/reports/weekly. No WHO/ReliefWeb fallback was needed for figures.",
            "'about' sections are brief summaries of WHO fact sheets (URL in about_source).",
            "Each disease uses the most recent disease-specific NCDC situation report available (needed for state breakdowns). Where that report is older, 'latest_national_update' adds national year-to-date totals from the NCDC Weekly Epidemiological Report, Week 34 2026 (no state breakdown).",
            "null = not reported in the source. Extra keys beyond the base schema (current_week, probable, pct_confirmed, top_lgas, latest_national_update, etc.) are additive."
        ],
        "diseases": diseases}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)

for d in diseases:
    bs = d["by_state"]
    sc = sum(x["confirmed"] or 0 for x in bs); ss = sum(x["suspected"] or 0 for x in bs); sd = sum(x["deaths"] or 0 for x in bs)
    print(d["id"], len(bs), "states | sum susp", ss, "conf", sc, "deaths", sd, "| national", d["national"]["suspected"], d["national"]["confirmed"], d["national"]["deaths"])
