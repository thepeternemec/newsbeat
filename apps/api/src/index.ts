import { createHash } from "node:crypto";
import { Hono } from "hono";
import {
  quoteFreshMs,
  FRESH_MS,
  NEWS_FRESH_MS,
  STOCKS,
  DEVELOPING_NEWS_MS,
} from "@rarebird/contracts";
import { readMemory, readCacheUntil } from "./lib/blob-memory.js";
import { liveTrades } from "./lib/live-trades.js";
import { buildFeed } from "./lib/signals.js";
import { collectionEnabled, scoringEnabled } from "./lib/refresh.js";
import type { Memory } from "./lib/memory.js";
export { runRefresh, refreshMemory } from "./lib/refresh.js";
export { storageFailure } from "./lib/blob-memory.js";
export { liveTradesEnabled } from "./lib/live-trades.js";
export { buildFeed } from "./lib/signals.js";

export function createApi(options: { read?: () => Promise<Memory>; clock?: () => number } = {}) {
  const app = new Hono().basePath("/api");
  app.use("*", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get("/health", (c) =>
    c.json({
      product: "Newsbeat",
      version: "core-1",
      collection_enabled: collectionEnabled(),
      scoring_enabled: scoringEnabled(),
    }),
  );
  app.get("/search", (c) => {
    const query = c.req.query("q")?.trim() ?? "";
    if (query.length > 80) return c.json({ error: "query_too_long" }, 400);
    if (!query) return c.json({ stocks: [] });
    const lower = query.toLowerCase();
    const matches = STOCKS.filter(
      (s) =>
        s.ticker.toLowerCase() === lower ||
        s.label.toLowerCase().includes(lower) ||
        s.ticker.toLowerCase().startsWith(lower),
    )
      .sort(
        (a, b) =>
          Number(b.ticker.toLowerCase() === lower) - Number(a.ticker.toLowerCase() === lower),
      )
      .slice(0, 10)
      .map(({ beat_id, ticker, label }) => ({ beat_id, ticker, label }));
    return c.json({ stocks: matches });
  });
  app.get("/local/trades", (c) => {
    const body = liveTrades(c.req.raw);
    if (!body) return c.notFound();
    return c.body(body, 200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
  });
  app.get("/feed", async (c) => {
    const symbol = c.req.query("symbol")?.trim().toUpperCase();
    if (symbol && !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol))
      return c.json({ error: "invalid_symbol" }, 400);
    if (symbol && !STOCKS.some((s) => s.ticker === symbol))
      return c.json({ error: "unknown_symbol" }, 404);
    try {
      const now = (options.clock ?? Date.now)();
      const feed = buildFeed(
        await (options.read ?? readMemory)(),
        now,
        { collection: collectionEnabled(), scoring: scoringEnabled() },
        symbol,
      );
      // CDN caching ends before any evidence or market-state transition in this result.
      const newsFresh = feed.coverage.collection_enabled ? NEWS_FRESH_MS : FRESH_MS;
      const deadlines = [
        readCacheUntil(now),
        ...(feed.coverage.price_check
          ? [Date.parse(feed.coverage.price_check.checked_at) + 12 * 3600_000]
          : []),
        ...(feed.generated_at ? [Date.parse(feed.generated_at) + newsFresh] : []),
        ...feed.reports.map((r) => Date.parse(r.published_at) + 12 * 3600_000),
        ...feed.reports
          .filter((r) => r.developing_news)
          .map((r) => Date.parse(r.published_at) + DEVELOPING_NEWS_MS),
        ...(feed.quotes ?? []).flatMap((q) =>
          [quoteFreshMs(q), 12 * 3600_000].map((age) => Date.parse(q.observed_at) + age),
        ),
        ...feed.signals.flatMap((s) => [
          Date.parse(s.published_at) + 3600_000,
          ...(s.market.quote
            ? [
                Date.parse(s.market.quote.observed_at) + quoteFreshMs(s.market.quote),
                Date.parse(s.market.quote.observed_at) + 12 * 3600_000,
              ]
            : []),
        ]),
      ].filter((at) => at > now);
      const ttl = Math.min(30, ...deadlines.map((at) => Math.floor((at - now) / 1000)));
      c.header(
        "Cache-Control",
        ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store",
      );
      // Only omit the body when the caller can reconstruct the exact feed.
      // Status transitions and same-edition price/score changes are significant.
      const revision = createHash("sha256")
        .update(symbol ?? "")
        .update(
          JSON.stringify({
            ...feed,
            generated_at: null,
            expires_at: null,
            coverage: { ...feed.coverage, news_round: 0 },
          }),
        )
        .digest("hex")
        .slice(0, 24);
      c.header("X-NewsBeat-Revision", revision);
      if (c.req.query("since") === revision)
        return c.json({
          unchanged: true,
          generated_at: feed.generated_at,
          expires_at: feed.expires_at,
          news_round: feed.coverage.news_round ?? 0,
        });
      return c.json(feed);
    } catch {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: "feed_unavailable", message: "The saved news snapshot could not be read." },
        503,
      );
    }
  });
  app.notFound((c) =>
    c.json(
      {
        error: "not_found",
        message: "Available read endpoints are /api/feed, /api/search and /api/health.",
      },
      404,
    ),
  );
  return app;
}
export default createApi();
