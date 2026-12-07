// 트렌드 창 — 어느 화면에서나 오른쪽 아래 고정 버튼으로 연다. 지금은 주제 하나(AI).
// 자료: data/ai-trends.json (순위·추천은 사람이 확인, live는 수집 봇이 6시간마다 갱신)
// '자료수집'을 누르면 파일을 새로 읽고 Hacker News에서 화제성·최근 글을 바로 가져온다.
import { normalizeTrends, scoreField, collectLive } from "./ai-trends-core.mjs";

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safe = (u) => (/^https:\/\//.test(String(u || "")) ? String(u) : "");
const LS = "ib-ai-trends-live";
const st = { t: null, mode: "all", field: null, cfield: null, busy: false, msg: "" };

const kst = (v, withTime = true) => {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(+d)) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }).format(d);
};
const fmt = (v, unit) => {
  if (typeof v !== "number") return "—";
  const s = v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  return unit === "%" ? `${s}%` : unit ? `${s}${unit}` : s;
};
const src = (id) => st.t.sources.find((s) => s.id === id);
const srcLink = (id) => {
  const s = src(id);
  if (!s) return "";
  const u = safe(s.url);
  const label = `${s.title}${s.date && s.date !== "live" ? ` · ${s.date}` : ""}`;
  return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>` : esc(label);
};
const model = (id) => st.t.models[id] || { name: id, company: "", country: "" };

async function getJSON(url, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function storedLive() {
  try {
    const v = JSON.parse(localStorage.getItem(LS) || "null");
    return v && v.collected_at ? v : null;
  } catch {
    return null;
  }
}
const newer = (a, b) => (!a ? b : !b ? a : new Date(a.collected_at) >= new Date(b.collected_at) ? a : b);

async function loadFile(fresh = false) {
  const raw = await getJSON(`data/ai-trends.json${fresh ? `?t=${Date.now()}` : ""}`, { cache: fresh ? "no-store" : "no-cache" });
  const t = normalizeTrends(raw);
  t.live = newer(t.live, storedLive());
  st.t = t;
  st.field ||= t.fields[0]?.id || null;
  st.cfield ||= t.consumer.fields[0]?.id || null;
}

/* ── 그리기 ─────────────────────────── */
function rankTable(rows, unit, showValue = true) {
  return `<div class="table-wrap"><table class="trend-table stack-sm"><thead><tr><th scope="col" class="r">순위</th><th scope="col">모델·도구</th><th scope="col">기업</th><th scope="col">국가</th>${showValue ? `<th scope="col" class="r">기준값</th>` : ""}</tr></thead><tbody>${rows
    .map((r, i) => {
      const m = model(r.model);
      const tag = m.open ? `<span class="pill">공개</span>` : m.kind ? `<span class="pill">${esc(m.kind)}</span>` : "";
      return `<tr><td class="r num rank">${i + 1}</td><td><b>${esc(m.name)}</b> ${tag}${r.note ? `<span class="trend-note">${esc(r.note)}</span>` : ""}</td><td>${esc(m.company)}</td><td>${esc(m.country)}</td>${showValue ? `<td class="r num">${fmt(r.value, unit)}</td>` : ""}</tr>`;
    })
    .join("")}</tbody></table></div>`;
}

function secTop() {
  const t = st.t;
  const seg = `<div class="seg" role="group" aria-label="보기"><button type="button" data-tv="all" aria-pressed="${st.mode === "all"}">전체 TOP 10</button><button type="button" data-tv="field" aria-pressed="${st.mode === "field"}">분야별 TOP 5</button></div>`;
  let body = "";
  if (st.mode === "all" && t.overall) {
    body = rankTable(t.overall.rows.slice(0, 10), t.overall.unit) + `<p class="src">기준: ${esc(t.overall.basis)} · ${srcLink(t.overall.source)}</p>`;
  } else {
    const f = t.fields.find((x) => x.id === st.field) || t.fields[0];
    const groups = t.groups.length ? t.groups : [{ id: "", name: "" }];
    const chips = groups
      .map((g) => {
        const fs = t.fields.filter((x) => (g.id ? x.group === g.id : true));
        if (!fs.length) return "";
        return `<div class="trend-group"><span class="trend-group-name">${esc(g.name)}</span><div class="chips">${fs
          .map((x) => `<button type="button" class="chip" data-tf="${esc(x.id)}" aria-pressed="${x.id === f.id}">${esc(x.name)}</button>`)
          .join("")}</div></div>`;
      })
      .join("");
    const hasValue = f.rows.some((r) => typeof r.value === "number");
    body = `<div class="trend-groups">${chips}</div><h4 class="trend-sub">${esc(f.name)} <span class="muted">최대 5개</span></h4>${rankTable(f.rows.slice(0, 5), f.unit, hasValue)}<p class="src">기준: ${esc(f.basis)} · ${srcLink(f.source)}</p>`;
  }
  return `<section class="trend-sec" aria-labelledby="tr-1"><div class="section-head"><h3 id="tr-1"><span class="num">1</span> 주요 AI 모델 순위</h3>${seg}</div>${body}</section>`;
}

function secConsumer() {
  const c = st.t.consumer;
  if (!c.fields.length) return "";
  const f = c.fields.find((x) => x.id === st.cfield) || c.fields[0];
  const buzz = st.t.live?.buzz || {};
  const rows = scoreField(f, c.signals, buzz);
  const chips = `<div class="chips" role="group" aria-label="소비자 반응 분야">${c.fields.map((x) => `<button type="button" class="chip" data-tc="${esc(x.id)}" aria-pressed="${x.id === f.id}">${esc(x.name)}</button>`).join("")}</div>`;
  const list = rows.length
    ? `<ol class="trend-score">${rows
        .map(
          (r, i) => `<li><span class="num rank">${i + 1}</span><b>${esc(r.brand)}</b><span class="bar" aria-hidden="true"><i style="width:${((r.score - 1) / 4) * 100}%"></i></span><span class="num score">${r.score.toFixed(1)}<small>/5</small></span><span class="parts">${r.parts
            .map((p) => `${esc(p.name)} ${p.score.toFixed(1)}${p.id === "buzz" ? ` (${Number(p.raw).toLocaleString("ko-KR")}건)` : ""}`)
            .join(" · ")}</span></li>`,
        )
        .join("")}</ol>`
    : `<p class="empty">이 분야는 아직 점수를 매길 자료가 없습니다.</p>`;
  const usedSig = [...new Set(f.rows.flatMap((r) => Object.keys(r.signals || {})).concat(Object.keys(buzz).length ? ["buzz"] : []))];
  const sigs = usedSig.map((id) => c.signals[id]).filter(Boolean);
  const heads = array(st.t.live?.headlines);
  const news = heads.length
    ? `<h4 class="trend-sub">커뮤니티에서 지금 많이 읽는 AI 글 <span class="muted">Hacker News, 최근 3일 추천순</span></h4><ul class="rule-list trend-news">${heads
        .map(
          (h) => `<li><a href="${esc(safe(h.url) || safe(h.discuss))}" target="_blank" rel="noopener noreferrer">${esc(h.title)}</a><span class="src"><span class="num">${h.points}</span>점 · 댓글 <span class="num">${h.comments}</span> · ${safe(h.discuss) ? `<a href="${esc(h.discuss)}" target="_blank" rel="noopener noreferrer">토론 보기</a>` : ""}</span></li>`,
        )
        .join("")}</ul>`
    : "";
  return `<section class="trend-sec" aria-labelledby="tr-2"><div class="section-head"><h3 id="tr-2"><span class="num">2</span> 소비자 반응 지수</h3><p>1~5점, 높을수록 반응이 좋음</p></div>${chips}${list}<p class="src">이 분야 신호: ${sigs.map((s) => `${esc(s.name)}(${srcLink(s.source)})`).join(", ")}</p>${c.notes.map((n) => `<p class="trend-fact">${esc(n)}</p>`).join("")}${news}</section>`;
}
const array = (v) => (Array.isArray(v) ? v : []);

function secPicks() {
  const t = st.t;
  if (!t.picks.length) return "";
  const picks = `<ul class="rule-list trend-picks">${t.picks
    .map((p) => {
      const m = model(p.model);
      return `<li><span class="field">${esc(p.field)}</span><span><b>${esc(m.name)}</b> <span class="muted small">${esc([m.company, m.country].filter(Boolean).join(" · "))}</span><span class="trend-note">${esc(p.why)}</span></span></li>`;
    })
    .join("")}</ul>`;
  const combos = t.combos.length
    ? `<h4 class="trend-sub">조합 제안</h4><ul class="rule-list trend-combos">${t.combos
        .map(
          (c) => `<li><span class="field">${esc(c.name)}</span><ol class="combo-steps">${c.steps
            .map(([role, id]) => `<li><span class="muted small">${esc(role)}</span> <b>${esc(model(id).name)}</b></li>`)
            .join("")}</ol></li>`,
        )
        .join("")}</ul>`
    : "";
  return `<section class="trend-sec" aria-labelledby="tr-3"><div class="section-head"><h3 id="tr-3"><span class="num">3</span> 지금 추천</h3><p>분야마다 하나씩, 위 순위와 반응을 근거로 고름</p></div>${picks}${combos}</section>`;
}

function render() {
  const t = st.t;
  const live = t.live;
  const status = st.busy
    ? "새 자료를 모으는 중입니다."
    : st.msg || `순위 확인 ${kst(t.checked_at, false) || "날짜 미상"}${live ? ` · 커뮤니티 수집 ${kst(live.collected_at)}` : ""}`;
  $("#trend-in").innerHTML = `
    <div class="trend-top">
      <div><p class="wordmark">트렌드</p><h2 id="trend-title">AI 지금 지도</h2></div>
      <button type="button" class="close" data-trend-close>닫기</button>
    </div>
    <div class="trend-bar">
      <div class="seg" role="group" aria-label="주제"><button type="button" aria-pressed="true">AI</button></div>
      <p class="trend-status" role="status" aria-live="polite"><button type="button" class="collect" data-collect ${st.busy ? "disabled" : ""}>자료수집</button> <span>${esc(status)}</span></p>
    </div>
    ${secTop()}${secConsumer()}${secPicks()}
    <details class="trend-method"><summary>출처와 계산 방법</summary><p>${esc(t.note)}</p><p>${esc(t.consumer.method)}</p><ol>${t.sources.map((s) => `<li><span class="num">${esc(s.id)}</span> ${srcLink(s.id)}</li>`).join("")}</ol></details>`;
}

/* ── 열고 닫기 ─────────────────────────── */
let opener = null;
async function openTrend() {
  const d = $("#trend");
  opener = document.activeElement;
  if (!st.t) {
    $("#trend-in").innerHTML = `<div class="trend-top"><div><p class="wordmark">트렌드</p><h2 id="trend-title">AI 지금 지도</h2></div><button type="button" class="close" data-trend-close>닫기</button></div><p class="empty">자료를 불러오는 중입니다.</p>`;
  }
  if (!d.open) d.showModal();
  if (!st.t) {
    try {
      await loadFile();
    } catch {
      $("#trend-in").insertAdjacentHTML("beforeend", `<p class="empty">트렌드 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>`);
      return;
    }
  }
  render();
  $("[data-trend-close]", d)?.focus({ preventScroll: true });
  $("#trend-fab").setAttribute("aria-expanded", "true");
}
function closeTrend(restore = true) {
  const d = $("#trend");
  if (!d?.open) return;
  d.close();
  $("#trend-fab").setAttribute("aria-expanded", "false");
  if (restore) (opener || $("#trend-fab"))?.focus?.({ preventScroll: true });
}

async function collect() {
  if (st.busy) return;
  st.busy = true;
  st.msg = "";
  render();
  let fileOK = true;
  try {
    await loadFile(true);
  } catch {
    fileOK = false;
  }
  let live = null;
  if (st.t) live = await collectLive(st.t, (u) => getJSON(u, { cache: "no-store" })).catch(() => null);
  st.busy = false;
  if (live) {
    st.t.live = live;
    try {
      localStorage.setItem(LS, JSON.stringify(live));
    } catch {}
    st.msg = `${kst(live.collected_at)} 수집 완료 · 순위 확인 ${kst(st.t.checked_at, false)}`;
  } else {
    st.msg = fileOK ? "커뮤니티 자료를 가져오지 못해 저장된 자료를 보여 줍니다. 잠시 뒤 다시 눌러 주세요." : "새 자료를 가져오지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
  }
  if (st.t) render();
  $("[data-collect]")?.focus({ preventScroll: true });
}

export function initTrends() {
  const fab = $("#trend-fab"), d = $("#trend");
  if (!fab || !d) return;
  fab.addEventListener("click", openTrend);
  d.addEventListener("click", (e) => {
    if (e.target === d) return closeTrend(); // 바깥(배경)을 누르면 닫힘
    const b = e.target.closest("button");
    if (!b) return;
    if (b.matches("[data-trend-close]")) return closeTrend();
    if (b.matches("[data-collect]")) return collect();
    if (b.dataset.tv) st.mode = b.dataset.tv;
    else if (b.dataset.tf) st.field = b.dataset.tf;
    else if (b.dataset.tc) st.cfield = b.dataset.tc;
    else return;
    const key = Object.keys(b.dataset).find((k) => ["tv", "tf", "tc"].includes(k));
    const val = b.dataset[key];
    render();
    $(`[data-${key}="${CSS.escape(val)}"]`, d)?.focus({ preventScroll: true });
  });
  d.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeTrend();
  });
  window.addEventListener("hashchange", () => closeTrend(false));
}
