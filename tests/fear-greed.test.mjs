import test from "node:test";
import assert from "node:assert/strict";
import { parseFearGreed, zoneOf } from "../scripts/fear-greed.mjs";

const NOW = Date.parse("2026-12-09T04:00:00Z");
const raw = {
  fear_and_greed: { score: 30.71, rating: "fear", timestamp: "2026-12-08T23:59:59+00:00", previous_close: 32, previous_1_week: 32.5, previous_1_month: 24.4, previous_1_year: 40.8 },
  fear_and_greed_historical: { data: [{ x: NOW - 2 * 864e5, y: 28, rating: "fear" }, { x: NOW - 864e5, y: 32, rating: "fear" }, { x: NOW - 500 * 864e5, y: 70 }] },
  market_momentum_sp500: { score: 7.6, rating: "extreme fear" },
  junk_bond_demand: { score: 55, rating: "neutral" },
};

test("공포·탐욕 응답을 사이트 모양으로 바꾼다", () => {
  const o = parseFearGreed(raw, NOW);
  assert.equal(o.score, 30.7);
  assert.equal(o.zone, "fear");
  assert.equal(o.previous.year, 40.8);
  assert.equal(o.parts.length, 2);
  assert.equal(o.series.length, 2, "400일보다 오래된 점은 버린다");
  assert.match(o.source.url, /^https:\/\/edition\.cnn\.com\//);
});

test("점수가 없거나 범위를 벗어나면 null", () => {
  assert.equal(parseFearGreed({}), null);
  assert.equal(parseFearGreed({ fear_and_greed: { score: 140 } }), null);
});

test("구간 경계", () => {
  assert.equal(zoneOf(0).id, "extreme fear");
  assert.equal(zoneOf(25).id, "fear");
  assert.equal(zoneOf(50).id, "neutral");
  assert.equal(zoneOf(56).id, "greed");
  assert.equal(zoneOf(100).id, "extreme greed");
});
