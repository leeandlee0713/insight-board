import fs from "node:fs/promises";
import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import { crossInsights } from "./insight.mjs";
import { safeURL } from "../assets/data-model.mjs";
const read = async (p) =>
  JSON.parse(await fs.readFile(new URL("../" + p, import.meta.url), "utf8"));
const [items, market, config, events, wiki, schema] = await Promise.all(
  [
    "data/items.json",
    "data/market.json",
    "config.json",
    "data/events.json",
    "data/wiki.json",
    "schemas/briefing.schema.json",
  ].map(read),
);
const briefing = await crossInsights({
  items,
  market,
  config,
  events,
  apiKey: "",
});
const validate = new Ajv2020({ allErrors: true }).compile(schema);
assert.ok(validate(briefing), JSON.stringify(validate.errors));
const stored = await read("data/briefing.json");
if (stored.schema_version === 2)
  assert.ok(validate(stored), JSON.stringify(validate.errors));
const ids = new Set();
for (const category of wiki.categories) {
  assert.ok(category.id && !ids.has(category.id));
  ids.add(category.id);
  if (!category.enabled) continue;
  assert.ok(category.stages.length && category.companies.length);
  const seen = new Set();
  for (const c of category.companies) {
    assert.ok(c.id && !seen.has(c.id));
    seen.add(c.id);
    assert.ok(category.stages.some((s) => s.id === c.stage));
    assert.equal(c.strengths.length, 2);
    assert.equal(c.risks.length, 2);
    assert.ok(c.sources.length && c.sources.every((s) => safeURL(s.url)));
    if (c.market_cap)
      assert.ok(
        safeURL(c.market_cap.url) &&
          /^\d{4}-\d{2}-\d{2}$/.test(c.market_cap.as_of),
      );
  }
}
for (const event of events.events) {
  assert.ok(safeURL(event.url) && Number.isFinite(Date.parse(event.date)));
  assert.ok(["day", "time"].includes(event.date_precision));
}
console.log(
  `Data contract valid: briefing v2 fallback, ${wiki.categories.length} wiki categories, ${wiki.categories.flatMap((c) => c.companies || []).length} companies, ${events.events.length} sourced events.`,
);
const [editorial, desk, learning] = await Promise.all(
  ["data/editorial.json", "data/desk.json", "data/learning.json"].map(read),
);
assert.equal(editorial.topics.length, 10);
assert.equal(new Set(editorial.topics.map((t) => t.id)).size, 10);
assert.equal(desk.schema_version, 1);
assert.equal(desk.topics.length, 10);
for (const topic of desk.topics) {
  assert.ok(topic.sources.length && topic.sources.every((s) => safeURL(s.url)));
  const refs = new Set(topic.sources.map((s) => s.id));
  assert.ok(topic.facts.every((f) => refs.has(f.source_id)));
  assert.ok(
    topic.think_about.length >= 2 &&
      topic.judgment &&
      topic.action &&
      topic.change_mind,
  );
  if (topic.analysis_kind === "gemini")
    assert.ok(
      topic.analysis_source_ids.length &&
        topic.analysis_source_ids.every((id) => refs.has(id)),
    );
}
assert.equal(
  new Set(learning.glossary.map((g) => g.id)).size,
  learning.glossary.length,
);
assert.ok(
  learning.glossary.every(
    (g) =>
      g.definition &&
      g.sources.length &&
      g.sources.every((s) => safeURL(s.url)),
  ),
);
console.log(
  `Desk contract valid: ${desk.topics.length} topics, ${learning.glossary.length} explanations.`,
);
