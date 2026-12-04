# Nigeria Health Geo-Assistant

An AI-powered geospatial assistant for public health in Nigeria. It follows the [WorldPop portal](https://www.portal.worldpop.org/): a full-screen map shaded by a layer, floating controls, a "Map shows" legend, and an AI Assistant panel. It answers the way a geospatial data scientist and an epidemiologist would, by **triangulating** population, facilities, access, household surveys and disease surveillance down to the LGA.

> The idea: the LLM plans and explains, the tools compute, the data grounds the answer, and humans verify it.

## Run it

The repository holds code only. No data is committed: the scripts download and build it, so anyone can reproduce it from the original sources.

**You need:** Git, Node.js 18 or newer, Python 3.10 or newer, about 200 MB of disk space, and an OpenAI API key. On Mac or Linux, type `python3` wherever this README says `python`.

```
git clone https://github.com/AdegbehingbeGodwin/nigeria-health-geo-assistant.git
cd nigeria-health-geo-assistant
```

**1. Get the data:**

```
pip install -r requirements.txt
python scripts/download_data.py      # about 135 MB into data/raw/: boundaries, WorldPop grids, DHS, GRID3
```

One file is a manual download, because GeoPoDe has no public API. The script prints the steps: export the Nigeria LGA population table (WorldPop & NPC bottom-up v2.0) from [geopode.world](https://geopode.world) and save it in `data/raw/` as `GeoPoDe_NGA_Population_<date>.xlsx`.

**2. Build the app's data** (about 2-3 minutes):

```
python scripts/build_surveillance.py # NCDC figures, typed from the situation-report PDFs -> data/raw/surveillance.json
python scripts/prepare_data.py       # joins everything -> server/data/ (places, catalog, boundaries, facilities)
```

On Windows, `npm run data:download` and `npm run data` run the same steps.

**3. Start the app:**

```
copy .env.example .env      # Mac/Linux: cp .env.example .env   then paste your OPENAI_API_KEY into .env
npm install
npm run dev                 # http://localhost:5173
```

`data/` and `server/data/` are in `.gitignore`. Re-run step 2 after changing a script; files already in `data/raw/` are not downloaded again.

## The layers

| Layer | File | What it does |
|---|---|---|
| 0. Get data | `scripts/download_data.py` | Open data sources and their versions |
| 1. Data + catalog | `scripts/prepare_data.py` → `server/data/catalog.json` | Join keys, spatial join, zonal statistics, nearest distance, rates, and a catalog the AI reads first |
| 2. Tools | `server/tools.js` | Tested functions; the AI never computes numbers; warnings come back as data |
| 3. Agent loop + rules | `server/index.js` | Plan → tool → observe → repeat; the system prompt is the supervisor's rules. The catalog read and the plan are enforced in code. The loop streams each step, so you can watch the agent work |
| 3b. Charts from tools | `server/charts.js` | Every chart is built from a tool result, never from the model's text |
| 4. Interface | `src/pages/page.tsx`, `MapPanel.tsx`, `Charts.tsx` | Chat (Astryx), charts with each answer (bars, correlation scatter, stat tiles), a map that follows the conversation, and a highest/lowest-5 panel for any map layer |

## The data, and how it is triangulated

| Dataset | Source | Finest level | Used for |
|---|---|---|---|
| Population (2026, by age/sex) | WorldPop Global2 R2025A, 1 km grids, summed per LGA (zonal statistics) | LGA | **Denominator** for every rate; under-5, 5-14, women 15-49, 65+ |
| Population (alternative) | GeoPoDe, WorldPop & NPC bottom-up v2.0 | LGA | Shows that two models disagree (uncertainty, MAUP) |
| Health facilities | GRID3 v4.0, 70,235 in the register (58,529 with GPS, so mappable) | Ward | Counts, level, ownership, functional status |
| Access | Computed: distance from every populated 1 km cell to the nearest facility | LGA | % of people beyond 2/5/10 km of **any** vs a **functional** facility |
| Boundaries | geoBoundaries (source GRID3), 37 states, 774 LGAs | LGA | Map shading, spatial-join checks |
| Household survey | DHS 2025-26 (NDHS 2023-24 for under-5 mortality and bed nets) | State | Vaccination (DPT3, measles, zero-dose), stunting, U5MR, water, sanitation, facility delivery |
| Surveillance | NCDC situation reports: Lassa, cholera, CSM, diphtheria, mpox, measles, yellow fever | State; LGA where named | Cases, deaths, CFR, **attack rate per 100,000** |

**Examples of triangulation the assistant can do:**
- Lassa fever attack rate × functional facilities per 100k × % of people beyond 5 km
- Measles cases × measles vaccination coverage (DHS) × zero-dose children
- Cholera in Bayelsa LGAs × improved water and sanitation × facility access in those LGAs
- Facility access sensitivity: "any" facility (best case) vs "functional only" (worst case)

## Example questions, easy to expert

The suggestion cards in the app follow the ladder:
1. How many health facilities are in Bauchi State, and how many are functional?
2. Rank Kano LGAs by functional facilities per 100,000 people.
3. Which states with the highest Lassa attack rate have the poorest access?
4. Does measles burden line up with measles vaccination coverage?
5. Which Bayelsa LGAs had the most cholera, and what are their water, sanitation and access like?
6. (Expert) How many people in Bauchi live more than 5 km from a facility, and how sensitive is that to functional status?

## Honest limits to say out loud
- **Counts are not risk.** Ondo has the most Lassa cases. Bauchi has a lower attack rate, but 55% of its people live more than 5 km from a facility recorded as functional (8% in Ondo).
- **Functional status is missing** for most GRID3 facilities (74% in Bauchi). "Functional only" access is therefore a worst case.
- **Two population sources disagree.** For Nembe LGA, GeoPoDe gives 41,500 and WorldPop 2026 gives 67,900.
- **Straight-line distance** is not travel time.
- **DHS is state level only.** Don't apply it to one LGA. Small samples are uncertain.
- **Some NCDC state tables are from 2024-2025.** Each disease's `source` says which epi week.
- **Some facilities fall outside their recorded LGA** (spatial join check): 41 in Bauchi alone.

## How the chat streams
`POST /api/chat` returns one JSON event per line (NDJSON): `step` (a tool ran, with map focus, layer and charts so far), `plan_text` / `plan`, `text` (answer tokens), `text_reset` (text before a tool call was not the answer), `done` (final answer, plan, steps, charts) or `error`. Answers usually start within 3-5 s and finish in 5-9 s.

## Ideas for extending it
1. Add a `nearest_facilities(lat, lon)` tool.
2. Replace straight-line distance with GRID3's travel-time friction surface.
3. Add GRID3 ward boundaries and aggregate facilities by ward.
4. Edit `SYSTEM_PROMPT` (remove rule 4 on rates) and compare how answers change.
5. Write 5 golden questions with hand-checked answers and test the assistant against them.
