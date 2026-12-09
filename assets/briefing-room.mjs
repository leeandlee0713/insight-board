import {
  array,
  text,
  number,
  timestamp,
  safeURL,
  stableId,
  normalizeItems,
  normalizeMarket,
  normalizeEvents,
} from "./data-model.mjs";
import { filterNewsItems, cleanAnalysisText } from "./content-quality.mjs";
export const DESK_VERSION = 1;
export function periodChange(q, period = "day", unit = "") {
  if (!q || number(q.price) === null) return null;
  let previous = number(q.prev);
  if (period !== "day") {
    const bars = array(q.series).filter(
      (p) => Array.isArray(p) && number(p[1]) !== null,
    );
    const offset = period === "week" ? 6 : 22;
    if (bars.length < offset) return null;
    previous = bars.at(-offset)[1];
  }
  if (unit === "%")
    return previous !== null ? (q.price - previous) * 100 : null;
  if (period === "day") return number(q.changePct);
  return previous > 0 ? (q.price / previous - 1) * 100 : null;
}
export function classifyScope(title) {
  const domestic =
    /한국|국회|정부|국내|한은|기재부|금융위|산업부|코스피|원.?달러/.test(title);
  const international =
    /미국|중국|일본|유럽|트럼프|연준|파월|FOMC|관세|중동|우크라|러시아|EU|영국|ECB/.test(
      title,
    );
  return domestic && international
    ? "both"
    : international
      ? "international"
      : domestic
        ? "domestic"
        : "shared";
}
export function deriveDesk({
  items = [],
  market = {},
  config = {},
  events = [],
  editorial = {},
  now = Date.now(),
} = {}) {
  const news = normalizeItems(filterNewsItems(items)).filter(
    (i) =>
      (i.published || 0) <= now + 3600e3 &&
      now - (i.published || 0) < 7 * 86400e3,
  );
  const m = normalizeMarket(market),
    quotes = new Map(
      m.quotes
        .filter(
          (q) =>
            q.price !== null &&
            q.marketTime &&
            q.marketTime <= now + 3600e3 &&
            now - q.marketTime < 7 * 86400e3,
        )
        .map((q) => [q.symbol, q]),
    );
  const calendar = normalizeEvents(events, now);
  const topics = array(editorial.topics)
    .slice(0, 10)
    .flatMap((t) => {
      if (!t?.id || !t.title) return [];
      let pattern;
      try {
        pattern = new RegExp(t.pattern, "i");
      } catch {
        pattern = /$a/;
      }
      const related = news.filter((i) => pattern.test(i.title)).slice(0, 5);
      const quoted = array(t.quote_symbols).flatMap((symbol) => {
        const q = quotes.get(symbol);
        if (!q) return [];
        const definition = [
          ...array(config.indices),
          ...array(config.extra),
        ].find((w) => w.symbol === symbol);
        const unit = definition?.unit || q.currency || "";
        const delta = periodChange(q, "day", unit);
        return [
          {
            id: `quote:${symbol}`,
            title: `${definition?.label || q.label || symbol} ${q.price.toLocaleString("ko-KR")} ${unit}${delta !== null ? ` · 전일 대비 ${delta.toFixed(2)}${unit === "%" ? "bp" : "%"}` : ""}`,
            url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`,
            source: "Yahoo Finance",
            published: q.marketTime,
            kind: "quote",
            symbol,
          },
        ];
      });
      const eventRefs =
        t.id === "catalysts"
          ? calendar.slice(0, 3).map((e) => ({
              id: `event:${e.id}`,
              title: `${e.title} · ${e.date}`,
              url: e.url,
              source: e.source,
              published: timestamp(e.date),
              kind: "event",
            }))
          : [];
      const background = array(t.background_sources)
        .filter((s) => safeURL(s?.url))
        .map((s, i) => ({
          id: `background:${t.id}:${i}`,
          title: s.label,
          url: s.url,
          source: "배경 지식",
          kind: "background",
        }));
      // 자동으로 바뀐 화두는 배경 자료가 없으므로, 관련 기사를 못 찾으면 화두를 고를 때 쓴 기사를 출처로 남긴다.
      const picked = related.length
        ? []
        : array(t.sources)
            .filter((s) => safeURL(s?.url) && s.title)
            .slice(0, 3)
            .map((s, i) => ({
              id: `ref:${t.id}:${i}`,
              title: s.title,
              url: s.url,
              source: s.source || "기사",
              published: s.published,
              kind: "news",
            }));
      const sources = [
        ...picked,
        ...related.map((i) => ({
          ...i,
          kind: i.kind === "filing" ? "filing" : "news",
        })),
        ...quoted,
        ...eventRefs,
        ...background,
      ];
      return [
        {
          ...t,
          facts: [
            ...related.slice(0, 2).map((i) => ({
              text: i.title,
              type: i.kind === "filing" ? "공시 제목" : "보도 제목",
              source_id: i.id,
            })),
            ...quoted.slice(0, 2).map((s) => ({
              text: s.title,
              type: "최근 거래",
              source_id: s.id,
            })),
            ...eventRefs.slice(0, 2).map((s) => ({
              text: s.title,
              type: "예정 일정",
              source_id: s.id,
            })),
          ],
          sources,
          // 자동 원고가 '왜 오늘'을 새로 쓸 때 근거로 단 기사
          why_sources: array(t.sources)
            .filter((x) => safeURL(x?.url))
            .slice(0, 4),
          scope: classifyScope(related.map((i) => i.title).join(" ")),
          analysis_kind: "editorial",
          evidence_type:
            related.length || quoted.length || eventRefs.length
              ? "current"
              : "background",
        },
      ];
    });
  const times = news.map((i) => i.published).filter(Boolean);
  const signature = stableId(
    JSON.stringify({
      news: news.map((i) => [i.id, i.title, i.published]),
      quotes: [...quotes.values()].map((q) => [
        q.symbol,
        q.price,
        q.marketTime,
      ]),
      events: calendar.map((e) => [e.id, e.date]),
      editorial,
      definitions: [...array(config.indices), ...array(config.extra)],
    }),
  );
  return {
    schema_version: DESK_VERSION,
    generated_at: new Date(now).toISOString(),
    evidence_signature: signature,
    mode: "editorial",
    topics,
    coverage: {
      from: times.length ? new Date(Math.min(...times)).toISOString() : null,
      to: times.length ? new Date(Math.max(...times)).toISOString() : null,
      news_count: news.filter((i) => i.kind !== "filing").length,
      filing_count: news.filter((i) => i.kind === "filing").length,
      quote_count: quotes.size,
      window_days: 7,
    },
    market_scenarios: marketScenarios(m, now),
  };
}
// 편집자가 쓴 화두 본문(plain·judgment 등)은 그대로 두고,
// 수집 봇의 Gemini는 '오늘 새로 들어온 근거'를 한 문장(today_note)으로만 덧붙인다.
export function applyTopicAnalysis(base, response, model = "Gemini") {
  const updates = new Map(array(response?.topics).map((t) => [t?.id, t]));
  let accepted = 0;
  const topics = base.topics.map((t) => {
    const x = updates.get(t.id);
    if (!x) return t;
    const allowed = new Map(t.sources.map((s) => [s.id, s]));
    const refs = [...new Set(array(x.source_ids))].filter((id) =>
      allowed.has(id),
    );
    const note = cleanAnalysisText(x.today_note, 320);
    if (
      !note ||
      !refs.length ||
      refs.length !== new Set(array(x.source_ids)).size
    )
      return t;
    // 날짜·가격·수치는 근거 제목에 있는 것만 허용한다.
    const evidence = refs.map((id) => allowed.get(id).title).join(" ");
    const numbers =
      note.match(/\d+(?:\.\d+)?\s*(?:%|원|달러|명|조|억|배|년|월|일|bp)/g) || [];
    if (numbers.some((n) => !evidence.includes(n))) return t;
    // 숫자를 한글로 풀어 써서 숫자 검증을 피한 문장은 받지 않는다.
    if (/퍼센트|[일이삼사오육칠팔구십백천만]+\s*(?:프로|달러|배|bp)|(?:[일이삼사오육칠팔구]?[십백천])[일이삼사오육칠팔구]?\s*(?:년|개월|월|일|명|원|조|억|만)/.test(note)) return t;
    accepted++;
    return {
      ...t,
      today_note: note,
      analysis_kind: "gemini",
      model,
      analysis_source_ids: refs,
    };
  });
  return {
    ...base,
    topics,
    mode:
      accepted === topics.length ? "gemini" : accepted ? "mixed" : base.mode,
    accepted_topics: accepted,
  };
}
export function normalizeDesk(raw, context) {
  const base = deriveDesk(context);
  if (
    raw?.schema_version !== DESK_VERSION ||
    raw.evidence_signature !== base.evidence_signature
  )
    return base;
  const normalized = applyTopicAnalysis(
    base,
    {
      topics: array(raw.topics)
        .filter((t) => t.analysis_kind === "gemini")
        .map((t) => ({ ...t, source_ids: t.analysis_source_ids })),
    },
    text(raw.model) || "Gemini",
  );
  return {
    ...normalized,
    generated_at: timestamp(raw.generated_at)
      ? raw.generated_at
      : base.generated_at,
  };
}
export function marketScenarios(market, now = Date.now()) {
  const qs = new Map(
    normalizeMarket(market)
      .quotes.filter(
        (q) =>
          q.marketTime &&
          q.marketTime <= now + 3600e3 &&
          now - q.marketTime < 7 * 86400e3,
      )
      .map((q) => [q.symbol, q]),
  );
  const value = (s) => number(qs.get(s)?.changePct);
  const cases = [
    {
      id: "risk",
      title: "주식 하락과 불안 지표가 함께 움직일 때",
      symbols: ["^GSPC", "^VIX", "DX-Y.NYB"],
      observed:
        value("^GSPC") < 0 && value("^VIX") > 0 && value("DX-Y.NYB") > 0,
      plain:
        "주식이 내리고 달러와 변동성이 오르면 투자자가 위험을 줄이는지 살펴볼 이유가 생긴다. 서로 다른 거래 시점의 수치일 수 있다.",
      action:
        "같은 시간대의 움직임인지 먼저 확인하고, 감당할 손실과 빚을 이용한 투자 규모를 다시 점검한다.",
    },
    {
      id: "inflation",
      title: "유가와 장기 금리가 함께 오를 때",
      symbols: ["CL=F", "^TNX"],
      observed: value("CL=F") > 0 && value("^TNX") > 0,
      plain:
        "에너지 비용과 돈을 빌리는 비용이 동시에 오를 수 있다. 다만 원인이 물가인지 수요 회복인지는 추가 자료가 필요하다.",
      action: "운송·제조 기업의 원가와 소비자물가 발표를 함께 확인한다.",
    },
    {
      id: "growth",
      title: "주식과 원자재가 함께 약해질 때",
      symbols: ["^GSPC", "HG=F", "CL=F"],
      observed: value("^GSPC") < 0 && value("HG=F") < 0 && value("CL=F") < 0,
      plain:
        "기업 활동에 쓰는 원자재와 주식이 함께 내리면 수요 둔화를 의심해 볼 수 있다. 공급 증가나 일시적인 거래도 원인이 될 수 있다.",
      action:
        "수요가 약해졌다는 설명이 고용·생산·기업 주문 자료에서도 맞는지 확인한다.",
    },
  ];
  return cases.map((c) => ({
    ...c,
    complete: c.symbols.every((s) => value(s) !== null),
    observed: c.symbols.every((s) => value(s) !== null) && c.observed,
  }));
}
