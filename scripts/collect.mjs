import {
  filterNewsItems,
  CONTENT_POLICY_VERSION,
} from "../assets/content-quality.mjs";
// 목표 3: 병렬 다중 수집 → SHA-256 중복 제거 → 교차 인사이트 → data/*.json
// 각 소스는 Promise.allSettled로 격리: 하나가 실패해도 나머지는 반영된다.
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { crossInsights } from "./insight.mjs";
import {
  fetchBytes,
  unzipText,
  fetchYahooQuote,
  mergeQuotes,
  filingExcerpt,
} from "./source-utils.mjs";

const CFG = JSON.parse(
  await fs.readFile(new URL("../config.json", import.meta.url), "utf8"),
);
const D = (p) => new URL("../" + p, import.meta.url);
const NOW = Date.now();
const UA = {
  "user-agent": "insight-board/1.0 (github actions; contact via repo)",
};
const SEC_UA = {
  "user-agent":
    process.env.SEC_USER_AGENT ||
    "insight-board research bot admin@example.com",
  accept: "application/json",
};
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const readJSON = async (p, d) => {
  try {
    return JSON.parse(await fs.readFile(D(p), "utf8"));
  } catch {
    return d;
  }
};
const status = { startedAt: new Date(NOW).toISOString(), ok: {}, errors: {} };

async function getText(url, headers = UA, ms = 20000) {
  return (await fetchBytes(url, { headers, timeout: ms })).toString("utf8");
}
const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, "")
    .trim();
function parseRSS(xml) {
  return xml
    .split(/<item[\s>]/)
    .slice(1)
    .map((it) => {
      const g = (n) =>
        decode(
          it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] || "",
        );
      let title = g("title");
      const source = g("source");
      if (source && title.endsWith(" - " + source))
        title = title.slice(0, -(source.length + 3));
      return {
        title,
        url: g("link"),
        source,
        source_url: decode(it.match(/<source[^>]*url="([^"]+)"/)?.[1] || ""),
        published: Date.parse(g("pubDate")) || NOW,
      };
    })
    .filter((x) => x.title && x.url);
}

// ---------- 소스별 수집기 ----------
async function news() {
  const jobs = CFG.news.map((n) =>
    getText(
      `https://news.google.com/rss/search?q=${encodeURIComponent(n.q)}&hl=ko&gl=KR&ceid=KR:ko`,
    ).then((x) =>
      filterNewsItems(parseRSS(x))
        .slice(0, 15)
        .map((i) => ({ ...i, domain: n.domain, query: n.q })),
    ),
  );
  jobs.push(
    ...CFG.rss.map((f) =>
      getText(f.url).then((x) =>
        filterNewsItems(
          parseRSS(x).map((i) => ({
            ...i,
            domain: f.domain,
            source: f.source,
          })),
        ).slice(0, 10),
      ),
    ),
  );
  const res = await Promise.allSettled(jobs);
  res.forEach((r, i) => {
    if (r.status === "rejected")
      status.errors["news" + i] = String(r.reason?.message || r.reason);
  });
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

const quote = (symbol) => fetchYahooQuote(symbol, NOW);
// 시세 대상: 핵심 지표·보조 지표·관심종목·권역·섹터 (심볼 중복 제거)
const ALL_DEFS = (() => {
  const seen = new Map();
  for (const a of [
    ...CFG.indices,
    ...CFG.extra,
    ...CFG.watchlist,
    ...(CFG.regions || []).flatMap((r) => r.items),
    ...(CFG.sectors || []).flatMap((s) => s.items),
  ])
    if (!seen.has(a.symbol)) seen.set(a.symbol, a);
  return [...seen.values()];
})();
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        try {
          out[k] = { status: "fulfilled", value: await fn(items[k]) };
        } catch (reason) {
          out[k] = { status: "rejected", reason };
        }
      }
    }),
  );
  return out;
}
async function market() {
  const all = ALL_DEFS;
  const res = await pool(all, 8, (a) => quote(a.symbol).then((q) => ({ ...a, ...q })));
  res.forEach((r, i) => {
    if (r.status === "rejected")
      status.errors["quote:" + all[i].symbol] = String(r.reason?.message);
  });
  return res.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

const FORM = {
  "8-K": "수시공시",
  "10-Q": "분기보고서",
  "10-K": "연차보고서",
  "6-K": "해외 수시공시",
};
async function secFilings() {
  const tickers = CFG.watchlist.filter((w) => w.sec);
  if (!tickers.length) return [];
  const map = JSON.parse(
    await getText("https://www.sec.gov/files/company_tickers.json", SEC_UA),
  );
  const cik = Object.fromEntries(
    Object.values(map).map((c) => [
      c.ticker,
      String(c.cik_str).padStart(10, "0"),
    ]),
  );
  const res = await Promise.allSettled(
    tickers.map(async (w) => {
      const s = JSON.parse(
        await getText(
          `https://data.sec.gov/submissions/CIK${cik[w.sec]}.json`,
          SEC_UA,
        ),
      );
      const f = s.filings.recent;
      return f.form
        .slice(0, 40)
        .map((form, i) => ({
          form,
          date: f.filingDate[i],
          acc: f.accessionNumber[i],
          doc: f.primaryDocument[i],
          desc: f.primaryDocDescription?.[i] || "",
        }))
        .filter((x) => ["8-K", "10-Q", "10-K", "6-K"].includes(x.form))
        .slice(0, 5)
        .map((x) => ({
          domain: "기업·주가",
          kind: "filing",
          form: x.form,
          ticker: w.symbol,
          label: w.label,
          title: `${w.label} ${FORM[x.form]} (${x.form})${x.desc && x.desc !== x.form ? " · " + x.desc : ""}`,
          url: `https://www.sec.gov/Archives/edgar/data/${+cik[w.sec]}/${x.acc.replace(/-/g, "")}/${x.doc}`,
          source: "SEC EDGAR",
          published: Date.parse(x.date),
        }));
    }),
  );
  res.forEach((r, i) => {
    if (r.status === "rejected")
      status.errors["sec:" + tickers[i].sec] = String(r.reason?.message);
  });
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

async function dartFilings() {
  const key = process.env.DART_API_KEY;
  if (!key) {
    status.ok.dart = "DART_API_KEY 없음(건너뜀)";
    return [];
  }
  const ymd = (t) =>
    new Date(t + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");
  const cache = await readJSON("state/dart-codes.json", {
    updatedAt: 0,
    codes: {},
  });
  if (
    NOW - cache.updatedAt > 30 * 86400e3 ||
    CFG.watchlist.some((w) => w.dart && !cache.codes[w.symbol])
  ) {
    const zip = await fetchBytes(
      `https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${encodeURIComponent(key)}`,
      { headers: UA, maxBytes: 12 * 1024 * 1024 },
    );
    const xml =
      unzipText(zip, { maxOutput: 96 * 1024 * 1024 }).find((x) =>
        /corpcode/i.test(x.name),
      )?.text || "";
    for (const chunk of xml.split("<list>").slice(1)) {
      const stock = chunk
        .match(/<stock_code>([^<]+)<\/stock_code>/)?.[1]
        ?.trim();
      const corp = chunk.match(/<corp_code>([^<]+)<\/corp_code>/)?.[1]?.trim();
      const w = CFG.watchlist.find(
        (w) => w.dart && w.symbol.split(".")[0] === stock,
      );
      if (w && /^\d{8}$/.test(corp || "")) cache.codes[w.symbol] = corp;
    }
    cache.updatedAt = NOW;
    await fs.mkdir(D("state"), { recursive: true });
    await fs.writeFile(D("state/dart-codes.json"), JSON.stringify(cache));
  }
  const res = await Promise.allSettled(
    CFG.watchlist
      .filter((w) => w.dart)
      .map(async (w) => {
        const code = cache.codes[w.symbol];
        if (!code) throw new Error("DART corporation code unavailable");
        // Per-company requests include material disclosures, not just periodic type A reports.
        const j = JSON.parse(
          await getText(
            `https://opendart.fss.or.kr/api/list.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${code}&bgn_de=${ymd(NOW - 45 * 86400e3)}&end_de=${ymd(NOW)}&page_count=100`,
          ),
        );
        if (!["000", "013"].includes(j.status))
          throw new Error(`DART status ${j.status}`);
        return (j.list || []).slice(0, 12).map((x) => ({
          domain: "기업·주가",
          kind: "filing",
          ticker: w.symbol,
          label: w.label,
          title: `${x.corp_name} ${x.report_nm.trim()}`,
          url: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${x.rcept_no}`,
          source: "DART",
          receipt: x.rcept_no,
          published: Date.parse(
            `${x.rcept_dt.slice(0, 4)}-${x.rcept_dt.slice(4, 6)}-${x.rcept_dt.slice(6)}T09:00:00+09:00`,
          ),
        }));
      }),
  );
  res.forEach((r, i) => {
    if (r.status === "rejected")
      status.errors["dart:" + CFG.watchlist.filter((w) => w.dart)[i].symbol] =
        String(r.reason.message);
  });
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}
async function enrichFilings(rows) {
  // Limit original-document requests; old successful excerpts stay cached in items.json.
  const targets = rows
    .filter(
      (i) =>
        i.kind === "filing" &&
        !i.excerpt &&
        NOW - (i.excerptAttemptAt || 0) > 24 * 3600e3,
    )
    .slice(0, 8);
  for (const item of targets) {
    item.excerptAttemptAt = NOW;
    item.content_basis = "title_only";
    try {
      let raw = "";
      const u = new URL(item.url);
      if (
        u.hostname === "www.sec.gov" &&
        /^\/Archives\/edgar\/data\//.test(u.pathname)
      ) {
        raw = await getText(item.url, SEC_UA, 15000);
      } else if (u.hostname === "dart.fss.or.kr" && process.env.DART_API_KEY) {
        const receipt = item.receipt || u.searchParams.get("rcpNo");
        if (!/^\d{14}$/.test(receipt || "")) continue;
        const zip = await fetchBytes(
          `https://opendart.fss.or.kr/api/document.xml?crtfc_key=${encodeURIComponent(process.env.DART_API_KEY)}&rcept_no=${receipt}`,
          { headers: UA, timeout: 15000 },
        );
        raw = unzipText(zip, { maxOutput: 16 * 1024 * 1024 })
          .map((x) => x.text)
          .join("\n");
      }
      const excerpt = filingExcerpt(raw);
      if (excerpt) {
        item.excerpt = excerpt;
        item.content_basis = "excerpt";
      }
    } catch (e) {
      status.errors["filing:" + item.id.slice(0, 10)] = String(e.message);
    }
  }
}

// ---------- 실행 ----------
const [n, m, s, d] = await Promise.allSettled([
  news(),
  market(),
  secFilings(),
  dartFilings(),
]);
const pick = (r, name) => {
  if (r.status === "fulfilled") {
    status.ok[name] = Array.isArray(r.value) ? r.value.length : "ok";
    return r.value;
  }
  status.errors[name] = String(r.reason?.message || r.reason);
  return null;
};
const newsItems = pick(n, "news") || [],
  quotes = pick(m, "market"),
  sec = pick(s, "sec") || [],
  dart = pick(d, "dart") || [];

// 중복 제거: URL SHA-256 + 커서
const seen = await readJSON("state/seen.json", { cursor: 0, hashes: {} });
const items = await readJSON("data/items.json", []);
const byHash = new Map(filterNewsItems(items).map((i) => [i.id, i]));
let fresh = 0;
for (const it of [...newsItems, ...sec, ...dart]) {
  const id = sha(it.url);
  // 이미 본 공시라도 보관 목록에서 빠져 있으면 되살린다(신규로 세지 않음)
  if (seen.hashes[id]) {
    if (it.kind === "filing" && !byHash.has(id))
      byHash.set(id, { id, ...it, firstSeen: seen.hashes[id] });
    continue;
  }
  seen.hashes[id] = NOW;
  fresh++;
  byHash.set(id, { id, ...it, firstSeen: NOW });
}
// 뉴스는 7일, 공시는 45일 보관(공시는 날짜 단위라 72시간이면 대부분 빠진다)
const keep = [...byHash.values()]
  .filter(
    (i) =>
      NOW - (i.published || i.firstSeen) <
      (i.kind === "filing" ? 45 * 24 : 7 * 24) * 3600e3,
  )
  .sort((a, b) => (b.published || 0) - (a.published || 0));
for (const [k, t] of Object.entries(seen.hashes))
  if (NOW - t > 14 * 86400e3) delete seen.hashes[k];
seen.cursor = NOW;
status.ok.fresh = fresh;

// 시장 스냅샷 (실패 시 이전 값 유지)
const prevMarket = await readJSON("data/market.json", null);
const marketOut = mergeQuotes(
  prevMarket,
  quotes,
  ALL_DEFS,
  NOW,
);
await enrichFilings(keep);
const events = await readJSON("data/events.json", { events: [] });

// 교차 인사이트: 새 시그널이 있을 때만 다시 생성
let briefing = await readJSON("data/briefing.json", null);
if (
  fresh > 0 ||
  !briefing ||
  briefing.schema_version !== 2 ||
  briefing.content_policy_version !== CONTENT_POLICY_VERSION ||
  NOW - Date.parse(briefing.generated_at || "") > 6 * 3600e3 ||
  process.env.FORCE_INSIGHT
) {
  try {
    briefing = await crossInsights({
      items: keep,
      market: marketOut,
      config: CFG,
      events,
      now: NOW,
      newIds: new Set(
        [...byHash.values()]
          .filter((i) => i.firstSeen === NOW)
          .map((i) => i.id),
      ),
    });
    briefing.content_policy_version = CONTENT_POLICY_VERSION;
    status.ok.insight = `${briefing.mode} ${briefing.top_insights.length}`;
  } catch (e) {
    status.errors.insight = String(e.message);
  }
}

await fs.mkdir(D("data"), { recursive: true });
await fs.mkdir(D("state"), { recursive: true });
await fs.writeFile(D("data/items.json"), JSON.stringify(keep));
if (marketOut)
  await fs.writeFile(D("data/market.json"), JSON.stringify(marketOut));
if (briefing)
  await fs.writeFile(
    D("data/briefing.json"),
    JSON.stringify(briefing, null, 1),
  );
await fs.writeFile(D("state/seen.json"), JSON.stringify(seen));
status.finishedAt = new Date().toISOString();
await fs.writeFile(D("data/status.json"), JSON.stringify(status, null, 1));
console.log(JSON.stringify(status, null, 1));
