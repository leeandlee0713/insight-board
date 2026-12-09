// Insight Board v4 — 오늘 / 트레이더 / 비서관 / 학생 / 사전
// 자료: data/*.json (수집 봇이 6시간마다 market·items·briefing·desk 갱신, 원고는 Gemini 초안을 편집해 저장)
// 원칙: 모든 이름표는 .x 버튼 → 설명 창. 열린 창·펼침은 다른 곳을 누르면 저절로 닫힌다.
import { filterNewsItems } from "./content-quality.mjs";
import { normalizeDesk, periodChange } from "./briefing-room.mjs";
import { initTrends } from "./trends.mjs";
import { array, number, safeURL, timestamp, normalizeItems, normalizeMarket, normalizeConfig, normalizeEvents } from "./data-model.mjs";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const KST = (v, opt = {}) =>
  timestamp(v)
    ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, ...opt }).format(timestamp(v))
    : "시각 미확인";
const link = (url, label) => (safeURL(url) ? `<a href="${esc(safeURL(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>` : esc(label));
/** 설명 창 버튼. key: explain.json key · sym:심볼 · term:용어id · topicterm:화두id · pl:분야:단계:순번 · fin:섹터:순번 */
const X = (key, label, cls = "") => `<button type="button" class="x ${cls}" data-x="${esc(key)}">${esc(label)}</button>`;
const dir = (v) => (number(v) === null || v === 0 ? "flat" : v > 0 ? "up" : "down");
const arrow = (v) => (number(v) === null ? "" : v > 0 ? "▲ " : v < 0 ? "▼ " : "");
const heads = (cols) => `<thead><tr>${cols.map(([t, c = ""]) => `<th scope="col" class="${c}">${t}</th>`).join("")}</tr></thead>`;
const state = { data: null };

/* ── 자료 ─────────────────────────── */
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
  const [market, items, events, editorial, desk, learning, roles, explain, facts, config, issues, today, fearGreed] = await Promise.all([
    load("data/market.json", {}),
    load("data/items.json", []),
    load("data/events.json", { events: [] }),
    load("data/editorial.json", { topics: [] }),
    load("data/desk.json", {}),
    load("data/learning.json", { glossary: [] }),
    load("data/roles.json", {}),
    load("data/explain.json", { items: [] }),
    load("data/facts.json", { facts: [] }),
    load("config.json", {}),
    load("data/issues.json", null),
    load("data/today.json", null),
    load("data/fear-greed.json", null),
  ]);
  const cfg = normalizeConfig(config);
  const m = normalizeMarket(market);
  const defs = new Map();
  [...cfg.indices, ...cfg.extra, ...cfg.watchlist, ...cfg.regions.flatMap((r) => r.items), ...cfg.sectors.flatMap((s) => s.items)].forEach((d) => defs.has(d.symbol) || defs.set(d.symbol, d));
  state.data = {
    m,
    cfg,
    defs,
    quotes: new Map(m.quotes.map((q) => [q.symbol, q])),
    desk: normalizeDesk(desk, { items, market, config, events, editorial }),
    events: normalizeEvents(events),
    roles,
    today: today && today.headline ? today : null,
    fg: fearGreed && number(fearGreed.score) !== null ? fearGreed : null,
    issues: issues && array(issues.domestic).length ? issues : roles.aide?.issues || {},
    facts: new Map(array(facts.facts).map((f) => [f.id, f])),
    explain: new Map(array(explain.items).map((e) => [e.key, e])),
    indicators: new Map(array(roles.indicators).map((i) => [i.symbol, i])),
    glossary: array(learning.glossary),
    news: normalizeItems(filterNewsItems(items)),
  };
  renderEdition();
  for (const v of VIEWS) {
    try {
      $(`#view-${v}`).innerHTML = RENDER[v]();
    } catch (e) {
      console.error(v, e);
      $(`#view-${v}`).innerHTML = `<p class="empty">이 화면을 그리는 중 문제가 생겼습니다. 새로고침해 주세요.</p>`;
    }
  }
  route();
  $("#status").textContent = "자료를 모두 불러왔습니다.";
}

/* ── 숫자 ─────────────────────────── */
const unitOf = (sym) => {
  const d = state.data.defs.get(sym), q = state.data.quotes.get(sym);
  return d?.unit || (q?.currency === "KRW" ? "원" : q?.currency === "USD" ? "$" : "");
};
const unitShow = (sym) => (unitOf(sym) === "pt" ? "" : unitOf(sym));
function price(sym) {
  const q = state.data.quotes.get(sym);
  if (!q || number(q.price) === null) return "—";
  const u = unitOf(sym);
  const digits = u === "%" ? 3 : (u === "원" || u === "엔" || u === "루피") && q.price > 500 ? 0 : q.price >= 10000 ? 0 : 2;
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
  return number(v) === null ? { v: null, html: "—" } : { v, html: `${arrow(v)}${v > 0 ? "+" : ""}${v.toFixed(2)}%` };
}
const chg = (sym) => {
  const c = changeOf(sym);
  return `<span class="num ${dir(c.v)}">${c.html}</span>`;
};
/** 수집된 일별 시계열의 첫 값 대비 변화율(약 1개월) */
function monthPct(sym) {
  const s = array(state.data.quotes.get(sym)?.series);
  if (s.length < 5) return null;
  const a = number(s[0][1]), b = number(s[s.length - 1][1]);
  return a && b ? ((b - a) / a) * 100 : null;
}
const pctHTML = (v) => (v === null ? `<span class="num flat">—</span>` : `<span class="num ${dir(v)}">${arrow(v)}${v > 0 ? "+" : ""}${v.toFixed(1)}%</span>`);
const label = (sym) => state.data.defs.get(sym)?.label || state.data.quotes.get(sym)?.label || sym;
const dd = (sym) => {
  const v = state.data.quotes.get(sym)?.drawdownPct;
  return number(v) === null ? "—" : `${v.toFixed(1)}%`;
};
function spark(sym, w = 84, h = 24) {
  const s = array(state.data.quotes.get(sym)?.series).map((p) => number(p[1])).filter((v) => v !== null);
  if (s.length < 3) return "";
  const lo = Math.min(...s), hi = Math.max(...s), r = hi - lo || 1;
  const d = s.map((v, i) => `${i ? "L" : "M"}${((i / (s.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - lo) / r) * (h - 4)).toFixed(1)}`).join(" ");
  return `<svg class="spark ${dir(s[s.length - 1] - s[0])}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}"/></svg>`;
}

/* ── 글 ─────────────────────────── */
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
/** 자동 원고의 근거 기사 링크 */
function srcLinks(list) {
  const s = array(list).filter((x) => safeURL(x?.url));
  return s.length ? `<p class="src">근거 ${s.map((x) => link(x.url, x.source || x.title)).join(" · ")}</p>` : "";
}
function factLinks(ids) {
  const fs = [...new Set(array(ids))].map((id) => state.data.facts.get(id)).filter(Boolean);
  return fs.length ? `<p class="src">근거 ${fs.map((f) => link(f.url, f.source || f.id)).join(" · ")}</p>` : "";
}
const head = (title, note = "", color = "") => `<div class="section-head ${color}"><h2>${title}</h2>${note ? `<p>${note}</p>` : ""}</div>`;

/** 지금부터 몇 분·시간·일 전인지 짧게 */
function ago(v) {
  const t = timestamp(v);
  if (!t) return "";
  const min = Math.round((Date.now() - t) / 6e4);
  if (min < 0) return "";
  return min < 60 ? `${Math.max(1, min)}분 전` : min < 2880 ? `${Math.round(min / 60)}시간 전` : `${Math.round(min / 1440)}일 전`;
}
function renderEdition() {
  const { m, roles, today } = state.data;
  const now = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date());
  const age = ago(m.updatedAt);
  const stale = timestamp(m.updatedAt) && Date.now() - timestamp(m.updatedAt) > 12 * 36e5;
  $("#edition").innerHTML = `<b>${esc(now)}</b><br>시세 ${esc(KST(m.updatedAt))}${age ? ` <span class="${stale ? "stale" : ""}">(${esc(age)}${stale ? " · 갱신 지연" : ""})</span>` : ""} · 6시간마다 갱신 · 문구 ${esc(today ? KST(today.generated_at) : roles.reviewed_at || "—")}`;
}

/* ── 오늘 ─────────────────────────── */
const THEMES = ["정치", "경제", "사회", "주식", "국제"];
function renderToday() {
  const { desk, cfg, roles, today } = state.data;
  const t = today || roles.today || {};
  const qs = (th) => (today?.questions?.[th]?.length ? today.questions[th] : array(roles.today?.questions?.[th]));
  const kpis = cfg.indices;
  const latest = Math.max(0, ...kpis.map((k) => state.data.quotes.get(k.symbol)?.marketTime || 0));
  return `
  <section class="front" aria-labelledby="kpi-h">
    <div class="hero">
      <p class="kicker">${X("regime", "오늘의 장세 한 문장")}</p>
      <h2>${esc(t.headline || "시장 자료를 확인하고 있습니다")}</h2>
      <p class="lede">${rich(t.summary || "")}</p>
      ${today ? srcLinks(today.sources) : factLinks(t.fact_ids)}
      ${glanceHTML()}
    </div>
    <div class="ticker">
      <div class="ticker-head"><h2 id="kpi-h">${X("kpi", "세계 핵심 지표 10개")}</h2><p>${X("change", "전일 대비")} · ${X("market_time", "기준")} ${esc(KST(latest))}</p></div>
      <ul class="kpis">${kpis.map((k) => kpiRow(k.symbol)).join("")}</ul>
    </div>
    <div class="region">
      <button type="button" class="toggle" data-toggle="regions" aria-expanded="false">국가·권역별 지표 <span aria-hidden="true">＋</span></button>
      ${X("region", "이게 뭔가요")}
      <div class="panel" data-panel="regions" hidden>
        <div class="chips" role="group" aria-label="권역">${cfg.regions.map((r) => `<button type="button" class="chip" data-region="${esc(r.id)}" aria-pressed="false"><span class="flag">${esc(r.flag || "")}</span>${esc(r.name)}</button>`).join("")}</div>
        ${cfg.regions.map((r) => `<ul class="kpis sub" data-region-panel="${esc(r.id)}" hidden>${r.items.map((i) => kpiRow(i.symbol)).join("")}</ul>`).join("")}
        <p class="src">권역을 고르면 그 지역을 대표하는 주가지수와 환율이 나옵니다.</p>
      </div>
    </div>
  </section>
  <div class="today-grid">
    <section aria-labelledby="topics-h">
      ${head(`<span id="topics-h">${X("topics", "오늘 꺼낼 화두 10개")}</span>`, "대화 전에 하나씩 펼쳐 읽기")}
      <ol class="topics">${desk.topics.map((tp, i) => topicHTML(tp, i)).join("")}</ol>
    </section>
    <aside class="rail" aria-label="대화 도구">
      <div class="card">
        <h3>${X("talk", "누구와 이야기하나요")}</h3>
        <p class="small muted">주제를 누르면 흥미를 끄는 질문 3개가 나옵니다.</p>
        <div class="chips">${THEMES.map((th) => `<button type="button" class="chip" data-toggle="talk-${th}" aria-expanded="false">${th}</button>`).join("")}</div>
        ${THEMES.map((th) => `<div class="panel talk" data-panel="talk-${th}" hidden><ol>${qs(th).map((q) => `<li><p class="say">${esc(q.q)}</p><p class="small muted">${esc(q.hint || "")}</p>${q.sources ? srcLinks(q.sources) : factLinks(q.fact_ids)}</li>`).join("") || `<li class="muted">준비 중입니다.</li>`}</ol></div>`).join("")}
      </div>
      <div class="card"><h3>${X("catalysts", "다가오는 일정")}</h3>${calendarHTML(4)}</div>
    </aside>
  </div>`;
}
/** 지난 일정을 뺀 공식 일정 */
function upcoming() {
  const now = Date.now();
  return state.data.events.filter((e) => (timestamp(e.end_date || e.date) || 0) > now - 864e5);
}
const dday = (e) => {
  const days = Math.ceil((timestamp(e.date) - Date.now()) / 864e5);
  return days <= 0 ? "D-day" : "D-" + days;
};
/** 오늘 한눈에: 다른 화면의 핵심 하나씩을 네 줄로. 자료가 없는 줄은 그리지 않는다. */
function glanceHTML() {
  const { cfg, roles, issues } = state.data;
  const rows = [];
  const movers = cfg.indices.map((k) => k.symbol).filter((s) => unitOf(s) !== "%").map((s) => [s, changeOf(s).v]).filter(([, v]) => number(v) !== null);
  if (movers.length) {
    const [s] = movers.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    rows.push(["가장 큰 변동", `${X(`sym:${s}`, label(s))} ${chg(s)}`]);
  }
  const match = roles.trader?.now?.match;
  if (match) rows.push(["시장 국면", `<a href="#/trader">${esc(match)}</a>`]);
  const ev = upcoming()[0];
  if (ev) rows.push(["다음 일정", `<span class="num dd">${dday(ev)}</span> ${link(ev.url, ev.title)}`]);
  const hot = [...array(issues?.domestic), ...array(issues?.international)].find((r) => number(r.heat) >= 3);
  if (hot) rows.push(["뜨거운 쟁점", `<a href="#/aide">${esc(hot.title)}</a>`]);
  return rows.length ? `<dl class="glance" aria-label="오늘 한눈에">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : "";
}
function kpiRow(sym) {
  return `<li>${X(`sym:${sym}`, label(sym))}<span class="num">${price(sym)}<small class="muted"> ${esc(unitShow(sym))}</small></span><span class="chg">${chg(sym)}</span>${spark(sym)}</li>`;
}
function topicHTML(t, i) {
  const facts = array(t.facts);
  return `<li><details class="topic excl" data-group="topics" data-topic="${esc(t.id)}">
    <summary><span class="idx">${String(i + 1).padStart(2, "0")}</span><span><h3>${esc(t.title)}</h3><p class="teaser">${esc(String(t.plain || "").split(/(?<=다\.)\s/)[0])}</p></span><span class="plus" aria-hidden="true">＋</span></summary>
    <div class="topic-body">
      <div>
        <h4>${X("why_today", "왜 오늘인가")}</h4><p>${rich(t.why_today || "")}</p>${srcLinks(t.why_sources)}
        ${t.today_note ? `<div class="note-today"><h4>${X("today_note", "오늘 새로 들어온 소식")}</h4><p>${rich(t.today_note)}</p></div>` : ""}
        <h4>쉽게 말하면 ${t.term ? `· ${X(t.term_plain ? `topicterm:${t.id}` : `termname:${t.term}`, t.term)}` : ""}</h4><p>${rich(t.plain)}</p>
        <h4>${X("think_about", "대화 전에 생각할 것")}</h4><ul>${array(t.think_about).map((v) => `<li>${rich(v)}</li>`).join("")}</ul>
      </div>
      <div>
        <h4>${X("judgment", "내 판단")}</h4><p>${rich(t.judgment)}</p>
        <div class="ask"><h4>${X("conversation_question", "이렇게 물어보기")}</h4><p class="say">${esc(t.conversation_question)}</p></div>
        ${facts.length ? `<h4>${X("evidence", "오늘 들어온 근거")}</h4><ul class="facts">${facts
          .map((f) => {
            const s = array(t.sources).find((x) => x.id === f.source_id);
            return `<li><small>${esc(f.type)}${s?.published ? " · " + esc(KST(s.published)) : ""}</small>${link(s?.url, f.text)}</li>`;
          })
          .join("")}</ul>` : ""}
        ${factLinks(t.fact_ids)}
      </div>
    </div>
  </details></li>`;
}
function calendarHTML(limit = 7, cls = "") {
  const { roles } = state.data;
  const notes = new Map(array(roles.trader?.events).map((e) => [e.id, e]));
  const list = upcoming().slice(0, limit);
  if (!list.length) return `<p class="empty">확인된 예정 일정이 없습니다.</p>`;
  return `<ul class="cal ${cls}">${list
    .map((e) => {
      const n = notes.get(e.id);
      const when = e.display_date || (/T\d/.test(e.date) ? KST(e.date) + " (한국 시간)" : e.date + (e.end_date ? `~${e.end_date.slice(5)}` : "") + (e.time_zone === "America/New_York" ? " (미 동부)" : ""));
      return `<li><span class="dday">${dday(e)}</span><div><p>${link(e.url, e.title)}</p><small>${esc(when)}</small>${n ? `<p class="small">${esc(n.plain)}</p><p class="small muted">볼 것 · ${esc(n.watch)}</p>` : ""}</div></li>`;
    })
    .join("")}</ul>`;
}

/* ── 트레이더 ─────────────────────────── */
const TILES = [
  ["주식", ["^GSPC", "^IXIC", "^DJI", "^KS11", "^KQ11"]],
  ["금리", ["^IRX", "^FVX", "^TNX", "^TYX"]],
  ["환율 · 달러", ["DX-Y.NYB", "KRW=X", "AUDUSD=X", "AUDCNY=X"]],
  ["원자재", ["CL=F", "BZ=F", "GC=F", "HG=F"]],
  ["위험 선호", ["^VIX", "BTC-USD"]],
];
const q$ = (s) => number(state.data.quotes.get(s)?.price);
/** 보드 6개: 값과 구간 번호(0부터). 구간 문구는 roles.trader.boards[].levels 순서와 맞춘다. sev는 막대 색(1 안심 ~ 3 경계). */
function boardValues() {
  const aud = q$("AUDUSD=X"), audCny = q$("AUDCNY=X"), audM = monthPct("AUDUSD=X"), cuM = monthPct("HG=F");
  const vix = q$("^VIX"), tnx = q$("^TNX"), irx = q$("^IRX"), hg = q$("HG=F"), gc = q$("GC=F"), oil = q$("CL=F");
  const spread = tnx !== null && irx !== null ? (tnx - irx) * 100 : null;
  const dxy = monthPct("DX-Y.NYB"), btc = monthPct("BTC-USD"), ndx = monthPct("^IXIC");
  const cgGap = monthPct("HG=F") !== null && monthPct("GC=F") !== null ? monthPct("HG=F") - monthPct("GC=F") : null;
  const pick = (v, f) => (v === null ? -1 : f(v));
  const sgn = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
  return [
    { id: "vix", name: "VIX 공포지수", sym: "^VIX", value: vix === null ? "—" : vix.toFixed(2), idx: pick(vix, (v) => (v < 15 ? 0 : v < 20 ? 1 : 2)), sev: [1, 2, 3] },
    { id: "curve", name: "미 10년 − 3개월 금리차", value: spread === null ? "—" : `${spread > 0 ? "+" : ""}${spread.toFixed(0)}bp`, idx: pick(spread, (v) => (v > 50 ? 0 : v >= -10 ? 1 : 2)), sev: [1, 2, 3] },
    { id: "dollar", name: "달러 힘 (1개월)", sym: "DX-Y.NYB", value: dxy === null ? "—" : sgn(dxy), idx: pick(dxy, (v) => (v > 1 ? 0 : v >= -1 ? 1 : 2)), sev: [3, 1, 2] },
    { id: "credit", name: "위험 선호 (비트코인·나스닥 1개월)", value: btc === null || ndx === null ? "—" : `${sgn(btc)} · ${sgn(ndx)}`, idx: btc === null || ndx === null ? -1 : btc > 0 && ndx > 0 ? 0 : btc < 0 && ndx < 0 ? 2 : 1, sev: [1, 2, 3] },
    { id: "copper_gold", name: "구리/금 비율 (1개월 차이)", value: hg !== null && gc ? `${((hg / gc) * 1000).toFixed(2)}` : "—", idx: pick(cgGap, (v) => (v > 2 ? 0 : v >= -2 ? 1 : 2)), sev: [1, 2, 3] },
    { id: "aud", name: "호주달러 동향 (1개월)", sym: "AUDUSD=X", value: aud === null ? "—" : `${aud.toFixed(4)}$`, idx: pick(audM, (v) => (v > 1 ? 0 : v >= -1 ? 1 : 2)), sev: [1, 2, 3],
      note: [audM !== null ? `1개월 ${sgn(audM)}` : "", audCny !== null ? `위안 기준 ${audCny.toFixed(3)}` : "", cuM !== null ? `구리 1개월 ${sgn(cuM)}` : ""].filter(Boolean).join(" · "),
      alert: audM !== null && cuM !== null && audM < -1 && cuM < -2 ? `호주달러(${sgn(audM)})와 구리(${sgn(cuM)})가 한 달 동안 함께 약했습니다.` : "" },
    { id: "oil", name: "WTI 유가", sym: "CL=F", value: oil === null ? "—" : `${oil.toFixed(2)}$`, idx: pick(oil, (v) => (v < 70 ? 0 : v < 90 ? 1 : 2)), sev: [1, 2, 3] },
  ];
}
/** 공포·탐욕 나침반: CNN Fear & Greed 0~100 반원 게이지 */
const FG_ZONES = [
  ["extreme fear", "극단적 공포", 0, 25],
  ["fear", "공포", 25, 45],
  ["neutral", "중립", 45, 56],
  ["greed", "탐욕", 56, 76],
  ["extreme greed", "극단적 탐욕", 76, 100],
];
const fgZone = (v) => FG_ZONES.find((z) => v < z[3]) || FG_ZONES[4];
const FG_PART_ZONE = { "extreme fear": "극단적 공포", fear: "공포", neutral: "중립", greed: "탐욕", "extreme greed": "극단적 탐욕" };
function gaugeSVG(score) {
  const cx = 160, cy = 160, R = 148, r = 100, rl = 124;
  const pt = (v, rad) => {
    const a = Math.PI * (1 - v / 100);
    return [(cx + rad * Math.cos(a)).toFixed(1), (cy - rad * Math.sin(a)).toFixed(1)];
  };
  const arc = (a, b) => {
    const [x1, y1] = pt(a, R), [x2, y2] = pt(b, R), [x3, y3] = pt(b, r), [x4, y4] = pt(a, r);
    return `M${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2} L${x3},${y3} A${r},${r} 0 0 0 ${x4},${y4} Z`;
  };
  const cur = fgZone(score)[0];
  const zones = FG_ZONES.map(([id, name, a, b]) => {
    const [lx, ly] = pt((a + b) / 2, rl);
    const words = name.split(" ");
    const text = words.length > 1 ? words.map((w, i) => `<tspan x="${lx}" dy="${i ? 14 : -3}">${w}</tspan>`).join("") : name;
    return `<path class="fg-zone${id === cur ? " on" : ""}" d="${arc(a + 0.6, b - 0.6)}"/><text class="fg-zl${id === cur ? " on" : ""}" x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle">${text}</text>`;
  }).join("");
  const ticks = [0, 25, 50, 75, 100].map((v) => {
    const [x, y] = pt(v, r - 12);
    return `<text class="fg-tick" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle">${v}</text>`;
  }).join("");
  const [nx, ny] = pt(score, r + 6), [bx1, by1] = pt(score - 50, 7), [bx2, by2] = pt(score + 50, 7);
  return `<svg class="fg-gauge" viewBox="0 0 320 172" role="img" aria-label="공포·탐욕 지수 ${score}, ${fgZone(score)[1]}">${zones}${ticks}<path class="fg-needle" d="M${nx},${ny} L${bx1},${by1} L${bx2},${by2} Z"/><circle class="fg-hub" cx="${cx}" cy="${cy}" r="38"/><text class="fg-score" x="${cx}" y="${cy - 6}" text-anchor="middle" dominant-baseline="middle">${Math.round(score)}</text></svg>`;
}
function fearGreedHTML() {
  const fg = state.data.fg;
  if (!fg) return "";
  const score = number(fg.score);
  const z = fgZone(score);
  const prev = fg.previous || {};
  const row = (name, v) => {
    if (number(v) === null) return "";
    const d = score - v;
    return `<li><span>${esc(name)}</span><span class="num">${Math.round(v)}</span><span class="small muted">${esc(fgZone(v)[1])}</span><span class="num small ${dir(d)}">${arrow(d)}${d > 0 ? "+" : ""}${d.toFixed(0)}</span></li>`;
  };
  const parts = array(fg.parts).filter((p) => number(p.score) !== null);
  const stale = Date.now() - (timestamp(fg.fetched_at) || 0) > 24 * 36e5;
  return `<div class="fg">
    <div class="fg-dial">
      <p class="kicker">${X("fear_greed", "공포·탐욕 나침반")}</p>
      ${gaugeSVG(score)}
      <p class="fg-now">지금 <b>${esc(z[1])}</b> 구간</p>
    </div>
    <div class="fg-side">
      <ul class="fg-hist" aria-label="과거 값과 지금의 차이"><li class="fg-hist-h"><span>시점</span><span>값</span><span>구간</span><span>지금과 차이</span></li>${row("전일 종가", prev.close)}${row("1주 전", prev.week)}${row("1개월 전", prev.month)}${row("1년 전", prev.year)}</ul>
      ${parts.length ? `<details class="fg-parts"><summary>지수를 이루는 7가지 신호</summary><ul>${parts.map((p) => `<li><span>${esc(p.name)}</span><span class="bar fg-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, p.score)).toFixed(0)}%"></i></span><span class="num">${Math.round(p.score)}</span><span class="small muted">${esc(FG_PART_ZONE[p.zone] || "")}</span></li>`).join("")}</ul></details>` : ""}
      <p class="small muted">기준 ${esc(KST(fg.as_of))} · 수집 ${esc(KST(fg.fetched_at))}${stale ? ` <span class="stale">· 갱신 지연</span>` : ""} · ${link(fg.source?.url, "CNN Fear & Greed")}</p>
    </div>
  </div>`;
}
function boardsHTML() {
  const text = new Map(array(state.data.roles.trader?.boards).map((b) => [b.id, b]));
  return `<div class="boards">${boardValues()
    .map((b) => {
      const lv = array(text.get(b.id)?.levels);
      const cur = lv[b.idx];
      const sev = b.idx < 0 ? 0 : b.sev[b.idx];
      return `<div class="board sev-${sev}"><p class="kicker">${X(`board:${b.id}`, b.name)}</p><p class="big num">${esc(b.value)}</p>${b.sym ? `<p>${chg(b.sym)} ${spark(b.sym, 120, 28)}</p>` : ""}${b.note ? `<p class="small muted board-note">${esc(b.note)}</p>` : ""}
        <ol class="zones">${lv.map((l, i) => `<li class="${i === b.idx ? `on sev-${b.sev[i]}` : ""}">${esc(l.range)}</li>`).join("")}</ol>${cur ? `<p class="small"><b>지금</b> ${esc(cur.read)}</p>` : `<p class="small muted">자료가 모자랍니다.</p>`}${b.alert ? `<p class="small"><b>함께 볼 것</b> ${esc(b.alert)}</p>` : ""}</div>`;
    })
    .join("")}</div>`;
}
function renderTrader() {
  const { roles, cfg } = state.data;
  const tr = roles.trader || {};
  const sText = new Map(array(tr.sectors).map((s) => [s.id, s]));
  const now = tr.now || {};
  return `
  ${head(X("boards", "시장 온도 보드"), "지금 속한 구간을 표시합니다")}
  ${fearGreedHTML()}
  ${boardsHTML()}
  <section class="section">
    ${head(X("tiles", "자산별 시세"), X("change", "전일 대비"))}
    <div class="tiles">${TILES.map(([g, syms]) => `<div class="tile-group"><h3>${esc(g)}</h3>${syms.filter((s) => state.data.quotes.has(s)).map((s) => { const c = changeOf(s); return `<div class="tile ${dir(c.v)}">${X(`sym:${s}`, label(s))}<span class="num">${price(s)}<small> ${esc(unitShow(s))}</small></span><span class="num">${c.html}</span></div>`; }).join("")}</div>`).join("")}</div>
  </section>
  <section class="section">
    ${head(X("sectors", "섹터별 동향"), "섹터를 누르면 대표 기업과 ETF가 펼쳐집니다")}
    <div class="chips sector-chips">${cfg.sectors.map((s) => { const etf = s.items[0]; return `<button type="button" class="chip" data-toggle="sector-${esc(s.id)}" aria-expanded="false">${esc(s.name)} ${state.data.quotes.has(etf.symbol) ? `<span class="small">${chg(etf.symbol)}</span>` : ""}</button>`; }).join("")}</div>
    ${cfg.sectors
      .map((s) => {
        const t = sText.get(s.id) || {};
        return `<div class="panel sector" data-panel="sector-${esc(s.id)}" hidden><h3>${esc(s.name)}</h3>${t.plain ? `<p>${esc(t.plain)}</p>` : ""}${t.watch ? `<p class="small muted">볼 것 · ${esc(t.watch)}</p>` : ""}
        <div class="table-wrap"><table class="stack-sm">${heads([["종목·ETF"], ["현재", "r"], ["전일 대비", "r"], ["1개월", "r"], [X("drawdown", "52주 고점 대비"), "r"]])}<tbody>${s.items
          .map((i) => `<tr><td>${esc(i.label)}${i.etf ? ` <span class="pill">기준</span>` : ""} <small class="muted mono">${esc(i.symbol)}</small></td><td class="r num">${price(i.symbol)} <small class="muted">${esc(unitShow(i.symbol))}</small></td><td class="r">${chg(i.symbol)}</td><td class="r">${pctHTML(monthPct(i.symbol))}</td><td class="r num">${dd(i.symbol)}</td></tr>`)
          .join("")}</tbody></table></div></div>`;
      })
      .join("")}
  </section>
  <section class="section">
    ${head(X("scenarios", "시나리오"), "전문가들이 흔히 쓰는 국면 구분과 교과서적 대응 · 개인 투자 권유가 아닙니다")}
    <div class="now-box">
      <p class="kicker">${X("scenario_now", "지금 판단")}</p>
      <h3>지금은 <mark>${esc(now.match || "판단 대기")}</mark>에 가깝다</h3>
      <p class="actions">${array(now.action).map((a) => `<span class="act">${esc(a)}</span>`).join("")}</p>
      <p>${rich(now.why || "")}</p>
      ${now.context ? `<p class="small"><b>시간의 눈금</b> ${rich(now.context)}</p>` : ""}
      ${now.flip ? `<p class="small muted">판단을 바꿀 조건 · ${rich(now.flip)}</p>` : ""}
      ${factLinks(now.fact_ids)}
    </div>
    ${array(tr.scenarios).length ? `<div class="scn-head" aria-hidden="true"><span>국면</span><span>무슨 일이</span><span>신호</span><span>교과서적 대응</span></div>` : ""}
    <ol class="scenarios">${array(tr.scenarios)
      .map((s) => `<li class="scn ${s.name === now.match ? "on" : ""}"><h3>${esc(s.name)}${s.name === now.match ? ` <span class="pill mark">지금</span>` : ""}</h3><div><p>${esc(s.meaning)}</p><p class="small muted">${esc(s.horizon)}</p></div><ul class="signs">${array(s.signs).map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="actions">${array(s.action).map((a) => `<span class="act">${esc(a)}</span>`).join("")}</p></li>`)
      .join("")}</ol>
  </section>
  <section class="section">
    ${head(X("catalysts", "다가오는 주요 일정 7개"), "한국 시간 기준")}
    ${calendarHTML(7, "wide")}
  </section>`;
}

/* ── 비서관 ─────────────────────────── */
const STAGES = ["발언", "발의", "통과", "시행"];
const LEVELS = ["평온", "주의", "경계", "위기"];
const stageBar = (stage) => {
  const at = STAGES.indexOf(stage);
  return `<ol class="stages" aria-label="정책 단계 ${esc(stage)}">${STAGES.map((s, i) => `<li class="${i < at ? "done" : i === at ? "done now" : ""}">${s}</li>`).join("")}</ol>`;
};
const heat = (n) => `<span class="heat" aria-label="뜨거운 정도 ${n}">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;
function issueList(rows, group) {
  return `<ol class="issues">${array(rows)
    .map((r, i) => `<li><details class="issue excl" data-group="${group}"><summary><span class="idx">${i + 1}</span><span><b>${esc(r.title)}</b></span>${heat(number(r.heat) || 1)}</summary><div class="issue-body"><p>${rich(r.what)}</p>${array(r.sides).length ? `<div class="sides">${array(r.sides).map((s) => `<div><b>${esc(s.who)}</b><p class="small">${rich(s.says)}</p></div>`).join("")}</div>` : ""}<p class="small"><b>왜 중요한가</b> ${rich(r.why)}</p><p class="small muted">다음에 볼 것 · ${rich(r.next)}</p>${factLinks(r.fact_ids)}${array(r.sources).length ? `<p class="src">기사 ${array(r.sources).map((x) => link(x.url, x.source || x.title)).join(" · ")}</p>` : ""}${r.added_on ? `<p class="src">${esc(r.added_on)} 새로 올라옴</p>` : ""}</div></details></li>`)
    .join("")}</ol>`;
}
function renderAide() {
  const { roles } = state.data;
  const a = roles.aide || {};
  const iss = state.data.issues || {};
  const changed = array(iss.changes);
  const track = (rows) =>
    `<div class="tracks">${array(rows)
      .map((r) => `<div class="track"><div class="track-top"><h3>${esc(r.title)}</h3>${stageBar(r.stage)}</div><p>${rich(r.plain)}</p><dl><dt>${X("winners_losers", "웃는 쪽")}</dt><dd>${rich(r.winners)}</dd><dt>${X("winners_losers", "우는 쪽")}</dt><dd>${rich(r.losers)}</dd><dt>다음 확인</dt><dd>${rich(r.next_check)}</dd></dl>${factLinks(r.fact_ids)}</div>`)
      .join("")}</div>`;
  /** 단계별 개수: "통과 3 · 시행 2" */
  const stageCount = (rows) => STAGES.map((s) => [s, array(rows).filter((r) => r.stage === s).length]).filter(([, n]) => n).map(([s, n]) => `${s} ${n}`).join(" · ");
  const geo = array(a.geo).map((g, i) => ({ ...g, lv: LEVELS.indexOf(g.level) + 1, i })).sort((x, y) => y.lv - x.lv || x.i - y.i);
  const geoCount = [...LEVELS].reverse().map((l) => [l, geo.filter((g) => g.level === l).length]).filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join(" · ");
  return `
  <section aria-labelledby="iss-h">
    ${head(`<span id="iss-h">${X("issues", "쟁점")}</span>`, `최근 2주 · ${esc(iss.reviewed_at ? `검토 ${iss.reviewed_at}` : "")} · ${X("heat", "점 3개 = 가장 뜨거움")}`)}
    ${changed.length ? `<p class="small changed"><b>오늘 바뀐 쟁점</b> ${changed.map((c) => `${esc(c.removed)} → ${esc(c.added)}`).join(" · ")}</p>` : ""}
    <div class="cols-2">
      <div><h3 class="col-title">국내 사회·정치 ${array(iss.domestic).length}</h3>${issueList(iss.domestic, "iss-d")}</div>
      <div><h3 class="col-title">국제 사회·정치 ${array(iss.international).length}</h3>${issueList(iss.international, "iss-i")}</div>
    </div>
  </section>
  <section class="section">${head(X("tracker", "국내 정책"), `${esc(stageCount(a.domestic))} · ${X("stage", "발언 → 발의 → 통과 → 시행")}`)}${track(a.domestic)}</section>
  <section class="section">${head(X("tracker", "국제 정책"), `${esc(stageCount(a.international))} · 미국·일본의 결정이 한국 산업에 닿는 길`)}${track(a.international)}</section>
  <section class="section">${head(X("geo", `지정학 온도계 ${geo.length}곳`), `${esc(geoCount)} · 위험한 곳부터 · ${X("geo-level", "단계 읽는 법")}`)}
    <div class="geo-grid">${geo
      .map((g) => {
        const lv = g.lv;
        return `<div class="geo-card lv-${lv}"><div class="geo-top"><h3>${esc(g.name)}</h3><span class="level">${esc(g.level)}</span></div><div class="meter" aria-hidden="true">${[1, 2, 3, 4].map((n) => `<span class="${n <= lv ? "on" : ""}"></span>`).join("")}</div><p>${rich(g.why)}</p><p class="small">${array(g.industries).map((i) => `<span class="pill">${esc(i)}</span>`).join(" ")}</p><p class="small muted">지켜볼 것 · ${rich(g.watch)}</p>${factLinks(g.fact_ids)}</div>`;
      })
      .join("")}</div>
  </section>`;
}

/* ── 학생 ─────────────────────────── */
const FIELD_LABEL = { ai: "AI", semiconductors: "반도체", "climate-tech": "기후테크", finance: "금융업", countries: "국가분석" };
function renderStudent() {
  const s = state.data.roles.student || {};
  const fields = array(s.fields);
  const tabs = [...fields.map((f) => f.id), "countries"];
  return `
  <div class="student-top"><p class="kicker">${X("view-student", "학생 화면")}</p><h2>오늘의 공부 노트</h2><p class="lede">분야를 고르고, 목표 → 개념 → 지금 일어나는 일 → 확인 문제 순서로 읽습니다.</p></div>
  <div class="seg field-tabs" role="tablist" aria-label="분야">${tabs.map((id, i) => `<button type="button" role="tab" data-field="${esc(id)}" aria-selected="${i === 0}" class="${id === "countries" ? "end" : ""}">${esc(FIELD_LABEL[id] || id)}</button>`).join("")}</div>
  ${fields.map((f, i) => fieldHTML(f, i)).join("")}
  <section class="field" data-field-panel="countries" hidden>${countriesHTML(array(s.countries))}</section>`;
}
function fieldHTML(f, i) {
  return `<section class="field" data-field-panel="${esc(f.id)}" ${i ? "hidden" : ""}>
    <div class="note">
      <div>
        <p class="goal">${X("goal", "오늘의 학습 목표")} ${esc(f.goal || "")}</p>
        <h3>${X("field", "쉽게 말하면")}</h3><p class="lede">${rich(f.plain)}</p>
        <h3>${X("concepts", "핵심 개념 카드")}</h3>
        <div class="concepts">${array(f.concepts).map((c) => `<div class="concept"><b>${esc(c.term)}</b><p class="small">${esc(c.plain)}</p></div>`).join("")}</div>
      </div>
      <div>
        <h3>지금 무슨 일이</h3><ul class="rule-list">${array(f.now).map((n) => `<li>${rich(n.text)}${factLinks(n.fact_ids)}</li>`).join("")}</ul>
        <h3>${X("quiz", "확인 문제")}</h3>
        <ol class="quiz">${array(f.quiz).map((q) => `<li><details class="excl" data-group="quiz-${esc(f.id)}"><summary>${esc(q.q)}</summary><p class="small">${esc(q.a)}</p></details></li>`).join("")}</ol>
        <h3>토론해 보기</h3><ol class="debate small">${array(f.debate).map((d) => `<li>${rich(d)}</li>`).join("")}</ol>
      </div>
    </div>
    ${f.id === "finance" ? financeHTML(f) : chainHTML(f)}
  </section>`;
}
function playerRow(p, key) {
  return `<li><span class="rank">${p.rank ? p.rank : "–"}</span>${X(key, p.name)}<span class="country">${esc(p.real_country || "")}</span></li>`;
}
function chainHTML(f) {
  return `<div class="section">${head(X("chain", "공급망 지도"), `${X("bottleneck", "굵은 윗줄 = 병목")} · ${X("rank", "숫자 = 순위")} · ${X("real_country", "오른쪽 = 실질 국적")}`)}
    <div class="chain-scroll"><div class="chain">${array(f.chain)
      .map((s, si) => `<div class="stage ${s.bottleneck ? "bottleneck" : ""}"><h3>${esc(s.name)}</h3><p class="small">${esc(s.plain || "")}</p>${s.bottleneck && s.why ? `<p class="small"><span class="mark">병목</span> ${esc(s.why)}</p>` : ""}<ol class="players">${array(s.players).map((p, pi) => playerRow(p, `pl:${f.id}:${si}:${pi}`)).join("")}</ol></div>`)
      .join("")}</div></div>
    <p class="src">순위는 2025년 무렵 널리 쓰이는 점유율·매출 기준을 Gemini가 정리한 참고치입니다. 기업 이름을 누르면 순위 기준과 실질 국적 이유가 나옵니다.</p></div>`;
}
const RING = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--viz-${n})`);
function ringSVG(sectors) {
  const n = sectors.length || 1, R = 120, r = 70, C = 150;
  const pt = (a, rad) => [C + rad * Math.sin(a), C - rad * Math.cos(a)];
  return `<svg class="ring" viewBox="0 0 300 300" role="img" aria-label="금융업 섹터 원형 도표">${sectors
    .map((s, i) => {
      const a0 = (i / n) * 2 * Math.PI + 0.01, a1 = ((i + 1) / n) * 2 * Math.PI - 0.01, big = a1 - a0 > Math.PI ? 1 : 0;
      const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r), [x3, y3] = pt(a0, r);
      const [lx, ly] = pt((a0 + a1) / 2, (R + r) / 2);
      return `<g class="slice" data-toggle="fin-${i}" tabindex="0" role="button" aria-label="${esc(s.name)}"><path d="M${x0},${y0} A${R},${R} 0 ${big} 1 ${x1},${y1} L${x2},${y2} A${r},${r} 0 ${big} 0 ${x3},${y3} Z" fill="${RING[i % RING.length]}"/><text x="${lx}" y="${ly}">${i + 1}</text></g>`;
    })
    .join("")}<text class="center" x="150" y="146">금융업</text><text class="center small" x="150" y="166">${n}개 섹터</text></svg>`;
}
function financeHTML(f) {
  const sectors = array(f.sectors);
  return `<div class="section">${head("금융업 지도", "섹터별로 보거나 순위별로 봅니다")}
    <div class="seg fin-tabs" role="tablist"><button type="button" data-fin="sectors" aria-selected="true">${esc("섹터별로 보기")}</button><button type="button" data-fin="ranking" aria-selected="false">${esc("순위별로 보기")}</button></div>
    <div data-fin-panel="sectors">
      <p class="small muted">${X("fin-sectors", "원형 도표 읽는 법")} · 조각이나 이름을 누르면 그 섹터의 기업이 나옵니다.</p>
      <div class="fin-wrap">${ringSVG(sectors)}<ol class="legend">${sectors.map((s, i) => `<li><button type="button" class="chip" data-toggle="fin-${i}" aria-expanded="false"><i style="background:${RING[i % RING.length]}"></i>${i + 1}. ${esc(s.name)}</button></li>`).join("")}</ol></div>
      ${sectors.map((s, i) => `<div class="panel" data-panel="fin-${i}" hidden><h3>${esc(s.name)}</h3><p class="small">${esc(s.plain || "")}</p><ol class="players wide">${array(s.players).map((p, pi) => playerRow(p, `fin:${i}:${pi}`)).join("")}</ol></div>`).join("")}
    </div>
    <div data-fin-panel="ranking" hidden>
      <p class="small muted">${X("fin-ranking", "순위 기준")} · S&P Global(2026년 4월) 총자산 기준</p>
      <ol class="bank-rank">${array(f.ranking).map((b) => `<li><span class="rank">${esc(b.rank)}</span><div><b>${esc(b.name)}</b> <small class="muted">${esc(b.country)}</small><p class="small muted">${esc(b.note || "")}</p></div><span class="num">${esc(b.assets)}</span></li>`).join("")}</ol>
      ${factLinks(["G23"])}
    </div></div>`;
}
const CONTINENTS = ["아시아", "아메리카", "유럽", "중동·아프리카", "오세아니아"];
function countriesHTML(list) {
  const groups = CONTINENTS.map((c) => [c, list.filter((x) => String(x.continent || "").includes(c.split("·")[0]) || (c === "중동·아프리카" && /중동|아프리카/.test(x.continent || "")))]).filter(([, l]) => l.length);
  return `${head(X("countries", "국가분석"), "나라 이름을 누르면 분석이 열립니다")}
  <div class="continents">${groups.map(([c, l]) => `<div><h3 class="col-title">${esc(c)}</h3><div class="chips">${l.map((x) => `<button type="button" class="chip" data-toggle="ctry-${esc(x.id)}" aria-expanded="false"><span class="flag">${esc(x.flag || "")}</span>${esc(x.name)}</button>`).join("")}</div></div>`).join("")}</div>
  ${list.map((x) => `<div class="panel country" data-panel="ctry-${esc(x.id)}" hidden>${countryHTML(x)}</div>`).join("")}`;
}
function countryHTML(x) {
  const ex = array(x.exports);
  const share = (s) => number(String(s || "").replace(/[^\d.]/g, "")) || 0;
  return `<div class="country-head"><span class="flag big">${esc(x.flag || "")}</span><div><h3>${esc(x.name)}은(는) 무엇으로 먹고사나</h3><p>${rich(x.summary)}</p></div></div>
  <div class="cols-2">
    <div><h4>${X("exports", "주력 수출품")} <small class="muted">${esc(x.year || "")} 대략치</small></h4>
      <ul class="bars">${ex.map((e, i) => `<li><span>${esc(e.item)}</span><span class="bar"><i style="width:${Math.min(100, share(e.share)) || 8}%;background:${i ? "var(--ink-3)" : "var(--accent)"}"></i></span><span class="num small">${esc(e.share || "")}</span></li>`).join("")}</ul>
      <h4>${X("achilles", "아킬레스건")}</h4><p>${rich(x.achilles)}</p>
      ${x.korea_link ? `<h4>${X("korea_link", "한국과의 연결")}</h4><p>${rich(x.korea_link)}</p>` : ""}
    </div>
    <div><h4>${X("relations", "관계")}</h4>${array(x.relations).map((r) => `<div class="rel ${r.type === "동맹" ? "ally" : r.type === "견제" ? "rival" : "ambig"}"><p class="kicker">${esc(r.type)}</p><b>${esc(x.name)} ↔ ${esc(r.partner)}</b><p class="small">${rich(r.why)}</p></div>`).join("")}
      <h4>${X("rivals", "맞수")}</h4>${array(x.rivals).map((r) => `<p><b>${esc(r.title)}</b><br><span class="small">${rich(r.talk)}</span></p>`).join("")}
    </div>
  </div>${factLinks(x.fact_ids)}`;
}

/* ── 사전 ─────────────────────────── */
function renderGlossary() {
  const g = state.data.glossary;
  return `${head(X("view-glossary", "용어 사전"), `${g.length}개 · 화면 곳곳의 점선 밑줄 말과 연결됩니다`)}
  <div class="search-row"><label class="sr-only" for="q">용어 찾기</label><input id="q" class="search" type="search" placeholder="예: 금리, HBM, 병목" autocomplete="off" aria-describedby="q-count"><kbd class="key" aria-hidden="true">/</kbd><p id="q-count" class="small muted" role="status" aria-live="polite"></p></div>
  <p class="empty" id="q-empty" hidden>찾는 말이 없습니다. 다른 낱말로 찾아 보세요.</p>
  <div class="terms" id="terms">${g.map((t) => `<div class="term" data-term="${esc(t.term + " " + t.definition)}"><h3>${X(`term:${t.id}`, t.term)}</h3><p>${esc(t.definition)}</p></div>`).join("")}</div>`;
}

const VIEWS = ["today", "trader", "aide", "student", "glossary"];
const RENDER = { today: renderToday, trader: renderTrader, aide: renderAide, student: renderStudent, glossary: renderGlossary };
const TITLES = { today: "오늘", trader: "트레이더", aide: "비서관", student: "학생", glossary: "사전" };

/* ── 설명 창 (모달이 아닌 옆 창: 다른 곳을 누르면 닫힘) ─────── */
let opener = null;
function sec(title, body) {
  return body ? `<div><h3>${esc(title)}</h3><p>${esc(body)}</p></div>` : "";
}
function openExplain(key, from) {
  const { explain, glossary, roles, quotes, indicators } = state.data;
  const [kind, ...rest] = key.split(":");
  const id = rest.join(":");
  let title = "", body = "", live = "", extra = "";
  if (kind === "sym") {
    const i = indicators.get(id) || {};
    title = i.name || label(id);
    const q = quotes.get(id);
    if (q) live = `<div class="live"><span><span class="num">${price(id)}</span> <small class="muted">${esc(unitOf(id) === "pt" ? "포인트" : unitOf(id))}</small></span><span>${chg(id)} · 1개월 ${pctHTML(monthPct(id))}<br><small class="muted">52주 고점 대비 ${dd(id)} · ${esc(KST(q.marketTime))}</small></span></div>`;
    body = i.what
      ? sec("이게 뭐예요", i.what) + sec("오르면", i.up) + sec("내리면", i.down) + sec("무엇이 이걸 움직이나", i.moved_by) + (array(i.affects).length ? `<div><h3>이게 흔들면 따라 흔들리는 것</h3><p>${array(i.affects).map((a) => `<span class="pill">${esc(a)}</span>`).join(" ")}</p></div>` : "")
      : sec("이게 뭐예요", `${label(id)} 시세입니다.`);
  } else if (kind === "topicterm") {
    const t = array(state.data.desk?.topics).find((x) => x.id === id) || {};
    title = t.term || id;
    body = sec("쉽게 말하면", t.term_plain) + sec("어디에 나오나", `오늘 화두 '${t.title || ""}'`);
  } else if (kind === "term" || kind === "termname") {
    const t = glossary.find((g) => (kind === "term" ? g.id === id : g.term === id || g.term.includes(id)));
    title = t?.term || id;
    body = sec("쉽게 말하면", t?.definition || "사전에 아직 없는 말입니다. 문맥으로 읽어 주세요.") + sec("왜 중요할까", t?.watch) + sec("예", t?.example);
    extra = t?.sources?.length ? `<p class="src">${t.sources.map((s) => link(s.url, s.label || "출처")).join(" · ")}</p>` : "";
  } else if (kind === "pl" || kind === "fin") {
    let p = {};
    if (kind === "pl") {
      const [fid, si, pi] = id.split(":");
      const f = array(roles.student?.fields).find((x) => x.id === fid);
      const st = array(f?.chain)[si];
      p = array(st?.players)[pi] || {};
      extra = `<p class="small muted">공급망 단계 · ${esc(st?.name || "")}</p>`;
    } else {
      const [si, pi] = id.split(":");
      const f = array(roles.student?.fields).find((x) => x.id === "finance");
      const st = array(f?.sectors)[si];
      p = array(st?.players)[pi] || {};
      extra = `<p class="small muted">금융 섹터 · ${esc(st?.name || "")}</p>`;
    }
    title = p.name || "";
    body = sec("하는 일", p.role) + sec("순위", p.rank ? `${p.rank}위 · ${p.basis || "기준 미상"}` : p.basis || "순위 자료가 확실하지 않아 비워 두었습니다.") + sec("실질 국적", [p.real_country, p.why_country].filter(Boolean).join(" — "));
  } else if (kind === "board") {
    const b = array(roles.trader?.boards).find((x) => x.id === id) || {};
    const e = explain.get("boards") || {};
    title = boardValues().find((x) => x.id === id)?.name || id;
    body = sec("무엇을 재나", b.what || e.plain) + (array(b.levels).length ? `<div><h3>구간별 읽기</h3><ul>${array(b.levels).map((l) => `<li><b>${esc(l.range)}</b> ${esc(l.read)}</li>`).join("")}</ul></div>` : "");
  } else {
    const e = explain.get(key) || {};
    title = e.title || key;
    body = sec("쉽게 말하면", e.plain) + sec("왜 중요할까", e.why) + sec("화면에서 읽는 법", e.how);
  }
  $("#drawer-in").innerHTML = `<div class="drawer-top"><h2 id="drawer-title">${esc(title)}</h2><button type="button" class="close" data-close>닫기</button></div>${live}${body}${extra}`;
  opener = from || document.activeElement;
  const d = $("#drawer");
  if (!d.open) d.show();
  $("[data-close]", d).focus({ preventScroll: true });
}
function closeExplain(restore = true) {
  const d = $("#drawer");
  if (!d.open) return;
  d.close();
  if (restore) opener?.focus?.({ preventScroll: true });
}

/* ── 열림 관리: 한 번에 하나만, 다른 곳을 누르면 닫힘 ─────── */
function closePanels(except) {
  $$("[data-panel]:not([hidden])").forEach((p) => {
    if (except && (p === except || p.contains(except))) return;
    p.hidden = true;
    $$(`[data-toggle="${p.dataset.panel}"]`).forEach((t) => t.setAttribute("aria-expanded", "false"));
  });
}
function closeDetails(except) {
  $$("details.excl[open]").forEach((d) => {
    if (except && (d === except || d.contains(except))) return;
    d.open = false;
  });
}
function togglePanel(name) {
  const p = $(`[data-panel="${name}"]`);
  if (!p) return;
  const open = p.hidden;
  closePanels(open ? p.parentElement.closest("[data-panel]") : null);
  p.hidden = !open;
  $$(`[data-toggle="${name}"]`).forEach((t) => t.setAttribute("aria-expanded", String(open)));
}

function route() {
  const view = (location.hash.match(/^#\/(\w+)/) || [])[1] || "today";
  const v = RENDER[view] ? view : view === "professor" ? "student" : "today";
  $$(".view").forEach((s) => (s.hidden = s.id !== `view-${v}`));
  $$(".tabs a").forEach((a) => (a.dataset.view === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.body.dataset.view = v;
  document.title = `${TITLES[v]} | 시장·정책 교차 브리핑`;
}
window.addEventListener("hashchange", () => {
  closePanels();
  closeDetails();
  closeExplain(false);
  route();
  window.scrollTo({ top: 0 });
});
document.addEventListener("click", (e) => {
  const drawer = $("#drawer");
  if (drawer.contains(e.target)) {
    if (e.target.closest("[data-close]")) closeExplain();
    else {
      const x = e.target.closest("[data-x]");
      if (x) openExplain(x.dataset.x, opener);
    }
    return;
  }
  const x = e.target.closest("[data-x]");
  if (x) {
    e.preventDefault();
    closePanels(x);
    closeDetails(x);
    return openExplain(x.dataset.x, x);
  }
  closeExplain(false);
  const tg = e.target.closest("[data-toggle]");
  const summary = e.target.closest("summary");
  closeDetails(summary ? summary.parentElement : e.target);
  if (tg) return togglePanel(tg.dataset.toggle);
  closePanels(e.target);
  const region = e.target.closest("[data-region]");
  if (region) {
    const on = region.getAttribute("aria-pressed") !== "true";
    $$("[data-region]").forEach((b) => b.setAttribute("aria-pressed", String(on && b === region)));
    $$("[data-region-panel]").forEach((p) => (p.hidden = !(on && p.dataset.regionPanel === region.dataset.region)));
    return;
  }
  const field = e.target.closest("[data-field]");
  if (field) {
    $$("[data-field]").forEach((b) => b.setAttribute("aria-selected", String(b === field)));
    $$("[data-field-panel]").forEach((p) => (p.hidden = p.dataset.fieldPanel !== field.dataset.field));
    return;
  }
  const fin = e.target.closest("[data-fin]");
  if (fin) {
    $$("[data-fin]").forEach((b) => b.setAttribute("aria-selected", String(b === fin)));
    $$("[data-fin-panel]").forEach((p) => (p.hidden = p.dataset.finPanel !== fin.dataset.fin));
  }
});
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if ($("#trend")?.open) return; // 트렌드 창은 자기 키(Escape)만 받는다
  if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (/^[1-5]$/.test(e.key)) {
      location.hash = `#/${VIEWS[Number(e.key) - 1]}`;
      return;
    }
    if (e.key === "/" && !$("#drawer").open) {
      e.preventDefault();
      if (location.hash !== "#/glossary") location.hash = "#/glossary";
      setTimeout(() => $("#q")?.focus(), 60);
      return;
    }
  }
  if (e.key === "Escape") {
    if ($("#drawer").open) return closeExplain();
    closePanels();
    closeDetails();
  }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("g.slice")) {
    e.preventDefault();
    togglePanel(e.target.dataset.toggle);
  }
});
$("#drawer").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeExplain();
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "q") return;
  const q = e.target.value.trim().toLowerCase();
  const all = $$("#terms .term");
  all.forEach((t) => (t.hidden = q && !t.dataset.term.toLowerCase().includes(q)));
  const shown = all.filter((t) => !t.hidden).length;
  $("#q-count").textContent = q ? `${all.length}개 중 ${shown}개` : "";
  $("#q-empty").hidden = !q || shown > 0;
});
initTrends();
boot();
