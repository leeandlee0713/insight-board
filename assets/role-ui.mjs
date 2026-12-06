import { array, number, safeURL } from "./data-model.mjs";
import { periodChange, classifyScope } from "./briefing-room.mjs";
export function createRoleUI({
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
  route,
  companyButton,
  spark,
}) {
  const glossary = array(learning.glossary);
  const help = (id, label = "쉽게 보기") =>
    `<button type="button" class="explain-button" data-explain="${esc(id)}" aria-haspopup="dialog">${esc(label)}</button>`;
  const rich = (value) => {
    const terms = glossary
      .filter((g) => g.term.length > 1 && !g.term.includes(" · "))
      .sort((a, b) => b.term.length - a.term.length);
    const raw = String(value || "");
    let out = "",
      at = 0;
    const pattern = new RegExp(
      terms
        .map((g) => g.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|") || "(?!)",
      "g",
    );
    for (const m of raw.matchAll(pattern)) {
      out += esc(raw.slice(at, m.index));
      const t = terms.find((g) => g.term === m[0]);
      out += `<button class="inline-term" type="button" data-explain="${esc(t.id)}" aria-haspopup="dialog">${esc(m[0])}</button>`;
      at = m.index + m[0].length;
    }
    return out + esc(raw.slice(at));
  };
  const roles = [
    ["all", "전체 화두"],
    ["trader", "트레이더의 질문"],
    ["aide", "보좌관의 질문"],
    ["professor", "교수의 질문"],
  ];
  function topics() {
    if (!desk.topics.length) return "";
    const lens = roles.some(([id]) => id === route().params.get("lens"))
      ? route().params.get("lens")
      : "all";
    const rows =
      lens === "all"
        ? desk.topics
        : desk.topics.filter((t) => t.roles.includes(lens));
    return `<section class="conversation-desk"> <div class="desk-heading"><div><span class="section-number">오늘의 대화 준비</span><h2>지금 꺼낼 화두 10개</h2><p>무슨 일이 있었고, 무엇을 물어야 할까.</p></div><button type="button" class="text-button" data-copy-brief>대화 메모 복사</button></div><div class="segmented role-lenses" aria-label="대화 관점">${roles.map(([id, label]) => `<button id="lens-${id}" type="button" data-route-key="lens" data-route-value="${id}" aria-pressed="${lens === id}">${label}</button>`).join("")}</div><div class="topic-list">${rows
      .map(
        (t) =>
          `<details class="conversation-topic" data-topic="${esc(t.id)}"><summary><span class="topic-index">${String(desk.topics.indexOf(t) + 1).padStart(2, "0")}</span><span><strong>${esc(t.title)}</strong><span class="topic-preview">${esc(t.facts[0]?.text || t.conversation_question)}</span></span><span class="topic-open" aria-hidden="true">+</span></summary><div class="topic-body"><p class="topic-plain">${rich(t.plain)}</p><div class="topic-columns"><section><h3>${t.evidence_type === "current" ? "대화의 근거" : "배경부터 이해하기"}</h3>${
            t.facts.length
              ? `<ul class="fact-list">${t.facts
                  .map((f) => {
                    const s = t.sources.find((x) => x.id === f.source_id);
                    return `<li><small>${esc(f.type)}${s?.published ? " · " + datetime(s.published) : ""}</small>${link(s?.url, f.text)}</li>`;
                  })
                  .join("")}</ul>`
              : `<p>오늘의 새 소식과 구분해 읽는 산업·경제의 기본 구조입니다.</p>`
          }${sources(t.sources)}<h3>생각할 점</h3><ul>${t.think_about.map((v) => `<li>${rich(v)}</li>`).join("")}</ul></section><section class="judgment"><span class="badge">${t.analysis_kind === "gemini" ? "Gemini 분석 · 검토할 판단" : "조건별 판단 기준"}</span><h3>나는 어떻게 판단할까</h3><p>${rich(t.judgment)}</p><h3>지금 할 일</h3><p>${rich(t.action)}</p><h3>생각을 바꿀 신호</h3><p>${rich(t.change_mind)}</p></section></div><div class="conversation-question"><span>이렇게 물어보기</span><p>${esc(t.conversation_question)}</p></div></div></details>`,
      )
      .join("")}</div></section>`;
  }
  function currentDesk() {
    const scope = route().params.get("scope") || "all";
    const rows = desk.topics.filter(
      (t) =>
        t.roles.includes("aide") &&
        (scope === "all" || t.scope === scope || t.scope === "both"),
    );
    const period = desk.coverage.from
      ? `${datetime(desk.coverage.from)} ~ ${datetime(desk.coverage.to)}`
      : "최근 수집 자료";
    return `<section class="policy-desk"><div class="desk-heading"><div><span class="section-number">보좌관의 보고 노트</span><h2>이번 주, 무엇이 달라졌나</h2><p>수집 범위 ${esc(period)} · 최근 7일 중 확보한 자료</p></div>${help("policy", "정책 단계를 읽는 법")}</div><div class="report-frame"><h3>보고 전에 확인할 다섯 가지</h3><ol>${array(
      learning.report_questions,
    )
      .map((q) => `<li>${esc(q)}</li>`)
      .join(
        "",
      )}</ol></div><div class="segmented" aria-label="국내외 이슈"><button type="button" data-route-key="scope" data-route-value="all" aria-pressed="${scope === "all"}">국내·국제 전체</button><button type="button" data-route-key="scope" data-route-value="domestic" aria-pressed="${scope === "domestic"}">국내</button><button type="button" data-route-key="scope" data-route-value="international" aria-pressed="${scope === "international"}">국제</button></div><p class="small muted">국내·국제 구분은 기사 제목 기준이며 양쪽에 걸친 이슈는 함께 표시합니다.</p><div class="report-list">${rows.map((t) => `<details><summary>${esc(t.title)}</summary><div><p>${rich(t.plain)}</p><h3>보고할 판단</h3><p>${rich(t.judgment)}</p><h3>담당자에게 물을 것</h3><p>${esc(t.conversation_question)}</p><h3>확인할 일</h3><p>${rich(t.action)}</p>${sources(t.sources)}<button type="button" class="text-button" data-copy-topic="${esc(t.id)}">이 보고 메모 복사</button></div></details>`).join("") || '<p class="empty">이 범위의 수집 근거가 아직 없습니다.</p>'}</div></section>`;
  }
  function marketDesk() {
    const p = ["day", "week", "month"].includes(route().params.get("period"))
      ? route().params.get("period")
      : "day";
    const groups = [
      ["equities", "주식시장"],
      ["rates", "금리"],
      ["fx", "통화"],
      ["commodities", "원자재"],
      ["risk", "불안의 크기"],
    ];
    return `<section class="cross-asset-desk"><div class="desk-heading"><div><span class="section-number">트레이더의 시장 점검</span><h2>종목보다 먼저, 시장의 방향</h2><p>주식·금리·달러·원자재를 함께 보고 가설을 확인합니다.</p></div>${help("risk", "읽는 순서")}</div><div class="market-controls"><div class="segmented" aria-label="시세 비교 기간">${[
      ["day", "전일 대비"],
      ["week", "5거래일"],
      ["month", "21거래일"],
    ]
      .map(
        ([id, name]) =>
          `<button type="button" id="period-${id}" data-route-key="period" data-route-value="${id}" aria-pressed="${p === id}">${name}</button>`,
      )
      .join(
        "",
      )}</div><span class="small muted">금리 변화는 bp · 나머지는 % · 지연 시세</span></div><div class="asset-groups">${groups
      .map(
        ([id, title]) =>
          `<section class="asset-group"><h3>${title}</h3><div>${[
            ...config.indices,
            ...config.extra,
          ]
            .filter((w) => w.group === id)
            .map((w) => {
              const q = quotes.get(w.symbol),
                v = periodChange(q, p, w.unit);
              return `<button type="button" class="asset-quote" data-explain="quote:${esc(w.symbol)}" aria-haspopup="dialog"><span class="asset-name">${esc(w.label)}</span><strong class="num">${fmt(q?.price)} <small>${esc(w.unit || "")}</small></strong><span class="num ${direction(v)}">${v === null ? "—" : w.unit === "%" ? `${v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}${fmt(v)}bp` : change(v)}</span>${spark(q)}<small class="asset-time">${q?.marketTime ? datetime(q.marketTime) : "—"}${q?.stale ? " · 보관 시세" : ""}</small></button>`;
            })
            .join("")}</div></section>`,
      )
      .join(
        "",
      )}</div><p class="small muted">5·21거래일은 각 자산의 종가 기록을 비교합니다. 거래 시점과 휴장일이 달라 수익률을 단순 합산하지 않습니다.</p></section><section class="scenario-section"><div class="desk-heading"><h2>세 가지 가설로 점검하기</h2>${help("scenario", "가설과 사실의 차이")}</div><div class="scenario-grid">${desk.market_scenarios.map((s) => `<details><summary><span>${esc(s.title)}</span>${s.complete ? `<span class="badge">${s.observed ? "최근 시세에서 조건 일치" : "조건 불일치"}</span>` : ""}</summary><div><p>${rich(s.plain)}</p><p><strong>확인할 일</strong> ${rich(s.action)}</p><div class="ticker-links">${s.symbols.map((symbol) => help("quote:" + symbol, config.indices.concat(config.extra).find((w) => w.symbol === symbol)?.label || symbol)).join("")}</div></div></details>`).join("")}</div></section>${calendar()}`;
  }
  function calendar() {
    return briefing.upcoming_events.length
      ? `<section class="desk-calendar"><div class="desk-heading"><h2>다음 판단을 바꿀 일정</h2>${help("catalysts")}</div><ol class="timeline">${briefing.upcoming_events.map((e) => `<li><time>${esc(e.date_precision === "time" ? datetime(e.date) : e.date + (e.end_date ? " ~ " + e.end_date.slice(5) : "") + " · " + (e.time_zone === "America/New_York" ? "미 동부 현지일" : e.time_zone))}</time><h3>${link(e.url, e.title)}</h3>${e.note ? `<p>${rich(e.note)}</p>` : ""}</li>`).join("")}</ol></section>`
      : "";
  }
  function study(category) {
    let learned = [];
    try {
      learned = JSON.parse(localStorage.getItem("insight-learned") || "[]");
      if (!Array.isArray(learned)) learned = [];
    } catch {}
    const lessons = array(category.lessons),
      done = lessons.filter((l) => learned.includes(l.id)).length;
    const news = items
      .filter((i) => {
        try {
          return (
            i.kind !== "filing" &&
            new RegExp(category.pattern, "i").test(i.title)
          );
        } catch {
          return false;
        }
      })
      .slice(0, 3);
    return `<section class="study-room"><div class="desk-heading"><div><h3>읽고, 설명해 보고, 확인하기</h3><p>먼저 답을 생각한 뒤 펼쳐 보세요. 학습 표시는 이 브라우저에 저장됩니다.</p></div><span class="badge" id="learning-progress">${done} / ${lessons.length} 완료</span></div>${lessons.map((l) => `<article class="lesson"><details><summary>${esc(l.question)}</summary><p>${rich(l.answer)}</p></details><label><input type="checkbox" data-learned="${esc(l.id)}" ${learned.includes(l.id) ? "checked" : ""}> 내 말로 설명할 수 있어요</label></article>`).join("")}${news.length ? `<h3>배운 내용으로 읽어 볼 기사</h3><ul class="compact-list">${news.map((n) => `<li>${link(n.url, n.title)}<small> · ${datetime(n.published)}</small></li>`).join("")}</ul>` : ""}</section>`;
  }
  function explain(id) {
    if (id === "scenario")
      return {
        term: "가설은 확인할 설명입니다",
        definition:
          "가격이 함께 움직였다는 사실과 같은 이유로 움직였다는 설명은 다릅니다.",
        example:
          "주식과 원유가 같이 내려도 원유 공급이 늘어난 날일 수 있습니다.",
        watch: "같은 시점의 가격, 경제 발표, 반대 사례를 확인합니다.",
      };
    if (id.startsWith("quote:")) {
      const symbol = id.slice(6),
        w = [...config.indices, ...config.extra].find(
          (w) => w.symbol === symbol,
        ),
        q = quotes.get(symbol);
      if (!w) return null;
      const g = glossary.find((g) => array(g.symbols).includes(symbol));
      return {
        ...g,
        term: w.label,
        definition: g?.definition || "최근 거래 시세입니다.",
        value: `${fmt(q?.price)} ${w.unit || ""}`,
        example: g?.example,
        watch: g?.watch,
        sources: [
          {
            label:
              "Yahoo Finance · " +
              (q?.marketTime ? datetime(q.marketTime) : "원문 시세"),
            url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`,
          },
          ...array(g?.sources),
        ],
      };
    }
    if (id.startsWith("stage:")) {
      const [, catId, stageId] = id.split(":"),
        cat = categories.find((c) => c.id === catId),
        s = cat?.stages.find((s) => s.id === stageId);
      return s
        ? {
            term: s.name,
            definition: s.description,
            example: `이 단계가 제공하는 것: ${s.output}`,
            watch: cat.flow_note,
            sources: cat.sources,
          }
        : null;
    }
    return glossary.find((g) => g.id === id);
  }
  const memo = (t) =>
    `${t.title}\n\n${t.plain}\n생각할 점: ${t.think_about.join(" / ")}\n판단: ${t.judgment}\n할 일: ${t.action}\n질문: ${t.conversation_question}\n생각을 바꿀 신호: ${t.change_mind}\n${t.sources.map((s) => `${s.title}: ${s.url}`).join("\n")}`;
  return {
    help,
    rich,
    topics,
    currentDesk,
    marketDesk,
    study,
    explain,
    memo,
    calendar,
  };
}
