import {
  array,
  text,
  number,
  safeURL,
  timestamp,
  normalizeItems,
  normalizeMarket,
  normalizeConfig,
  normalizeBriefing,
  relatedItems,
} from "./data-model.mjs";

const $ = (s) => document.querySelector(s);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (v, digits = 2) =>
  number(v) === null
    ? "—"
    : v.toLocaleString("ko-KR", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
const change = (v) =>
  number(v) === null ? "—" : `${v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}${fmt(v)}%`;
const direction = (v) =>
  number(v) === null || v === 0 ? "flat" : v > 0 ? "up" : "down";
const datetime = (v) =>
  timestamp(v)
    ? new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(timestamp(v)) + " KST"
    : "시각 미확인";
const empty = (message, detail = "") =>
  `<div class="empty"><p>${esc(message)}</p>${detail ? `<small>${esc(detail)}</small>` : ""}</div>`;
const link = (url, label, cls = "") =>
  safeURL(url)
    ? `<a class="${esc(cls)}" href="${esc(safeURL(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>`
    : `<span>${esc(label)}</span>`;
const provenance = (kind) =>
  `<span class="badge analysis-${esc(kind)}">${kind === "gemini" ? "AI 분석" : kind === "legacy" ? "기존 분석" : "규칙 기반"}</span>`;
const sentiment = (v) =>
  `<span class="badge sentiment-${esc(v)}">${{ positive: "긍정", negative: "부정", mixed: "혼재", neutral: "중립" }[v] || "판단 보류"}</span>`;
const sources = (input) => {
  const rows = array(input).filter((r) => r && typeof r === "object");
  return rows.length
    ? `<details class="sources"><summary>근거 ${rows.length}건</summary><ul>${rows.map((r) => `<li>${link(r.url, r.title || r.label || r.source || "원문")} ${r.source ? `<small>${esc(r.source)}</small>` : ""}</li>`).join("")}</ul></details>`
    : "";
};
const heading = (n, title, note = "", extra = "") =>
  `<div class="section-heading"><div><span class="section-number">${esc(n)}</span><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ""}</div>${extra}</div>`;
const quoteNote = (q) =>
  q
    ? `${q.stale ? "최근 수집 실패 · 보관 시세" : "최근 수집 시세"} · ${datetime(q.marketTime)}`
    : "시세 미수집";
const missing = [];
async function load(path, fallback) {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw Error(r.status);
    return await r.json();
  } catch {
    missing.push(path);
    return fallback;
  }
}
const [rawConfig, rawMarket, rawItems, rawBriefing, rawWiki, events, status] =
  await Promise.all([
    load("config.json", {}),
    load("data/market.json", {}),
    load("data/items.json", []),
    load("data/briefing.json", {}),
    load("data/wiki.json", {}),
    load("data/events.json", []),
    load("data/status.json", {}),
  ]);
const config = normalizeConfig(rawConfig),
  market = normalizeMarket(rawMarket),
  items = normalizeItems(rawItems);
const briefing = normalizeBriefing(rawBriefing, {
  config,
  market,
  items,
  events,
});
const categories = array(rawWiki?.categories).filter(
  (c) => c && text(c.id) && text(c.label),
);
const quotes = new Map(market.quotes.map((q) => [q.symbol, q]));
const stockInsight = (symbol) =>
  briefing.stock_insights.find((s) => s.symbol === symbol);
const filingSummary = (id) =>
  briefing.filing_summaries.find((f) => f.item_id === id);
const filingsFor = (symbol) =>
  items.filter((i) => i.kind === "filing" && i.ticker === symbol);
const tabs = ["overview", "current", "stocks", "wiki"];
let route, lastView, lastSymbol, dialogOpener;
function readRoute() {
  const [view, query] = location.hash.slice(1).split("?");
  return {
    view: tabs.includes(view) ? view : "overview",
    params: new URLSearchParams(query),
  };
}
function go(view, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const hash = `#${view}${qs.size ? "?" + qs : ""}`;
  if (location.hash === hash) render();
  else location.hash = hash;
}
function setParam(key, value) {
  go(route.view, { ...Object.fromEntries(route.params), [key]: value });
}
function spark(q, large = false) {
  const values = array(q?.series)
    .map((p) => p[1])
    .filter((v) => number(v) !== null);
  if (values.length < 2) return `<span class="muted">차트 대기</span>`;
  const w = large ? 460 : 100,
    h = large ? 100 : 24,
    min = Math.min(...values),
    max = Math.max(...values),
    span = max - min || 1;
  const path = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${((i / (values.length - 1)) * (w - 4) + 2).toFixed(2)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(2)}`,
    )
    .join(" ");
  return `<svg class="spark ${large ? "spark-large" : ""} ${direction(values.at(-1) - values[0])}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(q?.label || q?.symbol)} 최근 1개월 가격 추이"><path d="${path}" fill="none" stroke="currentColor" stroke-width="${large ? 2 : 1.5}" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderOverview() {
  const r = briefing.market_regime;
  return `<div class="page-intro"><p class="eyebrow">The daily synthesis</p><h2>오늘의 시장, 하나의 맥락으로</h2><p>가격의 움직임에서 정책의 경로까지. 확인된 사실과 분석을 구분해 읽으세요.</p></div>
  <section class="regime-card"><div class="regime-top"><span class="eyebrow">시장 국면</span>${provenance(r.analysis_kind)}</div><h3 class="regime-title">${esc(r.label)}</h3><p class="regime-description">${esc(r.summary)}</p>${sources(r.sources)}<div class="synthesis"><div class="synthesis-label">종합 결론 ${provenance(briefing.synthesis_kind)}</div><ol>${briefing.synthesis_conclusion.map((x) => `<li><p>${esc(x.text)}</p>${sources(x.sources)}</li>`).join("")}</ol></div></section>
  <div class="domain-grid">${briefing.domain_summaries.map((d, i) => `<button type="button" class="domain-card" data-domain-link="${esc(d.domain)}"><span class="domain-top"><span>${["거시경제", "정치·시사", "주식·기업"][i]}</span>${sentiment(d.sentiment)}</span><strong>${esc(d.summary)}</strong><span class="card-bottom">${provenance(d.analysis_kind)}<span>자세히 보기 →</span></span></button>`).join("")}</div>
  <section>${heading("01", "핵심 시장 지표", "거래소별 최근 시세 · 등락률은 전일 종가 대비")}<div class="kpi-grid">${
    config.indices
      .map((w) => {
        const q = quotes.get(w.symbol);
        return `<article class="kpi"><h3>${esc(w.label)}</h3><div class="kpi-value">${fmt(q?.price)} <small>${esc(w.unit)}</small></div><div class="kpi-delta ${direction(q?.changePct)}">${change(q?.changePct)}</div>${spark(q)}<small class="quote-time">${esc(quoteNote(q))}</small></article>`;
      })
      .join("") || empty("지표 설정을 불러오지 못했습니다.")
  }</div></section>
  <div class="overview-columns"><section>${heading("02", "교차 인사이트", "촉발 → 전이 경로 → 시장 영향")}<div class="cross-list">${
    briefing.cross_insights
      .map(
        (c, i) =>
          `<article class="cross-card"><div class="card-meta"><span>${esc(c.domains.join(" × "))}</span>${provenance(c.analysis_kind)}</div><h3>${esc(c.title)}</h3><ol class="causal-chain">${[
            ["촉발", "Trigger", c.trigger],
            ["전이 경로", "Channel", c.channel],
            ["시장 영향", "Impact", c.impact],
          ]
            .map(
              ([a, b, v]) =>
                `<li><span class="step-label">${a} <small>${b}</small></span><p>${esc(v)}</p></li>`,
            )
            .join("")}</ol>${sources(c.sources)}${
            c.affected_tickers.length
              ? `<div class="ticker-links">${c.affected_tickers
                  .filter((s) => config.watchlist.some((w) => w.symbol === s))
                  .map(
                    (s) =>
                      `<button type="button" class="chip" data-symbol="${esc(s)}">${esc(s)} →</button>`,
                  )
                  .join("")}</div>`
              : ""
          }</article>`,
      )
      .join("") ||
    empty(
      "교차 분석에 필요한 근거를 모으고 있습니다.",
      "서로 다른 두 영역의 근거가 확보되면 연결 경로가 표시됩니다.",
    )
  }</div></section>
  <aside>${heading("03", "다가오는 일정", "공식 일정 기준 · 변경 가능")}<ol class="timeline">${briefing.upcoming_events.map((e) => `<li><time datetime="${esc(e.date)}">${esc(e.date_precision === "time" ? datetime(e.date) : e.date + (e.end_date ? " ~ " + e.end_date.slice(5) : "") + " · " + ({ "America/New_York": "미 동부 현지일", "Asia/Seoul": "한국 현지일", UTC: "UTC 기준일" }[e.time_zone] || "원문 현지일"))}</time><h3>${esc(e.title)}</h3><p>${esc(e.note)}</p>${link(e.url, e.source || "공식 일정")}</li>`).join("") || `<li>${empty("확인된 예정 일정이 없습니다.", "공식 캘린더를 확인하고 일정 데이터를 갱신하세요.")}</li>`}</ol><div class="calendar-links">${link("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", "연준 일정")} ${link("https://www.bls.gov/schedule/", "미국 경제지표 일정")}</div><div class="reading-note"><span class="eyebrow">읽는 방법</span><p>촉발은 확인된 사건, 전이 경로와 시장 영향은 검증할 해석입니다. ‘규칙 기반’ 카드는 공통 주제의 기사 연결을 보여줍니다.</p></div></aside></div>`;
}
function newsFeed(domains) {
  const clusters = briefing.clustered_signals.filter((c) =>
    domains.includes(c.domain),
  );
  return `<p class="feed-count">기사 ${clusters.reduce((s, c) => s + c.item_ids.length, 0)}건 → 이슈 ${clusters.length}개 <span>제목 유사도 · 같은 영역 · 48시간 내 비교</span></p><div class="news-feed">${clusters.map((c) => `<article class="news-item"><div class="card-meta"><span class="badge">${esc(c.domain)}</span><span>${esc(c.representative.source)} · ${datetime(c.representative.published)}</span></div><h3>${link(c.representative.url, c.representative.title)}</h3>${c.related.length ? `<details class="related-news"><summary>+${c.related.length}건 관련 기사</summary><ul>${c.related.map((r) => `<li>${link(r.url, r.title)}<small>${esc(r.source)} · ${datetime(r.published)}</small></li>`).join("")}</ul></details>` : ""}</article>`).join("") || empty("이 조건에 해당하는 기사가 없습니다.")}</div>`;
}
function renderCurrent() {
  const domain = ["macro", "policy"].includes(route.params.get("domain"))
    ? route.params.get("domain")
    : "all";
  const actor = route.params.get("actor") || "";
  const statements = briefing.statements.filter(
    (s) => !actor || s.actor === actor,
  );
  const stages = {
    statement: "발언",
    proposed: "발의",
    passed: "통과",
    implemented: "시행",
    unknown: "단계 미확인",
  };
  return `<div class="page-intro"><p class="eyebrow">Policy & macro</p><h2>정책은 어떻게 시장에 전해질까</h2><p>정치·통상·입법·지정학의 변화와 산업에 미칠 영향을 추적합니다.</p></div>
  <section>${heading("01", "핵심 정책·이슈 트래커", "진행 단계와 수혜·부담 산업을 함께 확인")}<div class="policy-tags">${briefing.policy_issues.map((p, i) => `<button type="button" class="chip" data-policy="policy-${i}">${esc(p.label)} <span>${stages[p.stage]}</span></button>`).join("")}</div><div class="policy-grid">${briefing.policy_issues.map((p, i) => `<article id="policy-${i}" class="policy-card" tabindex="-1"><div class="card-meta"><span class="badge">${stages[p.stage]}</span>${provenance(p.analysis_kind)}</div><h3>${esc(p.label)}</h3><p>${esc(p.summary)}</p><dl class="industry-effects"><div><dt>수혜 가능</dt><dd>${esc(p.beneficiaries.join(" · ") || "근거 확인 중")}</dd></div><div><dt>부담 가능</dt><dd>${esc(p.adversely_affected.join(" · ") || "근거 확인 중")}</dd></div></dl>${sources(p.sources)}</article>`).join("") || empty("확인된 정책 이슈가 없습니다.")}</div></section>
  <section>${heading("02", "주요 인물·기관 발언", "직접 인용이 아닌 원문 기반 요약", `<label class="select-label">발언 주체 <select id="actor-filter" data-filter="actor"><option value="">전체</option>${[...new Set(briefing.statements.map((s) => s.actor))].map((a) => `<option value="${esc(a)}" ${actor === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>`)}<div class="statement-grid">${statements.map((s) => `<article class="statement-card"><div class="card-meta"><strong>${esc(s.actor)}</strong>${provenance(s.analysis_kind)}</div><h3>${esc(s.statement)}</h3><p class="interpretation"><span>시장 해석</span>${esc(s.interpretation)}</p>${sources(s.sources)}</article>`).join("") || empty("이 주체의 확인된 발언이 없습니다.")}</div></section>
  <section>${heading("03", "시사·거시 시그널", "같은 주제의 기사를 묶어 노이즈를 줄였습니다.")}<div class="segmented" aria-label="기사 영역">${[
    ["all", "전체"],
    ["macro", "거시"],
    ["policy", "정치·정책"],
  ]
    .map(
      ([id, label]) =>
        `<button type="button" id="filter-${id}" data-news-domain="${id}" aria-pressed="${domain === id}">${label}</button>`,
    )
    .join(
      "",
    )}</div>${newsFeed(domain === "macro" ? ["거시"] : domain === "policy" ? ["정치·정책"] : ["거시", "정치·정책"])}</section>`;
}
function stockDetail(symbol) {
  const w = config.watchlist.find((w) => w.symbol === symbol);
  if (!w) return "";
  const q = quotes.get(symbol),
    driver = stockInsight(symbol),
    filings = filingsFor(symbol);
  const news = relatedItems(items, w)
    .filter((i) => i.kind !== "filing")
    .slice(0, 4);
  const badge = {
    positive: "호재",
    negative: "악재",
    mixed: "혼재",
    neutral: "중립",
    unknown: "판단 보류",
  };
  return `<section id="stock-detail" class="stock-detail" tabindex="-1" aria-label="${esc(w.label)} 상세"><div class="detail-heading"><div><p class="eyebrow">${esc(symbol)} · 기업 상세</p><h3>${esc(w.label)}</h3></div><button type="button" class="text-button" data-close-stock>닫기 ×</button></div><div class="detail-columns"><div><div class="detail-price">${fmt(q?.price)} <small>${esc(q?.currency)}</small> <span class="${direction(q?.changePct)}">${change(q?.changePct)}</span></div><p class="muted small">${esc(quoteNote(q))}</p>${spark(q, true)}<p class="small">52주 고가 ${fmt(q?.fiftyTwoWeekHigh)} · 고점 대비 ${q?.drawdownPct === null || !q ? "—" : fmt(q.drawdownPct) + "%"}</p><h4>가격 움직임의 단서 ${provenance(driver?.analysis_kind)}</h4><p>${esc(driver?.summary || "최근 관련 근거가 없습니다.")}</p><p class="muted small">${esc(driver?.note)}</p>${sources(driver?.sources)}${news.length ? `<h4>관련 뉴스</h4><ul class="compact-list">${news.map((n) => `<li>${link(n.url, n.title)}</li>`).join("")}</ul>` : ""}</div><div><h4 class="first-heading">공시 한 줄 브리핑 <span class="muted">${filings.length}건</span></h4><p class="small muted">본문 발췌를 확보한 공시만 AI가 해석합니다.</p><div class="filing-list">${
    filings
      .map((f) => {
        const a = filingSummary(f.id);
        return `<article><div class="card-meta"><span>${esc(f.source)} · ${datetime(f.published)}</span><span class="badge sentiment-${esc(a?.sentiment || "unknown")}">${badge[a?.sentiment] || "판단 보류"}</span></div><p>${esc(a?.summary || f.title)}</p><div class="filing-footer">${provenance(a?.analysis_kind)}<span>${a?.content_basis === "excerpt" ? "본문 발췌 기준" : "제목만 확보"}</span>${link(f.url, "공시 원문")}</div></article>`;
      })
      .join("") ||
    empty(
      "최근 45일 공시를 확보하지 못했습니다.",
      "OpenDART 키 설정 또는 원문 서버의 응답 상태를 확인하세요.",
    )
  }</div></div></div></section>`;
}
function renderStocks() {
  const selected = route.params.get("symbol");
  return `<div class="page-intro"><p class="eyebrow">Stocks & sectors</p><h2>숫자 뒤에 있는 기업의 변화</h2><p>가격, 원인 단서, 공시를 한 화면에서 확인합니다.</p></div>
  <section>${heading("01", "관심 종목 히트맵", "동일 면적 · 채도는 등락폭(최대 ±10%)", `<span class="heat-legend"><span class="down">▼ 하락</span> · 보합 · <span class="up">▲ 상승</span></span>`)}<div class="heatmap">${
    config.watchlist
      .map((w) => {
        const q = quotes.get(w.symbol),
          v = q?.changePct,
          valid = number(v) !== null,
          alpha = valid ? 0.07 + (Math.min(Math.abs(v), 10) / 10) * 0.65 : 0;
        return `<button type="button" class="heat-tile ${direction(v)}" style="--heat:${valid && v !== 0 ? `rgba(${v > 0 ? "213,94,0" : "0,114,178"},${alpha.toFixed(3)})` : "var(--bg)"}" data-symbol="${esc(w.symbol)}" aria-pressed="${selected === w.symbol}" aria-label="${esc(w.label)} ${change(v)} 상세 보기"><span>${esc(w.symbol)}</span><strong>${esc(w.label)}</strong><b>${change(v)}</b><small>${q?.stale ? "보관 시세" : q ? "최근 거래 기준" : "시세 대기"}</small></button>`;
      })
      .join("") || empty("등록된 관심 종목이 없습니다.")
  }</div></section>
  <section>${heading("02", "관심 종목", "기업명을 누르면 원인 단서·공시·차트를 펼칩니다.")}<div class="stock-table-wrap"><table class="stock-table"><caption class="sr-only">종목별 시세, 변동 원인 단서, 52주 고점 대비 낙폭과 공시</caption><thead><tr><th scope="col">기업 / 티커</th><th scope="col" class="num">최근 가격 / 1개월</th><th scope="col" class="num">전일 대비</th><th scope="col">원인 단서</th><th scope="col" class="num">52주 고점 대비</th><th scope="col">공시</th></tr></thead><tbody>${config.watchlist
    .map((w) => {
      const q = quotes.get(w.symbol),
        d = stockInsight(w.symbol);
      return `<tr data-row-symbol="${esc(w.symbol)}" class="${selected === w.symbol ? "selected" : ""}"><td class="company-cell" data-label="기업"><button type="button" class="company-link" data-symbol="${esc(w.symbol)}" aria-expanded="${selected === w.symbol}" ${selected ? 'aria-controls="stock-detail"' : ""}><strong>${esc(w.label)}</strong><small>${esc(w.symbol)}</small></button></td><td class="num" data-label="최근 가격 / 1개월">${fmt(q?.price)} <small>${esc(q?.currency)}</small>${spark(q)}</td><td class="num ${direction(q?.changePct)}" data-label="전일 대비">${change(q?.changePct)}</td><td data-label="원인 단서"><span class="badge" title="${esc(d?.note)}">${esc(d?.driver_tag || "근거 대기")}</span></td><td class="num" data-label="52주 고점 대비">${q?.drawdownPct === null || !q ? "—" : fmt(q.drawdownPct) + "%"}</td><td data-label="공시">${filingsFor(w.symbol).length}건 ${q?.stale ? '<small class="stale-label">보관 시세</small>' : ""}</td></tr>`;
    })
    .join(
      "",
    )}</tbody></table></div><p class="table-note">원인 단서는 분석 가설입니다. 낙폭 = (최근 가격 ÷ 52주 고가 − 1) × 100. ‘—’는 자료 미확보입니다.</p>${stockDetail(selected)}</section>
  <section>${heading("03", "기업·주가 시그널", "기업·주가 기사만 모아 동일 이슈를 묶었습니다.")}${newsFeed(["기업·주가"])}</section>`;
}
const companyButton = (c, detailed = false) =>
  `<button type="button" class="company-node ${detailed ? "company-node-wide" : ""}" data-company="${esc(c.id)}" aria-haspopup="dialog"><span><strong>${esc(c.name)}</strong><small>${esc(c.ticker)}</small></span>${detailed ? `<p>${esc(c.position)}</p>` : ""}<span aria-hidden="true">↗</span></button>`;
function renderWiki() {
  const category =
    categories.find((c) => c.id === route.params.get("category")) ||
    categories[0];
  const section = ["companies", "terms"].includes(route.params.get("section"))
    ? route.params.get("section")
    : "supply-chain";
  const stages = array(category?.stages).filter((s) => s && text(s.id)),
    companies = array(category?.companies).filter((c) => c && text(c.id));
  return `<div class="page-intro"><p class="eyebrow">The knowledge library</p><h2>산업의 구조를 이해하는 지도</h2><p>매일 바뀌는 뉴스 아래, 오래 남는 기업과 기술의 연결.</p></div><div class="wiki-categories segmented" role="tablist" aria-label="지식 분야">${categories.map((c) => `<button id="wiki-category-${esc(c.id)}" role="tab" type="button" aria-selected="${c === category}" tabindex="${c === category ? "0" : "-1"}" aria-controls="wiki-content" data-wiki-category="${esc(c.id)}">${esc(c.label)}${c.enabled ? "" : " <small>준비 중</small>"}</button>`).join("")}</div><div id="wiki-content" role="tabpanel" aria-labelledby="wiki-category-${esc(category?.id)}">${
    !category
      ? empty("지식 데이터를 불러오지 못했습니다.")
      : !category.enabled
        ? empty(`${category.label} · 준비 중`, category.description)
        : `<div class="wiki-intro"><div><h3>${esc(category.label)}</h3><p>${esc(category.description)}</p></div><span class="muted small">자료 검토 ${esc(rawWiki.reviewed_at)}</span></div><div class="wiki-sections" role="tablist" aria-label="반도체 지식 섹션">${[
            ["supply-chain", "공급망 구조"],
            ["companies", "단계별 주요 기업"],
            ["terms", "핵심 용어·지표"],
          ]
            .map(
              ([id, label]) =>
                `<button id="wiki-section-${id}" type="button" role="tab" aria-controls="wiki-section-content" aria-selected="${id === section}" tabindex="${id === section ? "0" : "-1"}" data-wiki-section="${id}">${label}</button>`,
            )
            .join(
              "",
            )}</div><div id="wiki-section-content" role="tabpanel" aria-labelledby="wiki-section-${section}">${
            section === "supply-chain"
              ? `<div class="flow-heading"><span class="eyebrow">Semiconductor value chain</span><span>기업을 누르면 핵심 경쟁력과 리스크가 열립니다.</span></div><ol class="supply-chain">${stages
                  .map(
                    (s, i) =>
                      `<li class="supply-stage"><div class="stage-head"><span class="stage-number">0${i + 1}</span><h3>${esc(s.name)}</h3><p>${esc(s.subtitle)}</p></div><p class="stage-description">${esc(s.description)}</p><div class="company-nodes">${companies
                        .filter((c) => c.stage === s.id)
                        .map((c) => companyButton(c))
                        .join(
                          "",
                        )}</div><p class="stage-output"><span>산출물</span>${esc(s.output)}</p></li>`,
                  )
                  .join(
                    "",
                  )}</ol><p class="flow-note">${esc(category.flow_note)}</p>`
              : section === "companies"
                ? `<div class="company-directory">${stages
                    .map(
                      (s) =>
                        `<section><h3>${esc(s.name)} <small>${esc(s.subtitle)}</small></h3><div>${companies
                          .filter((c) => c.stage === s.id)
                          .map((c) => companyButton(c, true))
                          .join("")}</div></section>`,
                    )
                    .join("")}</div>`
                : `<dl class="term-grid">${array(category.terms)
                    .filter((t) => t && text(t.term))
                    .map(
                      (t) =>
                        `<div><dt>${esc(t.term)}</dt><dd>${esc(t.definition)}<p><span>읽는 포인트</span>${esc(t.watch)}</p></dd></div>`,
                    )
                    .join("")}</dl>`
          }</div><div class="wiki-source-note"><p>사업 설명에 대한 편집 요약입니다. 강점·리스크는 투자 추천이 아니며, 기업의 복수 역할을 단순화해 분류했습니다.</p>${sources(category.sources)}</div>`
  }</div>`;
}
function showCompany(id, opener) {
  const companies = categories.flatMap((c) => array(c.companies));
  const c = companies.find((c) => c?.id === id);
  if (!c) return;
  const q = config.watchlist.some((w) => w.symbol === c.ticker)
    ? quotes.get(c.ticker)
    : null;
  const cap =
    c.market_cap && typeof c.market_cap === "object" ? c.market_cap : {};
  dialogOpener = opener;
  $("#company-content").innerHTML =
    `<p class="eyebrow">${esc(c.flag)} ${esc(c.country)} · ${esc(c.ticker)}</p><h2 id="company-title">${esc(c.name)}</h2><p class="company-position">${esc(c.position)}</p><p>${esc(c.business)}</p>${q ? `<div class="live-quote"><span>관심 종목 연동</span><strong class="${direction(q.changePct)}">${change(q.changePct)}</strong><small>${esc(quoteNote(q))} · 지연 가능</small></div>` : ""}<dl class="cap-info"><dt>시가총액 · 참고 규모</dt><dd>${esc(cap.label || "미확인")}<small>${esc(cap.as_of || "기준일 미확인")} 기준 · 자동 갱신 아님</small></dd></dl><p class="small muted">${esc(cap.note)}</p><div class="company-pros-cons"><section><h3>핵심 경쟁력</h3><ul>${array(
      c.strengths,
    )
      .slice(0, 2)
      .map((s) => `<li>${esc(s)}</li>`)
      .join("")}</ul></section><section><h3>리스크 요인</h3><ul>${array(c.risks)
      .slice(0, 2)
      .map((s) => `<li>${esc(s)}</li>`)
      .join("")}</ul></section></div><div class="company-sources">${array(
      c.sources,
    )
      .filter(Boolean)
      .map((s) => link(s.url, s.label))
      .join(" ")} ${link(cap.url, "시가총액 출처")}</div>`;
  $("#company-popover").showModal();
}
function closeCompany() {
  $("#company-popover").close();
  if (dialogOpener?.isConnected) dialogOpener.focus();
}
function render() {
  const focusId = document.activeElement?.id;
  route = readRoute();
  if ($("#company-popover").open) closeCompany();
  for (const view of tabs) {
    const active = view === route.view;
    const btn = $(`#tab-${view}`);
    btn.setAttribute("aria-selected", String(active));
    btn.tabIndex = active ? 0 : -1;
    $(`#panel-${view}`).hidden = !active;
  }
  const renderers = {
    overview: renderOverview,
    current: renderCurrent,
    stocks: renderStocks,
    wiki: renderWiki,
  };
  $(`#panel-${route.view}`).innerHTML = renderers[route.view]();
  if (focusId && document.getElementById(focusId))
    document.getElementById(focusId).focus({ preventScroll: true });
  if (lastView && lastView !== route.view)
    window.scrollTo({ top: 0, behavior: "instant" });
  document.title = `${{ overview: "종합", current: "시사", stocks: "주식", wiki: "인사이트 위키" }[route.view]} | 시장·정책 교차 브리핑`;
  $("#app-status").textContent =
    `${{ overview: "종합", current: "시사", stocks: "주식", wiki: "인사이트 위키" }[route.view]} 화면이 표시되었습니다.`;
  const selected = route.params.get("symbol");
  if (
    route.view === "stocks" &&
    selected &&
    (selected !== lastSymbol || lastView !== "stocks")
  ) {
    const detail = $("#stock-detail");
    if (detail) {
      detail.focus({ preventScroll: true });
      detail.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }
  if (
    route.view === "stocks" &&
    !selected &&
    lastSymbol &&
    lastView === "stocks"
  )
    [...document.querySelectorAll(".company-link")]
      .find((b) => b.dataset.symbol === lastSymbol)
      ?.focus();
  lastSymbol = selected;
  lastView = route.view;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b?.dataset.view) {
    go(b.dataset.view);
    return;
  }
  if (b?.dataset.domainLink) {
    go(
      b.dataset.domainLink === "기업·주가" ? "stocks" : "current",
      b.dataset.domainLink === "거시"
        ? { domain: "macro" }
        : b.dataset.domainLink === "정치·정책"
          ? { domain: "policy" }
          : {},
    );
    return;
  }
  if (b?.dataset.symbol) {
    go("stocks", { symbol: b.dataset.symbol });
    return;
  }
  if (b?.hasAttribute("data-close-stock")) {
    setParam("symbol", "");
    return;
  }
  if (b?.dataset.newsDomain) {
    setParam("domain", b.dataset.newsDomain);
    return;
  }
  if (b?.dataset.wikiCategory) {
    go("wiki", { category: b.dataset.wikiCategory });
    return;
  }
  if (b?.dataset.wikiSection) {
    setParam("section", b.dataset.wikiSection);
    return;
  }
  if (b?.dataset.company) {
    showCompany(b.dataset.company, b);
    return;
  }
  if (b?.hasAttribute("data-close-dialog")) {
    closeCompany();
    return;
  }
  if (b?.dataset.policy) {
    document.getElementById(b.dataset.policy)?.focus();
    return;
  }
  const row = e.target.closest("[data-row-symbol]");
  if (row && !e.target.closest("a,button"))
    go("stocks", { symbol: row.dataset.rowSymbol });
});
document.addEventListener("change", (e) => {
  if (e.target.dataset.filter)
    setParam(e.target.dataset.filter, e.target.value);
});
document.addEventListener("keydown", (e) => {
  const button = e.target.closest('[role="tab"]');
  if (!button || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
    return;
  const list = [
      ...button.closest('[role="tablist"]').querySelectorAll('[role="tab"]'),
    ],
    i = list.indexOf(button);
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? list.length - 1
        : (i + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length;
  e.preventDefault();
  list[next].focus();
  list[next].click();
});
$("#company-popover").addEventListener("click", (e) => {
  if (e.target === $("#company-popover")) {
    const r = e.target.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeCompany();
  }
});
$("#company-popover").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeCompany();
});
window.addEventListener("hashchange", render);
$("#edition-date").textContent = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
}).format(new Date());
$("#updated-at").textContent =
  `시세 수집 ${datetime(market.updatedAt)} · 분석 ${datetime(briefing.generated_at)}`;
const issues = [];
if (missing.length)
  issues.push(`일부 자료를 불러오지 못했습니다: ${missing.join(", ")}`);
if (market.updatedAt && Date.now() - market.updatedAt > 6 * 3600e3)
  issues.push(
    "마지막 시세 수집 후 6시간 이상 지났습니다. 각 종목의 거래 시각을 확인하세요.",
  );
if (
  briefing.generated_at &&
  Date.now() - timestamp(briefing.generated_at) > 12 * 3600e3
)
  issues.push("분석이 생성된 지 12시간 이상 지났습니다.");
if (status?.errors && Object.keys(status.errors).length)
  issues.push(
    `최근 수집 중 ${Object.keys(status.errors).length}개 오류가 있었습니다. 확보된 자료를 표시합니다.`,
  );
if (issues.length) {
  $("#data-notice").hidden = false;
  $("#data-notice").textContent = issues.join(" ");
}
render();
