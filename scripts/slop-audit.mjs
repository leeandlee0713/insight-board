// 목표 4·5 점검: 사이트 소스에서 AI 슬롭 패턴과 데이터 UI 규칙 위반을 찾는다. 위반이 있으면 exit 1.
import { readFile } from "node:fs/promises";
const root = new URL("..", import.meta.url);
const files = [
  "index.html",
  "assets/tokens.css",
  "assets/site.css",
  "assets/app.js",
  "assets/trends.mjs",
];
const src = Object.fromEntries(
  await Promise.all(
    files.map(async (f) => [f, await readFile(new URL(f, root), "utf8")]),
  ),
);
const all = Object.values(src).join("\n");
const css = src["assets/tokens.css"] + src["assets/site.css"];
const issues = [];
const bad = (cond, msg) => cond && issues.push(msg);

bad(
  /linear-gradient|radial-gradient|conic-gradient/i.test(css),
  "그라데이션 사용",
);
bad(
  /#(8b5cf6|7c3aed|a855f7|9333ea|6d28d9)|purple|violet/i.test(all),
  "보라 계열 색",
);
bad(/backdrop-filter|filter:\s*blur/i.test(css), "글래스모피즘·블러");
bad(/box-shadow:\s*(?!none)[^;]*\d{2,}px/i.test(css), "강한 그림자");
bad(/text-transform:\s*uppercase/i.test(css), "대문자 강제");
// 2026-12-07 전면 재설계: 화면별 색 띠(--c-*) 대신 강조색 하나
bad(/var\(--c-[a-z]+/.test(css + src["assets/app.js"]), "화면별 색 변수(--c-*) 재사용");
bad(
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u.test(
    src["index.html"] + src["assets/app.js"] + src["assets/trends.mjs"],
  ),
  "장식 이모지 사용(위키 데이터의 국기 표시는 허용)",
);
bad(
  !/Pretendard/.test(css) || /font-family:\s*["']?Inter["']?\s*[,;]/i.test(css),
  "폰트 규칙(Pretendard 본문, Inter 단독 금지)",
);
bad(!/word-break:\s*keep-all/.test(css), "word-break: keep-all 누락");
bad(!/text-wrap:\s*balance/.test(css), "헤드라인 text-wrap: balance 누락");
bad(!/tabular-nums/.test(css), "tabular-nums 누락");
bad(!/1px solid var\(--line/.test(css), "1px 헤어라인 누락");
bad(
  /(text-align:\s*center)/.test(src["assets/site.css"]),
  "중앙 정렬 남용(좌측 정렬 원칙)",
);
const kpiCount = (
  JSON.parse(await readFile(new URL("config.json", root), "utf8")).indices || []
).length;
// 2026-12-07 사용자 요청: 오늘 화면 핵심 지표 10개, 금융 섹터 원형 도표 허용(SVG 호, 그라데이션 금지는 유지)
bad(kpiCount < 3 || kpiCount > 10, `KPI 개수 ${kpiCount} (3~10개)`);
bad(
  !/▲/.test(src["assets/app.js"]) || !/▼/.test(src["assets/app.js"]),
  "▲▼ 병기 누락",
);
bad(
  (src["assets/app.js"].match(/<th(?:\s|>)/g) || []).length > 6,
  "표 컬럼 6개 초과",
);

const real = issues.filter(Boolean);
if (real.length) {
  console.error("슬롭 점검 실패:\n- " + real.join("\n- "));
  process.exit(1);
}
console.log(`슬롭 점검 통과 (${files.length}개 파일, KPI ${kpiCount}개)`);
