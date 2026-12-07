// 트렌드(AI) 실시간 부분 갱신: Hacker News에서 브랜드별 30일 글 수와 최근 화제 글을 가져와 data/ai-trends.json의 live에 넣는다.
// 순위·추천(사람이 확인한 부분)은 건드리지 않는다. 실패하면 기존 live를 그대로 둔다.
import { readFile, writeFile } from "node:fs/promises";
import { normalizeTrends, collectLive } from "../assets/ai-trends-core.mjs";

const file = new URL("../data/ai-trends.json", import.meta.url);
const raw = JSON.parse(await readFile(file, "utf8"));
const fetchJSON = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": "insight-board-bot" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error(`${r.status} ${url}`);
  return r.json();
};
const live = await collectLive(normalizeTrends(raw), fetchJSON);
if (!live) {
  console.log("AI 트렌드: 실시간 자료를 가져오지 못해 기존 자료를 유지합니다.");
  process.exit(0);
}
raw.live = live;
await writeFile(file, JSON.stringify(raw, null, 2) + "\n");
console.log(`AI 트렌드: 화제성 ${Object.keys(live.buzz).length}개, 최근 글 ${live.headlines.length}개 (${live.collected_at})`);
