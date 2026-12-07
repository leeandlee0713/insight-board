// 트렌드(AI) 자동 갱신 (수집 봇, 6시간마다)
// 1) LMArena 공개 리더보드(Hugging Face)에서 전체·분야별 순위와 그 1위 추천, 소비자 투표 신호를 바꾼다.
// 2) Hacker News에서 화제성(30일 글 수)과 최근 화제 글을 가져온다.
// 사람이 확인한 분야(UI 도구·브랜딩·건축·3D·음성·음악)는 건드리지 않는다. 실패한 부분은 기존 값을 유지한다.
import { readFile, writeFile } from "node:fs/promises";
import { normalizeTrends, collectLive, collectArena, applyArena } from "../assets/ai-trends-core.mjs";

const file = new URL("../data/ai-trends.json", import.meta.url);
const raw = JSON.parse(await readFile(file, "utf8"));
const fetchJSON = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": "insight-board-bot" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Error(`${r.status} ${url}`);
  return r.json();
};
const boards = await collectArena(fetchJSON);
const changed = applyArena(raw, boards);
console.log(changed.length ? `AI 트렌드: 순위 갱신 ${changed.join(", ")}` : "AI 트렌드: 순위를 가져오지 못해 기존 값을 유지합니다.");
const live = await collectLive(normalizeTrends(raw), fetchJSON);
if (live) raw.live = live;
console.log(live ? `AI 트렌드: 화제성 ${Object.keys(live.buzz).length}개, 최근 글 ${live.headlines.length}개` : "AI 트렌드: 커뮤니티 자료를 가져오지 못했습니다.");
if (changed.length || live) await writeFile(file, JSON.stringify(raw, null, 2) + "\n");
