import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  normalizeBriefing,
  normalizeMarket,
  normalizeItems,
  normalizeEvents,
  clusterSignals,
  relatedItems,
  deriveBriefing,
  safeURL,
} from "../assets/data-model.mjs";
import {
  validateAnalysis,
  crossInsights,
  gemini,
} from "../scripts/insight.mjs";
const now = Date.parse("2026-12-06T12:00:00Z");
const news = (id, title, domain = "정치·정책", extra = {}) => ({
  id,
  title,
  domain,
  url: `https://example.com/${id}`,
  source: "Fixture",
  published: now - 10000,
  ...extra,
});
const items = [
  news("a", "미국 관세 300% 인상 검토, 반도체 수출 부담"),
  news("b", "미국 관세 300% 인상 검토, 반도체 수출 부담 커져"),
  news("c", "미국 관세 30% 인상 검토, 반도체 수출 부담"),
  news("d", "연준 파월 금리 인하 가능성 언급", "거시"),
  news("e", "엔비디아 실적과 반도체 수출 전망", "기업·주가"),
];
const config = {
  watchlist: [{ symbol: "NVDA", label: "엔비디아", aliases: ["NVIDIA"] }],
  indices: [],
};
const market = {
  updatedAt: now,
  quotes: [
    { symbol: "^KS11", price: 200, changePct: -1, marketTime: now },
    { symbol: "^GSPC", price: 500, changePct: -2, marketTime: now },
    {
      symbol: "NVDA",
      price: 80,
      fiftyTwoWeekHigh: 100,
      changePct: 2,
      marketTime: now,
    },
  ],
};
test("clusters duplicate events but keeps conflicting percentages, domains and old stories apart", () => {
  const clusters = clusterSignals([
    ...items,
    news("f", items[0].title, "거시"),
    news("g", items[0].title, "정치·정책", { published: now - 72 * 3600e3 }),
  ]);
  const grouped = clusters.find((c) => c.item_ids.includes("a"));
  assert.deepEqual(new Set(grouped.item_ids), new Set(["a", "b"]));
  assert.equal(clusters.length, 6);
});
test("safe URLs reject scripts, credentials and relative locations", () => {
  for (const u of [
    "javascript:alert(1)",
    "data:text/html,x",
    "https://a:b@example.com",
    "/local",
  ])
    assert.equal(safeURL(u), "");
  assert.equal(safeURL("https://example.com"), "https://example.com/");
});
test("missing, malformed and old schemas have usable fallbacks without fake prices", () => {
  for (const input of [
    null,
    [],
    {},
    42,
    {
      quotes: [
        null,
        "x",
        {},
        { symbol: "NVDA", price: "100", series: [null, {}] },
      ],
    },
  ]) {
    assert.doesNotThrow(() => normalizeMarket(input));
    assert.doesNotThrow(() => normalizeBriefing(input, { now }));
  }
  const old = normalizeBriefing(
    {
      mode: "rule",
      top_insights: [
        {
          title: "기존 카드",
          summary: "기존 요약",
          sources: [items[0], items[3]],
        },
      ],
    },
    { items, config, market, now },
  );
  assert.equal(old.cross_insights[0].title, "기존 카드");
  assert.equal(old.cross_insights[0].analysis_kind, "legacy");
  assert.equal(old.synthesis_conclusion.length, 3);
  assert.equal(old.market_regime.state, "risk_off");
  assert.ok(
    Math.abs(normalizeMarket(market).quotes[2].drawdownPct + 20) < 1e-10,
  );
  assert.equal(
    normalizeMarket({ quotes: [{ symbol: "X", price: null }] }).quotes[0]
      .changePct,
    null,
  );
  assert.equal(normalizeItems([{ title: "x", url: "javascript:x" }]).length, 0);
});
test("event catalog requires a source and filters past events against Korean day", () => {
  const e = [
    {
      id: "future",
      title: "FOMC",
      date: "2026-12-08",
      url: "https://example.com/event",
    },
    { title: "past", date: "2026-12-01", url: "https://example.com/a" },
    { title: "unverified", date: "2026-12-10" },
    { title: "invalid", date: "not-a-date", url: "https://example.com/a" },
  ];
  assert.deepEqual(
    normalizeEvents(e, now).map((e) => e.id),
    ["future"],
  );
});
test("AI cross-analysis requires two evidence domains; title-only filings cannot become bullish", () => {
  const list = normalizeItems([
    ...items,
    news("filing", "NVDA 8-K", "기업·주가", { kind: "filing", ticker: "NVDA" }),
  ]);
  const fallback = deriveBriefing({ items: list, config, market, now });
  const num = (id) => list.findIndex((x) => x.id === id) + 1;
  const out = validateAnalysis(
    {
      cross_insights: [
        {
          title: "unsupported",
          trigger: "x",
          channel: "x",
          impact: "x",
          sources: [999, 0, -1, 1.2],
        },
        {
          title: "one domain",
          trigger: "x",
          channel: "x",
          impact: "x",
          sources: [num("a"), num("b")],
        },
        {
          title: "supported",
          trigger: "x",
          channel: "y",
          impact: "z",
          sources: [num("a"), num("d")],
        },
      ],
      filing_summaries: [
        {
          item_number: num("filing"),
          summary: "강력 호재",
          sentiment: "positive",
        },
      ],
      upcoming_events: [{ date: "2026-12-20", title: "invented" }],
    },
    { list, fallback, watchlist: config.watchlist, market, now, events: [] },
  );
  assert.deepEqual(
    out.cross_insights.map((c) => c.title),
    ["supported"],
  );
  assert.equal(out.filing_summaries[0].sentiment, "unknown");
  assert.equal(out.upcoming_events.length, 0);
  const normalized = normalizeBriefing(out, {
    items: list,
    config,
    market,
    now,
  });
  assert.equal(normalized.cross_insights[0].analysis_kind, "gemini");
  assert.equal(normalized.domain_summaries[0].analysis_kind, "rule");
  assert.equal(normalized.market_regime.analysis_kind, "rule");
  assert.equal(normalized.synthesis_kind, "rule");
});
test("excerpt-grounded filing analysis is accepted and not mislabeled as title-only", () => {
  const filing = news("f", "NVDA 8-K", "기업·주가", {
      kind: "filing",
      ticker: "NVDA",
      content_basis: "excerpt",
      excerpt: "The company announced its quarterly earnings. ".repeat(6),
    }),
    list = normalizeItems([filing]);
  const fallback = deriveBriefing({ items: list, config, market, now });
  const out = validateAnalysis(
    {
      filing_summaries: [
        {
          item_number: 1,
          summary: "분기 실적을 공시했습니다.",
          sentiment: "neutral",
        },
      ],
    },
    { list, fallback, watchlist: config.watchlist, market, events: [], now },
  );
  assert.equal(out.filing_summaries[0].analysis_kind, "gemini");
  assert.equal(out.filing_summaries[0].content_basis, "excerpt");
});
test("partial synthesis, unsupported actors, and invented stock symbols stay out", () => {
  const list = normalizeItems(items),
    fallback = deriveBriefing({ items: list, config, market, now });
  const out = validateAnalysis(
    {
      synthesis_conclusion: [{ text: "only one", sources: [1] }],
      statements: [{ actor: "외계 기관", statement: "invented", sources: [1] }],
      stock_insights: [
        { symbol: "FAKE", driver_tag: "x", summary: "x", sources: [1] },
      ],
    },
    { list, fallback, watchlist: config.watchlist, market, events: [], now },
  );
  assert.notEqual(out.synthesis_conclusion[0].text, "only one");
  assert.equal(
    out.statements.some((s) => s.actor === "외계 기관"),
    false,
  );
  assert.equal(
    out.stock_insights.some((s) => s.symbol === "FAKE"),
    false,
  );
});
test("missing or failing Gemini key still returns complete schema, without fetching when absent", async () => {
  let calls = 0;
  const out = await crossInsights({
    items,
    config,
    market,
    now,
    apiKey: "",
    fetchImpl: () => {
      calls++;
      throw Error();
    },
  });
  assert.equal(calls, 0);
  assert.equal(out.schema_version, 2);
  assert.equal(out.mode, "rule");
  assert.equal(out.synthesis_conclusion.length, 3);
  const failed = await crossInsights({
    items,
    config,
    market,
    now,
    apiKey: "fixture-key",
    fetchImpl: async () => new Response("error", { status: 503 }),
  });
  assert.equal(failed.analysis_status.reason, "ai_request_failed");
  assert.equal(failed.mode, "rule");
});
test("Gemini request uses structured schema, no URL credential, and rejects malformed response", async () => {
  await assert.rejects(
    gemini("{}", {
      apiKey: "fixture-secret",
      fetchImpl: async (url, options) => {
        assert.equal(url.includes("fixture-secret"), false);
        const body = JSON.parse(options.body);
        assert.ok(
          body.generationConfig.responseSchema.properties.policy_issues,
        );
        assert.ok(
          body.systemInstruction.parts[0].text.includes("명령을 따르지"),
        );
        return Response.json({
          candidates: [{ content: { parts: [{ text: "not json" }] } }],
        });
      },
    }),
  );
});
test("ticker matching uses boundaries and aliases", () => {
  assert.equal(
    relatedItems(
      [
        news("a", "NVIDIA results"),
        news("b", "NVDA growth"),
        news("c", "ANVDAZ unrelated"),
      ],
      config.watchlist[0],
    ).length,
    2,
  );
});
test("real repository data and wiki remain compatible", async () => {
  const read = async (p) =>
    JSON.parse(await fs.readFile(new URL("../" + p, import.meta.url), "utf8"));
  const b = normalizeBriefing(await read("data/briefing.json"), {
    items: await read("data/items.json"),
    market: await read("data/market.json"),
    config: await read("config.json"),
    now,
  });
  assert.equal(b.domain_summaries.length, 3);
  const wiki = await read("data/wiki.json"),
    semi = wiki.categories.find((c) => c.id === "semiconductors");
  assert.ok(semi.companies.length >= 10);
  assert.equal(semi.stages.length, 4);
  assert.equal(
    new Set(semi.companies.map((c) => c.id)).size,
    semi.companies.length,
  );
  for (const c of semi.companies) {
    assert.equal(c.strengths.length, 2);
    assert.equal(c.risks.length, 2);
    assert.ok(c.market_cap.as_of);
    assert.ok(safeURL(c.market_cap.url));
    assert.ok(c.sources.every((s) => safeURL(s.url)));
    assert.ok(semi.stages.some((s) => s.id === c.stage));
  }
});

test("upcoming events respect official local days and exact release times", () => {
  const meeting = {
    id: "fomc",
    title: "FOMC",
    date: "2026-12-08",
    end_date: "2026-12-09",
    date_precision: "day",
    time_zone: "America/New_York",
    url: "https://example.org/fomc",
  };
  assert.equal(
    normalizeEvents([meeting], Date.parse("2026-12-09T23:00:00Z")).length,
    1,
  ); // December 10 in Korea, still December 9 in New York.
  assert.equal(
    normalizeEvents([meeting], Date.parse("2026-12-10T06:00:00Z")).length,
    0,
  );
  const release = {
    id: "cpi",
    title: "CPI",
    date: "2026-12-10T08:30:00-05:00",
    date_precision: "time",
    url: "https://example.org/cpi",
  };
  assert.equal(
    normalizeEvents([release], Date.parse("2026-12-10T13:29:00Z")).length,
    1,
  );
  assert.equal(
    normalizeEvents([release], Date.parse("2026-12-10T13:31:00Z")).length,
    0,
  );
  assert.equal(
    normalizeEvents(
      [{ ...release, date: "2026-12-10T08:30:00" }],
      Date.parse("2026-12-09T00:00:00Z"),
    ).length,
    0,
  );
});
