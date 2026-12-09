// CNN 공포·탐욕 지수(Fear & Greed Index)를 받아 data/fear-greed.json에 저장한다.
// 실패하면 이전 파일을 그대로 두고 오류만 기록한다(사이트는 마지막 값과 기준 시각을 보여 준다).
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const FG_URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata";
export const FG_PAGE = "https://edition.cnn.com/markets/fear-and-greed";
const HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  accept: "application/json, text/plain, */*",
  referer: "https://edition.cnn.com/",
  origin: "https://edition.cnn.com",
};

/** 지수 구간: 0~24 극단적 공포, 25~44 공포, 45~55 중립, 56~75 탐욕, 76~100 극단적 탐욕 (CNN 구분) */
export const ZONES = [
  { id: "extreme fear", name: "극단적 공포", from: 0, to: 25 },
  { id: "fear", name: "공포", from: 25, to: 45 },
  { id: "neutral", name: "중립", from: 45, to: 56 },
  { id: "greed", name: "탐욕", from: 56, to: 76 },
  { id: "extreme greed", name: "극단적 탐욕", from: 76, to: 100 },
];
export const zoneOf = (score) => ZONES.find((z) => score < z.to) || ZONES[ZONES.length - 1];

const PARTS = [
  ["market_momentum_sp500", "주가 모멘텀 (S&P 500 vs 125일 평균)"],
  ["stock_price_strength", "52주 신고가 vs 신저가"],
  ["stock_price_breadth", "상승·하락 거래량 폭"],
  ["put_call_options", "풋/콜 옵션 비율"],
  ["market_volatility_vix", "변동성 (VIX vs 50일 평균)"],
  ["safe_haven_demand", "안전자산 수요 (주식 vs 채권)"],
  ["junk_bond_demand", "정크본드 수요"],
];

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const ms = (v) => (typeof v === "number" ? v : Date.parse(v || "")) || null;

/** CNN 응답을 사이트용 모양으로 바꾼다. 점수가 없거나 0~100 밖이면 null. */
export function parseFearGreed(raw, now = Date.now()) {
  const fg = raw?.fear_and_greed;
  const score = num(fg?.score);
  if (score === null || score < 0 || score > 100) return null;
  const hist = Array.isArray(raw?.fear_and_greed_historical?.data) ? raw.fear_and_greed_historical.data : [];
  const series = hist
    .map((p) => [ms(p?.x), num(p?.y)])
    .filter(([t, v]) => t && v !== null)
    .filter(([t]) => now - t < 400 * 86400e3);
  // 하루 한 점으로 줄인다(같은 날은 마지막 값)
  const byDay = new Map();
  for (const [t, v] of series) byDay.set(new Date(t).toISOString().slice(0, 10), [t, v]);
  return {
    source: { name: "CNN Business Fear & Greed Index", url: FG_PAGE },
    score,
    zone: zoneOf(score).id,
    as_of: new Date(ms(fg.timestamp) || now).toISOString(),
    fetched_at: new Date(now).toISOString(),
    previous: {
      close: num(fg.previous_close),
      week: num(fg.previous_1_week),
      month: num(fg.previous_1_month),
      year: num(fg.previous_1_year),
    },
    parts: PARTS.map(([key, name]) => ({ key, name, score: num(raw?.[key]?.score), zone: raw?.[key]?.rating || null })).filter((p) => p.score !== null),
    series: [...byDay.values()].slice(-60),
  };
}

export async function fetchFearGreed(fetchImpl = fetch) {
  const r = await fetchImpl(FG_URL, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL("../data/fear-greed.json", import.meta.url);
  let prev = null;
  try {
    prev = JSON.parse(await fs.readFile(file, "utf8"));
  } catch {}
  let out = null;
  let error = null;
  for (let i = 0; i < 3 && !out; i++) {
    try {
      out = parseFearGreed(await fetchFearGreed());
      if (!out) error = "응답에 점수가 없음";
    } catch (e) {
      error = String(e.message || e);
    }
    if (!out && i < 2) await new Promise((r) => setTimeout(r, 5000));
  }
  if (out) {
    await fs.writeFile(file, JSON.stringify(out, null, 1));
    console.log(JSON.stringify({ score: out.score, zone: out.zone, as_of: out.as_of, parts: out.parts.length, series: out.series.length }));
  } else {
    if (prev) {
      prev.last_error = { at: new Date().toISOString(), message: error };
      await fs.writeFile(file, JSON.stringify(prev, null, 1));
    }
    console.log(`fear-greed: 갱신 실패, 이전 값 유지 (${error})`);
  }
}
