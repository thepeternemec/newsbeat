import assert from "node:assert/strict";
import { test } from "node:test";
import { QuoteSchema } from "@rarebird/contracts";
import { applyPrices, priceTargets } from "./early-prices.js";
import { makeReport } from "./matching.js";
import { emptyMemory, fitMemory, iso } from "./memory.js";
import { buildFeed } from "./signals.js";

const end = Date.parse("2026-12-30T16:10:00Z");
const now = end + 17_000;
const bar = (minutesAgo: number, close: number, high = close, low = close) => ({
  end: end - minutesAgo * 60_000,
  close,
  high,
  low,
});

function fixture(...symbols: string[]) {
  const memory = emptyMemory();
  memory.generated_at = iso(now);
  memory.reports = symbols.map((symbol) => {
    const report = makeReport(
      `NASDAQ:${symbol} raises guidance for the quarter`,
      `https://example.test/${symbol}`,
      "Test Publisher",
      iso(end - 120_000),
      end - 115_000,
    )!;
    report.scores[report.candidates[0]!] = {
      identity: 1,
      relevance: 1,
      novelty: 1,
      materiality: 1,
      favorable: 1,
      adverse: 0,
      model: "fixture",
      request_hash: "offline",
      scored_at: iso(now),
      sequence: 1,
    };
    return report;
  });
  return memory;
}

test("latest bar and adjacent close survive storage and both feed quote paths", () => {
  const memory = fixture("AAPL");
  const bars = [bar(2, 100), bar(1, 100.1, 100.3, 99.9), bar(0, 100.2, 100.25, 100.05)];
  applyPrices(memory, priceTargets(memory, now), new Map([["AAPL", bars]]), now, "iex");
  const stored = fitMemory(memory, now);
  const feed = buildFeed(stored, now);
  const quote = feed.quotes![0]!;
  assert.deepEqual(quote.minute, { previous_close: 100.1, high: 100.25, low: 100.05 });
  assert.equal(quote.observed_at, iso(end));
  assert.equal(quote.price, 100.2);
  assert.equal(quote.prior_close, null);
  assert.equal(quote.change_percent, null);
  const signal = feed.signals[0]!;
  assert.deepEqual(signal.market.quote, quote);
  assert.equal(signal.kind, "developing");
  assert.equal(signal.market.baseline_price, 100);
  assert.equal(signal.market.peak_abs_percent, 0.3);

  // An older snapshot without the optional details must produce the same signal.
  delete stored.quotes[quote.beat_id]!.minute;
  const legacy = buildFeed(fitMemory(stored, now), now);
  delete quote.minute;
  delete signal.market.quote!.minute;
  assert.deepEqual(legacy, feed);
});

test("missing and gapped bars never borrow another ticker's previous close", () => {
  const memory = fixture("AAPL", "MSFT", "NVDA", "TSLA");
  const rows = new Map([
    ["AAPL", [bar(1, 101), bar(0, 102, 103, 100)]],
    ["MSFT", [bar(2, 201), bar(0, 202, 203, 200)]],
    ["NVDA", [bar(0, 302, 303, 300)]],
  ]);
  const { screen } = applyPrices(memory, priceTargets(memory, now), rows, now, "sip");
  assert.equal(screen.missing_quote, 1);
  const quotes = buildFeed(memory, now).quotes!;
  assert.deepEqual(Object.fromEntries(quotes.map((q) => [q.symbol, q.minute])), {
    AAPL: { previous_close: 101, high: 103, low: 100 },
    MSFT: { high: 203, low: 200 },
    NVDA: { high: 303, low: 300 },
  });
});

test("minute details require positive finite prices", () => {
  const minute = QuoteSchema.shape.minute;
  for (const field of ["high", "low", "previous_close"]) {
    for (const value of [0, -1, Infinity, NaN]) {
      assert.equal(minute.safeParse({ high: 101, low: 99, [field]: value }).success, false);
    }
  }
});
