import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import {
  parseQuote,
  mergeQuotes,
  fetchBytes,
  unzipText,
  filingExcerpt,
  plainText,
} from "../scripts/source-utils.mjs";
function chart(meta = {}, n = 3) {
  return {
    chart: {
      result: [
        {
          meta: {
            regularMarketPrice: 80,
            regularMarketPreviousClose: 100,
            regularMarketTime: 1796550000,
            ...meta,
          },
          timestamp: Array.from(
            { length: n },
            (_, i) => 1796550000 - (n - i - 1) * 86400,
          ),
          indicators: {
            quote: [
              {
                close: Array.from({ length: n }, () => 80),
                high: Array.from({ length: n }, () => 120),
              },
            ],
          },
        },
      ],
    },
  };
}
test("52 week high uses provider metadata or sufficient one-year daily history, never one month", () => {
  const q = parseQuote(chart({ fiftyTwoWeekHigh: 160 }), "X", 123);
  assert.equal(q.drawdownPct, -50);
  assert.ok(Math.abs(q.changePct + 20) < 1e-10);
  assert.equal(parseQuote(chart(), "X").fiftyTwoWeekHigh, null);
  assert.equal(parseQuote(chart({}, 250), "X").fiftyTwoWeekHigh, 120);
  assert.equal(q.fetchedAt, 123);
  assert.throws(() => parseQuote({ chart: { error: "oops" } }, "X"));
});
test("partial market outage retains missing symbols and marks their old data stale", () => {
  const old = {
    updatedAt: 100,
    quotes: [
      { symbol: "A", price: 10 },
      { symbol: "B", price: 20 },
    ],
  };
  const m = mergeQuotes(
    old,
    [{ symbol: "A", price: 11 }],
    [{ symbol: "A" }, { symbol: "B" }, { symbol: "C" }],
    200,
  );
  assert.equal(m.quotes.length, 2);
  assert.equal(m.quotes[0].price, 11);
  assert.equal(m.quotes[1].stale, true);
  assert.equal(m.updatedAt, 200);
  assert.equal(mergeQuotes(old, [], [{ symbol: "B" }], 300).updatedAt, 100);
});
test("public document downloads enforce streamed byte limits and redact API credentials", async () => {
  await assert.rejects(
    fetchBytes("https://example.com/a?key=secret", {
      fetchImpl: async () => new Response("denied", { status: 403 }),
    }),
    (e) => e.message === "HTTP 403 (example.com)",
  );
  await assert.rejects(
    fetchBytes("https://example.com/a", {
      maxBytes: 3,
      fetchImpl: async () => new Response("1234"),
    }),
    /limit/,
  );
  assert.equal(
    (
      await fetchBytes("https://example.com/a", {
        fetchImpl: async () => new Response("123"),
      })
    ).toString(),
    "123",
  );
});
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
  return Buffer.concat([local, n, payload, central, n, end]);
}
test("DART ZIP reader handles Korean XML and rejects invalid/oversize archives", () => {
  assert.equal(
    unzipText(zip("CORPCODE.xml", "<list>삼성전자</list>"))[0].text,
    "<list>삼성전자</list>",
  );
  assert.throws(() => unzipText(Buffer.from("<error/>")), /Invalid ZIP/);
  assert.throws(
    () => unzipText(zip("huge.xml", "a".repeat(1000)), { maxOutput: 100 }),
    /oversized/,
  );
  assert.deepEqual(unzipText(zip("not-xml.exe", "ignored")), []);
});
test("filing excerpts strip hidden scripts and retain meaningful document text", () => {
  assert.equal(
    plainText(
      "<p>A &amp; B</p><script>bad()</script><ix:hidden>hidden</ix:hidden>",
    ),
    "A & B",
  );
  assert.equal(filingExcerpt("short title"), "");
  assert.ok(
    filingExcerpt(
      "<p>Item 2.02 Results of Operations " +
        "Quarterly sales increased. ".repeat(20) +
        "</p>",
    ).includes("Item 2.02"),
  );
});
