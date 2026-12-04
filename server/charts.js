// Visual analytics for the chat. Charts are built HERE, from tool results,
// so every number drawn on screen came from a tested tool, never from the model.

const LABELS = {
  population: "Population (WorldPop 2026)",
  under5: "Children under 5",
  women15_49: "Women 15-49",
  facilities: "Health facilities",
  functional_facilities: "Functional facilities",
  facilities_per_100k: "Facilities per 100,000 people",
  functional_facilities_per_100k: "Functional facilities per 100,000 people",
  people_per_facility: "People per facility",
  status_not_recorded_pct: "% facilities with no status recorded",
  population_sources_differ_pct: "GeoPoDe vs WorldPop difference (%)",
};
for (const km of [2, 5, 10]) {
  LABELS[`pct_beyond_${km}km_any`] = `% of people beyond ${km} km of any facility`;
  LABELS[`pct_beyond_${km}km_functional`] = `% of people beyond ${km} km of a functional facility`;
}

export function metricLabel(metric, notes = []) {
  if (LABELS[metric]) return LABELS[metric];
  const fromTool = notes.find((n) => n.metric === metric)?.label;
  if (fromTool) return fromTool.replace(/^attack rate: (.*)$/, "$1 attack rate per 100,000");
  const [kind, arg] = metric.split(":");
  if (kind === "dhs") return `${arg[0].toUpperCase()}${arg.slice(1)} (DHS, %)`;
  if (kind === "attack_rate") return `${arg} attack rate per 100,000`;
  return metric.replace(/_/g, " ");
}

const placeName = (r) => r.lga ?? r.state;

/** Turn one tool call into 0-2 charts. `layer` is the map layer the call produced, if any. */
export function chartsFor(name, args, r, layer) {
  if (!r || r.error) return [];
  const charts = [];

  if (name === "rank_places" && r.ranking?.length) {
    const first = r.ranked_by;
    const where = r.level === "lga" ? `LGAs of ${r.ranking[0].state}` : "States";
    const attackOf = r.metric_notes?.find((n) => n.metric === first && /^attack rate: /.test(n.label ?? ""))?.label;
    charts.push({
      kind: "bars",
      key: attackOf ? `attack:${attackOf.slice(13).toLowerCase()}` : `rank:${first}:${r.level}`,
      title: metricLabel(first, r.metric_notes),
      subtitle: `${where} · ${r.showing}`,
      items: r.ranking.map((row) => ({ label: placeName(row), value: row[first] })),
      source: r.metric_notes?.find((n) => n.metric === first)?.note,
    });
    const c = r.correlation?.[0];
    if (c && r._points?.length >= 5) {
      const second = c.metrics.split(" vs ")[1];
      charts.push({
        kind: "scatter",
        title: `Do they line up? Spearman ρ = ${c.spearman_rho}`,
        subtitle: `${c.reading} across ${c.places} ${r.level === "lga" ? "LGAs" : "states"} · ${c.caveat}`,
        x: metricLabel(second, r.metric_notes),
        y: metricLabel(first, r.metric_notes),
        points: r._points,
        highlight: r.ranking.slice(0, 3).map(placeName),
      });
    }
  }

  if (name === "people_beyond_km" && r.any_facility) {
    charts.push({
      kind: "stats",
      title: `People beyond ${r.km} km (straight line) · ${r.place}`,
      subtitle: r.sensitivity_note,
      items: [
        { label: "From any facility (best case)", value: r.any_facility.people_beyond, detail: `${r.any_facility.pct_beyond}% of people` },
        { label: "From a functional facility (worst case)", value: r.functional_only.people_beyond, detail: `${r.functional_only.pct_beyond}% of people`, emphasis: true },
        { label: "Total population", value: r.total_people_est, detail: "WorldPop 2026 estimate" },
      ],
    });
  }

  if (name === "get_place_profile" && r.population) {
    const f = r.facilities ?? {};
    charts.push({
      kind: "stats",
      title: r.lga ? `${r.lga} LGA, ${r.state}` : `${r.state} State`,
      subtitle: "Profile at a glance",
      items: [
        { label: "Population", value: r.population.worldpop_2026?.total, detail: `${(r.population.worldpop_2026?.under5 ?? 0).toLocaleString()} under 5` },
        { label: "Health facilities", value: f.total, detail: `${f.functional ?? "?"} recorded functional` },
        { label: "Functional facilities per 100k", value: r.rates?.functional_facilities_per_100k, detail: `${r.rates?.facilities_per_100k} per 100k counting all` },
        { label: "Beyond 5 km of a functional facility", value: r.access?.pct_beyond_5km_functional, unit: "%", detail: `${r.access?.pct_beyond_5km_any}% beyond any facility`, emphasis: true },
      ],
    });
    if (f.by_functional_status) {
      charts.push({
        kind: "bars",
        title: "Facilities by recorded functional status",
        subtitle: "'Unknown' means not captured, not closed",
        items: Object.entries(f.by_functional_status).map(([label, value]) => ({ label, value })),
      });
    }
  }

  if (name === "get_disease_situation") {
    const lgas = (r.affected_lgas ?? []).filter((l) => l.attack_rate_per_100k != null);
    if (lgas.length >= 2) {
      charts.push({
        kind: "bars",
        title: `${r.name} attack rate per 100,000 · named LGAs of ${args.state}`,
        subtitle: lgas[0].attack_rate_based_on,
        items: lgas.sort((a, b) => b.attack_rate_per_100k - a.attack_rate_per_100k).slice(0, 10)
          .map((l) => ({ label: l.lga, value: l.attack_rate_per_100k, detail: `${(l.confirmed ?? l.suspected).toLocaleString()} cases` })),
        source: r.source?.epi_week,
      });
    } else if (layer?.level === "state") {
      const top = Object.entries(layer.values).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
      if (top.length >= 2)
        charts.push({
          kind: "bars",
          key: `attack:${r.name.toLowerCase()}`, // a rank_places chart of the same disease replaces this one
          title: `${r.name} attack rate per 100,000 · top states`,
          subtitle: `Top ${top.length} of ${Object.keys(layer.values).length} states`,
          items: top.map(([label, value]) => ({ label, value })),
          source: r.source?.epi_week,
        });
    }
  }

  if (name === "list_facilities" && r.count_with_gps != null) {
    charts.push({
      kind: "stats",
      title: `Health facilities · ${[args.lga, args.state].filter(Boolean).join(", ")}`,
      subtitle: "GRID3 v4.0",
      items: [
        ...(r.register_total != null ? [
          { label: "In the register", value: r.register_total },
          { label: "Recorded functional", value: r.register_functional, emphasis: true },
        ] : []),
        { label: "With GPS (mappable)", value: r.count_with_gps },
      ],
    });
  }

  return charts;
}
