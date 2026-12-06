import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
const root = resolve(new URL("..", import.meta.url).pathname);
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, "." + decodeURIComponent(req.url.split("?")[0]));
    if (path !== root && !path.startsWith(root + "/")) {
      res.writeHead(403).end();
      return;
    }
    const file = path === root ? root + "/index.html" : path;
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
      }[extname(file)] || "application/octet-stream",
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
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : {}),
  args: ["--no-sandbox"],
});
const errors = [];
let checks = 0;
async function page(options = {}) {
  const p = await browser.newPage(options);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/https:\/\/(cdn\.jsdelivr\.net|fonts\.)/, (r) => r.abort());
  return p;
}
async function visit(p, path = "") {
  await p.goto(base + "/" + path);
  await p.waitForFunction(() =>
    document
      .querySelector("#app-status")
      ?.textContent.includes("표시되었습니다."),
  );
}
const noOverflow = async (p) =>
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    `horizontal overflow ${await p.url()}`,
  );
try {
  const p = await page({ viewport: { width: 1440, height: 1000 } });
  for (const width of [360, 375, 390, 420, 768, 1440]) {
    await p.setViewportSize({ width, height: 950 });
    for (const tab of ["overview", "current", "stocks", "wiki"]) {
      await visit(p, "#" + tab);
      await noOverflow(p);
      assert.equal(
        await p.locator("[role=tabpanel].view-panel:visible").count(),
        1,
      );
      checks++;
    }
  }
  await visit(p);
  await p.locator("#tab-overview").focus();
  await p.keyboard.press("ArrowRight");
  await p.waitForURL("**/#current");
  await p.waitForSelector("#tab-current[aria-selected=true]");
  assert.equal(
    await p.locator("#tab-current").getAttribute("aria-selected"),
    "true",
  );
  assert.equal(
    await p
      .locator("#tab-current")
      .evaluate((el) => el === document.activeElement),
    true,
  );
  checks++;
  await p.locator("[data-news-domain=macro]").click();
  await p.waitForURL("**/\#current?domain=macro");
  await p.waitForSelector("[data-news-domain=macro][aria-pressed=true]");
  assert.equal(
    await p
      .locator(".news-feed .badge")
      .evaluateAll((ns) => ns.every((n) => n.textContent === "거시")),
    true,
  );
  await p.reload();
  await p.waitForSelector("[data-news-domain=macro][aria-pressed=true]");
  await p.goBack();
  await p.waitForURL("**/#current");
  checks++;
  await p.locator("#tab-stocks").click();
  await p.locator(".heat-tile[data-symbol=NVDA]").click();
  await p.waitForSelector("#stock-detail");
  assert.ok(
    (await p.locator("#stock-detail").innerText()).includes("엔비디아"),
  );
  assert.equal(
    await p
      .locator("#stock-detail")
      .evaluate((el) => el === document.activeElement),
    true,
  );
  await p.locator("[data-close-stock]").click();
  await p.waitForFunction(() => !document.querySelector("#stock-detail"));
  checks++;
  await p.locator("#tab-wiki").click();
  await p.waitForSelector(".supply-chain");
  assert.ok((await p.locator(".company-node").count()) >= 10);
  await p.locator("[data-company=nvidia]").click();
  assert.equal(await p.locator("dialog").isVisible(), true);
  assert.ok(
    (await p.locator("#company-content").innerText()).includes(
      "관심 종목 연동",
    ),
  );
  assert.ok(
    (await p.locator("#company-content").innerText()).includes(
      "자동 갱신 아님",
    ),
  );
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await p.locator("dialog").isVisible(), false);
  assert.equal(
    await p
      .locator("[data-company=nvidia]")
      .evaluate((el) => el === document.activeElement),
    true,
  );
  checks++;
  await p.locator("[data-wiki-section=terms]").click();
  await p.waitForSelector(".term-grid");
  assert.ok((await p.locator(".term-grid dt").count()) >= 10);
  await p.reload();
  await p.waitForSelector(".term-grid");
  await p.locator("[data-wiki-category=ai-infrastructure]").click();
  await p.waitForSelector("#wiki-content .empty");
  assert.ok((await p.locator("#wiki-content").innerText()).includes("준비 중"));
  await p.goBack();
  await p.waitForSelector(".term-grid");
  checks++;
  await p.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await p
      .locator("#panel-wiki")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  checks++;
  await p.close();
  // Full v2 fixture tests real data paths without depending on external APIs or today's market.
  const q = await page({ viewport: { width: 390, height: 900 } });
  const now = Date.now();
  const news = [
    {
      id: "a",
      url: "https://example.org/a",
      title: "테스트 관세 300% 인상 검토",
      source: "공식 자료",
      domain: "정치·정책",
      published: now,
    },
    {
      id: "b",
      url: "https://example.org/b",
      title: "테스트 관세 300% 인상 검토",
      source: "관련 보도",
      domain: "정치·정책",
      published: now - 1000,
    },
    {
      id: "c",
      url: "https://example.org/c",
      title: "연준 파월 금리 정책 발언",
      source: "연준",
      domain: "거시",
      published: now,
    },
    {
      id: "f",
      kind: "filing",
      ticker: "NVDA",
      url: "https://example.org/f",
      title: "엔비디아 8-K",
      source: "SEC EDGAR",
      domain: "기업·주가",
      published: now,
    },
  ];
  await q.route("**/data/items.json", (r) => r.fulfill({ json: news }));
  await q.route("**/data/market.json", (r) =>
    r.fulfill({
      json: {
        updatedAt: now,
        quotes: [
          {
            symbol: "NVDA",
            price: 80,
            changePct: 2,
            marketTime: now,
            fiftyTwoWeekHigh: 100,
          },
        ],
      },
    }),
  );
  await q.route("**/data/briefing.json", (r) =>
    r.fulfill({
      json: {
        schema_version: 2,
        mode: "gemini",
        generated_at: new Date().toISOString(),
        synthesis_kind: "gemini",
        market_regime: {
          label: "검증된 AI 국면",
          state: "mixed",
          summary: "테스트 분석",
          sources: [news[0]],
          analysis_kind: "gemini",
        },
        synthesis_conclusion: [1, 2, 3].map((n) => ({
          text: `결론 ${n}`,
          sources: [news[0]],
        })),
        domain_summaries: [
          {
            domain: "정치·정책",
            summary: "테스트 정책 요약",
            sentiment: "negative",
            analysis_kind: "gemini",
            sources: [news[0]],
          },
        ],
        cross_insights: [
          {
            title: "인과 구조",
            trigger: "검증 촉발",
            channel: "검증 전이",
            impact: "검증 영향",
            domains: ["거시", "정치·정책"],
            sources: [news[0], news[2]],
            analysis_kind: "gemini",
          },
        ],
        policy_issues: [
          {
            label: "테스트 관세",
            stage: "proposed",
            summary: "발의된 안",
            beneficiaries: ["산업 A"],
            adversely_affected: ["산업 B"],
            sources: [news[0]],
            analysis_kind: "gemini",
          },
        ],
        statements: [
          {
            actor: "연준·파월",
            statement: "간접 발언 요약",
            interpretation: "시장 해석",
            sources: [news[2]],
            analysis_kind: "gemini",
          },
          {
            actor: "미국 행정부",
            statement: "다른 기관의 발언",
            interpretation: "다른 시장 해석",
            sources: [news[0]],
            analysis_kind: "gemini",
          },
        ],
        stock_insights: [
          {
            symbol: "NVDA",
            driver_tag: "실적 확인",
            summary: "기업 원인 단서",
            sources: [news[0]],
            analysis_kind: "gemini",
          },
        ],
        filing_summaries: [
          {
            item_id: "f",
            ticker: "NVDA",
            summary: "공시의 핵심 내용",
            sentiment: "positive",
            content_basis: "excerpt",
            analysis_kind: "gemini",
            sources: [news[3]],
          },
        ],
      },
    }),
  );
  await visit(q);
  assert.equal(await q.locator(".synthesis > ol > li").count(), 3);
  assert.ok(
    (await q.locator(".causal-chain").innerText()).includes("검증 전이"),
  );
  await q.locator("#tab-current").click();
  await q.locator(".related-news summary").click();
  assert.equal(await q.locator(".related-news[open] li").count(), 1);
  assert.equal(await q.locator(".statement-card").count(), 2);
  await q.locator("#actor-filter").selectOption("연준·파월");
  await q.waitForFunction(
    () =>
      location.hash.includes("actor=") &&
      document.querySelectorAll(".statement-card").length === 1,
  );
  assert.equal(await q.locator(".statement-card").count(), 1);
  assert.ok(
    (await q.locator(".industry-effects").innerText()).includes("산업 B"),
  );
  checks++;
  await q.locator("#tab-stocks").click();
  await q.waitForSelector(".heatmap");
  assert.ok(
    (await q.locator("[data-row-symbol=NVDA]").innerText()).includes("-20.00%"),
  );
  await q.locator(".company-link[data-symbol=NVDA]").click();
  await q.waitForSelector("#stock-detail");
  assert.ok((await q.locator(".filing-list").innerText()).includes("호재"));
  assert.ok(
    (await q.locator(".filing-list").innerText()).includes("공시의 핵심 내용"),
  );
  await noOverflow(q);
  checks++;
  await q.close();
  for (const mode of ["missing", "malformed", "empty"]) {
    const p = await page({ viewport: { width: 360, height: 800 } });
    await p.route("**/data/*.json", (r) =>
      mode === "missing"
        ? r.fulfill({ status: 404, body: "" })
        : r.fulfill({
            json:
              mode === "empty"
                ? {}
                : {
                    schema_version: 2,
                    quotes: [null, {}, "broken"],
                    policy_issues: [null],
                    top_insights: "invalid",
                    domain_summaries: [null],
                    categories: [null],
                  },
          }),
    );
    await p.route("**/config.json", (r) =>
      r.fulfill({
        json: { watchlist: [{ symbol: "NVDA", label: "엔비디아" }] },
      }),
    );
    for (const tab of ["overview", "current", "stocks", "wiki"]) {
      await visit(p, "#" + tab);
      await noOverflow(p);
    }
    assert.equal(await p.locator("script:not([src])").count(), 0);
    await p.close();
    checks++;
  }
  const x = await page();
  await x.route("**/data/items.json", (r) =>
    r.fulfill({
      json: [
        {
          id: "x",
          title: '<img src=x onerror="alert(1)">',
          url: "https://example.org/x",
          domain: "거시",
          published: Date.now(),
        },
        {
          id: "bad",
          title: "unsafe",
          url: "javascript:alert(1)",
          domain: "거시",
        },
      ],
    }),
  );
  await visit(x, "#current");
  assert.equal(await x.locator(".news-feed img").count(), 0);
  assert.equal(await x.locator('a[href^="javascript:"]').count(), 0);
  await x.close();
  checks++;
  assert.deepEqual(errors, []);
  console.log(
    `Browser checks passed: ${checks}; widths 360/375/390/420/768/1440, legacy/v2/empty/malformed/offline, navigation, keyboard, dialogs, XSS, reduced motion.`,
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
