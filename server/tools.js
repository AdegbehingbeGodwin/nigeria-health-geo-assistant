// Step 2: the TOOLS.
// Rules these tools follow:
//  - the AI never computes numbers itself; it calls these functions
//  - tools return small summaries with their source, never whole tables
//  - warnings (coverage gaps, missing values, mismatched names) are returned as data
//  - comparisons use RATES per 100,000 people (WorldPop 2026 denominator), not raw counts

import fs from "node:fs";

const read = (file) => {
  const url = new URL(`./data/${file}`, import.meta.url);
  if (!fs.existsSync(url)) {
    console.error(`Missing server/data/${file}. The data is not in git; build it first (see README, "Run it"):\n` +
      "  python scripts/download_data.py\n  python scripts/build_surveillance.py\n  python scripts/prepare_data.py");
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(url, "utf-8"));
};
const places = read("places.json");
const catalog = read("catalog.json");
const surveillance = read("surveillance.json");

const key = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
const isFct = (k) => ["fct", "abuja", "fctabuja", "federalcapitalterritory"].includes(k);
const sameState = (a, b) => key(a) === key(b) || (isFct(key(a)) && isFct(key(b)));
const round = (n, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

// ---------- lookups ----------
const findState = (name) => places.find((p) => p.type === "state" && sameState(p.state, name));
const findLga = (lga, state) =>
  places.find((p) => p.type === "lga" && key(p.lga) === key(lga) && (!state || sameState(p.state, state)));
const findDisease = (name) => {
  const k = key(name);
  return surveillance.diseases.find(
    (d) => key(d.id) === k || key(d.name).includes(k) || (k.length > 2 && k.includes(key(d.id))) ||
      (k.includes("mening") && d.id === "csm"),
  );
};
const wpPop = (p) => p.population.worldpop_2026.total;

// disease figures for one state, with a rate per 100,000 people
// Spearman rank correlation (ties get their average rank). Needs 5+ places.
function spearman(xs, ys) {
  if (xs.length < 5) return null;
  const ranks = (v) => {
    const order = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(v.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const rx = ranks(xs), ry = ranks(ys), n = xs.length;
  const mean = (n + 1) / 2;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i] - mean) * (ry[i] - mean);
    dx += (rx[i] - mean) ** 2;
    dy += (ry[i] - mean) ** 2;
  }
  return dx && dy ? Math.round((num / Math.sqrt(dx * dy)) * 100) / 100 : null;
}

// "attack_rate:Lassa fever" -> "attack_rate:lassa", the name the map's layer picker uses
function canonicalMetric(metric) {
  const [kind, arg] = metric.includes(":") ? metric.split(/:(.*)/) : [null, null];
  if (!kind || kind === "dhs") return metric;
  return `${kind}:${findDisease(arg)?.id ?? arg}`;
}

function diseaseInState(d, stateRec) {
  const row = d.by_state.find((r) => sameState(r.state, stateRec.state));
  if (!row) return null;
  const n = row.confirmed ?? row.suspected;
  return {
    ...row,
    attack_rate_per_100k: n == null ? null : round((n / wpPop(stateRec)) * 100_000, 2),
    attack_rate_based_on: row.confirmed != null ? "confirmed cases" : "suspected cases",
  };
}

// ---------- metrics the user and the model can ask for ----------
const ALIASES = {
  population: "population.worldpop_2026.total",
  population_geopode: "population.geopode.total",
  under5: "population.worldpop_2026.under5",
  age5_14: "population.worldpop_2026.age5_14",
  women15_49: "population.worldpop_2026.women15_49",
  age65plus: "population.worldpop_2026.age65plus",
  facilities: "facilities.total",
  functional_facilities: "facilities.functional",
  facilities_per_100k: "rates.facilities_per_100k",
  functional_facilities_per_100k: "rates.functional_facilities_per_100k",
  people_per_facility: "rates.people_per_facility",
  status_not_recorded_pct: "data_quality.functional_status_not_recorded_pct",
  population_sources_differ_pct: "data_quality.population_sources_differ_pct",
};
for (const km of [2, 5, 10]) for (const k of ["any", "functional"]) {
  ALIASES[`pct_beyond_${km}km_${k}`] = `access.pct_beyond_${km}km_${k}`;
  ALIASES[`people_beyond_${km}km_${k}`] = `access.people_beyond_${km}km_${k}`;
}
const METRIC_HELP =
  `${Object.keys(ALIASES).join(", ")}; disease metrics (states only): cases:<disease>, attack_rate:<disease>, deaths:<disease>; ` +
  `DHS (states only): dhs:dpt3, dhs:measles, dhs:zero-dose, dhs:stunted, dhs:under-five mortality, dhs:net, dhs:water, dhs:sanitation, dhs:facility delivery`;

function metricValue(p, metric) {
  const [kind, arg] = metric.includes(":") ? metric.split(/:(.*)/) : [null, null];
  if (kind === "dhs") {
    if (p.type !== "state") return { value: null };
    const words = arg.toLowerCase().replace("zero-dose", "no vaccinations").replace("net", "insecticide").split(/\s+/);
    const label = Object.keys(p.dhs).find((l) => words.every((w) => l.toLowerCase().includes(w)));
    return label ? { value: p.dhs[label].value, label, note: p.dhs[label].survey } : { value: null };
  }
  if (kind) {
    const d = findDisease(arg);
    if (!d || p.type !== "state") return { value: null };
    const row = diseaseInState(d, p);
    const field = { cases: row?.confirmed ?? row?.suspected, attack_rate: row?.attack_rate_per_100k, deaths: row?.deaths }[kind];
    return { value: field ?? (row ? null : 0), label: `${kind.replace("_", " ")}: ${d.name}`, note: d.source.epi_week };
  }
  const path = ALIASES[metric] ?? metric;
  const value = path.split(".").reduce((o, k) => o?.[k], p);
  return { value: typeof value === "number" ? value : null, label: metric };
}

// ---------- the tools ----------
export const tools = {
  list_datasets() {
    return {
      datasets: catalog.datasets.map(({ name, title, source, coverage, caveats }) => ({ name, title, source, coverage, caveats })),
      unmatched_names: catalog.unmatched_names,
    };
  },

  describe_dataset({ name }) {
    return catalog.datasets.find((d) => key(d.name) === key(name)) ??
      { error: `Unknown dataset "${name}". Call list_datasets.` };
  },

  find_place({ name }) {
    const k = key(name);
    const matches = places.filter((p) => key(p.lga ?? p.state).includes(k)).slice(0, 10)
      .map((p) => ({ type: p.type, state: p.state, lga: p.lga }));
    return matches.length ? { matches } : { error: `No state or LGA called "${name}". Check the spelling.` };
  },

  get_place_profile({ state, lga }) {
    const p = lga ? findLga(lga, state) : findState(state);
    if (!p) return { error: `Could not find ${lga ? lga + ", " : ""}${state}. Use find_place.` };
    const st = findState(p.state);
    // diseases reported in this state (state level) or naming this LGA
    const disease_burden = surveillance.diseases.map((d) => {
      const row = diseaseInState(d, st);
      const lgaNamed = p.lga && [...(row?.lgas ?? []), ...(d.top_lgas ?? []).filter((l) => sameState(l.state, p.state)).map((l) => l.lga)]
        .some((n) => key(n) === key(p.lga));
      return row && {
        disease: d.name, period: d.source.epi_week,
        state_confirmed: row.confirmed, state_suspected: row.suspected, state_deaths: row.deaths,
        state_attack_rate_per_100k: row.attack_rate_per_100k,
        ...(p.lga ? { this_lga_named_in_report: !!lgaNamed } : {}),
      };
    }).filter(Boolean);
    const { centre, ...rest } = p;
    return {
      ...rest,
      dhs: p.type === "state" ? p.dhs : { note: "DHS is state level only; see the state's profile.", state_values: st.dhs },
      disease_burden,
      sources: ["population_worldpop_2026", "population_geopode", "health_facilities_grid3", "access_distance",
        "dhs_indicators", "surveillance_ncdc"],
    };
  },

  get_disease_situation({ disease, state }) {
    if (!disease) return { available: surveillance.diseases.map((d) => d.name) };
    const d = findDisease(disease);
    if (!d) return { error: `No surveillance data for "${disease}".`, available: surveillance.diseases.map((x) => x.name) };
    const { by_state, top_lgas = [], ...rest } = d;
    const nationalPop = places.filter((p) => p.type === "state").reduce((s, p) => s + wpPop(p), 0);
    const natN = d.national.confirmed ?? d.national.suspected;
    const national_attack_rate_per_100k = natN == null ? null : round((natN / nationalPop) * 100_000, 2);
    const rows = by_state.map((r) => ({ ...r, ...diseaseInState(d, findState(r.state) ?? { state: r.state, population: { worldpop_2026: { total: NaN } } }) }));

    if (!state) return { ...rest, national_attack_rate_per_100k, by_state: rows, top_lgas };

    const st = findState(state);
    if (!st) return { error: `Unknown state ${state}` };
    const row = rows.find((r) => sameState(r.state, st.state));
    const ranked = [...rows].sort((a, b) => (b.attack_rate_per_100k ?? -1) - (a.attack_rate_per_100k ?? -1));
    // Last mile: LGAs named in the report, joined with their population, access and facilities
    const names = [...(row?.lgas ?? []), ...top_lgas.filter((l) => sameState(l.state, st.state)).map((l) => l.lga)];
    const affected_lgas = [...new Set(names)].map((name) => {
      const p = findLga(name, st.state);
      const reported = top_lgas.find((l) => key(l.lga) === key(name)) ?? {};
      const n = reported.confirmed ?? reported.suspected;
      return {
        lga: name, ...reported,
        // computed here so the model never divides
        attack_rate_per_100k: p && n != null ? round((n / wpPop(p)) * 100_000, 1) : null,
        attack_rate_based_on: n == null ? undefined : `${reported.confirmed != null ? "confirmed" : "suspected"} cases / WorldPop 2026 LGA population`,
        population: p ? wpPop(p) : null,
        under5: p?.population.worldpop_2026.under5 ?? null,
        facilities: p?.facilities.total ?? null,
        functional_facilities: p?.facilities.functional ?? null,
        functional_facilities_per_100k: p?.rates.functional_facilities_per_100k ?? null,
        pct_beyond_5km_functional: p?.access.pct_beyond_5km_functional ?? null,
        warning: p ? undefined : "LGA name in report not found in our boundary list",
      };
    });
    return {
      ...rest,
      national_attack_rate_per_100k,
      state_figures: row ?? `${st.state} has no ${d.name} cases in this report's state table.`,
      state_rank_by_attack_rate: row ? ranked.indexOf(row) + 1 : null,
      states_in_table: rows.length,
      affected_lgas,
      lga_note: affected_lgas.length ? undefined : "This report does not name LGAs for this state. Do not invent LGA figures.",
      state_context: {
        population: wpPop(st), under5: st.population.worldpop_2026.under5,
        functional_facilities_per_100k: st.rates.functional_facilities_per_100k,
        pct_beyond_5km_functional: st.access.pct_beyond_5km_functional,
        dhs: st.dhs,
      },
    };
  },

  rank_places({ metrics, level = "state", state, top = 10, order = "desc" }) {
    if (!metrics?.length) return { error: "Give at least one metric.", metrics_available: METRIC_HELP };
    if (level === "lga" && metrics.some((m) => m.includes(":")))
      return { error: "Disease and DHS metrics exist at state level only. Use level 'state', or rank LGAs by a population/facility/access metric." };
    const scope = places.filter((p) => p.type === level && (!state || sameState(p.state, state)));
    if (!scope.length) return { error: `No ${level}s found${state ? " in " + state : ""}.` };
    const rows = scope.map((p) => {
      const out = { state: p.state, ...(p.lga ? { lga: p.lga } : {}) };
      for (const m of metrics) out[m] = metricValue(p, m).value;
      return out;
    });
    // A misspelt metric should fail loudly, not come back as a column of blanks
    const empty = metrics.filter((m) => rows.every((r) => r[m] == null));
    if (empty.length)
      return { error: `No values for ${empty.join(", ")} at ${level} level. Check the name.`, metrics_available: METRIC_HELP };
    const first = metrics[0];
    const missing = rows.filter((r) => r[first] == null).map((r) => r.lga ?? r.state);
    const sorted = rows.filter((r) => r[first] != null).sort((a, b) => (order === "asc" ? a[first] - b[first] : b[first] - a[first]));
    const sample = scope[0];
    // Does each other metric move with the first one, across ALL places (not just the top N)?
    const correlation = metrics.slice(1).map((m) => {
      const pairs = rows.filter((r) => r[first] != null && r[m] != null);
      const rho = spearman(pairs.map((r) => r[first]), pairs.map((r) => r[m]));
      return rho == null ? null : {
        metrics: `${first} vs ${m}`, spearman_rho: rho, places: pairs.length,
        reading: Math.abs(rho) < 0.2 ? "little or no relationship" : `${Math.abs(rho) < 0.5 ? "weak" : "moderate to strong"} ${rho > 0 ? "positive" : "negative"} relationship`,
        caveat: "Rank correlation across places; ecological, not causal.",
      };
    }).filter(Boolean);
    return {
      ranked_by: first, order, level, places_ranked: sorted.length,
      showing: `top ${Math.min(top, sorted.length)} of ${sorted.length} (${order === "asc" ? "lowest" : "highest"} first)`,
      ranking: sorted.slice(0, top),
      correlation: correlation.length ? correlation : undefined,
      // every place with both values, for the scatter chart (removed before the model sees it)
      _points: metrics.length > 1
        ? rows.filter((r) => r[first] != null && r[metrics[1]] != null).map((r) => ({ label: r.lga ?? r.state, x: r[metrics[1]], y: r[first] }))
        : undefined,
      places_without_value: missing.length ? missing : undefined,
      metric_notes: metrics.map((m) => ({ metric: m, ...metricValue(sample, m), value: undefined })).filter((x) => x.note),
      _layer: { level, state: state ? findState(state)?.state : null, metric: canonicalMetric(first), values: Object.fromEntries(rows.map((r) => [r.lga ?? r.state, r[first]])) },
    };
  },

  people_beyond_km({ state, lga, km = 5 }) {
    if (![2, 5, 10].includes(km)) return { error: "Pre-computed for 2, 5 or 10 km only." };
    const p = lga ? findLga(lga, state) : findState(state);
    if (!p) return { error: "Place not found. Use find_place." };
    const a = p.access;
    return {
      place: [p.lga, p.state].filter(Boolean).join(", "), km,
      total_people_est: wpPop(p),
      any_facility: { people_beyond: a[`people_beyond_${km}km_any`], pct_beyond: a[`pct_beyond_${km}km_any`] },
      functional_only: { people_beyond: a[`people_beyond_${km}km_functional`], pct_beyond: a[`pct_beyond_${km}km_functional`] },
      sensitivity_note: `${p.data_quality.functional_status_not_recorded_pct}% of facilities here have no functional status recorded, so 'functional only' is a worst case and 'any facility' a best case.`,
      method: catalog.datasets.find((d) => d.name === "access_distance").method,
      crs: catalog.datasets.find((d) => d.name === "access_distance").crs_for_distance,
      caveat: "Straight-line distance, not travel time. Population is a modelled estimate.",
    };
  },

  list_facilities({ state, lga, level, type, status, limit = 15 }) {
    const st = findState(state);
    if (!st) return { error: `Unknown state ${state}` };
    let rows = loadFacilities(st.state);
    if (lga) rows = rows.filter((f) => key(f.lga) === key(lga));
    if (level) rows = rows.filter((f) => key(f.level) === key(level));
    if (type) rows = rows.filter((f) => key(f.type).includes(key(type)));
    if (status) rows = rows.filter((f) => key(f.status) === key(status));
    // The register also holds facilities without GPS. Give both counts so "how many" has one answer.
    const place = lga ? findLga(lga, st.state) : st;
    const filtered = level || type || status;
    return {
      count_with_gps: rows.length,
      ...(place?.facilities && !filtered
        ? { register_total: place.facilities.total, register_functional: place.facilities.functional }
        : {}),
      examples: rows.slice(0, limit).map(({ name, ward, lga, level, type, status }) => ({ name, ward, lga, level, type, status })),
      note: "For 'how many facilities', quote register_total / register_functional (the GRID3 register, as in get_place_profile). count_with_gps counts only facilities that can be mapped. 'Unknown'/'Not recorded' means not captured, not closed.",
    };
  },
};

// ---------- for the map ----------
const cache = {};
export function loadFacilities(state) {
  const k = key(findState(state)?.state ?? state);
  cache[k] ??= read(`facilities/${k}.json`);
  return cache[k];
}
export function loadBoundaries(name) {
  const k = name === "states" ? "states" : key(findState(name)?.state ?? name);
  return read(`boundaries/${k}.geojson`);
}
export function placeCentre(state, lga) {
  const p = lga ? findLga(lga, state) : findState(state);
  return p ? { state: p.state, lga: p.lga, centre: p.centre } : null;
}
// Any metric as a map layer: states nationally, or the LGAs of one state
export function layerFor(metric, state) {
  const st = state ? findState(state) : null;
  const level = st && !metric.includes(":") ? "lga" : "state";
  const scope = places.filter((p) => p.type === level && (level === "state" || p.state === st.state));
  const values = Object.fromEntries(scope.map((p) => [p.lga ?? p.state, metricValue(p, metric).value]));
  const info = metricValue(findState("Kano"), metric);
  return { level, state: level === "lga" ? st.state : null, metric, label: info.label, note: info.note ?? null, values };
}

export function diseaseLayer(disease, state) {
  const d = findDisease(disease);
  if (!d) return null;
  if (state) {
    const st = findState(state);
    const named = (d.top_lgas ?? []).filter((l) => sameState(l.state, st?.state));
    if (!named.length) return null;
    // a rate, not a count: cases / WorldPop 2026 LGA population
    const rate = (l) => {
      const p = findLga(l.lga, st.state);
      const n = l.confirmed ?? l.suspected;
      return p && n != null ? round((n / wpPop(p)) * 100_000, 1) : null;
    };
    return { level: "lga", state: st.state, metric: `lga_attack_rate:${d.id}`,
      label: `${d.name} attack rate per 100k (LGAs named by NCDC)`, note: d.source.epi_week,
      values: Object.fromEntries(named.map((l) => [l.lga, rate(l)])) };
  }
  return { level: "state", state: null, metric: `attack_rate:${d.id}`, label: `${d.name} attack rate per 100k`, note: d.source.epi_week,
    values: Object.fromEntries(d.by_state.map((r) => [r.state, diseaseInState(d, findState(r.state))?.attack_rate_per_100k ?? null])) };
}

// ---------- the tool descriptions the AI sees ----------
const fn = (name, description, properties = {}, required = []) => ({
  type: "function", function: { name, description, parameters: { type: "object", properties, required } },
});
const str = (description) => ({ type: "string", description });

export const toolSchemas = [
  fn("list_datasets", "The data catalog: every dataset, its coverage and caveats. Call this first in a conversation."),
  fn("describe_dataset", "Full catalog entry for one dataset: source, version, CRS, method, caveats.", { name: str("Dataset name from list_datasets") }, ["name"]),
  fn("find_place", "Search states and LGAs by (part of) a name. Use when unsure of spelling or which state an LGA is in.", { name: str("Place name") }, ["name"]),
  fn("get_place_profile",
    "Everything joined for one state or LGA: population from two sources (WorldPop 2026 incl. under-5, 5-14, women 15-49, 65+; GeoPoDe), facilities by level/type/status, rates per 100k, % of people beyond 2/5/10 km of any or a functional facility, data-quality flags, DHS indicators (state), and disease burden.",
    { state: str("State, e.g. Kano or FCT"), lga: str("Optional LGA") }, ["state"]),
  fn("get_disease_situation",
    "NCDC surveillance for a disease: national totals, CFR, attack rate per 100k, demographics, transmission/symptoms/prevention. With a state: that state's figures and rank by attack rate, named LGAs joined with their population, under-5s, facilities and access, plus state context (DHS, access).",
    { disease: str("Lassa fever, cholera, meningitis/CSM, diphtheria, mpox, measles, yellow fever"), state: str("Optional state") }),
  fn("rank_places",
    "Rank states, or the LGAs of one state, by the FIRST metric and show the other metrics alongside: use this to triangulate (e.g. attack rate vs vaccination vs access).",
    {
      metrics: { type: "array", items: { type: "string" }, description: `One or more of: ${METRIC_HELP}` },
      level: { type: "string", enum: ["state", "lga"] },
      state: str("Limit LGAs to this state"),
      top: { type: "number" },
      order: { type: "string", enum: ["desc", "asc"] },
    }, ["metrics"]),
  fn("people_beyond_km", "People living more than 2, 5 or 10 km (straight line) from any facility and from a functional facility, with method, CRS and caveats.",
    { state: str("State"), lga: str("Optional LGA"), km: { type: "number", enum: [2, 5, 10] } }, ["state"]),
  fn("list_facilities", "Count and list health facilities in a state or LGA, optionally filtered.", {
    state: str("State"), lga: str("LGA"), level: str("Primary | Secondary | Tertiary"),
    type: str("e.g. Primary Health Center, General Hospital"), status: str("Functional | Not-Functional | Unknown"),
    limit: { type: "number" },
  }, ["state"]),
];
