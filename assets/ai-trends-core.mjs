// 트렌드(AI) 계산 — 브라우저와 수집 봇(scripts/ai-trends.mjs)이 함께 쓴다.
// 소비자 반응 지수: 신호마다 1~5점으로 바꾸고(lo=1점, hi=5점, 사이는 직선, log면 로그 눈금) 무게 평균.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);

/** 한 신호 값을 1~5점으로 */
export function toFive(value, sig) {
  const v = num(value);
  if (v === null || !sig) return null;
  const f = sig.log ? (x) => Math.log10(Math.max(x, 1e-9)) : (x) => x;
  const lo = f(sig.lo), hi = f(sig.hi);
  if (!(hi > lo)) return null;
  const t = Math.min(1, Math.max(0, (f(v) - lo) / (hi - lo)));
  return 1 + 4 * t;
}

/** 소비자 반응 한 분야를 점수 순으로. buzz: {질의어: 글 수} */
export function scoreField(field, signals, buzz = {}) {
  const rows = arr(field?.rows).map((r) => {
    const values = { ...(r.signals || {}) };
    if (r.q && num(buzz[r.q]) !== null) values.buzz = buzz[r.q];
    const parts = [];
    let sum = 0, w = 0;
    for (const [id, raw] of Object.entries(values)) {
      const sig = signals?.[id];
      const s = toFive(raw, sig);
      if (s === null) continue;
      const weight = num(sig.weight) ?? 1;
      sum += s * weight;
      w += weight;
      parts.push({ id, name: sig.name || id, raw, score: Math.round(s * 10) / 10 });
    }
    const core = parts.some((p) => p.id !== "buzz"); // 화제성만으로는 점수를 매기지 않는다
    return { brand: r.brand, q: r.q, score: w && core ? Math.round((sum / w) * 10) / 10 : null, parts };
  });
  return rows.filter((r) => r.score !== null).sort((a, b) => b.score - a.score || a.brand.localeCompare(b.brand));
}

/** 데이터 정리: 구버전·빈 자료에도 화면이 그려지도록 */
export function normalizeTrends(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    title: d.title || "AI",
    checked_at: d.checked_at || null,
    rankings_updated_at: d.rankings_updated_at || null,
    note: d.note || "",
    sources: arr(d.sources).filter((s) => s && s.id),
    models: d.models && typeof d.models === "object" ? d.models : {},
    overall: d.overall && arr(d.overall.rows).length ? d.overall : null,
    groups: arr(d.groups),
    fields: arr(d.fields).filter((f) => f && f.id && arr(f.rows).length),
    consumer: {
      method: d.consumer?.method || "",
      signals: d.consumer?.signals || {},
      fields: arr(d.consumer?.fields).filter((f) => f && f.id),
      notes: arr(d.consumer?.notes),
    },
    picks: arr(d.picks).filter((p) => p && p.model),
    combos: arr(d.combos).filter((c) => c && arr(c.steps).length),
    live: d.live && typeof d.live === "object" ? d.live : null,
  };
}

/** 화제성을 물어볼 질의어 목록 (중복 제거) */
export const buzzQueries = (t) => [...new Set(t.consumer.fields.flatMap((f) => f.rows.map((r) => r.q)).filter(Boolean))];

const HN = "https://hn.algolia.com/api/v1";
/** 최근 days일 동안 질의어가 제목·본문에 나온 Hacker News 글 수를 묻는 주소 */
export const hnCountURL = (q, now = Date.now(), days = 30) =>
  `${HN}/search?query=${encodeURIComponent(`"${q}"`)}&tags=story&hitsPerPage=0&numericFilters=${encodeURIComponent(`created_at_i>${Math.floor(now / 1000) - days * 86400}`)}`;
/** 최근 days일 AI 관련 인기 글 */
export const hnHeadlinesURL = (now = Date.now(), days = 3) =>
  `${HN}/search?query=${encodeURIComponent("AI model")}&tags=story&hitsPerPage=40&numericFilters=${encodeURIComponent(`created_at_i>${Math.floor(now / 1000) - days * 86400},points>40`)}`;

export function parseHeadlines(json, limit = 6) {
  return arr(json?.hits)
    .filter((h) => h && h.title && num(h.points) !== null)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map((h) => ({
      title: String(h.title).slice(0, 200),
      url: /^https?:\/\//.test(h.url || "") ? h.url : `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`,
      discuss: `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`,
      points: h.points,
      comments: num(h.num_comments) ?? 0,
      at: h.created_at || null,
    }));
}

/** 실시간 수집: 화제성 글 수 + 최근 화제 글. fetchJSON(url) → JSON. 하나라도 성공하면 결과를 돌려준다. */
export async function collectLive(t, fetchJSON, now = Date.now()) {
  const qs = buzzQueries(t);
  const buzz = {};
  let ok = 0;
  const jobs = qs.map(async (q) => {
    try {
      const j = await fetchJSON(hnCountURL(q, now));
      if (num(j?.nbHits) !== null) {
        buzz[q] = j.nbHits;
        ok++;
      }
    } catch {}
  });
  let headlines = [];
  jobs.push(
    (async () => {
      try {
        headlines = parseHeadlines(await fetchJSON(hnHeadlinesURL(now)));
      } catch {}
    })(),
  );
  await Promise.all(jobs);
  if (!ok && !headlines.length) return null;
  return { collected_at: new Date(now).toISOString(), source: "S16", window_days: 30, buzz, headlines };
}

/* ── 순위 자동 갱신: LMArena 공개 리더보드 자료 (Hugging Face, 키 불필요) ───────────── */
const HF = "https://datasets-server.huggingface.co/filter";
export const ARENA_DATASET = "lmarena-ai/leaderboard-dataset";
/** 한 리더보드(설정·분류)의 최신 상위 len개를 묻는 주소 */
export const arenaURL = (config, category = "overall", len = 100) =>
  `${HF}?dataset=${encodeURIComponent(ARENA_DATASET)}&config=${encodeURIComponent(config)}&split=latest&where=${encodeURIComponent(`"category"='${category}'`)}&orderby=${encodeURIComponent('"rank"')}&offset=0&length=${len}`;

/** 자동으로 바꾸는 분야. 사람이 고른 분야(UI 도구·건축·3D·음성·음악·브랜딩)는 그대로 둔다 */
export const AUTO = [
  { field: "overall", config: "text", n: 10, basis: "LMArena 글 대화 종합 점수 (블라인드 사용자 투표, 같은 모델의 다른 설정은 하나로 묶음)" },
  { field: "chat", config: "text", n: 5, basis: "LMArena 글 대화 블라인드 투표 점수" },
  { field: "open", config: "text", n: 5, open: true, basis: "LMArena 글 대화 점수 중 공개(오픈) 라이선스 모델만" },
  { field: "code", config: "webdev", n: 5, basis: "LMArena 웹·앱 만들기(WebDev) 블라인드 투표 점수" },
  { field: "search", config: "search", n: 5, basis: "LMArena 검색 답변 블라인드 투표 점수" },
  { field: "agent", config: "agent", n: 5, basis: "LMArena 에이전트(여러 단계 일 해내기) 점수" },
  { field: "graphic", config: "text_to_image", n: 5, basis: "LMArena 글→이미지 블라인드 투표 점수" },
  { field: "video", config: "text_to_video", n: 5, basis: "LMArena 글→영상 블라인드 투표 점수" },
];
const key = (o) => String(o || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** 같은 모델의 설정 차이(High·Max·Thinking 등)를 하나로 */
export const baseName = (n) =>
  String(n || "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/[-_ ](high|max|xhigh|low|medium|thinking|preview|latest)$/i, "")
    .trim();
const display = (n) => baseName(n).replace(/\s+/g, " ");
export function parseArena(json) {
  return arr(json?.rows)
    .map((r) => r?.row || r)
    .map((r) => ({
      name: String(r.model_name || ""),
      org: String(r.organization || ""),
      license: String(r.license || ""),
      score: num(r.rating) ?? num(r.index_score) ?? num(r.score),
      rank: num(r.rank),
      date: r.leaderboard_publish_date || null,
    }))
    .filter((r) => r.name && r.score !== null)
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.score - a.score);
}
export function orgInfo(org, orgs = {}) {
  const k = key(org);
  const hit = Object.keys(orgs).sort((a, b) => b.length - a.length).find((m) => k === m || k.startsWith(m));
  return hit ? orgs[hit] : { company: org || "미확인", country: "미확인" };
}
/** 리더보드 행 → 화면 순위 행 (중복 묶기, 공개만 거르기) */
export function rankRows(rows, { n = 5, open = false } = {}, orgs = {}) {
  const seen = new Set(), out = [];
  for (const r of rows) {
    if (open && /proprietary/i.test(r.license)) continue;
    const k = key(baseName(r.name));
    if (seen.has(k)) continue;
    seen.add(k);
    const o = orgInfo(r.org, orgs);
    out.push({ name: display(r.name), company: o.company, country: o.country, value: Math.round(r.score * 10) / 10, ...(open || !/proprietary/i.test(r.license) ? { open: true } : {}) });
    if (out.length >= n) break;
  }
  return out;
}
/** 리더보드를 가져온다. {설정:분류 → 행} 하나라도 성공하면 돌려준다 */
export async function collectArena(fetchJSON) {
  const wanted = [...new Set(AUTO.map((a) => `${a.config}:${a.category || "overall"}`))];
  const boards = {};
  await Promise.all(
    wanted.map(async (w) => {
      const [config, category] = w.split(":");
      try {
        const rows = parseArena(await fetchJSON(arenaURL(config, category)));
        if (rows.length) boards[w] = rows;
      } catch {}
    }),
  );
  return Object.keys(boards).length ? boards : null;
}
/** 가져온 리더보드를 자료(원본 JSON 모양)에 반영한다. 고친 분야 id 목록을 돌려준다 */
export function applyArena(raw, boards, now = Date.now()) {
  if (!raw || !boards) return [];
  const orgs = raw.orgs || {};
  const changed = [];
  const stamp = new Date(now).toISOString();
  for (const a of AUTO) {
    const rows = boards[`${a.config}:${a.category || "overall"}`];
    if (!rows?.length) continue;
    const ranked = rankRows(rows, a, orgs);
    if (!ranked.length) continue;
    const patch = { basis: a.basis, unit: "점", source: "A1", rows: ranked, auto: { updated_at: stamp, published: rows[0].date || null } };
    if (a.field === "overall") raw.overall = { ...(raw.overall || {}), ...patch };
    else {
      const f = arr(raw.fields).find((x) => x.id === a.field);
      if (!f) continue;
      Object.assign(f, patch);
    }
    changed.push(a.field);
  }
  // 소비자 반응: 행에 org와 auto(신호 이름: 설정)가 있으면 그 회사의 가장 높은 투표 점수로 채운다
  for (const f of arr(raw.consumer?.fields))
    for (const r of arr(f.rows)) {
      if (!r.org || !r.auto) continue;
      for (const [sig, config] of Object.entries(r.auto)) {
        const best = arr(boards[`${config}:overall`]).filter((x) => key(x.org) === key(r.org) || key(x.org).startsWith(key(r.org)));
        if (!best.length) continue;
        r.signals = { ...(r.signals || {}), [sig]: Math.round(Math.max(...best.map((x) => x.score)) * 10) / 10 };
      }
    }
  // 추천: auto 표시된 추천은 그 분야 1위로
  for (const p of arr(raw.picks)) {
    if (!p.auto || !changed.includes(p.auto)) continue; // 이번에 받은 분야만
    const f = p.auto === "overall" ? raw.overall : arr(raw.fields).find((x) => x.id === p.auto);
    const top = f?.rows?.[0];
    if (!top || !top.name) continue;
    p.model = { name: top.name, company: top.company, country: top.country };
    p.why = `${f.basis?.split(" (")[0] || "투표"} 1위(${top.value}점)입니다.`;
  }
  if (changed.length) raw.rankings_updated_at = stamp;
  return changed;
}
