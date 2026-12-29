import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  deriveDesk,
  applyTopicAnalysis,
  normalizeDesk,
  periodChange,
  marketScenarios,
  classifyScope,
} from "../assets/briefing-room.mjs";
import { generateDesk } from "../scripts/build-desk.mjs";
const editorial = JSON.parse(
  await fs.readFile(new URL("../data/editorial.json", import.meta.url)),
);
const now = Date.parse("2026-12-07T01:00:00+09:00");
const item = (id, title, age = 0) => ({
  id,
  title,
  url: `https://example.org/${id}`,
  source: "연합뉴스",
  domain: "거시",
  published: now - age,
});
const context = {
  editorial,
  now,
  items: [
    item("rates", "연준 금리 결정 앞두고 물가 점검"),
    item("old", "한국은행 금리 결정", 8 * 86400e3),
  ],
  market: {
    quotes: [
      { symbol: "^TNX", price: 4.1, prev: 4, changePct: 2.5, marketTime: now },
    ],
  },
};
test("ten grounded conversation topics preserve facts, dates, source URLs and exclude expired news", () => {
  const d = deriveDesk(context);
  assert.equal(d.topics.length, 10);
  assert.equal(d.coverage.news_count, 1);
  assert.ok(d.topics.every((t) => t.sources.length));
  assert.ok(
    d.topics.every(
      (t) => t.think_about.length >= 2 && t.judgment && t.conversation_question,
    ),
  );
  // 화두 목록은 매일 자동으로 바뀌므로, 금리 기사를 받은 화두를 찾아 근거로 쓰였는지 본다
  const fed = d.topics.find((t) => t.sources.some((s) => s.id === "rates"));
  assert.ok(fed, "금리 기사를 받은 화두");
  assert.ok(fed.facts.some((f) => f.source_id === "rates"));
  assert.ok(!d.topics.some((t) => t.sources.some((s) => s.id === "old")));
});
test("yield differences are basis points; returns need enough trading bars, never invented history", () => {
  assert.ok(
    Math.abs(
      periodChange({ price: 4.1, prev: 4, changePct: 2.5 }, "day", "%") - 10,
    ) < 1e-8,
  );
  const q = {
    price: 121,
    prev: 120,
    changePct: 0.83,
    series: Array.from({ length: 22 }, (_, i) => [i + 1, 100 + i]),
  };
  assert.ok(Math.abs(periodChange(q, "week") - (121 / 116 - 1) * 100) < 1e-8);
  assert.ok(Math.abs(periodChange(q, "month") - 21) < 1e-8);
  assert.equal(periodChange({ ...q, series: [] }, "month"), null);
  assert.equal(periodChange(null), null);
});
test("AI cannot invent references or unsupported figures and stale analysis is rejected", () => {
  const base = deriveDesk(context),
    t = base.topics.find((x) => x.sources.some((s) => s.id === "rates"));
  const valid = {
    id: t.id,
    source_ids: ["rates"],
    today_note: "연준 금리 결정을 앞두고 물가를 점검한다는 보도가 나왔다.",
  };
  const good = applyTopicAnalysis(base, { topics: [valid] });
  assert.equal(good.accepted_topics, 1);
  const kept = good.topics.find((x) => x.id === t.id);
  assert.deepEqual(kept.facts, t.facts);
  assert.equal(kept.plain, t.plain, "편집자 본문은 덮어쓰지 않는다");
  assert.equal(kept.today_note, valid.today_note);
  assert.equal(
    applyTopicAnalysis(base, {
      topics: [{ ...valid, source_ids: ["made-up"] }],
    }).accepted_topics,
    0,
  );
  assert.equal(
    applyTopicAnalysis(base, {
      topics: [{ ...valid, today_note: "확정 수익 99%를 기대한다." }],
    }).accepted_topics,
    0,
  );
  assert.equal(
    applyTopicAnalysis(base, {
      topics: [{ ...valid, today_note: "유가가 십구 퍼센트 빠졌다는 보도가 있었다." }],
    }).accepted_topics,
    0,
  );
  assert.equal(
    applyTopicAnalysis(base, {
      topics: [{ ...valid, today_note: "이십 년 만에 처음이라고 전했다." }],
    }).accepted_topics,
    0,
  );
  assert.equal(
    normalizeDesk(good, context).topics.find((x) => x.id === t.id).analysis_kind,
    "gemini",
  );
  assert.equal(
    normalizeDesk(good, {
      ...context,
      items: [item("new", "연준 금리 추가 변경")],
    }).mode,
    "editorial",
  );
});
test("scenario observations require complete current quotes and respect differing market direction", () => {
  const qs = ["^GSPC", "^VIX", "DX-Y.NYB"].map((symbol, i) => ({
    symbol,
    price: 100,
    changePct: i === 0 ? -1 : 1,
    marketTime: now,
  }));
  assert.equal(marketScenarios({ quotes: qs }, now)[0].observed, true);
  assert.equal(
    marketScenarios({ quotes: qs.slice(0, 2) }, now)[0].observed,
    false,
  );
  assert.equal(
    marketScenarios(
      { quotes: qs.map((q) => ({ ...q, marketTime: now - 8 * 86400e3 })) },
      now,
    )[0].complete,
    false,
  );
  assert.equal(classifyScope("국회 예산 법안"), "domestic");
  assert.equal(classifyScope("미국 관세와 한국 산업"), "both");
});
test("Gemini desk batches validate outputs; no-key never sends a request; HTTP failures preserve full desk", async () => {
  const offline = await generateDesk(context, {
    fetchImpl: () => {
      throw Error("must not fetch");
    },
  });
  assert.equal(offline.topics.length, 10);
  let requests = 0;
  const generated = await generateDesk(context, {
    apiKey: "test-secret",
    fetchImpl: async (url, init) => {
      requests++;
      assert.ok(!url.includes("test-secret"));
      assert.equal(init.headers["x-goog-api-key"], "test-secret");
      const input = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
      assert.ok(input.topics.length <= 2);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      topics: input.topics
                        .filter((t) => t.sources.length)
                        .map((t) => ({
                          id: t.id,
                          today_note: "새 근거가 들어왔다.",
                          source_ids: [t.sources[0].id],
                        })),
                    }),
                  },
                ],
              },
            },
          ],
        }),
      );
    },
  });
  assert.equal(requests, 5);
  assert.equal(
    generated.accepted_topics,
    generated.topics.filter((t) => t.sources.some((s) => s.kind !== "background")).length,
  );
  const failed = await generateDesk(context, {
    apiKey: "test",
    fetchImpl: async () => new Response("", { status: 400 }),
  });
  assert.equal(failed.topics.length, 10);
  assert.equal(failed.mode, "editorial");
  assert.equal(failed.analysis_status.failures.length, 5);
});
