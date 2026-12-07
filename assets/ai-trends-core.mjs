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
    return { brand: r.brand, q: r.q, score: w ? Math.round((sum / w) * 10) / 10 : null, parts };
  });
  return rows.filter((r) => r.score !== null).sort((a, b) => b.score - a.score || a.brand.localeCompare(b.brand));
}

/** 데이터 정리: 구버전·빈 자료에도 화면이 그려지도록 */
export function normalizeTrends(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    title: d.title || "AI",
    checked_at: d.checked_at || null,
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
