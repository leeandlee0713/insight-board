// 브라우저 점검: 브리핑 세 화면이 오류 없이 그려지고, 학습 탭이 ETC STUDY를 담으며, 점선 밑줄 요소마다 설명이 열리며, 좁은 화면에서 가로로 넘치지 않는지 본다.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const shots = process.env.SHOTS_DIR || "";
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, "." + decodeURIComponent(req.url.split("?")[0]));
    if (path !== root && !path.startsWith(root + "/")) return res.writeHead(403).end();
    const file = path === root ? root + "/index.html" : path;
    res.setHeader(
      "Content-Type",
      { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json" }[extname(file)] ||
        "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ["--no-sandbox"],
});
const errors = [];
let checks = 0;
const VIEWS = ["today", "trader", "aide"];

async function open(options) {
  const p = await browser.newPage(options);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  if (!shots) await p.route(/https:\/\/(cdn\.jsdelivr\.net|hangeul\.pstatic\.net|fonts\.)/, (r) => r.abort());
  return p;
}
async function visit(p, view) {
  await p.goto(`${base}/#/${view}`);
  await p.waitForFunction(() => document.querySelector("#status")?.textContent.includes("불러왔습니다"));
  await p.locator(`#view-${view}:not([hidden])`).waitFor();
}
const noOverflow = async (p, label) =>
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `가로 넘침: ${label}`);

try {
  // 1) 화면별 렌더링과 가로 넘침
  const p = await open({ viewport: { width: 1440, height: 1000 } });
  for (const width of [360, 390, 768, 1280, 1440]) {
    await p.setViewportSize({ width, height: width < 700 ? 820 : 960 });
    for (const v of VIEWS) {
      await visit(p, v);
      await noOverflow(p, `${v} @${width}`);
      assert.equal(await p.locator(".view:not([hidden])").count(), 1);
      if (shots && (width === 1440 || width === 390)) {
        await mkdir(shots, { recursive: true });
        await p.screenshot({ path: `${shots}/${v}-${width}.png`, fullPage: true });
      }
      checks++;
    }
  }

  // 2) 오늘 화면: 지표 10개, 화두 10개, 하나만 열림, 대화 질문 패널은 다른 곳을 누르면 닫힘
  await p.setViewportSize({ width: 1280, height: 960 });
  await visit(p, "today");
  assert.equal(await p.locator("#view-today .topic").count(), 10);
  assert.equal(await p.locator("#view-today > section .kpis:not(.sub) [data-x^='sym:']").count(), 10);
  const sums = p.locator("#view-today .topic summary");
  await sums.nth(0).click();
  await sums.nth(1).click();
  assert.equal(await p.locator("#view-today details.topic[open]").count(), 1, "화두는 하나만 열림");
  await p.locator('[data-toggle="talk-정치"]').click();
  assert.ok(await p.locator('[data-panel="talk-정치"]').isVisible());
  await p.locator('[data-toggle="talk-경제"]').click();
  assert.ok(!(await p.locator('[data-panel="talk-정치"]').isVisible()), "다른 주제를 누르면 앞 패널 닫힘");
  await p.locator("#view-today .hero h2").click();
  assert.ok(!(await p.locator('[data-panel="talk-경제"]').isVisible()), "바깥을 누르면 닫힘");
  await p.locator('[data-toggle="regions"]').click();
  await p.locator('[data-region="japan"]').click();
  assert.ok(await p.locator('[data-region-panel="japan"]').isVisible(), "권역 지표 펼침");
  await p.locator('[data-region-panel="japan"] .x').first().click();
  assert.ok(await p.locator('[data-region-panel="japan"]').isVisible(), "설명을 열어도 권역 패널 유지");
  await p.locator("#view-today .hero h2").click();
  assert.equal(await p.locator("#drawer[open]").count(), 0, "바깥을 누르면 설명 창 닫힘");
  checks++;

  // 3) 모든 점선 밑줄 요소가 설명을 연다 (화면마다 전부)
  const empty = /준비하고 있습니다|^\s*$/;
  for (const v of VIEWS) {
    await visit(p, v);
    if (v === "today") await p.locator("#view-today details.topic").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
    const keys = [...new Set(await p.locator(`#view-${v} .x[data-x]`).evaluateAll((b) => b.map((e) => e.dataset.x)))];
    assert.ok(keys.length > 5, `${v} 설명 요소 수`);
    for (const key of keys) {
      const loc = p.locator(`#view-${v} .x[data-x="${key.replace(/"/g, '\\"')}"]:visible`).first();
      if (!(await loc.count())) continue; // 다른 분야 탭 안에 숨은 요소는 그 탭에서 점검한다
      await loc.click();
      const dlg = p.locator("#drawer[open]");
      await dlg.waitFor();
      const title = await dlg.locator("#drawer-title").innerText();
      const body = await dlg.locator(".drawer-in").innerText();
      assert.ok(title.trim(), `${key} 제목 없음`);
      assert.doesNotMatch(body.replace(title, ""), empty, `${key} 설명 비어 있음`);
      await p.keyboard.press("Escape");
      await p.locator("#drawer[open]").waitFor({ state: "detached" }).catch(() => {});
      assert.equal(await p.locator("#drawer[open]").count(), 0, `${key} 닫힘`);
      checks++;
    }
  }

  // 4) 트레이더 섹터, 학생 분야·국가·금융
  await visit(p, "trader");
  assert.equal(await p.locator(".fg .fg-gauge").count(), 1, "공포·탐욕 나침반");
  assert.equal(await p.locator(".fg-zone.on").count(), 1, "지금 구간 하나");
  assert.match(await p.locator(".fg-score").textContent(), /^\d{1,3}$/);
  assert.ok((await p.locator(".fg-hist li").count()) >= 3, "과거 값 비교");
  assert.match(await p.locator(".board", { hasText: "호주달러 동향" }).textContent(), /\d\.\d{4}\$/, "호주달러 보드");
  await p.locator('[data-x="board:aud"]').click();
  assert.match(await p.locator("#drawer-in").textContent(), /원자재/);
  await p.keyboard.press("Escape");
  await p.locator('[data-x="fear_greed"]').click();
  assert.match(await p.locator("#drawer-in").textContent(), /공포·탐욕/);
  await p.keyboard.press("Escape");
  checks += 4;
  assert.equal(await p.locator(".sector-chips .chip").count(), 11);
  await p.locator(".sector-chips .chip").nth(1).click();
  assert.ok(await p.locator('[data-panel="sector-semis"]').isVisible());
  await p.locator(".sector-chips .chip").nth(2).click();
  assert.ok(!(await p.locator('[data-panel="sector-semis"]').isVisible()), "섹터는 하나만");
  // 일정 수는 data/events.json의 남은 일정에 따라 달라진다(최대 7개, 없으면 빈 안내)
  const events = JSON.parse(await readFile(resolve(root, "data/events.json"), "utf8"));
  const left = (events.events || events).filter((e) => (Date.parse(e.end_date || e.date) || 0) > Date.now() - 864e5).length;
  const calCount = await p.locator("#view-trader .cal li").count();
  if (left) assert.equal(calCount, Math.min(7, left), "일정");
  else assert.ok(await p.locator("#view-trader .empty", { hasText: "예정 일정" }).count(), "일정 없음 안내");
  // 5) 오늘 한눈에: 다른 화면 핵심 줄, 숫자 단축키(1~3)
  await visit(p, "today");
  const glance = await p.locator("#view-today .glance > div").count();
  assert.ok(glance >= 2 && glance <= 4, "오늘 한눈에 2~4줄");
  await p.locator("body").click({ position: { x: 4, y: 4 } });
  await p.keyboard.press("2");
  await p.locator("#view-trader:not([hidden])").waitFor();
  await p.keyboard.press("3");
  await p.locator("#view-aide:not([hidden])").waitFor();
  assert.equal(await p.locator(".tabs a").count(), 3, "브리핑 탭은 오늘·트레이더·비서관 셋");
  assert.equal(await p.locator('#view-student, #view-glossary, #q, [href="#/student"], [href="#/glossary"]').count(), 0, "학생·사전 화면 없음");
  checks++;

  // 5-1) 위 탭 브리핑 / 학습: 학습은 같은 출처의 ETC STUDY를 화면 가득 담고, 브리핑으로 돌아오면 보던 화면
  await p.route(/\/etc-study\/$/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>ETC STUDY</title><h1 id=etc>ETC STUDY</h1>" }));
  assert.equal(await p.locator('.modes a[data-mode="briefing"]').getAttribute("aria-current"), "page");
  await p.locator('.modes a[data-mode="study"]').click();
  await p.locator("#view-study:not([hidden])").waitFor();
  assert.equal(await p.locator('.modes a[data-mode="study"]').getAttribute("aria-current"), "page");
  assert.equal(await p.locator("#study-frame").getAttribute("src"), "../etc-study/");
  assert.equal(await p.frameLocator("#study-frame").locator("#etc").innerText(), "ETC STUDY", "학습 화면 불러옴");
  assert.ok(!(await p.locator(".nav").isVisible()) && !(await p.locator(".footer").isVisible()) && !(await p.locator("#trend-fab").isVisible()), "학습에서는 브리핑 탭·꼬리·트렌드 숨김");
  await p.locator("#view-study").evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  const fr = await p.locator("#study-frame").boundingBox();
  assert.ok(Math.abs(fr.y + fr.height - 960) <= 2 && fr.width >= 1279, "학습 화면이 남은 높이를 모두 씀");
  assert.ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), "학습에서 바깥 스크롤 없음");
  assert.match(await p.title(), /^학습 \| 오늘의 학습/);
  await p.keyboard.press("1");
  assert.equal(await p.locator("#view-study:not([hidden])").count(), 1, "학습에서는 숫자 단축키가 브리핑으로 넘기지 않음");
  await p.locator('.modes a[data-mode="briefing"]').click();
  await p.locator("#view-aide:not([hidden])").waitFor();
  assert.ok(await p.locator(".nav").isVisible());
  for (const old of ["student", "glossary", "professor"]) {
    await p.goto(`${base}/#/${old}`);
    await p.locator("#view-today:not([hidden])").waitFor();
    assert.equal(new URL(p.url()).hash, "#/today", `없어진 #/${old} 주소는 오늘로`);
  }
  await p.setViewportSize({ width: 390, height: 820 });
  await p.goto(`${base}/#/study`);
  await p.locator("#view-study:not([hidden])").waitFor();
  await p.locator("#view-study").evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  const fm = await p.locator("#study-frame").boundingBox();
  assert.ok(Math.abs(fm.y + fm.height - 820) <= 2 && fm.width >= 389, "휴대폰에서도 학습 화면이 아래 끝까지");
  await noOverflow(p, "study @390");
  if (shots) await p.screenshot({ path: `${shots}/study-390.png` });
  await p.setViewportSize({ width: 1280, height: 960 });
  checks++;

  // 6) 키보드: 탭 링크 이동과 설명 창 포커스 복귀
  await visit(p, "today");
  const btn = p.locator("#view-today .hero .x").first();
  await btn.focus();
  await p.keyboard.press("Enter");
  await p.locator("#drawer[open]").waitFor();
  await p.keyboard.press("Escape");
  assert.ok(await btn.evaluate((e) => e === document.activeElement), "포커스 복귀");
  checks++;

  // 7) 트렌드: 어느 화면에서나 고정 버튼, 전체 10개·분야별 5개 이하, 소비자 지수, 추천, 자료수집, 닫힌 뒤 포커스 복귀
  await p.route(/hn\.algolia\.com/, (r) => {
    const u = r.request().url();
    const body = u.includes("AI%20model")
      ? { hits: [{ title: "Test AI model launch", url: "https://example.com/x", points: 321, num_comments: 12, objectID: "9" }] }
      : { nbHits: u.includes("Claude") ? 250 : 20 };
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
  await p.route(/datasets-server\.huggingface\.co/, (r) => {
    const u = r.request().url();
    const rows = u.includes("config=text&")
      ? [["Test Model Alpha (High)", "anthropic", 1561], ["Test Model Alpha", "anthropic", 1550], ["Test Open Beta", "deepseek", 1500, "MIT"]]
      : [["Test Board Top", "google", 1400]];
    const body = { rows: rows.map(([n, o, s, l], i) => ({ row: { model_name: n, organization: o, license: l || "Proprietary", rating: s, rank: i + 1, category: "overall", leaderboard_publish_date: "2026-12-01" } })) };
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
  for (const [w, h] of [[1280, 900], [390, 820]]) {
    await p.setViewportSize({ width: w, height: h });
    await visit(p, "aide");
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await visit(p, "aide");
    await p.mouse.wheel(0, 2000);
    const fab = p.locator("#trend-fab");
    assert.ok(await fab.isVisible(), `트렌드 버튼 보임 @${w}`);
    const box = await fab.boundingBox();
    assert.ok(box.y + box.height <= h && box.x + box.width <= w, `버튼이 화면 안 @${w}`);
    await fab.click();
    await p.locator("#trend[open] .trend-table").waitFor();
    await p.locator('#trend [data-tv="all"]').click();
    assert.equal(await p.locator("#trend .trend-table tbody tr").count(), 10, "전체 TOP 10");
    await p.locator('#trend [data-tv="field"]').click();
    const fields = p.locator("#trend [data-tf]");
    assert.ok((await fields.count()) >= 10, "분야 10개 이상");
    for (const id of ["ui", "arch", "video"]) {
      await p.locator(`#trend [data-tf="${id}"]`).click();
      const n = await p.locator("#trend .trend-table tbody tr").count();
      assert.ok(n >= 1 && n <= 5, `${id} 분야 1~5개`);
    }
    assert.ok((await p.locator("#trend .trend-score li").count()) >= 3, "소비자 반응 지수");
    await p.locator('#trend [data-tc="code"]').click();
    assert.match(await p.locator("#trend .trend-score li").first().innerText(), /\d\.\d/);
    assert.ok((await p.locator("#trend .trend-picks li").count()) >= 10, "분야별 추천");
    assert.ok((await p.locator("#trend .trend-combos li").count()) >= 3, "조합 제안");
    await p.locator("#trend [data-collect]").click();
    await p.waitForFunction(() => /수집 완료/.test(document.querySelector("#trend .trend-status")?.textContent || ""));
    assert.ok((await p.locator("#trend .trend-news li").count()) >= 1, "최근 화제 글");
    assert.match(await p.locator("#trend .trend-status").innerText(), /순위·커뮤니티 반응 수집 완료/);
    await p.locator('#trend [data-tv="all"]').click();
    assert.match(await p.locator("#trend .trend-table tbody tr").first().innerText(), /Test Model Alpha/, "자료수집으로 순위 자동 갱신");
    assert.match(await p.locator("#trend .trend-picks").innerText(), /Test Model Alpha/, "추천도 갱신");
    assert.match(await p.locator("#trend .trend-score").innerText(), /화제성/);
    assert.ok(await p.evaluate(() => { const d = document.querySelector("#trend"); return d.scrollWidth <= d.clientWidth + 1; }), `트렌드 가로 넘침 @${w}`);
    if (shots) await p.screenshot({ path: `${shots}/trend-${w}.png` });
    await p.keyboard.press("Escape");
    await p.locator("#trend[open]").waitFor({ state: "detached" }).catch(() => {});
    assert.equal(await p.locator("#trend[open]").count(), 0, "Escape로 닫힘");
    assert.ok(await fab.evaluate((e) => e === document.activeElement), "트렌드 닫은 뒤 포커스 복귀");
    checks++;
  }
  await p.evaluate(() => localStorage.clear());

  assert.deepEqual(errors, []);
  console.log(`브라우저 점검 통과: ${checks}개 항목`);
} finally {
  await browser.close();
  server.close();
}
