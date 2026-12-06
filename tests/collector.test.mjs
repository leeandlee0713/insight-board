import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { deflateRawSync } from "node:zlib";
function zip(name, body) {
  const n = Buffer.from(name),
    data = Buffer.from(body),
    payload = deflateRawSync(data),
    local = Buffer.alloc(30),
    central = Buffer.alloc(46),
    end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12);
  end.writeUInt32LE(local.length + n.length + payload.length, 16);
  return Buffer.concat([local, n, payload, central, n, end]).toString("base64");
}
test("collector preserves stale quotes, ingests SEC + DART ZIP documents, and emits v2 when AI fails", async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), "insight-collector-"));
  try {
    for (const sub of ["scripts", "assets", "data", "state"])
      await fs.mkdir(join(dir, sub));
    for (const file of [
      "scripts/collect.mjs",
      "scripts/insight.mjs",
      "scripts/source-utils.mjs",
      "assets/data-model.mjs",
      "assets/content-quality.mjs",
      "assets/korean.mjs",
    ])
      await fs.copyFile(
        new URL("../" + file, import.meta.url),
        join(dir, file),
      );
    const config = {
      indices: [{ symbol: "FAIL", label: "보관 지수" }],
      extra: [],
      watchlist: [
        { symbol: "NVDA", label: "엔비디아", sec: "NVDA" },
        { symbol: "005930.KS", label: "삼성전자", dart: "삼성전자" },
      ],
      news: [{ domain: "정치·정책", q: "관세" }],
      rss: [
        {
          domain: "거시",
          url: "https://fixture.test/feed",
          source: "연합뉴스",
        },
      ],
    };
    await fs.writeFile(join(dir, "config.json"), JSON.stringify(config));
    await fs.writeFile(
      join(dir, "data/market.json"),
      JSON.stringify({
        updatedAt: 100,
        quotes: [{ symbol: "FAIL", price: 123, marketTime: 100 }],
      }),
    );
    const corp = zip(
      "CORPCODE.xml",
      "<result><list><stock_code>005930</stock_code><corp_code>00126380</corp_code></list></result>",
    );
    const body =
      "<p>Item 2.02 Results of Operations and Financial Condition.</p><p>" +
      "Quarterly revenue and operating results are disclosed in this report. ".repeat(
        10,
      ) +
      "</p>";
    const document = zip("document.xml", body);
    const mock = `
const now=Date.now(),day=new Date(now).toISOString().slice(0,10);
globalThis.fetch=async function(url,options){
 const u=new URL(url);
 if(u.hostname==='news.google.com'||u.hostname==='fixture.test')return new Response('<rss><channel><item><title>반도체 관세 정책 발표와 경제 변화</title><link>https://fixture.test/'+(u.hostname==='news.google.com'?'policy':'macro')+'</link><source>연합뉴스</source><pubDate>'+new Date(now).toUTCString()+'</pubDate></item></channel></rss>');
 if(/^query[12]\.finance\.yahoo\.com$/.test(u.hostname)){if(u.pathname.endsWith('/FAIL'))return new Response('limited',{status:429});return Response.json({chart:{result:[{meta:{regularMarketPrice:80,regularMarketPreviousClose:100,fiftyTwoWeekHigh:120,regularMarketTime:Math.floor(now/1000),currency:'USD'},timestamp:[Math.floor(now/1000)-86400,Math.floor(now/1000)],indicators:{quote:[{close:[100,80],high:[120,90]}]}}]}});}
 if(u.pathname==='/files/company_tickers.json')return Response.json({'0':{ticker:'NVDA',cik_str:1045810}});
 if(u.hostname==='data.sec.gov')return Response.json({filings:{recent:{form:['8-K'],filingDate:[day],accessionNumber:['0001045810-26-000001'],primaryDocument:['report.htm'],primaryDocDescription:['Earnings report']}}});
 if(u.hostname==='www.sec.gov')return new Response(${JSON.stringify(body)});
 if(u.hostname==='opendart.fss.or.kr'){
  if(u.pathname.endsWith('corpCode.xml'))return new Response(Buffer.from('${corp}','base64'));
  if(u.pathname.endsWith('list.json')){if(u.searchParams.has('pblntf_ty'))throw Error('Periodic-only DART filter regression');return Response.json({status:'000',list:[{corp_name:'삼성전자',report_nm:'주요사항보고서',rcept_no:day.replaceAll('-','')+'000001',rcept_dt:day.replaceAll('-','')}]});}
  if(u.pathname.endsWith('document.xml'))return new Response(Buffer.from('${document}','base64'));
 }
 if(u.hostname==='generativelanguage.googleapis.com')return new Response('Fixture unavailable',{status:503});
 throw Error('Unexpected mock request '+u.hostname);
};`;
    await fs.writeFile(join(dir, "mock.mjs"), mock);
    const result = await promisify(execFile)(
      process.execPath,
      ["--import", join(dir, "mock.mjs"), join(dir, "scripts/collect.mjs")],
      {
        cwd: dir,
        env: {
          ...process.env,
          GEMINI_API_KEY: "fixture-ai-key",
          DART_API_KEY: "fixture-dart-key",
          FORCE_INSIGHT: "1",
        },
        timeout: 15000,
      },
    );
    const read = async (p) =>
      JSON.parse(await fs.readFile(join(dir, p), "utf8"));
    const market = await read("data/market.json"),
      briefing = await read("data/briefing.json"),
      items = await read("data/items.json"),
      status = await read("data/status.json");
    assert.equal(market.quotes.find((q) => q.symbol === "FAIL").price, 123);
    assert.equal(market.quotes.find((q) => q.symbol === "FAIL").stale, true);
    assert.ok(market.quotes.find((q) => q.symbol === "NVDA").drawdownPct < 0);
    assert.equal(items.filter((i) => i.kind === "filing").length, 2);
    assert.ok(
      items
        .filter((i) => i.kind === "filing")
        .every((i) => i.content_basis === "excerpt"),
    );
    assert.equal(briefing.schema_version, 2);
    assert.equal(briefing.mode, "rule");
    assert.ok(briefing.cross_insights.length >= 1);
    assert.equal(
      (await read("state/dart-codes.json")).codes["005930.KS"],
      "00126380",
    );
    assert.ok(status.errors["quote:FAIL"]);
    assert.equal(result.stdout.includes("fixture-dart-key"), false);
    assert.equal(result.stderr.includes("fixture-ai-key"), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
