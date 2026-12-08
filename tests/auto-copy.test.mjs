import test from "node:test";
import assert from "node:assert/strict";
import { directionOK, parseLoose, numbersOK, applyToday, applyTopics, ruleHeadline, recentArticles, relatedCount, dateLine } from "../scripts/auto-copy.mjs";

const now = Date.UTC(2026, 11, 8, 3);
const arts = [
  { id: "a1", title: "코스피 1.24% 내려 5176선…외국인 매도", url: "https://example.org/a1", source: "연합뉴스", published: now - 3600e3, domain: "거시" },
  { id: "a2", title: "엔비디아 실적 발표 앞두고 반도체주 약세", url: "https://example.org/a2", source: "한경", published: now - 7200e3, domain: "기업·주가" },
  { id: "a3", title: "국회, 반도체 특별법 처리 놓고 공방", url: "https://example.org/a3", source: "KBS", published: now - 9000e3, domain: "정치·정책" },
  { id: "old", title: "옛 기사", url: "https://example.org/o", source: "x", published: now - 5 * 864e5 },
];
const lines = [
  { symbol: "^KS11", label: "코스피", changePct: -1.2414, line: "코스피 5,176.48 (전일 대비 -1.24%)" },
  { symbol: "^VIX", label: "VIX 공포지수", changePct: 7.34, line: "VIX 공포지수 24.1 (전일 대비 +7.34%)" },
];

test("숫자 검증: 근거에 있는 숫자만", () => {
  assert.ok(numbersOK("코스피가 1.24% 내렸다", "코스피 1.24% 내려"));
  assert.ok(numbersOK("5,176선", "5176선"));
  assert.ok(!numbersOK("코스피가 3% 내렸다", "코스피 1.24% 내려"));
  assert.ok(numbersOK("숫자 없음", ""));
  assert.ok(!numbersOK("25퍼센트 관세", "관세 25%"), "퍼센트 대신 %");
});

test("오늘 한 문장: 근거 기사가 있고 숫자가 맞을 때만", () => {
  const ok = applyToday({ headline: "반도체 약세 속 코스피 1.24% 하락", summary: "코스피는 전일 대비 -1.24%다. 반도체주 약세 보도가 나왔다.", source_ids: ["a1", "a2"], questions: { 정치: [{ q: "반도체 특별법 공방을 어떻게 보나?", hint: "산업 지원과 형평성이 부딪친다.", source_ids: ["a3"] }], 경제: [{ q: "금리가 7% 오르면?", source_ids: ["a1"] }] } }, lines, arts, now);
  assert.equal(ok.headline, "반도체 약세 속 코스피 1.24% 하락");
  assert.equal(ok.sources.length, 2);
  assert.equal(ok.questions.정치[0].sources[0].url, "https://example.org/a3");
  assert.equal(ok.questions.경제, undefined, "근거에 없는 숫자 질문은 버림");
  const bad = applyToday({ headline: "코스피 9% 폭락", summary: "x", source_ids: ["a1"] }, lines, arts, now);
  assert.equal(bad.headline, null);
  const noSrc = applyToday({ headline: "시장 숨 고르기", summary: "조용했다.", source_ids: ["zz"] }, lines, arts, now);
  assert.equal(noSrc.headline, null);
  assert.ok(applyToday({ headline: `${dateLine(now).slice(4)} 시장`, summary: "조용했다.", source_ids: ["a1"] }, lines, arts, now).headline, "오늘 날짜는 허용");
});

test("규칙 문장: 가장 크게 움직인 지표", () => {
  const r = ruleHeadline(lines);
  assert.match(r.headline, /VIX 공포지수 \+7\.34%/);
  assert.match(r.summary, /2개 가운데 1개가 올랐다/);
  assert.equal(ruleHeadline([]), null);
});

test("최근 기사와 화두 관련 수", () => {
  assert.deepEqual(recentArticles(arts, now).map((a) => a.id), ["a1", "a2", "a3"]);
  assert.equal(relatedCount({ pattern: "반도체" }, arts), 2);
  assert.equal(relatedCount({ pattern: "(" }, arts), 0);
});

test("화두 검토: 근거 2건·낱말이 기사를 찾을 때만 교체, 남은 화두는 '왜 오늘' 갱신", () => {
  const ed = { topics: [{ id: "old-topic", title: "식은 화두", pattern: "없는말", roles: ["trader"], why_today: "12월 4일 이야기", fact_ids: ["F1"] }, { id: "keep", title: "유지", pattern: "코스피", why_today: "옛 이유", fact_ids: ["F2"] }] };
  const add = { id: "Chip-Law!", title: "반도체를 둘러싼 국회와 시장", keywords: ["반도체", "특별법"], plain: "쉬운 설명이다. 두 문장이다.", why_today: "국회가 반도체 특별법을 두고 공방을 벌인다는 보도가 나왔다.", think_about: ["a", "b", "c"], judgment: "통과되면 지원이 는다. 물론 막히면 늦어진다.", conversation_question: "어떻게 보세요?", term: "특별법", term_plain: "특정 분야만 따로 정한 법이다.", source_ids: ["a2", "a3"] };
  const r = applyTopics(ed, { replace: [{ remove: "old-topic", add }], refresh: [{ id: "keep", why_today: "코스피가 1.24% 내렸다는 보도가 나왔다.", source_ids: ["a1"] }, { id: "keep", why_today: "9% 폭락", source_ids: ["a1"] }] }, arts, "2026-12-08");
  assert.equal(r.topics[0].id, "chip-law");
  assert.equal(r.topics[0].pattern, "반도체|특별법");
  assert.equal(r.topics[0].auto, true);
  assert.deepEqual(r.topics[0].roles, ["trader"]);
  assert.equal(r.topics[1].why_today, "코스피가 1.24% 내렸다는 보도가 나왔다.");
  assert.deepEqual(r.topics[1].fact_ids, []);
  assert.equal(r.refreshed, 1);
  assert.equal(r.changes.length, 1);
  const weak = applyTopics(ed, { replace: [{ remove: "old-topic", add: { ...add, source_ids: ["a3"] } }] }, arts);
  assert.equal(weak.topics[0].id, "old-topic", "근거 1건이면 교체 안 함");
  const badNum = applyTopics(ed, { replace: [{ remove: "old-topic", add: { ...add, plain: "3조 원이 걸렸다." } }] }, arts);
  assert.equal(badNum.topics[0].id, "old-topic");
  const dup = applyTopics(ed, { replace: [{ remove: "old-topic", add: { ...add, id: "keep" } }] }, arts);
  assert.equal(dup.topics[0].id, "old-topic", "id 중복 금지");
});

test("느슨한 JSON 읽기", () => {
  assert.deepEqual(parseLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseLoose('결과입니다 {"a":2} 끝'), { a: 2 });
  assert.throws(() => parseLoose("없음"));
});

test("오르내림 방향 검사", () => {
  assert.ok(directionOK("코스피가 1.24% 내렸다", lines));
  assert.ok(!directionOK("코스피는 올랐다", lines));
  assert.ok(!directionOK("VIX 공포지수가 떨어졌다", lines));
  assert.ok(directionOK("뉴욕 증시가 내렸고 코스피도 약했다", lines));
  assert.equal(applyToday({ headline: "코스피가 반등했다", summary: "좋았다.", source_ids: ["a1"] }, lines, arts, now).headline, null);
});
