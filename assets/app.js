import { filterNewsItems } from "./content-quality.mjs";
import { normalizeDesk, classifyScope } from "./briefing-room.mjs";
import { createRoleUI } from "./role-ui.mjs";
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
  clusterSignals,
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
  kind === "gemini" ? `<span class="badge analysis-gemini">AI 분석</span>` : "";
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
const [
  rawConfig,
  rawMarket,
  rawItems,
  rawBriefing,
  rawWiki,
  events,
  editorial,
  rawDesk,
  learning,
] = await Promise.all([
  load("config.json", {}),
  load("data/market.json", {}),
  load("data/items.json", []),
  load("data/briefing.json", {}),
  load("data/wiki.json", {}),
  load("data/events.json", []),
  load("data/editorial.json", { topics: [] }),
  load("data/desk.json", {}),
  load("data/learning.json", { glossary: [] }),
]);
const config = normalizeConfig(rawConfig),
  market = normalizeMarket(rawMarket),
  items = normalizeItems(filterNewsItems(rawItems));
const briefing = normalizeBriefing(rawBriefing, {
  config,
  market,
  items,
  events,
});
const desk = normalizeDesk(rawDesk, {
  config,
  market,
  items,
  events,
  editorial,
});
let room, explanationOpener;
const categories = array(rawWiki?.categories).filter(
  (c) => c && c.enabled === true && text(c.id) && text(c.label),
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
  if (values.length < 2) return "";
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
  const cross = briefing.cross_insights;
  return `${r.label ? `<section class="regime-card"><div class="regime-top"><span class="eyebrow">오늘의 시장 국면</span>${room.help("risk", "국면 설명")}${provenance(r.analysis_kind)}</div><h2 class="regime-title">${esc(r.label)}</h2>${r.summary ? `<p class="regime-description">${room.rich(r.summary)}</p>` : ""}${sources(r.sources)}</section>` : ""}
  <section class="market-overview" aria-label="핵심 시장 지표"><div class="kpi-grid">${config.indices
    .map((w) => {
      const q = quotes.get(w.symbol);
      return `<article class="kpi" data-kpi="${esc(w.symbol)}"><button type="button" class="kpi-help" data-explain="quote:${esc(w.symbol)}" aria-label="${esc(w.label)} 쉽게 보기"></button><h3>${esc(w.label)}</h3><div class="kpi-value">${fmt(q?.price)} <small>${esc(w.unit)}</small></div><div class="kpi-delta ${direction(q?.changePct)}">${
        w.unit === "%"
          ? (() => {
              const v =
                number(q?.prev) === null || number(q?.price) === null
                  ? null
                  : (q.price - q.prev) * 100;
              return v === null
                ? "—"
                : `${v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}${fmt(v)}bp`;
            })()
          : change(q?.changePct)
      }</div>${spark(q)}<small class="quote-time">${esc(quoteNote(q))}</small></article>`;
    })
    .join("")}</div></section>
  ${room.topics()}
  ${briefing.synthesis_conclusion.length ? `<section class="synthesis"><h2 class="synthesis-label">종합 결론 ${provenance(briefing.synthesis_kind)}</h2><ol>${briefing.synthesis_conclusion.map((x) => `<li><p>${esc(x.text)}</p>${sources(x.sources)}</li>`).join("")}</ol></section>` : ""}
  <div class="domain-grid">${briefing.domain_summaries
    .filter((d) => d.summary)
    .map(
      (d) =>
        `<button type="button" class="domain-card" data-domain-link="${esc(d.domain)}"><span class="domain-top"><span>${{ 거시: "거시경제", "정치·정책": "정치·시사", "기업·주가": "주식·기업" }[d.domain]}</span>${sentiment(d.sentiment)}</span><strong>${esc(d.summary)}</strong><span class="card-bottom">${provenance(d.analysis_kind)}<span>자세히 보기 →</span></span></button>`,
    )
    .join("")}</div>
  <div class="overview-columns">${
    cross.length
      ? `<section>${heading("01", "교차 인사이트")}<div class="cross-list">${cross
          .map(
            (c) =>
              `<article class="cross-card"><div class="card-meta"><span>${esc(c.domains.join(" × "))}</span>${provenance(c.analysis_kind)}</div><h3>${esc(c.title)}</h3>${
                c.trigger && c.channel && c.impact
                  ? `<ol class="causal-chain">${[
                      ["촉발", c.trigger],
                      ["전이 경로", c.channel],
                      ["시장 영향", c.impact],
                    ]
                      .map(
                        ([label, v]) =>
                          `<li><span class="step-label">${label}</span><p>${esc(v)}</p></li>`,
                      )
                      .join("")}</ol>`
                  : c.summary
                    ? `<p>${esc(c.summary)}</p>`
                    : ""
              }${sources(c.sources)}${
                c.affected_tickers.length
                  ? `<div class="ticker-links">${c.affected_tickers
                      .filter((s) =>
                        config.watchlist.some((w) => w.symbol === s),
                      )
                      .map(
                        (s) =>
                          `<button type="button" class="chip" data-symbol="${esc(s)}">${esc(s)} →</button>`,
                      )
                      .join("")}</div>`
                  : ""
              }</article>`,
          )
          .join("")}</div></section>`
      : ""
  }
  <aside>${heading("02", "다가오는 일정")}<ol class="timeline">${briefing.upcoming_events.map((e) => `<li><time datetime="${esc(e.date)}">${esc(e.date_precision === "time" ? datetime(e.date) : e.date + (e.end_date ? " ~ " + e.end_date.slice(5) : "") + " · " + ({ "America/New_York": "미 동부 현지일", "Asia/Seoul": "한국 현지일", UTC: "UTC 기준일" }[e.time_zone] || e.time_zone))}</time><h3>${esc(e.title)}</h3>${e.note ? `<p>${esc(e.note)}</p>` : ""}${link(e.url, e.source || "공식 일정")}</li>`).join("")}</ol><div class="calendar-links">${link("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", "연준 일정")} ${link("https://www.bls.gov/schedule/", "미국 경제지표 일정")}</div></aside></div>`;
}
const feedLimits = new Map();
const feedClusters = (domains) =>
  clusterSignals(
    items.filter((i) => Date.now() - (i.published || 0) <= 7 * 86400e3),
  ).filter(
    (c) =>
      (c.domains || [c.domain]).some((d) => domains.includes(d)) &&
      (route.view !== "current" ||
        !route.params.get("scope") ||
        route.params.get("scope") === "all" ||
        ["both", route.params.get("scope")].includes(
          classifyScope(c.representative.title),
        )),
  );
const newsCard = (c) =>
  `<article class="news-item"><div class="card-meta"><span class="badge">${esc(c.domain)}</span><span>${esc(c.representative.source)} · ${datetime(c.representative.published)}</span></div><h3>${link(c.representative.url, c.representative.title)}</h3>${c.related.length ? `<details class="related-news"><summary>+${c.related.length}건 관련 기사</summary><ul>${c.related.map((r) => `<li>${link(r.url, r.title)}<small>${esc(r.source)} · ${datetime(r.published)}</small></li>`).join("")}</ul></details>` : ""}</article>`;
function newsFeed(domains) {
  const key = domains.join("|"),
    clusters = feedClusters(domains),
    limit = feedLimits.get(key) || 20;
  return `<div class="feed-container" data-feed="${esc(key)}"><p class="feed-count">${clusters.length}개 이슈 · ${clusters.reduce((s, c) => s + c.item_ids.length, 0)}건의 기사</p><div class="news-feed">${clusters.slice(0, limit).map(newsCard).join("") || empty("이 조건에 해당하는 기사가 없습니다.")}</div>${clusters.length > limit ? `<button type="button" class="load-more" data-more-news="${esc(key)}">더보기 (+${Math.min(20, clusters.length - limit)}건)</button>` : ""}</div>`;
}
function showMoreNews(button) {
  const key = button.dataset.moreNews,
    clusters = feedClusters(key.split("|")),
    start = feedLimits.get(key) || 20,
    end = start + 20;
  const feed = button.closest(".feed-container").querySelector(".news-feed");
  feed.insertAdjacentHTML(
    "beforeend",
    clusters.slice(start, end).map(newsCard).join(""),
  );
  feedLimits.set(key, end);
  if (end < clusters.length)
    button.textContent = `더보기 (+${Math.min(20, clusters.length - end)}건)`;
  else {
    feed.children[start]?.querySelector("a")?.focus({ preventScroll: true });
    button.remove();
  }
  $("#app-status").textContent =
    `이슈 ${Math.min(end, clusters.length)}개를 표시합니다.`;
}
function renderCurrent() {
  const domain = ["macro", "policy"].includes(route.params.get("domain"))
    ? route.params.get("domain")
    : "all";
  const actor = route.params.get("actor") || "",
    statements = briefing.statements.filter((s) => !actor || s.actor === actor);
  const stages = {
    statement: "발언",
    proposed: "발의",
    passed: "통과",
    implemented: "시행",
  };
  return `${room.currentDesk()}
  ${briefing.policy_issues.length ? `<section>${heading("01", "핵심 정책·이슈 트래커")}<div class="policy-tags">${briefing.policy_issues.map((p, i) => `<button type="button" class="chip" data-policy="policy-${i}">${esc(p.label)}${stages[p.stage] ? ` <span>${stages[p.stage]}</span>` : ""}</button>`).join("")}</div><div class="policy-grid">${briefing.policy_issues.map((p, i) => `<article id="policy-${i}" class="policy-card" tabindex="-1"><div class="card-meta">${stages[p.stage] ? `<span class="badge">${stages[p.stage]}</span>` : ""}${provenance(p.analysis_kind)}</div><h3>${esc(p.label)}</h3><p>${room.rich(p.summary)}</p>${p.beneficiaries.length || p.adversely_affected.length ? `<dl class="industry-effects">${p.beneficiaries.length ? `<div><dt>수혜 가능</dt><dd>${esc(p.beneficiaries.join(" · "))}</dd></div>` : ""}${p.adversely_affected.length ? `<div><dt>부담 가능</dt><dd>${esc(p.adversely_affected.join(" · "))}</dd></div>` : ""}</dl>` : ""}${sources(p.sources)}</article>`).join("")}</div></section>` : ""}
  ${briefing.statements.length ? `<section>${heading("02", "주요 인물·기관 발언", "", `<label class="select-label">발언 주체 <select id="actor-filter" data-filter="actor"><option value="">전체</option>${[...new Set(briefing.statements.map((s) => s.actor))].map((a) => `<option value="${esc(a)}" ${actor === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>`)}<div class="statement-grid">${statements.map((s) => `<article class="statement-card"><div class="card-meta"><strong>${esc(s.actor)}</strong>${provenance(s.analysis_kind)}</div><h3>${esc(s.statement)}</h3>${s.interpretation ? `<p class="interpretation"><span>시장 해석</span>${room.rich(s.interpretation)}</p>` : ""}${sources(s.sources)}</article>`).join("")}</div></section>` : ""}
  <section>${heading("03", "시사·거시 시그널")}<div class="segmented" aria-label="기사 영역">${[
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
const price = (q, value = q?.price) =>
  number(value) === null
    ? "—"
    : q?.currency === "KRW"
      ? fmt(value, 0) + "원"
      : fmt(value) + (q?.currency ? " " + esc(q.currency) : "");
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
  return `<section id="stock-detail" class="stock-detail" tabindex="-1" aria-label="${esc(w.label)} 상세"><div class="detail-heading"><div><p class="eyebrow">${esc(symbol)} · 기업 상세</p><h3>${esc(w.label)}</h3></div><button type="button" class="text-button" data-close-stock>닫기 ×</button></div><div class="detail-columns"><div><div class="detail-price">${price(q)} <span class="${direction(q?.changePct)}">${change(q?.changePct)}</span></div><p class="muted small">${esc(quoteNote(q))}</p>${spark(q, true)}${number(q?.fiftyTwoWeekHigh) !== null ? `<p class="small">52주 고가 ${price(q, q.fiftyTwoWeekHigh)} · 고점 대비 ${fmt(q.drawdownPct)}%</p>` : ""}${driver?.summary && driver.driver_tag ? `<h4>가격 움직임의 단서 ${provenance(driver.analysis_kind)}</h4><p>${room.rich(driver.summary)}</p>${sources(driver.sources)}` : ""}${news.length ? `<h4>관련 뉴스</h4><ul class="compact-list">${news.map((n) => `<li>${link(n.url, n.title)}</li>`).join("")}</ul>` : ""}</div><div><h4 class="first-heading">공시 한 줄 브리핑 <span class="muted">${filings.length}건</span></h4><div class="filing-list">${
    filings
      .map((f) => {
        const a = filingSummary(f.id);
        return `<article><div class="card-meta"><span>${esc(f.source)} · ${datetime(f.published)}</span>${a?.analysis_kind === "gemini" && a?.sentiment !== "unknown" ? `<span class="badge sentiment-${esc(a.sentiment)}">${badge[a.sentiment]}</span>` : ""}</div><p>${esc(a?.summary || f.title)}</p><div class="filing-footer">${provenance(a?.analysis_kind)}${link(f.url, "공시 원문")}</div></article>`;
      })
      .join("") || empty("표시할 최근 공시가 없습니다.")
  }</div></div></div></section>`;
}
function renderStocks() {
  const selected = route.params.get("symbol");
  const showDrawdown = config.watchlist.some(
    (w) => number(quotes.get(w.symbol)?.drawdownPct) !== null,
  );
  return `${room.marketDesk()}<details class="watchlist-drawer" ${selected ? "open" : ""}><summary>관심 종목 · 개별 기업 들여다보기 <span>${config.watchlist.length}개 기업</span></summary>
  <section>${heading("01", "관심 종목 히트맵", "최근 거래 기준 · 채도는 등락폭", `<span class="heat-legend"><span class="down">▼ 하락</span> · 보합 · <span class="up">▲ 상승</span></span>`)}<div class="heatmap">${
    config.watchlist
      .map((w) => {
        const q = quotes.get(w.symbol),
          v = q?.changePct,
          valid = number(v) !== null,
          alpha = valid ? 0.07 + (Math.min(Math.abs(v), 10) / 10) * 0.65 : 0;
        return `<button type="button" class="heat-tile ${direction(v)}" style="--heat:${valid && v !== 0 ? `rgba(${v > 0 ? "213,94,0" : "0,114,178"},${alpha.toFixed(3)})` : "var(--bg)"}" data-symbol="${esc(w.symbol)}" aria-pressed="${selected === w.symbol}" aria-label="${esc(w.label)} ${change(v)} 상세 보기"><span>${esc(w.symbol)}</span><strong>${esc(w.label)}</strong><b>${change(v)}</b>${q?.stale ? "<small>보관 시세</small>" : ""}</button>`;
      })
      .join("") || empty("등록된 관심 종목이 없습니다.")
  }</div></section>
  <section>${heading("02", "관심 종목", "기업명을 누르면 원인 단서·공시·차트를 펼칩니다.")}<div class="stock-table-wrap"><table class="stock-table"><caption class="sr-only">종목별 시세, 변동 원인 단서, 52주 고점 대비 낙폭과 공시</caption><thead><tr><th scope="col">기업 / 티커</th><th scope="col" class="num">최근 가격 / 1개월</th><th scope="col" class="num">전일 대비</th><th scope="col">원인 단서</th>${showDrawdown ? `<th scope="col" class="num">52주 고점 대비</th>` : ""}<th scope="col">공시</th></tr></thead><tbody>${config.watchlist
    .map((w) => {
      const q = quotes.get(w.symbol),
        d = stockInsight(w.symbol);
      return `<tr data-row-symbol="${esc(w.symbol)}" class="${selected === w.symbol ? "selected" : ""}"><td class="company-cell" data-label="기업"><button type="button" class="company-link" data-symbol="${esc(w.symbol)}" aria-expanded="${selected === w.symbol}" ${selected ? 'aria-controls="stock-detail"' : ""}><strong>${esc(w.label)}</strong><small>${esc(w.symbol)}</small></button></td><td class="num" data-label="최근 가격 / 1개월">${price(q)}${spark(q)}</td><td class="num ${direction(q?.changePct)}" data-label="전일 대비">${change(q?.changePct)}</td><td data-label="원인 단서">${d?.driver_tag ? `<span class="badge">${esc(d.driver_tag)}</span>` : "—"}</td>${showDrawdown ? `<td class="num" data-label="52주 고점 대비">${q?.drawdownPct === null || !q ? "—" : fmt(q.drawdownPct) + "%"}</td>` : ""}<td data-label="공시">${filingsFor(w.symbol).length}건 ${q?.stale ? '<small class="stale-label">보관 시세</small>' : ""}</td></tr>`;
    })
    .join(
      "",
    )}</tbody></table></div>${showDrawdown ? `<p class="table-note">52주 고점 대비 = (최근 가격 ÷ 52주 고가 − 1) × 100</p>` : ""}${stockDetail(selected)}</section>
  </details><section>${heading("03", "기업·주가 시그널", "기업·주가 기사만 모아 동일 이슈를 묶었습니다.")}${newsFeed(["기업·주가"])}</section>`;
}
const companyButton = (c, detailed = false) => {
  const q = config.watchlist.some((w) => w.symbol === c.ticker)
    ? quotes.get(c.ticker)
    : null;
  return `<button type="button" class="company-node ${detailed ? "company-node-wide" : ""}" data-company="${esc(c.id)}" aria-haspopup="dialog"><span><strong>${esc(c.name)}</strong><small>${esc(c.ticker)}</small></span>${detailed ? `<p>${esc(c.position)}</p>` : ""}${number(q?.changePct) !== null ? `<span class="company-change ${direction(q.changePct)}" title="${esc(quoteNote(q))}">${change(q.changePct)}</span>` : `<span aria-hidden="true">↗</span>`}</button>`;
};
function renderWiki() {
  const category =
    categories.find((c) => c.id === route.params.get("category")) ||
    categories[0];
  const section = ["companies", "terms", "study"].includes(
    route.params.get("section"),
  )
    ? route.params.get("section")
    : "supply-chain";
  if (!category) return empty("지식 데이터를 불러오지 못했습니다.");
  const stages = array(category.stages),
    companies = array(category.companies);
  return `<div class="wiki-categories segmented" role="tablist" aria-label="지식 분야">${categories.map((c) => `<button id="wiki-category-${esc(c.id)}" role="tab" type="button" aria-selected="${c === category}" tabindex="${c === category ? 0 : -1}" aria-controls="wiki-content" data-wiki-category="${esc(c.id)}">${esc(c.label)}</button>`).join("")}</div><div id="wiki-content" role="tabpanel" aria-labelledby="wiki-category-${esc(category.id)}"><p class="learning-intro">${esc(category.description)}</p><div class="wiki-sections" role="tablist" aria-label="지식 섹션">${[
    ["supply-chain", "공급망 구조"],
    ["companies", "주요 기업"],
    ["terms", "용어·지표"],
    ["study", "학습 확인"],
  ]
    .map(
      ([id, label]) =>
        `<button id="wiki-section-${id}" type="button" role="tab" aria-controls="wiki-section-content" aria-selected="${id === section}" tabindex="${id === section ? 0 : -1}" data-wiki-section="${id}">${label}</button>`,
    )
    .join(
      "",
    )}</div><div id="wiki-section-content" role="tabpanel" aria-labelledby="wiki-section-${section}">${
    section === "supply-chain"
      ? `<ol class="supply-chain conventional-flow">${stages
          .map(
            (st, i) =>
              `<li class="supply-stage"><div class="stage-head"><span class="stage-number">0${i + 1}</span><h3>${esc(st.name)}</h3><p>${esc(st.subtitle)}</p>${room.help("stage:" + category.id + ":" + st.id, "이 단계 알아보기")}</div><div class="company-nodes">${companies
                .filter((c) => c.stage === st.id)
                .map((c) => companyButton(c))
                .join(
                  "",
                )}</div><div class="stage-output">${esc(st.output)}</div></li>`,
          )
          .join(
            "",
          )}</ol><p class="flow-note">${esc(category.flow_note)}</p><div class="study-prompt"><span>흐름을 이해했다면 내 말로 설명해 보세요.</span><button type="button" class="text-button" data-wiki-section="study">학습 확인 →</button></div>`
      : section === "companies"
        ? `<div class="company-directory">${stages
            .map(
              (st) =>
                `<section><h3>${esc(st.name)}</h3><div>${companies
                  .filter((c) => c.stage === st.id)
                  .map((c) => companyButton(c, true))
                  .join("")}</div></section>`,
            )
            .join("")}</div>`
        : section === "study"
          ? room.study(category)
          : `<dl class="term-grid">${array(category.terms)
              .map(
                (t, i) =>
                  `<div><dt><button type="button" class="inline-term" data-explain="${esc(category.id)}-${i}">${esc(t.term)}</button></dt><dd>${esc(t.definition)}<p><span>읽는 포인트</span>${esc(t.watch)}</p></dd></div>`,
              )
              .join("")}</dl>`
  }</div><div class="wiki-source-note"><p>자료 검토 ${esc(rawWiki.reviewed_at)} · 주요 역할을 기준으로 분류 · 장단점은 사업 구조에 대한 해석</p>${sources(category.sources)}</div></div>`;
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
    `<p class="eyebrow">${esc(c.flag)} ${esc(c.country)} · ${esc(c.ticker)}</p><h2 id="company-title">${esc(c.name)}</h2><p class="company-position">${esc(c.position)}</p><p>${esc(c.business)}</p>${q ? `<div class="live-quote"><span>관심 종목 연동</span><strong class="${direction(q.changePct)}">${change(q.changePct)}</strong><small>${esc(quoteNote(q))}</small></div>` : ""}${cap.label ? `<dl class="cap-info"><dt>시가총액 · 참고 규모</dt><dd>${esc(cap.label)}<small>${esc(cap.as_of)} 기준</small></dd></dl><p class="small muted">${esc(cap.note)}</p>` : ""}<div class="company-pros-cons"><section><h3>핵심 경쟁력</h3><ul>${array(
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
      .join(" ")} ${cap.url ? link(cap.url, "시가총액 출처") : ""}</div>`;
  $("#company-popover").showModal();
}
function closeCompany() {
  $("#company-popover").close();
  if (dialogOpener?.isConnected) dialogOpener.focus();
}
function render() {
  const focusId = document.activeElement?.id;
  route = readRoute();
  if ($("#explanation-dialog").open) closeExplanation();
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
  if (b?.dataset.explain) {
    showExplanation(b.dataset.explain, b);
    return;
  }
  if (b?.hasAttribute("data-close-explanation")) {
    closeExplanation();
    return;
  }
  if (b?.dataset.routeKey) {
    setParam(b.dataset.routeKey, b.dataset.routeValue);
    return;
  }
  if (b?.hasAttribute("data-copy-brief") || b?.dataset.copyTopic) {
    const rows = b.dataset.copyTopic
      ? desk.topics.filter((t) => t.id === b.dataset.copyTopic)
      : desk.topics;
    copyMemo(rows.map(room.memo).join("\n\n────────\n\n"), b);
    return;
  }
  if (b?.dataset.moreNews) {
    showMoreNews(b);
    return;
  }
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
  if (e.target.dataset.learned) {
    let done = [];
    try {
      done = JSON.parse(localStorage.getItem("insight-learned") || "[]");
      if (!Array.isArray(done)) done = [];
    } catch {}
    done = done.filter((id) => id !== e.target.dataset.learned);
    if (e.target.checked) done.push(e.target.dataset.learned);
    try {
      localStorage.setItem("insight-learned", JSON.stringify(done));
    } catch {}
    const boxes = [...document.querySelectorAll("[data-learned]")];
    $("#learning-progress").textContent =
      `${boxes.filter((b) => b.checked).length} / ${boxes.length} 완료`;
  }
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
if (
  missing.includes("data/market.json") &&
  missing.includes("data/items.json")
) {
  $("#data-notice").hidden = false;
  $("#data-notice").textContent =
    "자료를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
}
room = createRoleUI({
  desk,
  learning,
  config,
  quotes,
  briefing,
  items,
  categories,
  esc,
  link,
  sources,
  datetime,
  fmt,
  change,
  direction,
  route: () => route,
  companyButton,
  spark,
});
function showExplanation(id, opener) {
  const entry = room.explain(id);
  if (!entry) return;
  explanationOpener = opener;
  $("#explanation-content").innerHTML =
    `<p class="eyebrow">쉽게 이해하기</p><h2 id="explanation-title">${esc(entry.term)}</h2>${entry.value ? `<p class="explanation-value">${esc(entry.value)}</p>` : ""}<p>${esc(entry.definition)}</p>${entry.example ? `<h3>예를 들면</h3><p>${esc(entry.example)}</p>` : ""}${entry.watch ? `<h3>함께 볼 것</h3><p>${esc(entry.watch)}</p>` : ""}${sources(entry.sources)}`;
  $("#explanation-dialog").showModal();
}
function closeExplanation() {
  $("#explanation-dialog").close();
  if (explanationOpener?.isConnected) explanationOpener.focus();
}
$("#explanation-dialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeExplanation();
});
$("#explanation-dialog").addEventListener("click", (e) => {
  if (e.target === $("#explanation-dialog")) {
    const r = e.target.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeExplanation();
  }
});
async function copyMemo(value, button) {
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = "복사했습니다";
  } catch {
    explanationOpener = button;
    $("#explanation-content").innerHTML =
      `<h2 id="explanation-title">메모 복사</h2><p>아래 내용을 선택해 복사하세요.</p><textarea class="copy-fallback" aria-label="복사할 메모" readonly>${esc(value)}</textarea>`;
    $("#explanation-dialog").showModal();
    $(".copy-fallback").select();
  }
}
render();
