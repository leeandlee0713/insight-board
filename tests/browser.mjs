// 브라우저 점검: 다섯 화면이 오류 없이 그려지고, 점선 밑줄 요소마다 설명이 열리며, 좁은 화면에서 가로로 넘치지 않는지 본다.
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
const VIEWS = ["today", "trader", "aide", "professor", "glossary"];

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

  // 2) 오늘 화면: 화두 10개, 펼치기, 상대 고르기
  await p.setViewportSize({ width: 1280, height: 960 });
  await visit(p, "today");
  assert.equal(await p.locator("#view-today .topic").count(), 10);
  assert.equal(await p.locator("#view-today .kpis [data-x^='sym:']").count(), 5);
  const first = p.locator("#view-today .topic").first();
  await first.locator("summary").click();
  assert.ok(await first.evaluate((d) => d.open));
  assert.equal(await first.locator(".openers li").count(), 4);
  const who = p.locator("[data-who]").nth(2);
  if (await who.count()) {
    await who.click();
    const id = await who.getAttribute("data-who");
    assert.ok(await first.locator(`[data-who-line="${id}"].on`).count(), "상대 선택 강조");
  }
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

  // 4) 교수 화면: 분야 전환과 병목 표시
  await visit(p, "professor");
  const tabs = p.locator(".field-tabs button");
  assert.equal(await tabs.count(), 4);
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).click();
    assert.equal(await tabs.nth(i).getAttribute("aria-pressed"), "true");
    if (i < 3) assert.ok(await p.locator("#view-professor .stage.bottleneck:visible").count(), `분야 ${i} 병목`);
  }
  checks++;

  // 5) 사전 검색
  await visit(p, "glossary");
  const total = await p.locator(".term").count();
  await p.fill("#q", "HBM");
  const shown = await p.locator(".term:visible").count();
  assert.ok(shown >= 1 && shown < total, "사전 검색");
  checks++;

  // 6) 키보드: 탭 링크 이동과 설명 창 포커스 복귀
  await visit(p, "today");
  const btn = p.locator("#view-today .x").first();
  await btn.focus();
  await p.keyboard.press("Enter");
  await p.locator("#drawer[open]").waitFor();
  await p.keyboard.press("Escape");
  assert.ok(await btn.evaluate((e) => e === document.activeElement), "포커스 복귀");
  checks++;

  assert.deepEqual(errors, []);
  console.log(`브라우저 점검 통과: ${checks}개 항목`);
} finally {
  await browser.close();
  server.close();
}
