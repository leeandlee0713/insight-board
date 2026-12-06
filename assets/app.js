// Insight Board v3 — 오늘 / 트레이더 / 비서관 / 교수 / 사전
// 자료: data/*.json (수집 봇이 30분마다 market·items·briefing·desk 갱신, 나머지는 편집 자료)
// 원칙: 모든 요소는 .x 버튼 → 설명 창. 숫자는 단위·기준 시각과 함께, ▲▼ + 색.
import { filterNewsItems } from "./content-quality.mjs";
import { normalizeDesk, marketScenarios, periodChange } from "./briefing-room.mjs";
import {
  array,
  number,
  safeURL,
  timestamp,
  normalizeItems,
  normalizeMarket,
  normalizeConfig,
  normalizeBriefing,
  normalizeEvents,
  clusterSignals,
  deriveStatements,
} from "./data-model.mjs";

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const KST = (v, opt = {}) =>
  timestamp(v)
    ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, ...opt }).format(timestamp(v))
    : "시각 미확인";
const link = (url, label) =>
  safeURL(url) ? `<a href="${esc(safeURL(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>` : esc(label);
/** 설명 창을 여는 버튼. key는 explain.json의 key, sym:심볼, term:용어id, co:기업id, fact:Fid */
const X = (key, label, cls = "") => `<button type="button" class="x ${cls}" data-x="${esc(key)}" aria-haspopup="dialog">${esc(label)}</button>`;
const dir = (v) => (number(v) === null || v === 0 ? "flat" : v > 0 ? "up" : "down");
const arrow = (v) => (number(v) === null ? "" : v > 0 ? "▲ " : v < 0 ? "▼ " : "");
const heads = (cols) => `<thead><tr>${cols.map(([t, c = ""]) => `<th scope="col" class="${c}">${t}</th>`).join("")}</tr></thead>`;

const state = { data: null };

/* ── 자료 불러오기 ─────────────────────────── */
async function load(path, fallback) {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw Error(r.status);
    return await r.json();
  } catch {
    return fallback;
  }
}
async function boot() {
  const [market, items, briefing, wiki, events, editorial, desk, learning, roles, explain, config] = await Promise.all([
    load("data/market.json", {}),
    load("data/items.json", []),
    load("data/briefing.json", {}),
    load("data/wiki.json", { categories: [] }),
    load("data/events.json", { events: [] }),
    load("data/editorial.json", { topics: [] }),
    load("data/desk.json", {}),
    load("data/learning.json", { glossary: [] }),
    load("data/roles.json", {}),
    load("data/explain.json", { items: [] }),
    load("config.json", {}),
  ]);
  const cfg = normalizeConfig(config);
  const m = normalizeMarket(market);
  const news = normalizeItems(filterNewsItems(items));
  const quotes = new Map(m.quotes.map((q) => [q.symbol, q]));
  const defs = new Map([...array(cfg.indices), ...array(cfg.extra), ...array(cfg.watchlist)].map((d) => [d.symbol, d]));
  state.data = {
    m,
    quotes,
    defs,
    cfg,
    news,
    briefing: normalizeBriefing(briefing, { items, market, config }),
    desk: normalizeDesk(desk, { items, market, config, events, editorial }),
    events: normalizeEvents(events),
    wiki,
    learning,
    roles,
    facts: new Map(array(roles.facts).map((f) => [f.id, f])),
    explain: new Map(array(explain.items).map((e) => [e.key, e])),
    glossary: array(learning.glossary),
  };
  renderEdition();
  ["today", "trader", "aide", "professor", "glossary"].forEach((v) => {
    try {
      $(`#view-${v}`).innerHTML = RENDER[v]();
    } catch (e) {
      console.error(v, e);
      $(`#view-${v}`).innerHTML = `<p class="empty">이 화면을 그리는 중 문제가 생겼습니다. 새로고침해 주세요.</p>`;
    }
  });
  route();
  $("#status").textContent = "자료를 모두 불러왔습니다.";
}

/* ── 숫자 표시 ─────────────────────────── */
function unitOf(sym) {
  const d = state.data.defs.get(sym);
  const q = state.data.quotes.get(sym);
  return d?.unit || (q?.currency === "KRW" ? "원" : q?.currency === "USD" ? "$" : "");
}
function price(sym) {
  const q = state.data.quotes.get(sym);
  if (!q || q.price === null) return "—";
  const u = unitOf(sym);
  const digits = u === "%" ? 3 : u === "원" && q.price > 5000 ? 0 : 2;
  return q.price.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function changeOf(sym) {
  const q = state.data.quotes.get(sym);
  if (!q) return { v: null, html: "—" };
  if (unitOf(sym) === "%") {
    const bp = periodChange(q, "day", "%");
    return bp === null ? { v: null, html: "—" } : { v: bp, html: `${arrow(bp)}${bp > 0 ? "+" : ""}${bp.toFixed(1)}bp` };
  }
  const v = q.changePct;
  return v === null ? { v: null, html: "—" } : { v, html: `${arrow(v)}${v > 0 ? "+" : ""}${v.toFixed(2)}%` };
}
const chg = (sym) => {
  const c = changeOf(sym);
  return `<span class="num ${dir(c.v)}">${c.html}</span>`;
};
const label = (sym) => state.data.defs.get(sym)?.label || state.data.quotes.get(sym)?.label || sym;
const dd = (sym) => {
  const v = state.data.quotes.get(sym)?.drawdownPct;
  return number(v) === null ? "—" : `${v.toFixed(1)}%`;
};

/* ── 문장 속 용어 자동 연결 ─────────────── */
function rich(value) {
  const terms = state.data.glossary.filter((g) => g.term && g.term.length > 1 && !g.term.includes(" · ")).sort((a, b) => b.term.length - a.term.length);
  const raw = String(value || "");
  if (!terms.length) return esc(raw);
  const re = new RegExp(terms.map((g) => g.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const used = new Set();
  let out = "", at = 0;
  for (const mm of raw.matchAll(re)) {
    const t = terms.find((g) => g.term === mm[0]);
    out += esc(raw.slice(at, mm.index));
    out += used.has(t.id) ? esc(mm[0]) : X(`term:${t.id}`, mm[0]);
    used.add(t.id);
    at = mm.index + mm[0].length;
  }
  return out + esc(raw.slice(at));
}
function factLinks(ids) {
  const fs = array(ids).map((id) => state.data.facts.get(id)).filter(Boolean);
  if (!fs.length) return "";
  return `<p class="src">근거 ${fs.map((f) => link(f.url, f.source || f.id)).join(" · ")}</p>`;
}

/* ── 머리말 ─────────────────────────── */
function renderEdition() {
  const { m, roles } = state.data;
  const now = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date());
  $("#edition").innerHTML = `<b>${esc(now)}</b><br>시세 수집 ${esc(KST(m.updatedAt))} · 편집 기준 ${esc(roles.reviewed_at || "—")}`;
}

/* ── 오늘 ─────────────────────────── */
const WHO = [
  ["politician", "정치인"],
  ["professor", "교수"],
  ["economist", "경제인"],
  ["trader", "트레이더"],
];
function renderToday() {
  const { briefing, desk, cfg, roles } = state.data;
  const regime = briefing.market_regime || {};
  const today = roles.today || {};
  const kpis = array(cfg.indices).slice(0, 5);
  const latest = Math.max(...kpis.map((k) => state.data.quotes.get(k.symbol)?.marketTime || 0));
  return `
  <div class="today-top">
    <div class="regime">
      <p class="kicker">${X("regime", "오늘의 장세 한 문장")}</p>
      <h2>${esc(today.headline || regime.label || "시장 자료를 확인하고 있습니다")}</h2>
      <p>${rich(today.summary || regime.summary || "")}</p>
    </div>
    <div>
      <p class="kicker">${X("kpi", "핵심 숫자 5개")} · ${X("change", "전일 대비")}</p>
      <ul class="kpis">${kpis
        .map((k) => `<li>${X(`sym:${k.symbol}`, k.label)}<span class="num">${price(k.symbol)}<small class="muted"> ${esc(k.unit === "pt" ? "" : k.unit)}</small></span><span class="chg">${chg(k.symbol)}</span></li>`)
        .join("")}</ul>
      <p class="kpis-note">${X("market_time", "기준 시각")} 최근 거래 ${esc(KST(latest))} · 거래소마다 시간이 다릅니다</p>
    </div>
  </div>
  <div class="today-grid">
    <section aria-labelledby="topics-h">
      <div class="section-head"><h2 id="topics-h">${X("topics", "오늘 꺼낼 화두 10개")}</h2><p>제목을 누르면 펼쳐집니다</p></div>
      <ol class="topics">${desk.topics.map((t, i) => topicHTML(t, i)).join("")}</ol>
    </section>
    <aside class="rail" aria-label="대화 도구">
      <div>
        <h3>${X("counterpart", "누구와 이야기하나요")}</h3>
        <div class="seg counterparts" role="group" aria-label="대화 상대">${WHO.map(([id, l]) => `<button type="button" data-who="${id}" aria-pressed="false">${l}</button>`).join("")}</div>
        <p class="src" style="margin-top:8px">고르면 각 화두에 그 사람에게 꺼낼 첫마디가 표시됩니다.</p>
      </div>
      <div>
        <h3>${X("catalysts", "다가오는 일정")}</h3>${calendarHTML()}
      </div>
      <div>
        <h3>${X("headline", "이번 주 정치·정책 3줄")}</h3>
        <ol class="small" style="padding-left:1.1em;margin:0">${array(roles.aide?.headline).map((h) => `<li style="padding:3px 0">${rich(h.text)}</li>`).join("")}</ol>
      </div>
    </aside>
  </div>`;
}
function topicHTML(t, i) {
  const counter = t.counterparts || {};
  const facts = array(t.facts);
  return `<li><details class="topic" data-topic="${esc(t.id)}">
    <summary><span class="idx">${String(i + 1).padStart(2, "0")}</span><span><h3>${esc(t.title)}</h3><p class="teaser">${esc(String(t.plain || "").split(/(?<=다\.)\s/)[0])}</p></span><span class="plus" aria-hidden="true">+</span></summary>
    <div class="topic-body">
      <div>
        <h4>${X("why_today", "왜 오늘인가")}</h4><p>${rich(t.why_today || "")}</p>
        ${t.today_note ? `<div class="note-today"><h4>${X("today_note", "오늘 새로 들어온 소식")}</h4><p>${rich(t.today_note)}</p></div>` : ""}
        <h4>쉽게 말하면 ${t.term ? `· ${X(t.term_plain ? `topicterm:${t.id}` : `termname:${t.term}`, t.term)}` : ""}</h4><p>${rich(t.plain)}</p>
        <h4>${X("think_about", "대화 전에 생각할 것")}</h4><ul>${array(t.think_about).map((v) => `<li>${rich(v)}</li>`).join("")}</ul>
        ${facts.length ? `<h4>${X("evidence", "오늘 들어온 근거")}</h4><ul class="facts">${facts
          .map((f) => {
            const s = array(t.sources).find((x) => x.id === f.source_id);
            return `<li><small>${esc(f.type)}${s?.published ? " · " + esc(KST(s.published)) : ""}</small>${link(s?.url, f.text)}</li>`;
          })
          .join("")}</ul>` : ""}
        ${factLinks(t.fact_ids)}
      </div>
      <div>
        <h4>${X("judgment", "내 판단")}</h4><p>${rich(t.judgment)}</p>
        <h4>${X("action", "오늘 할 일")}</h4><p>${rich(t.action)}</p>
        <div class="ask"><h4>${X("conversation_question", "이렇게 물어보기")}</h4><p class="say">${esc(t.conversation_question)}</p></div>
        ${Object.keys(counter).length ? `<h4>${X("counterpart", "상대별 첫마디")}</h4><ul class="openers">${WHO.filter(([id]) => counter[id]).map(([id, l]) => `<li data-who-line="${id}"><b>${l}</b><span>${esc(counter[id])}</span></li>`).join("")}</ul>` : ""}
        <h4>${X("change_mind", "생각을 바꿀 신호")}</h4><p>${rich(t.change_mind)}</p>
      </div>
    </div>
  </details></li>`;
}
function calendarHTML() {
  const { events, roles } = state.data;
  const notes = new Map(array(roles.trader?.events).map((e) => [e.id, e]));
  if (!events.length) return `<p class="empty">확인된 예정 일정이 없습니다.</p>`;
  const now = Date.now();
  return `<ul class="cal">${events
    .slice(0, 5)
    .map((e) => {
      const days = Math.ceil((timestamp(e.date) - now) / 864e5);
      const n = notes.get(e.id);
      return `<li><span class="dday">${days <= 0 ? "D-day" : "D-" + days}</span><div><p>${link(e.url, e.title)}</p><small>${esc(e.display_date || (/T\d/.test(e.date) ? KST(e.date) + " (한국 시간)" : e.date + (e.time_zone === "America/New_York" ? " (미 동부)" : "")))}</small>${n ? `<p class="muted" style="margin-top:4px">${esc(n.plain)}</p>` : ""}</div></li>`;
    })
    .join("")}</ul>`;
}

/* ── 트레이더 ─────────────────────────── */
const GROUPS = [
  ["group-equities", "주식", ["^GSPC", "^IXIC", "^DJI", "^KS11", "^KQ11"]],
  ["group-rates", "금리", ["^IRX", "^FVX", "^TNX", "^TYX"]],
  ["group-fx", "환율 · 달러", ["DX-Y.NYB", "KRW=X"]],
  ["group-commodities", "원자재", ["CL=F", "GC=F", "HG=F"]],
  ["group-risk", "변동성", ["^VIX"]],
];
function renderTrader() {
  const { roles, quotes } = state.data;
  const tr = roles.trader || {};
  const vix = quotes.get("^VIX")?.price;
  const level = vix === undefined || vix === null ? 0 : vix < 15 ? 1 : vix < 20 ? 2 : vix < 30 ? 3 : 4;
  return `
  <div class="desk-top">
    <section>
      <p class="kicker">${X("view-trader", "트레이더 화면")} · 지수 → 금리 → 달러 → 원자재 → 변동성 순서로 읽습니다</p>
      <p class="lede" style="margin:8px 0 20px">${rich(tr.intro || "")}</p>
      <div class="section-head"><h2>${X("today_read", "오늘 시장 읽기")}</h2></div>
      <ol class="read-list">${array(tr.today_read).map((r) => `<li><div>${rich(r.text)}${factLinks(r.fact_ids)}</div></li>`).join("")}</ol>
    </section>
    <aside>
      <div class="vix">
        <p class="kicker">${X("sym:^VIX", "VIX 공포 지수")}</p>
        <p class="big">${price("^VIX")}</p>
        <p>${chg("^VIX")}</p>
        <div class="meter" aria-hidden="true">${[1, 2, 3, 4].map((n) => `<span class="${n <= level ? "on" : ""}"></span>`).join("")}</div>
        <div class="meter-labels"><span>평온</span><span>보통</span><span>불안</span><span>공포</span></div>
        <p class="src" style="margin-top:8px">15 미만 평온 · 20 이상 불안 · 30 이상 공포로 흔히 나눕니다.</p>
      </div>
      <div style="margin-top:32px"><h3 class="small" style="font-weight:600;margin-bottom:8px">${X("catalysts", "다가오는 일정")}</h3>${calendarHTML()}</div>
    </aside>
  </div>

  <section class="section" aria-labelledby="cross-h">
    <div class="section-head"><h2 id="cross-h">${X("cross_asset", "자산별 모니터")}</h2><p>행을 누르면 그 지표를 읽는 법이 나옵니다</p></div>
    <div class="table-wrap"><table class="stack-sm">${heads([["지표"], ["현재", "r"], ["전일 대비", "r"], [X("drawdown", "52주 고점 대비"), "r"], ["최근 거래", "r"]])}<tbody>${GROUPS.map(
      ([key, name, syms]) =>
        `<tr class="group"><td colspan="5">${X(key, name)}</td></tr>` +
        syms
          .filter((s) => quotes.has(s))
          .map((s) => `<tr><td>${X(`sym:${s}`, label(s))} <small class="muted">${esc(unitOf(s) === "pt" ? "" : unitOf(s))}</small></td><td class="r num">${price(s)}</td><td class="r">${chg(s)}</td><td class="r num">${dd(s)}</td><td class="r num small muted">${esc(KST(quotes.get(s).marketTime))}</td></tr>`)
          .join(""),
    ).join("")}</tbody></table></div>
  </section>

  <section class="section" aria-labelledby="curve-h">
    <div class="section-head"><h2 id="curve-h">${X("curve", "미국 금리 곡선")}</h2><p>만기가 길수록 금리가 높은 것이 보통입니다</p></div>
    ${curveHTML()}
  </section>

  <section class="section cols-2">
    <div>
      <div class="section-head"><h2>${X("ai_checklist", "AI 투자 점검표")}</h2></div>
      ${array(tr.ai_checklist).map((c) => `<div class="check"><div><b>${esc(c.item)}</b><span class="muted">${rich(c.why)}</span></div><div><span class="tag up">좋은 신호</span>${rich(c.good_sign)}</div><div><span class="tag down">나쁜 신호</span>${rich(c.bad_sign)}</div></div>`).join("")}
    </div>
    <div>
      <div class="section-head"><h2>${X("scenarios", "가격 시나리오")}</h2><p>지금 시세가 어느 그림에 맞는지</p></div>
      ${marketScenarios(state.data.m.quotes.length ? { quotes: state.data.m.quotes } : {})
        .map((s) => `<div class="scn"><span class="state">${s.observed ? `<span class="pill mark">지금 해당</span>` : s.complete ? `<span class="pill">해당 없음</span>` : `<span class="pill">자료 부족</span>`}</span><div><b>${esc(s.title)}</b><p class="small">${rich(s.plain)}</p><p class="small muted">${rich(s.action)}</p></div></div>`)
        .join("")}
      <div class="section-head" style="margin-top:32px"><h2>${X("habits", "점검 습관")}</h2></div>
      <ul class="rule-list">${array(tr.habits).map((h) => `<li class="small">${rich(h)}</li>`).join("")}</ul>
    </div>
  </section>

  <section class="section" aria-labelledby="basket-h">
    <div class="section-head"><h2 id="basket-h">${X("basket", "AI·반도체 바구니")}</h2><p>개별 종목은 지수 다음에 확인합니다</p></div>
    <div class="table-wrap"><table class="stack-sm">${heads([["종목"], ["현재", "r"], ["전일 대비", "r"], [X("drawdown", "52주 고점 대비"), "r"]])}<tbody>${array(state.data.cfg.watchlist)
      .filter((w) => quotes.has(w.symbol))
      .map((w) => `<tr><td>${esc(w.label)} <small class="muted mono">${esc(w.symbol)}</small></td><td class="r num">${price(w.symbol)}</td><td class="r">${chg(w.symbol)}</td><td class="r num">${dd(w.symbol)}</td></tr>`)
      .join("")}</tbody></table></div>
  </section>`;
}
function curveHTML() {
  const pts = [
    ["^IRX", "3개월", 0.25],
    ["^FVX", "5년", 5],
    ["^TNX", "10년", 10],
    ["^TYX", "30년", 30],
  ]
    .map(([s, l, yrs]) => ({ s, l, yrs, v: state.data.quotes.get(s)?.price }))
    .filter((p) => number(p.v) !== null);
  if (pts.length < 2) return `<p class="empty">금리 자료가 부족합니다.</p>`;
  const W = 560, H = 200, P = 36;
  const xs = (y) => P + (Math.log(y + 1) / Math.log(31)) * (W - P * 2);
  const lo = Math.min(...pts.map((p) => p.v)) - 0.3, hi = Math.max(...pts.map((p) => p.v)) + 0.3;
  const ys = (v) => H - P - ((v - lo) / (hi - lo)) * (H - P * 2);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${xs(p.yrs).toFixed(1)},${ys(p.v).toFixed(1)}`).join(" ");
  const tnx = state.data.quotes.get("^TNX")?.price, irx = state.data.quotes.get("^IRX")?.price;
  const spread = number(tnx) !== null && number(irx) !== null ? (tnx - irx) * 100 : null;
  return `<div class="curve-box"><div class="curve"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="미국 국채 만기별 금리">
    <line class="axis" x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}"/>
    ${[lo + 0.3, (lo + hi) / 2, hi - 0.3].map((v) => `<line class="grid" x1="${P}" x2="${W - P}" y1="${ys(v)}" y2="${ys(v)}"/><text x="0" y="${ys(v) + 4}">${v.toFixed(2)}</text>`).join("")}
    <path class="path" d="${d}"/>
    ${pts.map((p) => `<circle class="dot" cx="${xs(p.yrs)}" cy="${ys(p.v)}" r="4"/><text x="${xs(p.yrs) - 14}" y="${H - P + 18}">${p.l}</text><text x="${xs(p.yrs) - 16}" y="${ys(p.v) - 10}">${p.v.toFixed(2)}%</text>`).join("")}
  </svg></div>
  <div class="spread"><p class="kicker">${X("spread", "10년 − 3개월 금리차")}</p><p class="big ${spread === null ? "" : spread < 0 ? "down" : ""}">${spread === null ? "—" : `${spread > 0 ? "+" : ""}${spread.toFixed(0)}bp`}</p><p class="small muted">${spread === null ? "" : spread < 0 ? "짧은 금리가 더 높은 '역전' 상태입니다. 경기 둔화 신호로 자주 읽힙니다." : "긴 금리가 더 높은 정상 모양입니다. 간격이 넓어지면 장기 물가·재정 걱정이 커졌다는 뜻일 수 있습니다."}</p></div></div>`;
}

/* ── 비서관 ─────────────────────────── */
const STAGES = ["발언", "발의", "통과", "시행"];
const LEVELS = ["평온", "주의", "경계", "위기"];
function stageBar(stage) {
  const at = STAGES.indexOf(stage);
  return `<ol class="stages" aria-label="정책 단계 ${esc(stage)}">${STAGES.map((s, i) => `<li class="${i < at ? "done" : i === at ? "done now" : ""}">${s}</li>`).join("")}</ol>`;
}
function renderAide() {
  const { roles, news } = state.data;
  const a = roles.aide || {};
  const track = (rows) =>
    array(rows)
      .map(
        (r) => `<div class="track"><div><h3>${esc(r.title)}</h3><p>${rich(r.plain)}</p><dl><dt>${X("winners_losers", "웃는 쪽")}</dt><dd>${rich(r.winners)}</dd><dt>${X("winners_losers", "우는 쪽")}</dt><dd>${rich(r.losers)}</dd><dt>다음 확인</dt><dd>${rich(r.next_check)}</dd></dl>${factLinks(r.fact_ids)}</div><div>${X("stage", "진행 단계")}${stageBar(r.stage)}</div></div>`,
      )
      .join("");
  const statements = deriveStatements(news).slice(0, 6);
  const clusters = clusterSignals(news.filter((i) => i.domain === "정치·정책" || i.domain === "거시")).slice(0, 10);
  return `<article class="brief">
    <header class="brief-head">
      <p class="doc">${X("view-aide", "의원실 주간 보고")} · ${esc(a.week || "")} · 작성 기준 ${esc(roles.reviewed_at || "")}</p>
      <h2>국내외 정치·정책 주간 브리핑</h2>
      <p class="kicker">${X("headline", "이번 주 핵심 3줄")}</p>
      <ol class="headline">${array(a.headline).map((h) => `<li>${rich(h.text)}</li>`).join("")}</ol>
    </header>

    <section class="section"><div class="section-head"><h2>${X("tracker", "국내 정책 트래커")}</h2><p>${X("stage", "발언 → 발의 → 통과 → 시행")}</p></div>${track(a.domestic)}</section>
    <section class="section"><div class="section-head"><h2>${X("tracker", "국제 정책 트래커")}</h2><p>미국 결정이 한국 산업에 닿는 길</p></div>${track(a.international)}</section>

    <section class="section"><div class="section-head"><h2>${X("geo", "지정학 온도계")}</h2><p>${X("geo-level", "평온 · 주의 · 경계 · 위기")}</p></div>
      ${array(a.geo)
        .map((g) => {
          const lv = LEVELS.indexOf(g.level) + 1;
          return `<div class="geo-row"><div><h3>${esc(g.name)}</h3><div class="meter" aria-hidden="true">${[1, 2, 3, 4].map((n) => `<span class="${n <= lv ? "on" : ""}"></span>`).join("")}</div><p class="level">${esc(g.level)}</p></div><div><p>${rich(g.why)}</p><p class="small" style="margin-top:6px">${array(g.industries).map((i) => `<span class="pill">${esc(i)}</span>`).join(" ")}</p><p class="small muted" style="margin-top:6px">지켜볼 것 · ${rich(g.watch)}</p>${factLinks(g.fact_ids)}</div></div>`;
        })
        .join("")}
    </section>

    <section class="section"><div class="section-head"><h2>${X("speakers", "발언 해석 보드")}</h2><p>말과 행동, 그 사이를 읽습니다</p></div>
      ${array(a.speakers).map((s) => `<div class="speaker"><div><h3>${esc(s.name)}</h3><p class="small muted">${esc(s.role)}</p></div><div><p class="said">${rich(s.said)}</p><p class="between">${rich(s.between_lines)}</p>${factLinks(s.fact_ids)}</div></div>`).join("")}
      ${statements.length ? `<h3 class="small" style="margin:24px 0 4px;font-weight:600">최근 발언 보도 (자동 수집)</h3><ul class="rule-list">${statements.map((s) => `<li class="small"><span class="pill">${esc(s.actor)}</span> ${link(s.sources[0]?.url, s.statement)}</li>`).join("")}</ul>` : ""}
    </section>

    <section class="section"><div class="section-head"><h2>${X("clusters", "이슈 묶음")}</h2><p>같은 사건 기사를 하나로 묶었습니다 · 자동 수집</p></div>
      ${clusters.length ? clusters.map((c) => `<details class="cluster"><summary><span>${link(c.representative.url, c.title)}<br><small class="muted">${esc(c.representative.source || "")} · ${esc(KST(c.representative.published))}</small></span><span class="pill">${c.related.length ? "+" + c.related.length + "건" : "단독"}</span></summary>${c.related.length ? `<ul>${c.related.map((r) => `<li>${link(r.url, r.title)} <small class="muted">${esc(r.source || "")}</small></li>`).join("")}</ul>` : ""}</details>`).join("") : `<p class="empty">최근 7일 안의 정책 기사가 없습니다.</p>`}
    </section>

    <section class="section cols-2">
      <div><div class="section-head"><h2>${X("questions", "의원께 올릴 질문")}</h2></div><ol style="padding-left:1.2em;margin:0">${array(a.questions).map((q) => `<li style="padding:6px 0;border-bottom:1px solid var(--line)">${rich(q)}</li>`).join("")}</ol></div>
      <div><div class="section-head"><h2>${X("memo", "보고 메모 원칙")}</h2></div><ul class="rule-list">${array(a.memo).map((q) => `<li class="small">${rich(q)}</li>`).join("")}</ul></div>
    </section>
  </article>`;
}

/* ── 교수 ─────────────────────────── */
const FIELD_LABEL = { ai: "AI", semiconductors: "반도체", "climate-tech": "기후테크 · 에너지", finance: "금융업" };
const WIKI_OF = { ai: "ai-infrastructure", semiconductors: "semiconductors", "climate-tech": "climate-tech", finance: "finance" };
function renderProfessor() {
  const p = state.data.roles.professor || {};
  const fields = array(p.fields);
  return `
  <p class="kicker">${X("view-professor", "교수 화면")} · 강의 전에 10분 읽는 트렌드 노트</p>
  <div class="seg field-tabs" role="group" aria-label="분야" style="margin-top:12px">${fields.map((f, i) => `<button type="button" data-field="${esc(f.id)}" aria-pressed="${i === 0}">${esc(FIELD_LABEL[f.id] || f.label || f.id)}</button>`).join("")}</div>
  ${fields.map((f, i) => fieldHTML(f, i)).join("")}
  <section class="section" aria-labelledby="korea-h">
    <div class="section-head"><h2 id="korea-h">${X("portfolio", "대한민국은 무엇으로 먹고사나")}</h2><p>2026년 11월 수출 기준</p></div>
    <div class="cols-2">
      <div>
        <div class="stack" role="img" aria-label="11월 수출 중 반도체 51.8퍼센트"><span style="width:51.8%">반도체 51.8%</span><span style="width:48.2%">그 밖의 모든 품목 48.2%</span></div>
        <p class="src">${link("https://inews24.com/view/2032347", "산업통상부 11월 수출입 동향 보도")}</p>
        <p style="margin-top:12px">${rich(p.korea?.summary || "")}</p>
      </div>
      <div><h3 class="small" style="font-weight:600;margin-bottom:6px">${X("achilles", "아킬레스건")}</h3><p>${rich(p.korea?.achilles || "")}</p></div>
    </div>
  </section>
  <section class="section"><div class="section-head"><h2>${X("relations", "동맹 · 모호 · 견제")}</h2><p>대한민국 기준</p></div>
    <div class="cols-3" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">${array(p.relations)
      .map((r) => `<div class="rel ${r.type === "동맹" ? "ally" : r.type === "견제" ? "rival" : "ambig"}"><p class="kicker">${esc(r.type)}</p><h3>대한민국 ↔ ${esc(r.partner)}</h3><p class="small">${array(r.treaties).map((t) => `<span class="pill">${esc(t)}</span>`).join(" ")}</p><p>${rich(r.cases)}</p><p class="muted">${rich(r.why)}</p></div>`)
      .join("")}</div>
  </section>
  <section class="section"><div class="section-head"><h2>${X("rivals", "핀포인트 라이벌")}</h2></div>
    <div class="cols-2">${array(p.rivals).map((r) => `<div><h3 class="small" style="font-weight:600">${esc(r.title)}</h3><p class="small muted" style="margin:6px 0">무엇을 비교할까 · ${rich(r.data)}</p><p class="lede" style="font-size:var(--fs-md)">${rich(r.talk)}</p></div>`).join("")}</div>
  </section>`;
}
function fieldHTML(f, i) {
  const cat = array(state.data.wiki.categories).find((c) => c.id === WIKI_OF[f.id]) || { stages: [], companies: [] };
  const extra = new Map(array(state.data.roles.professor?.companies).map((c) => [c.name, c]));
  const bottlenecks = new Map(array(state.data.roles.professor?.bottlenecks?.[f.id]).map((b) => [b.stage, b.why]));
  return `<section class="field" data-field-panel="${esc(f.id)}" ${i ? "hidden" : ""}>
    <div class="note">
      <div>
        <h3>${X("field", "쉽게 말하면")}</h3><p class="lede">${rich(f.plain)}</p>
        <h3>지금 무슨 일이</h3><ul class="rule-list">${array(f.now).map((n) => `<li>${rich(n.text)}${factLinks(n.fact_ids)}</li>`).join("")}</ul>
      </div>
      <div>
        <h3>강의에서 짚을 것</h3><p>${rich(f.lecture)}</p>
        <h3>${X("debate", "토론 질문")}</h3><ol style="padding-left:1.2em;margin:0">${array(f.debate).map((d) => `<li style="padding:4px 0">${rich(d)}</li>`).join("")}</ol>
      </div>
    </div>
    <div class="section"><div class="section-head"><h2>${X("chain", "공급망 지도")}</h2><p>${X("bottleneck", "노란 줄은 병목 구간")} · 기업 이름을 누르면 도감이 열립니다</p></div>
      <div class="chain-scroll"><div class="chain">${array(cat.stages)
        .map((s) => {
          const why = bottlenecks.get(s.id);
          return `<div class="stage ${why ? "bottleneck" : ""}"><h3>${esc(s.name)}</h3><p class="sub">${esc(s.subtitle || "")}</p><p>${esc(s.description || "")}</p>${why ? `<p class="small"><span class="mark">병목</span> ${esc(why)}</p>` : ""}<div class="chips">${array(cat.companies)
            .filter((c) => c.stage === s.id)
            .map((c) => `<button type="button" class="chip" data-x="co:${esc(cat.id)}:${esc(c.id)}">${esc(c.name)}</button>`)
            .join("")}</div></div>`;
        })
        .join("")}</div></div>
      <p class="src">${esc(cat.flow_note || "")}</p>
    </div>
    <div class="section"><div class="section-head"><h2>${X("players", "주요 플레이어 도감")}</h2><p>${X("nominal_real", "명목 / 실질 국적")} · ${X("kryptonite", "치명적 약점")}</p></div>
      <div class="players">${array(cat.companies)
        .map((c) => {
          const e = extra.get(c.name) || {};
          return `<div class="player"><div><h3>${esc(c.name)}</h3><p class="who">${esc(c.ticker || "")} · ${esc(c.position || c.business || "")}</p></div><p class="char">${rich(e.character || c.business || "")}</p><dl><dt>국적</dt><dd>${esc(c.country || "")}${e.real_country && e.real_country !== c.country ? ` → 실질 ${esc(e.real_country)}` : ""}</dd><dt>강점</dt><dd>${esc(array(c.strengths).join(" · "))}</dd><dt>약점</dt><dd>${rich(e.kryptonite || array(c.risks)[0] || "")}</dd></dl></div>`;
        })
        .join("")}</div>
    </div>
  </section>`;
}

/* ── 사전 ─────────────────────────── */
function renderGlossary() {
  const g = state.data.glossary;
  return `<div class="section-head"><h2>${X("view-glossary", "용어 사전")}</h2><p>${g.length}개 · 화면 곳곳의 점선 밑줄 말과 연결됩니다</p></div>
  <label class="sr-only" for="q">용어 찾기</label><input id="q" class="search" type="search" placeholder="예: 금리, HBM, 병목" autocomplete="off">
  <div class="terms" id="terms">${g.map((t) => `<div class="term" data-term="${esc(t.term + " " + t.definition)}"><h3>${X(`term:${t.id}`, t.term)}</h3><p>${esc(t.definition)}</p></div>`).join("")}</div>`;
}

const RENDER = { today: renderToday, trader: renderTrader, aide: renderAide, professor: renderProfessor, glossary: renderGlossary };

/* ── 설명 창 ─────────────────────────── */
let opener = null;
function openExplain(key, from) {
  const { explain, glossary, roles, quotes, wiki } = state.data;
  let title = "", plain = "", why = "", how = "", live = "", extra = "";
  const [kind, ...rest] = key.split(":");
  const id = rest.join(":");
  if (kind === "sym") {
    const w = array(roles.trader?.watch).find((x) => x.symbol === id) || {};
    const base = explain.get("kpi") || {};
    title = label(id);
    plain = w.role || base.plain || "";
    how = w.how_to_read || base.how || "";
    why = base.why || "";
    const q = quotes.get(id);
    if (q) live = `<div class="live"><span><span class="num">${price(id)}</span> <small class="muted">${esc(unitOf(id) === "pt" ? "포인트" : unitOf(id))}</small></span><span>${chg(id)}<br><small class="muted">52주 고점 대비 ${dd(id)} · ${esc(KST(q.marketTime))}</small></span></div>`;
  } else if (kind === "topicterm") {
    const t = array(state.data.desk?.topics).find((x) => x.id === id) || {};
    title = t.term || id;
    plain = t.term_plain || "";
    why = `오늘 화두 '${t.title || ""}'를 이해하는 데 필요한 말이다.`;
  } else if (kind === "term" || kind === "termname") {
    const t = glossary.find((g) => (kind === "term" ? g.id === id : g.term === id || g.term.includes(id)));
    title = t?.term || id;
    plain = t?.definition || "이 용어의 설명을 준비하고 있습니다.";
    why = t?.watch || "";
    how = t?.example ? `예: ${t.example}` : "";
    extra = t?.sources?.length ? `<p class="src">${t.sources.map((s) => link(s.url, s.label || "출처")).join(" · ")}</p>` : "";
  } else if (kind === "co") {
    const [catId, coId] = id.split(":");
    const cat = array(wiki.categories).find((c) => c.id === catId);
    const c = array(cat?.companies).find((x) => x.id === coId) || {};
    const e = array(roles.professor?.companies).find((x) => x.name === c.name) || {};
    title = `${c.name || coId}`;
    plain = e.character || c.business || "";
    why = `강점: ${array(c.strengths).join(", ")}`;
    how = `약점: ${e.kryptonite || array(c.risks).join(", ")}`;
    extra = `<p class="small">${esc(c.country || "")}${e.real_country && e.real_country !== c.country ? ` · 실질 이해관계국 ${esc(e.real_country)}` : ""} · ${esc(c.ticker || "")}</p>${c.market_cap ? `<p class="small muted">참고 규모 ${esc(c.market_cap.label)} (${esc(c.market_cap.as_of)})</p>` : ""}<p class="src">${array(c.sources).map((s) => link(s.url, s.label)).join(" · ")}</p>`;
  } else {
    const e = explain.get(key) || {};
    title = e.title || key;
    plain = e.plain || "";
    why = e.why || "";
    how = e.how || "";
  }
  $("#drawer-in").innerHTML = `<div class="drawer-top"><h2 id="drawer-title">${esc(title)}</h2><button type="button" class="close" data-close>닫기</button></div>
    ${live}
    ${plain ? `<div><h3>쉽게 말하면</h3><p class="plain">${esc(plain)}</p></div>` : ""}
    ${why ? `<div><h3>왜 중요할까</h3><p>${esc(why)}</p></div>` : ""}
    ${how ? `<div><h3>화면에서 읽는 법</h3><p>${esc(how)}</p></div>` : ""}
    ${extra}`;
  opener = from || document.activeElement;
  const d = $("#drawer");
  if (!d.open) d.showModal();
  $("[data-close]", d).focus();
}
function closeExplain() {
  const d = $("#drawer");
  if (d.open) d.close();
}

/* ── 라우팅과 이벤트 ─────────────────────── */
function route() {
  const view = (location.hash.match(/^#\/(\w+)/) || [])[1] || "today";
  const v = RENDER[view] ? view : "today";
  document.querySelectorAll(".view").forEach((s) => (s.hidden = s.id !== `view-${v}`));
  document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.view === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.title = `${{ today: "오늘", trader: "트레이더", aide: "비서관", professor: "교수", glossary: "사전" }[v]} | 시장·정책 교차 브리핑`;
}
window.addEventListener("hashchange", () => {
  route();
  window.scrollTo({ top: 0 });
});
document.addEventListener("click", (e) => {
  const x = e.target.closest("[data-x]");
  if (x) {
    e.preventDefault();
    return openExplain(x.dataset.x, x);
  }
  if (e.target.closest("[data-close]")) return closeExplain();
  const who = e.target.closest("[data-who]");
  if (who) {
    const on = who.getAttribute("aria-pressed") !== "true";
    document.querySelectorAll("[data-who]").forEach((b) => b.setAttribute("aria-pressed", String(on && b === who)));
    document.querySelectorAll("[data-who-line]").forEach((li) => li.classList.toggle("on", on && li.dataset.whoLine === who.dataset.who));
    if (on) document.querySelectorAll(".topic").forEach((d, i) => i === 0 && (d.open = true));
    return;
  }
  const field = e.target.closest("[data-field]");
  if (field) {
    document.querySelectorAll("[data-field]").forEach((b) => b.setAttribute("aria-pressed", String(b === field)));
    document.querySelectorAll("[data-field-panel]").forEach((p) => (p.hidden = p.dataset.fieldPanel !== field.dataset.field));
  }
});
$("#drawer").addEventListener("close", () => opener?.focus?.());
$("#drawer").addEventListener("click", (e) => {
  if (e.target.id === "drawer") closeExplain();
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "q") return;
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll("#terms .term").forEach((t) => (t.hidden = q && !t.dataset.term.toLowerCase().includes(q)));
});
boot();
