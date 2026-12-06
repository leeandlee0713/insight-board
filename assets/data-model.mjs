// Shared, dependency-free data contract. Also used by the collector and Node tests.
export const DOMAINS = ["거시", "정치·정책", "기업·주가"];
export const SENTIMENTS = ["positive", "negative", "mixed", "neutral"];
export const array = (value) => (Array.isArray(value) ? value : []);
export const text = (value, max = 600) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
export const number = (value) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
export const safeURL = (value) => {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : "";
  } catch {
    return "";
  }
};
export const timestamp = (value) => {
  if (typeof value === "number")
    return Number.isFinite(value) && value > 0 ? value : null;
  const n = typeof value === "string" && value.trim() ? Date.parse(value) : NaN;
  return Number.isFinite(n) ? n : null;
};
export function stableId(value) {
  let h = 2166136261;
  for (const c of String(value)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
export function sourceRef(value) {
  if (!value || typeof value !== "object") return null;
  const url = safeURL(value.url),
    title = text(value.title, 240);
  if (!url || !title) return null;
  return {
    id: text(value.id, 100) || stableId(url),
    title,
    url,
    source: text(value.source, 80),
    domain: DOMAINS.includes(value.domain) ? value.domain : "기업·주가",
    published: timestamp(value.published || value.firstSeen),
  };
}
export const sourcesOf = (values) => [
  ...new Map(
    array(values)
      .map(sourceRef)
      .filter(Boolean)
      .map((s) => [s.url, s]),
  ).values(),
];
export function normalizeItems(input) {
  const rows = array(input).flatMap((value) => {
    const s = sourceRef(value);
    return s
      ? [
          {
            ...s,
            kind: value.kind === "filing" ? "filing" : "news",
            ticker: text(value.ticker, 30),
            label: text(value.label, 80),
            firstSeen: timestamp(value.firstSeen),
            excerpt: text(value.excerpt, 12000),
            content_basis: ["excerpt", "title_only"].includes(
              value.content_basis,
            )
              ? value.content_basis
              : "title_only",
            form: text(value.form, 30),
            filing_summary: value.filing_summary,
          },
        ]
      : [];
  });
  return [...new Map(rows.map((r) => [r.url, r])).values()].sort(
    (a, b) => (b.published || 0) - (a.published || 0),
  );
}
export function normalizeConfig(value) {
  const rows = (key) =>
    array(value?.[key])
      .filter((v) => v && text(v.symbol))
      .map((v) => ({
        ...v,
        symbol: text(v.symbol, 30),
        label: text(v.label, 80) || v.symbol,
      }));
  return {
    indices: rows("indices"),
    extra: rows("extra"),
    watchlist: rows("watchlist"),
  };
}
export function normalizeMarket(value) {
  return {
    updatedAt: timestamp(value?.updatedAt),
    quotes: array(value?.quotes)
      .filter((q) => q && text(q.symbol))
      .map((q) => {
        const price = number(q.price),
          high = number(q.fiftyTwoWeekHigh ?? q.fifty_two_week_high);
        const validHigh =
          high !== null && high > 0 ? Math.max(high, price || 0) : null;
        return {
          ...q,
          symbol: text(q.symbol, 30),
          label: text(q.label, 80),
          price,
          changePct: number(q.changePct),
          currency: text(q.currency, 8),
          marketTime: timestamp(q.marketTime),
          fetchedAt: timestamp(q.fetchedAt || value.updatedAt),
          stale: q.stale === true,
          fiftyTwoWeekHigh: validHigh,
          drawdownPct:
            price !== null && price >= 0 && validHigh
              ? (price / validHigh - 1) * 100
              : null,
          series: array(q.series)
            .filter(
              (p) =>
                Array.isArray(p) &&
                timestamp(p[0]) &&
                number(p[1]) !== null &&
                p[1] > 0,
            )
            .map((p) => [timestamp(p[0]), p[1]]),
        };
      }),
  };
}
const STOP = new Set(
  "기자 뉴스 오늘 관련 대해 위해 지난 이번 올해 내년 발표 전망 예정 최대 최고 속보 단독 종합 마감 하락 상승 경제 시장 the a of to in and for on".split(
    " ",
  ),
);
const titleCore = (value) =>
  text(value, 300)
    .toLowerCase()
    .replace(/\[[^\]]*\]|【[^】]*】/g, " ")
    .replace(/[^가-힣a-z0-9%]+/g, " ")
    .trim();
const tokens = (value) =>
  new Set(
    titleCore(value)
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOP.has(w)),
  );
const grams = (value) => {
  const s = titleCore(value).replace(/\s/g, "");
  return new Set(
    Array.from({ length: Math.max(0, s.length - 2) }, (_, i) =>
      s.slice(i, i + 3),
    ),
  );
};
const titleFeatures = (value) => ({
  core: titleCore(value),
  tokens: tokens(value),
  grams: grams(value),
  percentages: text(value).match(/\d+(?:\.\d+)?\s*%/g) || [],
});
function featureSimilarity(a, b) {
  if (!a.core || !b.core) return 0;
  if (a.core === b.core) return 1;
  if (
    a.percentages.length &&
    b.percentages.length &&
    !a.percentages.some((n) => b.percentages.includes(n))
  )
    return 0;
  const shared = [...a.tokens].filter((t) => b.tokens.has(t)).length;
  const gs = [...a.grams].filter((g) => b.grams.has(g)).length;
  const dice = (2 * gs) / (a.grams.size + b.grams.size || 1),
    overlap = shared / (Math.min(a.tokens.size, b.tokens.size) || 1);
  return Math.max(dice, shared >= 3 ? overlap * 0.78 + dice * 0.22 : 0);
}
export function titleSimilarity(a, b) {
  return featureSimilarity(titleFeatures(a), titleFeatures(b));
}
export function clusterSignals(input, domains = DOMAINS) {
  const rows = normalizeItems(input).filter(
    (i) => i.kind !== "filing" && domains.includes(i.domain),
  );
  const clusters = [],
    features = new Map(rows.map((r) => [r.id, titleFeatures(r.title)]));
  for (const item of rows) {
    const group = clusters.find(
      (c) =>
        c.domain === item.domain &&
        Math.abs((c.representative.published || 0) - (item.published || 0)) <=
          48 * 3600e3 &&
        featureSimilarity(
          features.get(c.representative.id),
          features.get(item.id),
        ) >= 0.68,
    );
    if (group) {
      group.related.push(item);
      group.item_ids.push(item.id);
    } else
      clusters.push({
        id: `cluster-${stableId(item.domain + item.url)}`,
        domain: item.domain,
        title: item.title,
        representative: item,
        related: [],
        item_ids: [item.id],
        method: "title_similarity",
      });
  }
  return clusters;
}
export function normalizeEvents(input, now = Date.now()) {
  return array(input?.events || input)
    .flatMap((e) => {
      if (
        !e ||
        !text(e.title) ||
        !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(e.date || "") ||
        !safeURL(e.url)
      )
        return [];
      const when = timestamp(e.end_date || e.date),
        begin = timestamp(e.date);
      if (!when || !begin || when < begin || when - now > 370 * 86400e3)
        return [];
      const timed = e.date_precision === "time" || e.date.includes("T");
      let zone =
        e.time_zone === "미국 현지일"
          ? "America/New_York"
          : text(e.time_zone) || "Asia/Seoul";
      let parts;
      try {
        parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(now);
      } catch {
        zone = "Asia/Seoul";
        parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(now);
      }
      if (timed) {
        // Timestamp events need an explicit offset; never infer the machine's timezone.
        if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(e.date) || when < now) return [];
      } else {
        const endDay = (e.end_date || e.date).slice(0, 10);
        const localDay = ["year", "month", "day"]
          .map((k) => parts.find((p) => p.type === k).value)
          .join("-");
        if (
          new Date(begin).toISOString().slice(0, 10) !== e.date ||
          new Date(when).toISOString().slice(0, 10) !== endDay ||
          endDay < localDay
        )
          return [];
      }
      return [
        {
          id: text(e.id) || stableId(e.title + e.date),
          title: text(e.title, 100),
          date: e.date,
          end_date: text(e.end_date, 35),
          time_zone: zone,
          date_precision: timed ? "time" : "day",
          source: text(e.source, 80),
          url: safeURL(e.url),
          note: text(e.note, 180),
          domain: DOMAINS.includes(e.domain) ? e.domain : "거시",
          status: "scheduled",
        },
      ];
    })
    .sort((a, b) => timestamp(a.date) - timestamp(b.date))
    .slice(0, 12);
}
const THEMES = [
  {
    id: "trade",
    label: "관세·통상",
    test: /관세|무역|수출규제|수출 통제|tariff/i,
  },
  {
    id: "monetary",
    label: "통화정책",
    test: /연준|파월|한국은행|기준금리|FOMC|금리 인[상하]/i,
  },
  {
    id: "chips",
    label: "반도체 지원",
    test: /반도체.*(법|지원|세액)|세액공제|CHIPS/i,
  },
  { id: "fiscal", label: "재정·입법", test: /예산|국회|법안|추경|재정|세법/ },
  {
    id: "geopolitics",
    label: "지정학·에너지",
    test: /중동|전쟁|휴전|제재|이란|러시아|OPEC|유가/i,
  },
];
export function derivePolicies(items) {
  const rows = normalizeItems(items).filter((i) =>
    ["거시", "정치·정책"].includes(i.domain),
  );
  return THEMES.flatMap((t) => {
    const refs = rows.filter((i) => t.test.test(i.title)).slice(0, 4);
    if (!refs.length) return [];
    return [
      {
        id: t.id,
        label: t.label,
        stage: "unknown",
        summary: refs[0].title,
        beneficiaries: [],
        adversely_affected: [],
        sources: sourcesOf(refs),
        analysis_kind: "rule",
        note: "원문에서 진행 단계와 산업 영향을 확인하세요.",
      },
    ];
  });
}
export function deriveStatements(items) {
  const actors = [
    ["연준·파월", /파월|연준|Federal Reserve|FOMC/i],
    ["미국 행정부·트럼프", /트럼프|백악관|미국 대통령/],
    ["국회·한국 정부", /국회|정부|기재부|기획재정부|산업부|한국은행/],
  ];
  return normalizeItems(items)
    .filter((i) =>
      /발언|밝[혔힌]|말[했하]|강조|경고|시사|촉구|언급|성명|기자회견|statement/i.test(
        i.title,
      ),
    )
    .flatMap((i) => {
      const actor = actors.find(([, test]) => test.test(i.title));
      return actor
        ? [
            {
              id: `statement-${i.id}`,
              actor: actor[0],
              statement: i.title,
              interpretation:
                "기사 제목에서 포착한 발언입니다. 발언 전문과 시장 영향을 원문에서 확인하세요.",
              direct_quote: false,
              analysis_kind: "rule",
              sources: sourcesOf([i]),
            },
          ]
        : [];
    })
    .slice(0, 12);
}
export function relatedItems(items, company) {
  const needles = [
    company.label,
    company.symbol,
    ...array(company.aliases),
  ].filter(Boolean);
  return normalizeItems(items).filter(
    (i) =>
      i.ticker === company.symbol ||
      needles.some(
        (n) =>
          n.length >= 2 &&
          (/[A-Za-z]/.test(n) && !/[가-힣]/.test(n)
            ? new RegExp(
                `(?:^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z])`,
                "i",
              ).test(i.title)
            : i.title.includes(n)),
      ),
  );
}
export function deriveStockInsights(items, watchlist) {
  return array(watchlist).map((w) => {
    const related = relatedItems(items, w)
      .filter((i) => i.kind !== "filing")
      .slice(0, 2);
    const title = related[0]?.title || "";
    const tag = !title
      ? "근거 대기"
      : /실적|영업이익|매출/.test(title)
        ? "실적 관련"
        : /관세|규제|제재/.test(title)
          ? "정책 관련"
          : /HBM|반도체|GPU|AI/.test(title)
            ? "산업 관련"
            : /투자|설비|공장/.test(title)
              ? "투자 관련"
              : "관련 보도";
    return {
      symbol: w.symbol,
      driver_tag: tag,
      summary: title || "최근 관련 기사를 확보하지 못했습니다.",
      sources: sourcesOf(related),
      analysis_kind: "rule",
      note: "관련 보도 주제이며 주가 변동의 원인으로 확정하지 않습니다.",
    };
  });
}
export function fallbackFiling(item) {
  return {
    item_id: item.id,
    ticker: item.ticker,
    summary: `${item.title} 제출. 공시 내용과 주가 영향은 원문 확인이 필요합니다.`,
    sentiment: "unknown",
    content_basis: item.content_basis === "excerpt" ? "excerpt" : "title_only",
    analysis_kind: "rule",
    sources: sourcesOf([item]),
  };
}
export function deriveBriefing({
  items = [],
  market = {},
  config = {},
  events = [],
  now = Date.now(),
} = {}) {
  const rows = normalizeItems(items),
    cfg = normalizeConfig(config),
    m = normalizeMarket(market);
  const fresh = rows.filter(
    (i) =>
      now - (i.published || i.firstSeen || 0) <= 36 * 3600e3 &&
      (i.published || 0) <= now + 3600e3,
  );
  const q = new Map(m.quotes.map((q) => [q.symbol, q]));
  const equities = ["^KS11", "^GSPC"]
    .map((s) => q.get(s))
    .filter(
      (v) =>
        v?.changePct !== null &&
        v?.changePct !== undefined &&
        v.marketTime &&
        now - v.marketTime < 7 * 86400e3,
    );
  const state =
    equities.length < 2
      ? "unknown"
      : equities.every((v) => v.changePct < -0.5)
        ? "risk_off"
        : equities.every((v) => v.changePct > 0.5)
          ? "risk_on"
          : "mixed";
  const labels = {
    risk_off: "Risk-Off · 주가지수 동반 하락",
    risk_on: "Risk-On · 주가지수 동반 상승",
    mixed: "혼조 · 지수별 흐름 분화",
    unknown: "판단 대기 · 시장 근거 부족",
  };
  const macro =
    equities.length === 2
      ? equities
          .map(
            (v) =>
              `${v.label || v.symbol} ${v.changePct >= 0 ? "+" : ""}${v.changePct.toFixed(2)}%`,
          )
          .join(" · ")
      : "주요 지수의 최신 시세를 확인 중입니다.";
  const domains = DOMAINS.map((domain) => {
    const candidates = fresh.filter(
      (i) => i.domain === domain && i.kind !== "filing",
    );
    const relevant = candidates.filter((i) =>
      THEMES.some((t) => t.test.test(i.title)),
    );
    const src = [
      ...new Map([...relevant, ...candidates].map((i) => [i.id, i])).values(),
    ].slice(0, 2);
    return {
      domain,
      summary:
        domain === "거시" && equities.length === 2
          ? macro
          : src[0]?.title || "최근 확인된 시그널이 없습니다.",
      sentiment: "neutral",
      sources: sourcesOf(src),
      analysis_kind: "rule",
    };
  });
  const byTheme = new Map();
  fresh
    .filter((i) => i.kind !== "filing")
    .forEach((item) => {
      THEMES.filter((t) => t.test.test(item.title)).forEach((t) => {
        if (!byTheme.has(t.id)) byTheme.set(t.id, { ...t, items: [] });
        byTheme.get(t.id).items.push(item);
      });
    });
  const cross = [...byTheme.values()]
    .filter((t) => new Set(t.items.map((i) => i.domain)).size >= 2)
    .slice(0, 5)
    .map((t) => {
      const selected = DOMAINS.flatMap((d) =>
        t.items.filter((i) => i.domain === d).slice(0, 2),
      );
      return {
        id: `cross-${t.id}`,
        title: `${t.label}, 여러 영역의 보도 연결`,
        domains: [...new Set(selected.map((i) => i.domain))],
        trigger: selected[0].title,
        channel: `${[...new Set(selected.map((i) => i.domain))].join(" · ")}에서 같은 주제의 보도가 포착됐습니다.`,
        impact:
          "인과관계와 시장 영향은 아직 분석되지 않았습니다. 연결된 원문을 비교하세요.",
        summary:
          "공통 주제로 묶은 근거 목록입니다. 자동 인과 분석이 완료되면 전이 경로와 영향을 보여줍니다.",
        affected_tickers: cfg.watchlist
          .filter((w) => relatedItems(selected, w).length)
          .map((w) => w.symbol),
        sentiment: "neutral",
        sources: sourcesOf(selected),
        analysis_kind: "rule",
      };
    });
  return {
    schema_version: 2,
    briefing_id: `brf-${new Date(now).toISOString().replace(/\D/g, "").slice(0, 12)}`,
    generated_at: new Date(now).toISOString(),
    mode: "rule",
    item_count: fresh.length,
    market_snapshot: m.quotes.map(({ symbol, label, price, changePct }) => ({
      symbol,
      label,
      price,
      changePct,
    })),
    market_regime: {
      state,
      label: labels[state],
      summary:
        "주요 지수의 등락 방향을 기준으로 분류했습니다. 정책·기업 요인을 종합한 AI 판정은 대기 중입니다.",
      quote_symbols: equities.map((v) => v.symbol),
      sources: [],
      analysis_kind: "rule",
    },
    synthesis_conclusion: [
      {
        text: macro,
        sources: [],
        quote_symbols: equities.map((v) => v.symbol),
      },
      {
        text: fresh.length
          ? `최근 36시간 시그널 ${fresh.length}건에서 정책·거시·기업의 연결 고리를 확인합니다.`
          : "최근 36시간의 기사·공시 근거를 아직 확보하지 못했습니다.",
        sources: [],
        quote_symbols: [],
      },
      {
        text: "최종 인과 분석은 대기 중입니다. 가격 움직임과 기사 동시 보도를 원인·결과로 단정하지 않습니다.",
        sources: [],
        quote_symbols: [],
      },
    ],
    domain_summaries: domains,
    cross_insights: cross,
    top_insights: cross,
    upcoming_events: normalizeEvents(events, now),
    policy_issues: derivePolicies(fresh),
    clustered_signals: clusterSignals(rows),
    statements: deriveStatements(fresh),
    stock_insights: deriveStockInsights(fresh, cfg.watchlist),
    filing_summaries: rows
      .filter((i) => i.kind === "filing")
      .map(fallbackFiling),
  };
}
export function normalizeBriefing(input, context = {}) {
  const base = deriveBriefing(context),
    b =
      input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const refs = sourcesOf;
  const kind = (x) =>
    ["gemini", "rule", "legacy"].includes(x?.analysis_kind)
      ? x.analysis_kind
      : b.schema_version === 2
        ? b.mode === "gemini"
          ? "gemini"
          : "rule"
        : "legacy";
  const crossInput = Array.isArray(b.cross_insights)
    ? b.cross_insights
    : b.top_insights;
  const cross = array(crossInput)
    .filter((x) => x && text(x.title))
    .map((x) => ({
      id: text(x.id) || stableId(x.title),
      title: text(x.title, 120),
      domains: array(x.domains).filter((d) => DOMAINS.includes(d)),
      trigger: text(x.trigger) || "기사 원문에서 촉발 요인을 확인하세요.",
      channel: text(x.channel) || text(x.summary),
      impact:
        text(x.impact) || "구버전 분석에는 영향이 별도 구분돼 있지 않습니다.",
      summary: text(x.summary),
      affected_tickers: array(x.affected_tickers).filter(
        (t) => typeof t === "string",
      ),
      sentiment: SENTIMENTS.includes(x.sentiment) ? x.sentiment : "neutral",
      sources: refs(x.sources),
      analysis_kind: kind(x),
    }))
    .filter((x) => x.sources.length);
  const domains = DOMAINS.map((d) => {
    const x = array(b.domain_summaries).find((v) => v?.domain === d);
    return x && text(x.summary)
      ? {
          domain: d,
          summary: text(x.summary, 240),
          sentiment: SENTIMENTS.includes(x.sentiment) ? x.sentiment : "neutral",
          sources: refs(x.sources),
          analysis_kind: kind(x),
        }
      : base.domain_summaries.find((v) => v.domain === d);
  });
  const validRegime = b.market_regime && text(b.market_regime.label);
  const synthesis = array(b.synthesis_conclusion)
    .flatMap((x) =>
      typeof x === "string"
        ? [{ text: text(x), sources: [], quote_symbols: [] }]
        : x && text(x.text)
          ? [
              {
                text: text(x.text),
                sources: refs(x.sources),
                quote_symbols: array(x.quote_symbols).filter(
                  (s) => typeof s === "string",
                ),
              },
            ]
          : [],
    )
    .slice(0, 3);
  const policies = array(b.policy_issues).flatMap((x) =>
    x && text(x.label) && refs(x.sources).length
      ? [
          {
            id: text(x.id) || stableId(x.label),
            label: text(x.label, 80),
            stage: ["statement", "proposed", "passed", "implemented"].includes(
              x.stage,
            )
              ? x.stage
              : "unknown",
            summary: text(x.summary),
            beneficiaries: array(x.beneficiaries)
              .filter((s) => typeof s === "string")
              .slice(0, 4),
            adversely_affected: array(x.adversely_affected)
              .filter((s) => typeof s === "string")
              .slice(0, 4),
            sources: refs(x.sources),
            analysis_kind: kind(x),
            note: text(x.note),
          },
        ]
      : [],
  );
  const statements = array(b.statements).flatMap((x) =>
    x && text(x.actor) && text(x.statement) && refs(x.sources).length
      ? [
          {
            id: text(x.id) || stableId(x.statement),
            actor: text(x.actor, 80),
            statement: text(x.statement),
            interpretation: text(x.interpretation),
            sources: refs(x.sources),
            direct_quote: false,
            analysis_kind: kind(x),
          },
        ]
      : [],
  );
  const stocks = array(b.stock_insights).flatMap((x) =>
    x && text(x.symbol) && refs(x.sources).length
      ? [
          {
            symbol: text(x.symbol, 30),
            driver_tag:
              [...text(x.driver_tag)].slice(0, 10).join("") || "관련 보도",
            summary: text(x.summary),
            sources: refs(x.sources),
            analysis_kind: kind(x),
            note: text(x.note),
          },
        ]
      : [],
  );
  const filings = array(b.filing_summaries).flatMap((x) =>
    x && text(x.item_id) && text(x.summary) && refs(x.sources).length
      ? [
          {
            item_id: x.item_id,
            ticker: text(x.ticker),
            summary: text(x.summary),
            content_basis:
              x.content_basis === "excerpt" ? "excerpt" : "title_only",
            sentiment:
              x.content_basis === "excerpt" && SENTIMENTS.includes(x.sentiment)
                ? x.sentiment
                : "unknown",
            analysis_kind: x.analysis_kind === "gemini" ? "gemini" : "rule",
            sources: refs(x.sources),
          },
        ]
      : [],
  );
  return {
    ...base,
    briefing_id: text(b.briefing_id) || base.briefing_id,
    generated_at: timestamp(b.generated_at)
      ? new Date(timestamp(b.generated_at)).toISOString()
      : null,
    mode: b.mode === "gemini" ? "gemini" : "rule",
    schema_version: b.schema_version || 1,
    item_count: number(b.item_count) ?? base.item_count,
    market_regime: validRegime
      ? {
          state: [
            "risk_on",
            "risk_off",
            "mixed",
            "neutral",
            "unknown",
          ].includes(b.market_regime.state)
            ? b.market_regime.state
            : "unknown",
          label: text(b.market_regime.label, 100),
          summary: text(b.market_regime.summary),
          sources: refs(b.market_regime.sources),
          quote_symbols: array(b.market_regime.quote_symbols).filter(
            (s) => typeof s === "string",
          ),
          analysis_kind: kind(b.market_regime),
        }
      : base.market_regime,
    synthesis_kind:
      b.synthesis_kind === "gemini" && synthesis.length === 3
        ? "gemini"
        : "rule",
    synthesis_conclusion: [
      ...synthesis,
      ...base.synthesis_conclusion.slice(synthesis.length),
    ].slice(0, 3),
    domain_summaries: domains,
    cross_insights: cross.length ? cross : base.cross_insights,
    upcoming_events: normalizeEvents(
      [...array(b.upcoming_events), ...base.upcoming_events],
      context.now || Date.now(),
    ).filter((e, i, a) => a.findIndex((v) => v.id === e.id) === i),
    policy_issues: policies.length ? policies : base.policy_issues,
    statements: statements.length ? statements : base.statements,
    stock_insights: base.stock_insights.map(
      (x) => stocks.find((s) => s.symbol === x.symbol) || x,
    ),
    filing_summaries: base.filing_summaries.map(
      (x) => filings.find((f) => f.item_id === x.item_id) || x,
    ),
    // Rebuild from item identities; do not trust stale AI cluster counts or invented URLs.
    clustered_signals: base.clustered_signals,
  };
}
