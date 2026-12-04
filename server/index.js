// Step 3: the AGENT LOOP.
// Plan -> pick a tool -> run it -> look at the result -> continue or correct -> answer.

import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import { tools, toolSchemas, loadFacilities, loadBoundaries, placeCentre, diseaseLayer, layerFor } from "./tools.js";
import { chartsFor } from "./charts.js";

const app = express();
app.use(express.json());

const MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";
const MAX_TURNS = 8; // a confused model cannot loop forever

// The supervisor's rules.
const SYSTEM_PROMPT = `You are a geospatial analysis assistant for public health in Nigeria. You work the way a geospatial data scientist and an epidemiologist do: you triangulate data.

Rules:
1. In a new conversation, read the catalog (list_datasets) first so you know what data exists and its caveats. The server enforces this.
2. After the catalog, write a short numbered plan (2-5 steps) before calling more tools. The server enforces this too.
3. Never compute numbers, distances or rates yourself. Use tool output only. Never invent figures, LGAs or datasets.
4. To compare places, use rates (attack rate per 100,000, facilities per 100,000, % of people beyond 5 km), not raw counts. Name the denominator.
5. Triangulate: for a disease question, combine surveillance with population (incl. under-5 where relevant), facility access, and DHS indicators (e.g. measles cases vs measles vaccination; cholera vs water and sanitation). Say whether the sources agree or disagree, and what that suggests. Correlation is not causation.
6. Go to the last mile: name the LGAs (and wards for facilities) when the data has them. If a report does not name LGAs, say so.
7. If a tool returns warnings (missing status, mismatched names, coverage gaps, old reporting period, small survey sample, two population sources that differ), you must report them.
8. Numbers are estimates: round sensibly and give source, year/epi week.
9. If the data cannot answer the question, say what is missing.
10. A ranking shows only part of the list ("showing"). Say "among the 10 lowest of 44", and never call places in a bottom-10 list well served.
11. To say two indicators line up, quote the correlation that rank_places returns (give it 2+ metrics). Never claim a pattern from a few rows.
12. A state-level value (DHS, state attack rate) is the same for every LGA in that state, so it cannot explain differences between LGAs. Say so.
13. Under Datasets used, name each dataset with the source and version from list_datasets (e.g. GRID3 v4.0, WorldPop Global2 R2025A).

Answer format (markdown, short):
- First line: the headline finding with the key number in **bold**.
- 3-6 bullets of evidence, citing each source.
- A small table when comparing 3 or more places.
- Then end with these four short sections:
**Datasets used** · **Method** · **Assumptions** · **What to double-check**`;

const client = () => {
  if (!process.env.OPENAI_API_KEY) throw new Error("Add OPENAI_API_KEY to app/.env and restart the server.");
  return new OpenAI();
};

// One model call, streamed: text arrives token by token (onText), tool calls are pieced together.
async function complete(messages, extra, onText) {
  const stream = await client().chat.completions.create({ model: MODEL, messages, tools: toolSchemas, stream: true, ...extra });
  let content = "";
  const calls = [];
  for await (const chunk of stream) {
    const d = chunk.choices[0]?.delta;
    if (!d) continue;
    if (d.content) {
      content += d.content;
      onText?.(d.content);
    }
    for (const tc of d.tool_calls ?? []) {
      const c = (calls[tc.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
      if (tc.id) c.id = tc.id;
      if (tc.function?.name) c.function.name += tc.function.name;
      if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
    }
  }
  return { role: "assistant", content: content || null, ...(calls.length ? { tool_calls: calls.filter(Boolean) } : {}) };
}

// The chat streams one JSON event per line (NDJSON), so the user can watch the agent work:
// {type:"step"} each tool run · {type:"plan"} · {type:"text"} answer tokens · {type:"done"} the final result.
app.post("/api/chat", async (req, res) => {
  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");
  const send = (event) => res.write(JSON.stringify(event) + "\n");

  try {
    client(); // fail fast if there is no key
    if (!Array.isArray(req.body?.messages) || !req.body.messages.length)
      throw new Error("Send {messages: [{role: 'user', content: '...'}]}.");
    const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...req.body.messages];
    const steps = [];
    const charts = [];
    let plan = null;
    let focus = null; // where the map flies
    let layer = null; // what the map shades

    const runTool = (call) => {
      const name = call.function.name;
      const args = JSON.parse(call.function.arguments || "{}");
      const started = Date.now();
      const result = tools[name]?.(args) ?? { error: `Unknown tool ${name}` };
      const target = Object.values(args).flat().join(", ");
      const repeat = steps.filter((x) => x.name === name && x.call === target).length;
      // the same call twice is worth showing the user (wasted step), and keeps each row distinct
      const step = { name, call: target, target: repeat ? `${target} (repeat ${repeat + 1})` : target, ms: Date.now() - started, error: result.error };
      steps.push(step);

      // map updates
      if (args.state) focus = placeCentre(args.state, args.lga) ?? focus;
      // a map of one or two places shows nothing, so such a layer never replaces a real one
      const shades = (l) => Object.values(l?.values ?? {}).filter((v) => v != null).length >= 3;
      if (shades(result._layer)) layer = result._layer;
      if (name === "get_disease_situation" && args.disease) {
        const d = diseaseLayer(args.disease, args.state);
        if (shades(d)) layer = d;
      }
      // access shading only if this answer has no disease or ranking layer yet (that one is the point of the question)
      if (name === "people_beyond_km" && !layer && args.state && [2, 5, 10].includes(args.km ?? 5))
        layer = layerFor(`pct_beyond_${args.km ?? 5}km_functional`, args.state) ?? layer;

      // charts come from the tool result, not from the model
      for (const c of chartsFor(name, args, result, layer)) {
        const same = charts.findIndex((x) => (c.key && x.key === c.key) || x.title === c.title);
        if (same >= 0) charts[same] = c; // newer, fuller version of the same chart
        else charts.push(c);
      }

      delete result._layer; // the model doesn't need map values or chart points
      delete result._points;
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      send({ type: "step", step, focus, layer, charts });
    };

    // Rules 1 and 2 are enforced in code, not just asked for.
    const isNewConversation = req.body.messages.filter((m) => m.role === "user").length === 1;
    if (isNewConversation) {
      // Rule 1: the catalog is always read first. The server makes this call itself (no model round trip needed).
      const call = { id: "catalog", type: "function", function: { name: "list_datasets", arguments: "{}" } };
      messages.push({ role: "assistant", content: null, tool_calls: [call] });
      runTool(call);
      // Rule 2: a plan in words before any other tool. Streamed so the user sees it appear.
      messages.push({ role: "system", content: "Now write only your numbered plan: 2-4 steps, each one line of at most 12 words, naming the tool or dataset. Do not answer yet." });
      send({ type: "status", text: "Planning" });
      const msg = await complete(messages, { tool_choice: "none" }, (t) => send({ type: "plan_text", text: t }));
      messages.push(msg);
      plan = msg.content;
    }

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      send({ type: "status", text: turn === 0 ? "Choosing tools" : "Reading results" });
      const msg = await complete(messages, {}, (t) => send({ type: "text", text: t }));
      messages.push(msg);

      if (!msg.tool_calls?.length) {
        send({ type: "done", answer: msg.content, plan, steps, focus, layer, charts });
        return res.end();
      }
      // Text written before a tool call was a plan, not the answer.
      send({ type: "text_reset" });
      if (msg.content && !plan) {
        plan = msg.content;
        send({ type: "plan", text: plan });
      }
      for (const call of msg.tool_calls) runTool(call);
    }
    send({ type: "done", answer: "I ran out of steps. Try a narrower question.", plan, steps, focus, layer, charts });
    res.end();
  } catch (err) {
    send({ type: "error", message: err.message });
    res.end();
  }
});

// Map data
app.get("/api/facilities/:state", (req, res) => {
  try {
    const lga = req.query.lga?.toLowerCase();
    const rows = loadFacilities(req.params.state);
    res.json(lga ? rows.filter((f) => f.lga.toLowerCase() === lga) : rows);
  } catch {
    res.status(404).json([]);
  }
});
app.get("/api/layer", (req, res) => {
  res.json(layerFor(String(req.query.metric || "population"), req.query.state || null));
});
app.get("/api/boundaries/:name", (req, res) => {
  try {
    res.json(loadBoundaries(req.params.name));
  } catch {
    res.status(404).json({ type: "FeatureCollection", features: [] });
  }
});

app.listen(3001, () => console.log(`API ready on http://localhost:3001 (model: ${MODEL})`));
