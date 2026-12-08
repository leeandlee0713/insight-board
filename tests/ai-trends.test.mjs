import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { toFive, scoreField, normalizeTrends, collectLive, parseHeadlines, hnCountURL, buzzQueries, parseArena, rankRows, applyArena, collectArena, arenaURL, baseName, AUTO } from "../assets/ai-trends-core.mjs";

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
  // 자동 갱신 뒤에는 행·추천이 id 대신 {name, company, country}를 직접 담는다
  const has = (m) => assert.ok(typeof m === "object" ? m.name && m.company && m.country : t.models[m], `모델 없음: ${JSON.stringify(m)}`);
  const row = (r) => has(r.model ?? r);
  assert.equal(t.overall.rows.length, 10, "전체 TOP 10");
  t.overall.rows.forEach(row);
  assert.ok(ids.has(t.overall.source));
  assert.ok(t.fields.length >= 10, "분야 10개 이상");
  assert.ok(t.fields.filter((f) => f.group === "design").length >= 4, "디자인 세부 분야");
  for (const f of t.fields) {
    assert.ok(f.rows.length >= 1 && f.rows.length <= 5, `${f.id} 1~5개`);
    assert.ok(ids.has(f.source), `${f.id} 출처`);
    f.rows.forEach(row);
  }
  for (const [id, m] of Object.entries(t.models)) assert.ok(m.name && m.company && m.country, `${id} 이름·기업·국가`);
  for (const s of Object.values(t.consumer.signals)) assert.ok(ids.has(s.source) && s.hi > s.lo);
  for (const f of t.consumer.fields) for (const r of f.rows) for (const k of Object.keys(r.signals)) assert.ok(t.consumer.signals[k], `${f.id}/${r.brand} 신호 ${k}`);
  t.picks.forEach((p) => has(p.model));
  const autoPicks = new Set(t.picks.filter((p) => p.auto).map((p) => p.auto));
  t.combos.forEach((c) => c.steps.forEach(([, m]) => (m.startsWith("@") ? assert.ok(autoPicks.has(m.slice(1)), `조합 ${m}`) : has(m))));
  for (const a of AUTO) if (a.field !== "overall") assert.ok(t.fields.some((f) => f.id === a.field), `자동 분야 ${a.field}`);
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

const board = (rows) => ({ rows: rows.map((r, i) => ({ row: { model_name: r[0], organization: r[1], license: r[2] || "Proprietary", rating: r[3], rank: i + 1, category: "overall", leaderboard_publish_date: "2026-12-01" } })) });

test("리더보드: 같은 모델 묶기·공개만·회사 국가", () => {
  assert.equal(baseName("Claude Opus 5.5 (High)"), "Claude Opus 5.5");
  assert.equal(baseName("claude-opus-4-6-high"), "claude-opus-4-6");
  const rows = parseArena(board([["Gemini 4 Carbon (High)", "Google", 0, 1539], ["Gemini 4 Carbon", "google", 0, 1530], ["Kimi K3", "moonshotai", "Modified MIT", 1488], ["Odd 1", "acme", 0, 1400]]));
  const top = rankRows(rows, { n: 5 }, normalizeTrends(data).models && data.orgs);
  assert.deepEqual(top.map((r) => r.name), ["Gemini 4 Carbon", "Kimi K3", "Odd 1"]);
  assert.equal(top[0].country, "미국");
  assert.equal(top[1].country, "중국");
  assert.equal(top[1].open, true);
  assert.equal(top[2].country, "미확인");
  assert.deepEqual(rankRows(rows, { n: 5, open: true }, data.orgs).map((r) => r.name), ["Kimi K3"]);
});

test("리더보드 반영: 순위·추천·소비자 신호가 바뀌고, 사람 확인 분야는 그대로", async () => {
  const raw = structuredClone(data);
  raw.picks.find((p) => p.auto === "code").model = "fable52"; // 실제 파일은 봇이 바꿔 두므로 기준을 맞춘다
  const ui = JSON.stringify(raw.fields.find((f) => f.id === "ui"));
  const boards = await collectArena(async (u) => {
    if (u.includes("config=text&")) return board([["New Model X (Max)", "anthropic", 0, 1560], ["Open Y", "deepseek", "MIT", 1500], ["Gemini Z", "google", 0, 1490]]);
    if (u.includes("config=text_to_image&")) return board([["Img A", "openai", 0, 1450]]);
    throw Error("down");
  });
  assert.deepEqual(Object.keys(boards).sort(), ["text:overall", "text_to_image:overall"]);
  const changed = applyArena(raw, boards, Date.UTC(2026, 11, 8));
  assert.deepEqual(changed.sort(), ["chat", "graphic", "open", "overall"]);
  assert.equal(raw.overall.rows[0].name, "New Model X");
  assert.equal(raw.overall.source, "A1");
  assert.equal(raw.fields.find((f) => f.id === "open").rows[0].name, "Open Y");
  assert.equal(JSON.stringify(raw.fields.find((f) => f.id === "ui")), ui, "UI 도구는 그대로");
  assert.equal(raw.picks.find((p) => p.auto === "chat").model.name, "New Model X");
  assert.equal(raw.picks.find((p) => p.auto === "code").model, "fable52", "못 받은 분야의 추천은 그대로");
  const claude = raw.consumer.fields.find((f) => f.id === "chat").rows.find((r) => r.brand === "Claude");
  assert.equal(claude.signals.arena, 1560);
  assert.equal(raw.rankings_updated_at, "2026-12-08T00:00:00.000Z");
  assert.equal(await collectArena(async () => { throw Error("x"); }), null);
  assert.deepEqual(applyArena(raw, null), []);
  assert.match(arenaURL("text"), /config=text&split=latest&where=%22category%22%3D'overall'/);
});

test("화제성만 있는 행은 점수를 매기지 않는다", () => {
  const rows = scoreField({ rows: [{ brand: "A", q: "A", signals: {} }] }, { buzz: { lo: 1, hi: 10, weight: 0.5 } }, { A: 5 });
  assert.deepEqual(rows, []);
});
