import test from "node:test";
import assert from "node:assert/strict";
import { applyReview } from "../scripts/review-issues.mjs";

const items = [{ id: "a1", title: "여야, 예산 3조 증액 공방", url: "https://example.org/a1", source: "연합뉴스", published: 1 }];
const current = { domestic: [{ id: "old", title: "옛 쟁점", what: "..." }], international: [] };
test("쟁점 검토: 근거 기사가 있고 숫자가 제목과 맞는 것만 교체한다", () => {
  const ok = applyReview(current, { domestic: { remove: ["old"], add: [{ id: "n", title: "예산 증액 공방", what: "3조 증액을 두고 맞선다는 보도다.", source_ids: ["a1"], heat: 5 }] } }, items);
  assert.equal(ok.domestic[0].id, "n");
  assert.equal(ok.domestic[0].heat, 3);
  assert.equal(ok.domestic[0].sources[0].url, "https://example.org/a1");
  const badNum = applyReview(current, { domestic: { remove: ["old"], add: [{ id: "n", title: "x", what: "5조 증액", source_ids: ["a1"] }] } }, items);
  assert.equal(badNum.domestic[0].id, "old");
  const noSrc = applyReview(current, { domestic: { remove: ["old"], add: [{ id: "n", title: "x", what: "y", source_ids: ["zz"] }] } }, items);
  assert.equal(noSrc.domestic[0].id, "old");
});
