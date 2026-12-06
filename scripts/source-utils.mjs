import { inflateRawSync } from "node:zlib";
import { array, number, text } from "../assets/data-model.mjs";

export function plainText(input) {
  return String(input || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<(script|style|ix:hidden)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--([\s\S]*?)-->/g, " ")
    .replace(/<\/(p|div|tr|title|section|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#39);/g,
      (_, k) =>
        ({
          amp: "&",
          lt: "<",
          gt: ">",
          quot: '"',
          apos: "'",
          nbsp: " ",
          "#39": "'",
        })[k],
    )
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => {
      const v =
        n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n);
      return v > 0 && v <= 0x10ffff ? String.fromCodePoint(v) : "";
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}
export async function fetchBytes(
  url,
  {
    headers = {},
    maxBytes = 8 * 1024 * 1024,
    timeout = 20000,
    fetchImpl = fetch,
  } = {},
) {
  const r = await fetchImpl(url, {
    headers,
    signal: AbortSignal.timeout(timeout),
  });
  // Never echo API URLs: DART query strings contain a credential.
  if (!r.ok) throw new Error(`HTTP ${r.status} (${new URL(url).hostname})`);
  if (Number(r.headers.get("content-length")) > maxBytes)
    throw new Error("Document exceeds download limit");
  const reader = r.body.getReader(),
    parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) throw new Error("Document exceeds download limit");
      parts.push(Buffer.from(value));
    }
  } catch (e) {
    await reader.cancel();
    throw e;
  }
  return Buffer.concat(parts);
}
// Central-directory ZIP reader for public DART XML files; no extraction to disk.
export function unzipText(
  buffer,
  { maxOutput = 32 * 1024 * 1024, maxFiles = 20 } = {},
) {
  const b = Buffer.from(buffer);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--)
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error("Invalid ZIP document");
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16),
    total = 0;
  const out = [];
  if (count > 2000) throw new Error("Too many ZIP entries");
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50)
      throw new Error("Invalid ZIP directory");
    const flags = b.readUInt16LE(at + 8),
      method = b.readUInt16LE(at + 10),
      compressed = b.readUInt32LE(at + 20),
      size = b.readUInt32LE(at + 24),
      nameLength = b.readUInt16LE(at + 28),
      extra = b.readUInt16LE(at + 30),
      comment = b.readUInt16LE(at + 32),
      offset = b.readUInt32LE(at + 42);
    const name = b.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extra + comment;
    if (!/\.(xml|html?|txt)$/i.test(name) || out.length >= maxFiles) continue;
    if (flags & 1 || ![0, 8].includes(method) || size > maxOutput - total)
      throw new Error("Unsupported or oversized ZIP entry");
    if (offset + 30 > b.length || b.readUInt32LE(offset) !== 0x04034b50)
      throw new Error("Invalid ZIP entry");
    const start =
      offset + 30 + b.readUInt16LE(offset + 26) + b.readUInt16LE(offset + 28);
    if (start + compressed > b.length) throw new Error("Truncated ZIP entry");
    const payload = b.subarray(start, start + compressed),
      data =
        method === 0
          ? payload
          : inflateRawSync(payload, { maxOutputLength: maxOutput - total });
    total += data.length;
    if (total > maxOutput || data.length !== size)
      throw new Error("ZIP size mismatch");
    out.push({ name, text: data.toString("utf8") });
  }
  return out;
}
export function parseQuote(chart, symbol, now = Date.now()) {
  const r = chart?.chart?.result?.[0];
  if (!r?.meta) throw new Error("No chart data");
  const bars = r.indicators?.quote?.[0] || {},
    timestamps = array(r.timestamp);
  const closes = array(bars.close)
    .map((v, i) => [timestamps[i] * 1000, number(v)])
    .filter(([t, v]) => Number.isFinite(t) && v !== null && v > 0);
  const price = number(r.meta.regularMarketPrice) ?? closes.at(-1)?.[1] ?? null;
  if (price === null || price <= 0) throw new Error("Invalid market price");
  const prev =
    number(r.meta.regularMarketPreviousClose) ??
    number(r.meta.previousClose) ??
    (closes.length > 1 ? closes.at(-2)[1] : null);
  const highMeta = number(r.meta.fiftyTwoWeekHigh);
  const highs = array(bars.high)
    .map(number)
    .filter((v) => v !== null && v > 0);
  // Do not substitute a one-month maximum for a 52-week high.
  const sufficientHistory = timestamps.length > 180;
  const high =
    highMeta && highMeta > 0
      ? Math.max(price, highMeta)
      : sufficientHistory && highs.length
        ? Math.max(price, ...highs)
        : null;
  const latest = timestamps.at(-1) * 1000;
  return {
    symbol,
    price,
    prev,
    change: prev > 0 ? price - prev : null,
    changePct: prev > 0 ? (price / prev - 1) * 100 : null,
    currency: text(r.meta.currency, 8),
    marketTime: number(r.meta.regularMarketTime)
      ? r.meta.regularMarketTime * 1000
      : null,
    fetchedAt: now,
    stale: false,
    fiftyTwoWeekHigh: high,
    drawdownPct: high ? (price / high - 1) * 100 : null,
    high_basis: highMeta
      ? "yahoo_52_week_high"
      : high
        ? "daily_highs_1y"
        : null,
    series: closes
      .filter(([t]) => t >= latest - 35 * 86400e3)
      .map(([t, v]) => [t, +v.toFixed(4)]),
  };
}
export function mergeQuotes(previous, current, requested, now = Date.now()) {
  const fresh = new Map(array(current).map((q) => [q.symbol, q])),
    old = new Map(array(previous?.quotes).map((q) => [q.symbol, q]));
  const quotes = requested.flatMap((w) =>
    fresh.has(w.symbol)
      ? [{ ...w, ...fresh.get(w.symbol) }]
      : old.has(w.symbol)
        ? [{ ...w, ...old.get(w.symbol), stale: true }]
        : [],
  );
  return { updatedAt: fresh.size ? now : previous?.updatedAt || null, quotes };
}
export function filingExcerpt(html) {
  const body = plainText(html),
    match = body.search(
      /\bitem\s+(?:1\.01|2\.02|5\.02|8\.01)\b|주요사항보고서|주요계약|영업실적/i,
    );
  const excerpt =
    match >= 0
      ? body.slice(0, 800) + "\n" + body.slice(match, match + 11000)
      : body.slice(0, 12000);
  return excerpt.length >= 120 ? excerpt : "";
}

export async function fetchYahooQuote(symbol, now = Date.now()) {
  let error;
  for (const server of ["query1", "query2"]) {
    try {
      const body = await fetchBytes(
        `https://${server}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`,
        {
          headers: { "user-agent": "Mozilla/5.0 insight-board" },
          timeout: 15000,
        },
      );
      return parseQuote(JSON.parse(body.toString("utf8")), symbol, now);
    } catch (e) {
      error = e;
    }
  }
  throw error;
}
