import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { toFive, scoreField, normalizeTrends, collectLive, parseHeadlines, hnCountURL, buzzQueries } from "../assets/ai-trends-core.mjs";

const data = JSON.parse(await readFile(new URL("../data/ai-trends.json", import.meta.url), "utf8"));

test("신호를 1~5점으로 바꾼다", () => {
  const sig = { lo: 30, hi: 70 };
  assert.equal(toFive(30, sig), 1);
  assert.equal(toFive(70, sig), 5);
  assert.equal(toFive(50, sig), 3);
  assert.equal(toFive(10, sig), 1);
  assert.equal(toFive(99, sig), 5);
  assert.equal(toFive(null, sig), null);
  assert.equal(toFive(100, { lo: 10, hi: 1000, log: true }), 3);
});

test("분야 점수는 무게 평균이고 높은 순", () => {
  const signals = { a: { lo: 0, hi: 10, weight: 1 }, buzz: { lo: 1, hi: 100, log: true, weight: 0.5 } };
  const rows = scoreField({ rows: [{ brand: "X", q: "X", signals: { a: 5 } }, { brand: "Y", q: "Y", signals: { a: 10 } }, { brand: "Z", signals: {} }] }, signals, { X: 100 });
  assert.deepEqual(rows.map((r) => r.brand), ["Y", "X"]);
  assert.equal(rows[0].score, 5);
  assert.equal(rows[1].score, Math.round(((3 * 1 + 5 * 0.5) / 1.5) * 10) / 10);
  assert.equal(rows[1].parts.length, 2);
});

test("빈 자료·구버전에도 버티는 정리", () => {
  const t = normalizeTrends(null);
  assert.equal(t.overall, null);
  assert.deepEqual(t.fields, []);
  assert.deepEqual(scoreField(undefined, {}), []);
});

test("자료 파일: 모델·출처 연결과 개수 규칙", () => {
  const t = normalizeTrends(data);
  const ids = new Set(t.sources.map((s) => s.id));
  const has = (m) => assert.ok(t.models[m], `모델 없음: ${m}`);
  assert.equal(t.overall.rows.length, 10, "전체 TOP 10");
  t.overall.rows.forEach((r) => has(r.model));
  assert.ok(ids.has(t.overall.source));
  assert.ok(t.fields.length >= 10, "분야 10개 이상");
  assert.ok(t.fields.filter((f) => f.group === "design").length >= 4, "디자인 세부 분야");
  for (const f of t.fields) {
    assert.ok(f.rows.length >= 1 && f.rows.length <= 5, `${f.id} 1~5개`);
    assert.ok(ids.has(f.source), `${f.id} 출처`);
    f.rows.forEach((r) => has(r.model));
  }
  for (const [id, m] of Object.entries(t.models)) assert.ok(m.name && m.company && m.country, `${id} 이름·기업·국가`);
  for (const s of Object.values(t.consumer.signals)) assert.ok(ids.has(s.source) && s.hi > s.lo);
  for (const f of t.consumer.fields) for (const r of f.rows) for (const k of Object.keys(r.signals)) assert.ok(t.consumer.signals[k], `${f.id}/${r.brand} 신호 ${k}`);
  t.picks.forEach((p) => has(p.model));
  t.combos.forEach((c) => c.steps.forEach(([, m]) => has(m)));
  for (const s of t.sources) assert.match(s.url, /^https:\/\//);
});

test("실시간 수집: 일부 실패해도 성공한 것만 담는다", async () => {
  const t = normalizeTrends(data);
  const qs = buzzQueries(t);
  const live = await collectLive(t, async (u) => {
    if (u.includes("AI%20model")) return { hits: [{ title: "A", url: "https://a.example", points: 120, num_comments: 3, objectID: "1" }, { title: "B", points: 300, objectID: "2" }] };
    if (u.includes(encodeURIComponent(`"${qs[0]}"`))) return { nbHits: 42 };
    throw Error("down");
  }, Date.UTC(2026, 11, 7));
  assert.equal(live.buzz[qs[0]], 42);
  assert.equal(Object.keys(live.buzz).length, 1);
  assert.deepEqual(live.headlines.map((h) => h.title), ["B", "A"]);
  assert.match(live.headlines[0].url, /news\.ycombinator\.com\/item\?id=2/);
  assert.equal(await collectLive(t, async () => { throw Error("x"); }), null);
});

test("주소와 화제 글 정리", () => {
  assert.match(hnCountURL("Claude", Date.UTC(2026, 11, 7)), /query=%22Claude%22.*created_at_i%3E/);
  assert.deepEqual(parseHeadlines({ hits: [{ title: "x" }] }), []);
});
