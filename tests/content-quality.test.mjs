import test from "node:test";
import assert from "node:assert/strict";
import {
  filterNewsItems,
  normalizePublisher,
  isCompleteHeadline,
  isSupportedLanguage,
  isSpeechHeadline,
  cleanDriverTag,
  cleanAnalysisText,
} from "../assets/content-quality.mjs";
import { withParticle, fixKoreanParticles } from "../assets/korean.mjs";
import {
  clusterSignals,
  deriveBriefing,
  deriveStatements,
  normalizeBriefing,
} from "../assets/data-model.mjs";
const now = Date.now(),
  row = (id, title, source = "연합뉴스", domain = "거시") => ({
    id,
    title,
    source,
    domain,
    url: `https://example.org/${id}`,
    published: now,
  });
test("publisher allowlist normalizes known URLs and excludes platforms, foreign and promotional news", () => {
  assert.equal(normalizePublisher("www.dt.co.kr"), "디지털타임스");
  assert.equal(normalizePublisher("https://biz.chosun.com/"), "조선비즈");
  assert.equal(normalizePublisher("매일경제 마켓"), "매일경제");
  const items = [
    row("valid", "반도체 수출 실적 20% 증가"),
    row("url", "삼성전자 HBM 공급 확대", "www.dt.co.kr"),
    row("v", "Samsung earnings", "Vietnam.vn"),
    row("br", "삼성전자 분석", "브런치"),
    row("premium", "반도체 공정 분석", "네이버 프리미엄콘텐츠"),
    row("wiki", "기업의 새 소식", "위키트리"),
    row("pr", "현대차 캠페인 광고 어워드 2관왕"),
    row("local", "시의원 봉사 표창 수상"),
    row("ar", "الرئيس يعلن خطة اقتصادية", "Reuters"),
    row("tr", "Türkiye için büyüme beklentisi", "Reuters"),
    row("vn", "Báo cáo của ngân hàng", "Reuters"),
    row("f", "SEC 8-K", "SEC EDGAR"),
  ];
  items.at(-1).kind = "filing";
  assert.deepEqual(
    filterNewsItems(items).map((i) => i.id),
    ["valid", "url", "f"],
  );
});
test("headline filter rejects truncated endings without discarding internal ellipses or interest-rate cuts", () => {
  for (const title of [
    "삼성전자 실적 발표⋯",
    "정부 정책을 발표하",
    "새 정책 [포",
    "실적 발표…",
  ])
    assert.equal(isCompleteHeadline(title), false, title);
  for (const title of [
    "반도체 수출 증가…실적 개선",
    "한국은행 기준금리 인하",
    "기업 실적 발표 [종합]",
  ])
    assert.equal(isCompleteHeadline(title), true, title);
  assert.equal(isSupportedLanguage("Fed cuts interest rates"), true);
});
test("concrete event clustering joins deposit offers and cross-domain tariffs, never generic verbs", () => {
  const groups = clusterSignals([
    row("a", "은행 정기예금 금리 줄줄이 인상…연 4%대 상품 속속 등장"),
    row("b", "다시 늘어난 4%대 정기예금…최고 연 4.15% 어디?"),
    row("c", "트럼프 미국 생산 없으면 관세 300% 예고", "Reuters", "정치·정책"),
    row(
      "d",
      "반도체 관세 300% 우려, 기업들 미국 생산 확대",
      "한국경제",
      "기업·주가",
    ),
    row("e", "트럼프 관세 30% 인상 예고", "연합뉴스", "정치·정책"),
    row("f", "한국 의료 개편 발표"),
    row("g", "한국 영화제 일정 발표"),
  ]);
  assert.deepEqual(
    new Set(groups.find((c) => c.item_ids.includes("a")).item_ids),
    new Set(["a", "b"]),
  );
  assert.deepEqual(
    new Set(groups.find((c) => c.item_ids.includes("c")).item_ids),
    new Set(["c", "d"]),
  );
  assert.equal(groups.find((c) => c.item_ids.includes("e")).item_ids.length, 1);
  assert.equal(groups.find((c) => c.item_ids.includes("f")).item_ids.length, 1);
});
test("macro badge obeys the mean of KOSPI and S&P at both boundaries, including stale AI sentiment", () => {
  for (const [a, b, expected] of [
    [-5, -1.4, "negative"],
    [-2, 0, "negative"],
    [2, 0, "positive"],
    [0.9, 0.9, "neutral"],
  ]) {
    const market = {
      quotes: [
        { symbol: "^KS11", price: 100, changePct: a, marketTime: now },
        { symbol: "^GSPC", price: 100, changePct: b, marketTime: now },
      ],
    };
    const raw = {
      schema_version: 2,
      mode: "gemini",
      domain_summaries: [
        {
          domain: "거시",
          summary: "시장을 분석한 내용",
          sentiment: "neutral",
          sources: [row("a", "물가 둔화")],
        },
      ],
    };
    assert.equal(
      normalizeBriefing(raw, { market, now }).domain_summaries[0].sentiment,
      expected,
    );
  }
});
test("missing analysis stays empty and stock tags require a specific issue", () => {
  const base = deriveBriefing({ now });
  assert.deepEqual(base.policy_issues, []);
  assert.deepEqual(base.synthesis_conclusion, []);
  assert.equal(base.market_regime.label, "");
  for (const s of ["산업 관련", "관련 보도", "근거 대기", "실적 관련"])
    assert.equal(cleanDriverTag(s), "");
  assert.equal(cleanDriverTag("10-Q 공시지연"), "10-Q 공시지연");
  for (const s of [
    "자동 분석 키 미설정",
    "규칙 기반 묶음",
    "근거 확인 중",
    "기사 원문에서 확인하세요",
    "AI 판정은 대기 중입니다",
  ])
    assert.equal(cleanAnalysisText(s), "");
});
test("speech board rejects calendar previews and deduplicates actual statements", () => {
  assert.equal(isSpeechHeadline("연준 주간 일정…파월 발언 예정"), false);
  const rows = [
    row("a", "연준 주간 일정…파월 발언 예정"),
    row("b", "파월 금리 인하 가능성 언급"),
    row("c", "파월 금리 인하 가능성 언급"),
  ];
  const statements = deriveStatements(rows);
  assert.equal(statements.length, 1);
  assert.equal(statements[0].sources.length, 2);
  assert.equal(statements[0].interpretation, "");
});
test("Korean particles respect final consonants without modifying unquoted words", () => {
  assert.equal(withParticle("한국", "을/를"), "한국을");
  assert.equal(withParticle("반도체", "이/가"), "반도체가");
  assert.equal(
    fixKoreanParticles("'인상'를 '한국'가 검토했다"),
    "'인상'을 '한국'이 검토했다",
  );
  assert.equal(fixKoreanParticles("아이와 경제 이야기"), "아이와 경제 이야기");
});

test("filtering stale analysis sources preserves the two-domain evidence requirement", () => {
  const good = row("good", "반도체 수출 증가", "연합뉴스", "기업·주가");
  const bad = row("bad", "반도체 정책 분석", "위키트리", "정치·정책");
  const result = normalizeBriefing(
    {
      schema_version: 2,
      mode: "gemini",
      cross_insights: [
        {
          title: "반도체 정책",
          trigger: "정책",
          channel: "수출",
          impact: "실적",
          domains: ["정치·정책", "기업·주가"],
          sources: [good, bad],
        },
      ],
    },
    { items: [good, bad], now },
  );
  assert.deepEqual(result.cross_insights, []);
});
