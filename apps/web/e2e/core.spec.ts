import { test, expect, type Page } from "@playwright/test";
import { STOCKS, type Report } from "@rarebird/contracts";
import { buildFeed } from "@rarebird/api";
import { emptyMemory, iso, RETENTION_MS } from "../../api/src/lib/memory";
import { makeReport, deduplicate } from "../../api/src/lib/matching";
const NOW = Date.parse("2026-12-28T12:00:00.000Z"),
  stock = STOCKS.find((s) => s.ticker === "AAPL")!;
function feed(...extra: Report[]) {
  return feedAt(NOW, ...extra);
}
function feedAt(at: number, ...extra: Report[]) {
  const memory = emptyMemory(),
    report = makeReport(
      "Apple raises guidance after iPhone demand update",
      "https://example.test/article",
      "TEST ONLY Publisher",
      iso(NOW - 600000),
      NOW - 540000,
    )!;
  report.scores[stock.beat_id] = {
    identity: 0.97,
    relevance: 0.88,
    novelty: 0.85,
    materiality: 0.8,
    favorable: 0.8,
    adverse: 0.1,
    model: "TEST ONLY model",
    request_hash: "TEST ONLY request",
    scored_at: iso(NOW),
    sequence: 1,
  };
  memory.generated_at = iso(at);
  memory.reports = [report, ...extra];
  memory.quotes[stock.beat_id] = {
    beat_id: stock.beat_id,
    symbol: "AAPL",
    price: 200.2,
    collected_at: iso(NOW),
    observed_at: iso(NOW),
    provider: "alpaca",
    source_url: "https://alpaca.markets/data",
    kind: "minute_close",
    feed: "iex",
    prior_close: 199,
    change_percent: 0.6,
  };
  memory.samples[stock.beat_id] = Array.from({ length: 12 }, (_, minute) => [
    NOW - (11 - minute) * 60_000,
    minute < 2 ? 200 : 200.2,
  ]);
  memory.price_checks = [
    {
      report_id: report.id,
      beat_id: stock.beat_id,
      published_at: report.published_at,
      observed_at: iso(NOW),
      feed: "iex",
      baseline_at: iso(NOW - 11 * 60_000),
      baseline_price: 200,
      peak_abs_percent: 0.1,
    },
  ];
  memory.coverage = {
    news_requests: 5,
    news_sources: 5,
    stock_quotes: 1,
    scoring: "ready",
    notes: [],
    reports_truncated: false,
  };
  return buildFeed(memory, at);
}
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.route("**/*", (route) =>
    ["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

async function openEdition(page: Page) {
  const snapshot = feed(
    makeReport(
      "Ford recalls trucks after a safety review",
      "https://example.test/ford",
      "TEST ONLY Motor Report",
      iso(NOW - 4 * 3600000),
      NOW - 3 * 3600000,
    )!,
  );
  const requests: string[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    requests.push(req.method() + " " + url.pathname + url.search);
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(2);
  return requests;
}

test("the homepage leads with the latest reporting, original links and measured signals", async ({
  page,
}) => {
  const requests = await openEdition(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Market news");
  const lead = page.getByRole("article").first();
  await expect(lead.getByRole("link", { name: /Apple raises guidance/ })).toHaveAttribute(
    "href",
    "https://example.test/article",
  );
  await expect(lead).toContainText("TEST ONLY Publisher");
  await expect(lead.locator("time")).toHaveAttribute("datetime", iso(NOW - 600000));
  await expect(lead.getByRole("link", { name: "View signal" })).toHaveAttribute(
    "href",
    "/app?stock=AAPL",
  );
  const second = page.getByRole("article").last();
  await expect(second.getByRole("link", { name: /Ford recalls/ })).toHaveAttribute(
    "href",
    "https://example.test/ford",
  );
  await expect(second.getByRole("link", { name: "F Ford", exact: true })).toHaveAttribute(
    "href",
    "/app?stock=F",
  );
  await expect(second.getByRole("link", { name: "View signal" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(
    /Polymarket|Kalshi|Hyperliquid|airdrop|paper trading|Synthetic example/i,
  );
  await fits(page);
  expect(requests).toEqual(["GET /api/feed"]);
});

test("the keyboard controls the wire without a second feed read", async ({ page }) => {
  const reads = await openEdition(page);
  const ford = page.getByRole("article").last();
  await page.keyboard.press("ArrowDown");
  await expect(ford.locator(".select-story")).toBeFocused();
  await expect(ford.locator(".select-story")).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    document.addEventListener("click", (event) => {
      const a = event.target instanceof Element ? event.target.closest(".publisher") : null;
      if (a instanceof HTMLAnchorElement) {
        event.preventDefault();
        document.body.dataset.requested = a.href;
      }
    });
  });
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-requested", "https://example.test/ford");
  await page.keyboard.press("s");
  await expect(ford.getByRole("button", { name: /^Unsave/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("3");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.keyboard.press("1");
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.keyboard.press("/");
  await page.keyboard.type("R3");
  await expect(page.getByRole("textbox")).toHaveValue("R3");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("article")).toHaveCount(2);
  await fits(page);
  expect(reads).toEqual(["GET /api/feed"]);
});

test("wire shortcuts follow the focused headline when tabbing", async ({ page }) => {
  const reads = await openEdition(page);
  const ford = page.getByRole("article").last();
  await ford.locator(".select-story").focus();
  await page.keyboard.press("s");
  await expect(ford.locator(".wire-save")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("article").first().locator(".select-story")).toBeFocused();
  expect(reads).toEqual(["GET /api/feed"]);
});

test("story selection, paging, source links and sorting use only the current edition", async ({
  page,
}) => {
  const reads = await openEdition(page);
  const mobile = page.viewportSize()!.width <= 720;
  await page.getByRole("button", { name: /^Ford recalls/ }).click();
  const panel = mobile
    ? page.getByRole("dialog")
    : page.getByRole("region", { name: "Story details" });
  await expect(panel.getByRole("link", { name: /Open source/ })).toHaveAttribute(
    "href",
    "https://example.test/ford",
  );
  await panel.getByRole("button", { name: "Previous story" }).click();
  await expect(panel.getByRole("link", { name: /Open source/ })).toHaveAttribute(
    "href",
    "https://example.test/article",
  );
  await expect(panel.getByRole("link", { name: /Research AAPL/ })).toHaveAttribute(
    "href",
    "/app?stock=AAPL",
  );
  await fits(page);
  if (mobile) {
    await panel.getByRole("button", { name: "Close story" }).click();
    await expect(panel).not.toBeVisible();
    await page.getByRole("button", { name: "Show oldest first" }).click();
  } else {
    await page.getByTitle("Show oldest first").click();
  }
  await expect(page.getByRole("article").first()).toContainText("Ford recalls");
  await expect(page.locator("button.issuer-row[data-related=true]")).toContainText("Ford");
  expect(reads).toEqual(["GET /api/feed"]);
});

test("a full edition keeps the lead, headlines and older reports in order without extra requests", async ({
  page,
}) => {
  const extras = Array.from({ length: 22 }, (_, i) =>
    makeReport(
      "Ford assembly plant update " + (i + 1),
      "https://example.test/plant-" + i,
      "TEST ONLY Motor Report",
      iso(NOW - (15 + i) * 60000),
      NOW - 60000,
    )!,
  );
  const edition = feed(...extras);
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: edition });
  });
  await page.goto("/");
  const stories = page.getByRole("article");
  await expect(stories).toHaveCount(21);
  await expect(stories.first()).toContainText("Apple raises guidance");
  const jump = page.getByRole("group", { name: "Jump to panel" });
  const mobile = page.viewportSize()!.width <= 720;
  if (mobile) {
    await jump.getByRole("button", { name: "Companies" }).click();
    await expect(page.locator("#monitor-title")).toBeInViewport();
  }
  const companies = page.locator("button.issuer-row");
  await expect(companies.first()).toContainText("Apple");
  await expect(companies.first().locator(".issuer-leads")).toHaveText("1");
  await page.getByRole("button", { name: "Rank by story count" }).click();
  await expect(companies.first()).toContainText("Ford");
  await expect(companies.first().locator("svg")).toHaveAttribute(
    "aria-label",
    "22 stories in the last 3 hours",
  );
  await page.getByRole("button", { name: "Rank by last publication" }).click();
  await expect(companies.first()).toContainText("Apple");
  await page.getByRole("button", { name: "Rank by story count" }).click();
  await expect(companies.first()).toContainText("Ford");
  if (mobile) {
    await jump.getByRole("button", { name: "Activity" }).click();
    await expect(page.locator("#activity-title")).toBeInViewport();
  }
  const total = page.locator(".axis-value[data-peak=true]");
  await expect(total).toHaveText("23");
  expect(await total.evaluate((el) => el.clientHeight < 24)).toBe(true);
  if (mobile) {
    await jump.getByRole("button", { name: "News" }).click();
    await expect(stories.first()).toBeInViewport();
  }
  await expect(stories.nth(4)).toContainText("plant update 4");
  await expect(stories.nth(5)).toContainText("plant update 5");
  await page.getByRole("button", { name: "Show more headlines" }).click();
  await expect(stories).toHaveCount(23);
  await expect(stories.last()).toContainText("plant update 22");
  await page.getByLabel("Filter by source").selectOption("TEST ONLY Motor Report");
  await expect(stories).toHaveCount(20);
  await expect(stories.first()).toContainText("plant update 1");
  await fits(page);
  expect(reads).toBe(1);
});

test("touch navigation keeps filters, search and the rotated story reader reachable", async ({
  page,
}) => {
  test.skip(!test.info().project.use.hasTouch, "Phone interactions");
  const reads = await openEdition(page);
  const jump = page.getByRole("group", { name: "Jump to panel" });
  await jump.getByRole("button", { name: "Search" }).tap();
  const search = page.getByRole("textbox", { name: "Search stories, companies or tickers" });
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("font-size", "16px");
  await search.fill("AAPL");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear search" }).tap();
  await search.blur();
  await jump.getByRole("button", { name: "Activity" }).tap();
  const plot = page.locator(".chart-plot");
  await plot.tap();
  await expect(plot.locator(".crosshair")).toBeVisible();
  await expect(page.locator(".plot-readout")).toContainText(/\d\d:\d\d–\d\d:\d\d/);
  await plot.tap();
  await expect(plot.locator(".crosshair")).toHaveCount(0);
  await jump.getByRole("button", { name: "News", exact: true }).tap();
  const first = page.getByRole("article").first();
  await expect(first).toBeInViewport();
  await expect(page.getByLabel("Filter by source")).toBeInViewport();
  await first.locator(".select-story").tap();
  const reader = page.getByRole("dialog", { name: "Selected story" });
  await expect(reader).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(reader).toBeVisible();
  await reader.getByRole("button", { name: "Next story" }).tap();
  await expect(reader).toContainText("Ford recalls");
  await reader.getByRole("button", { name: "Close story" }).tap();
  await expect(reader).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(first).toBeInViewport({ ratio: 1 });
  await fits(page);
  expect(reads).toEqual(["GET /api/feed"]);
});

test("ticker search, company and source filters use the same local edition", async ({ page }) => {
  const requests = await openEdition(page);
  const search = page.getByRole("textbox", { name: "Search stories, companies or tickers" });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await search.fill("$F");
  const stories = page.getByRole("article");
  await expect(stories).toHaveCount(1);
  await expect(stories).toContainText("Ford recalls");
  await search.press("Escape");
  await expect(stories).toHaveCount(2);

  if (page.viewportSize()!.width > 720) {
    const side = page.getByRole("complementary", { name: "Edition overview" });
    await expect(side).toContainText("2 stories in 12 hours");
    await side.getByRole("button", { name: "3h" }).click();
    await expect(side).toContainText("1 story in 3 hours");
    await side.getByRole("button", { name: /AAPL/ }).click();
  } else {
    await page.getByLabel("Filter by company").selectOption("AAPL");
  }
  await expect(stories).toHaveCount(1);
  await expect(stories).toContainText("Apple raises guidance");
  await page.getByLabel("Filter by source").selectOption("TEST ONLY Motor Report");
  await expect(stories).toHaveCount(0);
  await expect(page.getByText(/No matching headlines/)).toBeVisible();
  await fits(page);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(stories).toHaveCount(2);
  expect(requests).toEqual(["GET /api/feed"]);
});

test("saved stories can be viewed and removed without another request", async ({ page }) => {
  const requests = await openEdition(page);
  await page.getByRole("button", { name: /^Save Ford recalls/ }).click();
  await page.getByRole("link", { name: "Saved", exact: true }).click();
  await expect(page).toHaveURL(/#saved$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved stories");
  await expect(page.getByRole("article")).toHaveCount(1);
  const remove = page.getByRole("button", { name: /^Unsave Ford recalls/ });
  await expect(remove).toHaveAttribute("aria-pressed", "true");
  await remove.click();
  await expect(page.getByRole("heading", { name: "No saved stories yet." })).toBeVisible();
  await fits(page);
  await page.getByRole("link", { name: "Back to news feed" }).click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Save Ford recalls/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(requests).toEqual(["GET /api/feed"]);
});

test("failed refreshes and rate limits clear prior headlines and wait for an explicit retry", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  let reads = 0;
  await page.route("**/api/feed", (route) => {
    reads++;
    if (reads === 2)
      return route.fulfill({
        status: 429,
        contentType: "text/html",
        body: "<h1>Access checkpoint</h1>",
      });
    if (reads === 3) return route.fulfill({ status: 503, json: { error: "feed_unavailable" } });
    return route.fulfill({ json: feed() });
  });
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Refresh news feed" }).click();
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await expect(page.locator(".wire-empty")).toContainText("host limited this request");
  await expect(page.locator(".headline-tape")).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(
    /Access checkpoint|Apple raises guidance|NVDA/,
  );
  await page.clock.fastForward(60000);
  expect(reads).toBe(2);
  await retry.click();
  await expect(page.getByRole("heading", { name: /feed couldn.t load/i })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await retry.click();
  await expect(page.getByRole("article")).toHaveCount(1);
  expect(reads).toBe(4);
});

test("each homepage story expires at its own publication deadline without polling", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const requests = await openEdition(page);
  await expect(page.locator(".key-strip")).toContainText("Manual updates");
  await page.clock.fastForward(8 * 3600000 + 1);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Apple raises guidance");
  await page.clock.fastForward(4 * 3600000 + 1);
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "This edition has expired." })).toBeVisible();
  await page.getByRole("textbox").fill("$AAPL");
  const directory = page.getByRole("region", { name: "Company directory" });
  await expect(directory.getByRole("link")).toHaveAttribute("href", "/app?stock=AAPL");
  await expect(page.getByRole("article")).toHaveCount(0);
  expect(requests).toEqual(["GET /api/feed"]);
});
test("early watches isolate measured leads and show pickup and AI review times without extra reads", async ({
  page,
}) => {
  const other = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford",
    "TEST ONLY Motor Report",
    iso(NOW - 300000),
    NOW - 180000,
  )!;
  const snapshot = feed(other);
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  await expect(page.locator(".pickup-summary")).toContainText("1m 30s");
  await expect(page.locator(".pickup-summary")).toContainText("1/2 under 2m");
  await expect(page.getByRole("article")).toHaveCount(2);
  const button = page.getByRole("button", { name: "Show only early watches" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.locator(".pickup-summary")).toContainText("1m 0s");
  await expect(page.locator(".pickup-summary")).toContainText("1/1 under 2m");
  await page.locator(".board-signal").click();
  const timeline = page.locator(".story-detail:visible .report-timing");
  await expect(timeline).toContainText("First seen 28 Dec 11:51:00 UTC");
  await expect(timeline).toContainText("Pickup 1m 0s");
  await expect(timeline).toContainText("TypeSafe AI 28 Dec 12:00:00 UTC");
  await fits(page);
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(reads).toBe(1);
});
test("switch between watched issuers without including unreviewed co-mentions", async ({
  page,
}) => {
  const snapshot = feed();
  const original = snapshot.signals[0]!;
  const ford = STOCKS.find((s) => s.ticker === "F")!;
  const microsoft = STOCKS.find((s) => s.ticker === "MSFT")!;
  const other = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford",
    "TEST ONLY Motor Report",
    iso(NOW - 300000),
    NOW - 180000,
  )!;
  other.scores[ford.beat_id] = original.judgment;
  snapshot.reports[0]!.candidates.push(microsoft.beat_id);
  snapshot.reports.push(other);
  snapshot.signals.push({
    ...original,
    id: "second",
    headline: other.title,
    company: ford.label,
    ticker: "F",
    beat_id: ford.beat_id,
    published_at: other.published_at,
    evidence: [other],
    market: {
      ...original.market,
      quote: { ...original.market.quote!, symbol: "F", beat_id: ford.beat_id },
    },
  });
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  await page.locator(".watch-toggle").click();
  const picker = page.getByLabel("Filter by company");
  await expect(picker.locator("option")).toHaveCount(3);
  await picker.selectOption("AAPL");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(picker.locator("option")).toHaveCount(3);
  await picker.selectOption("F");
  await expect(page.getByRole("article")).toContainText("Ford recalls");
  expect(reads).toBe(1);
});
test("pausing the live wire stops updates while prices and signals still age locally", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const snapshot = feed();
  snapshot.coverage.collection_enabled = true;
  let reads = 0;
  await page.route("**/api/feed**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  await expect(page.locator(".key-strip")).toContainText("1 min updates");
  await expect(page.locator(".snapshot")).toContainText("Live");
  await page.getByRole("button", { name: "Pause automatic news updates" }).click();
  await expect(page.locator(".snapshot")).toContainText("Paused");
  await expect(page.locator(".story-finding b")).toContainText("AAPL · Early watch · TypeSafe AI");
  await expect(page.locator(".watch-toggle")).toContainText("Early watches 1");
  await expect(page.locator(".measured-reaction")).toContainText("+0.10%");
  await expect(page.locator(".measured-reaction")).not.toContainText("+0.60%");
  await expect(page.locator(".board-signal")).toContainText("$200.20");
  await expect(page.locator(".story-quote")).toContainText("Observed");
  await page.clock.fastForward(2 * 60_000);
  await expect(page.locator(".story-finding b")).toContainText("Early watch");
  await page.clock.fastForward(60_000 + 100);
  await expect(page.locator(".snapshot")).toContainText("Delayed");
  await expect(page.locator(".story-finding b")).toContainText("News watch");
  await expect(page.locator(".watch-toggle")).toContainText("Early watches 0");
  await expect(page.locator(".measured-reaction")).toHaveCount(0);
  await expect(page.locator(".wire-early")).toHaveCount(0);
  await expect(page.locator(".board-signal")).not.toContainText("$200.20");
  await expect(page.locator(".story-quote")).toContainText("Last observed");
  expect(reads).toBe(1);
});

function scheduledEdition(at: number) {
  const update = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford-arrival",
    "TEST ONLY Motor Report",
    iso(at - 120000),
    at,
  )!;
  const snapshot = at === NOW ? feed() : feedAt(at, update);
  snapshot.coverage.collection_enabled = true;
  return snapshot;
}

test("the visible wire picks up an edition once, keeps the selected story and filters to arrivals", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const paths: string[] = [];
  const revision = "01ab".repeat(6);
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    paths.push(url.pathname + url.search);
    return route.fulfill({
      headers: { "X-NewsBeat-Revision": paths.length === 1 ? revision : "b".repeat(24) },
      json: scheduledEdition(paths.length === 1 ? NOW : NOW + 60_000),
    });
  });
  await page.goto("/");
  const stories = page.getByRole("article");
  await expect(stories).toHaveCount(1);
  await expect(page.locator(".arrivals")).toHaveCount(0);
  await stories.first().locator("button.select-story").click();
  await page.clock.fastForward(60_000);
  expect(paths).toEqual(["/api/feed"]);
  await page.clock.fastForward(51_000);
  await expect(stories).toHaveCount(2);
  await expect(page.locator(".story-detail:visible")).toContainText("Apple raises guidance");
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  await expect(page.locator(".snapshot")).toContainText("12:01 UTC");
  const latest = page.locator(".arrivals");
  await expect(latest).toHaveText("1 new");
  await latest.click();
  await expect(stories).toHaveCount(1);
  await expect(stories).toContainText("Ford recalls");
  const firstItem = page.locator(".tape-story").first();
  await expect(firstItem).toContainText("Ford recalls");
  await firstItem.click({ position: { x: 25, y: 10 } });
  await expect(page.locator(".story-detail:visible")).toContainText("Ford recalls");
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  await latest.click();
  await expect(stories).toHaveCount(2);
  await fits(page);
  expect(paths).toEqual(["/api/feed", "/api/feed?since=" + revision]);
});

test("a ten-second collector start reaches the wire after the same minute's cache rollover", async ({
  page,
}) => {
  // At :20 the wire can still serve the preceding edition from its :02 cache.
  await page.clock.install({ time: NOW + 20_000 });
  let reads = 0;
  await page.route("**/api/feed", (route) =>
    route.fulfill({ json: scheduledEdition(NOW - 50_000 + 60_000 * reads++) }),
  );
  await page.goto("/");
  const stamp = page.locator(".snapshot time");
  await expect(stamp).toHaveAttribute("datetime", iso(NOW - 50_000));
  await page.clock.fastForward(18_000);
  await expect(stamp).toHaveAttribute("datetime", iso(NOW + 10_000));
  await page.clock.fastForward(52_000);
  expect(reads).toBe(2);
  await page.clock.fastForward(10_000);
  await expect(stamp).toHaveAttribute("datetime", iso(NOW + 70_000));
  expect(reads).toBe(3);
});

test("a late UTC publication lands on the wire just after the minute ends", async ({ page }) => {
  await page.clock.install({ time: NOW + 56_000 });
  let reads = 0;
  await page.route("**/api/feed", (route) =>
    route.fulfill({ json: scheduledEdition(NOW + 50_000 + 60_000 * reads++) }),
  );
  await page.goto("/");
  const stamp = page.locator(".snapshot time");
  await expect(stamp).toHaveAttribute("datetime", iso(NOW + 50_000));
  await page.clock.fastForward(59_000);
  expect(reads).toBe(1);
  await page.clock.fastForward(12_000);
  await expect(stamp).toHaveAttribute("datetime", iso(NOW + 110_000));
  expect(reads).toBe(2);
});

test("ticker research follows minute editions with compact updates and keeps the selected finding", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const paths: string[] = [];
  const revision = "1234567890abcdef12345678";
  const headers = { "X-NewsBeat-Revision": revision };
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    paths.push(url.pathname + url.search);
    if (paths.length === 2) {
      return route.fulfill({
        headers,
        json: {
          unchanged: true,
          generated_at: iso(NOW + 60_000),
          expires_at: iso(NOW + 60_000 + RETENTION_MS),
          news_round: 2,
        },
      });
    }
    if (paths.length === 3) return route.fulfill({ status: 429 });
    return route.fulfill({ headers, json: url.search ? scheduledEdition(NOW) : feed() });
  });
  await page.goto("/app?stock=AAPL");
  const status = page.locator(".desk-status");
  const finding = page.getByRole("button", { name: /AAPL.*raises guidance/ });
  await finding.click();
  await page.clock.fastForward(111_000);
  await expect(status).toContainText("12:01 UTC");
  await expect(finding).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("complementary")).toContainText("Measured reaction +0.10%");
  await page.getByRole("button", { name: "Close research view" }).click();
  await page.getByRole("button", { name: "Pause automatic news updates" }).click();
  await page.clock.fastForward(60_000);
  await expect(status).toContainText("Paused");
  const scoped = "/api/feed?symbol=AAPL";
  const compact = scoped + "&since=" + revision;
  expect(paths).toEqual([scoped, compact]);
  await page.getByRole("button", { name: "Resume automatic news updates" }).click();
  await expect(status).toContainText("Limited");
  await expect(finding).toBeVisible();
  await page.getByRole("button", { name: "Refresh saved snapshot" }).click();
  await expect(status).toContainText("Live");
  await page.getByRole("button", { name: "Show all companies" }).click();
  await expect(status).toContainText("Manual collection");
  await page.clock.fastForward(120_000);
  expect(paths).toEqual([scoped, compact, compact, scoped, "/api/feed"]);
  await fits(page);
});

test("the wire catches up once after sleep, retaining the edition on throttling", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  let reads = 0;
  await page.route("**/api/feed", (route) => {
    reads++;
    if (reads === 2) return route.fulfill({ status: 429, headers: { "Retry-After": "1200" } });
    return route.fulfill({ json: scheduledEdition(reads === 1 ? NOW : NOW + 50 * 60_000) });
  });
  await page.goto("/");
  const status = page.locator(".snapshot");
  await expect(status).toContainText("Live");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(32 * 60_000);
  expect(reads).toBe(1);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(status).toContainText("Limited");
  await expect(page.getByRole("article")).toContainText("Apple raises");
  await page.clock.fastForward(19 * 60_000);
  expect(reads).toBe(2);
  await page.clock.fastForward(61_000);
  await expect(status).toContainText("Live");
  await expect(page.getByRole("article")).toHaveCount(2);
  expect(reads).toBe(3);
});

test("offline tabs wait for reconnect and a paused tab resumes without replaying missed checks", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  let reads = 0;
  await page.route("**/api/feed", (route) =>
    route.fulfill({ json: scheduledEdition(NOW + reads++ * 20 * 60_000) }),
  );
  await page.goto("/");
  const status = page.locator(".snapshot");
  await expect(status).toContainText("Live");
  await page.context().setOffline(true);
  await expect(status).toContainText("Offline");
  await page.clock.fastForward(22 * 60_000);
  expect(reads).toBe(1);
  await page.context().setOffline(false);
  await expect(status).toContainText("12:20 UTC");
  await page.getByRole("button", { name: "Pause automatic news updates" }).click();
  await page.clock.fastForward(20 * 60_000);
  expect(reads).toBe(2);
  await page.getByRole("button", { name: "Resume automatic news updates" }).click();
  await expect(status).toContainText("12:40 UTC");
  expect(reads).toBe(3);
});

test("a same-edition price check updates the wire without a false news alert or quote rollback", async ({
  page,
}) => {
  const opening = NOW + 150 * 60_000;
  await page.clock.install({ time: opening });
  const news = feed();
  news.generated_at = iso(opening);
  news.coverage.collection_enabled = true;
  news.reports[0]!.first_seen_at = iso(opening);
  news.reports[0]!.published_at = iso(opening - 60_000);
  news.reports[0]!.scores = {};
  news.signals = [];
  news.quotes = [];
  const checkedAt = iso(opening + 60_000);
  const updated = structuredClone(news);
  updated.coverage.price_check = {
    checked_at: checkedAt,
    requested: 1,
    received: 1,
    comparable: 0,
    quiet: 0,
    scored: 0,
    status: "checked",
  };
  updated.quotes = [{ ...feed().quotes![0]!, observed_at: checkedAt, collected_at: checkedAt }];
  let reads = 0;
  await page.route("**/api/**", (route) => {
    expect(new URL(route.request().url()).pathname).toBe("/api/feed");
    return route.fulfill({ json: ++reads === 2 ? updated : news });
  });
  await page.goto("/");
  const lead = page.locator(".board-signal");
  await expect(lead).toContainText("Apple raises");
  await page.clock.fastForward(111_000);
  await expect(lead).toContainText("$200.20");
  await expect(page.locator(".edition-note")).toHaveCount(0);
  expect(reads).toBe(2);
  await page.getByRole("button", { name: "Refresh news feed" }).click();
  await expect(page.locator(".wire-refresh")).toBeEnabled();
  await expect(lead).toContainText("$200.20");
  expect(reads).toBe(3);
});

test("the feed console reads one saved snapshot only when requested", async ({ page }) => {
  await page.clock.install({ time: NOW });
  const requests: string[] = [];
  const snapshot = scheduledEdition(NOW);
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(`${request.method()} ${url.pathname}${url.search}`);
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/developers");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Newsbeat API");
  const panel = page.locator("#feed");
  await expect(panel.getByRole("button", { name: "cURL", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel).toContainText(new URL("/api/feed", page.url()).href);
  for (const name of ["JavaScript", "Python"]) {
    const language = panel.getByRole("button", { name, exact: true });
    await language.click();
    await expect(language).toHaveAttribute("aria-pressed", "true");
    await fits(page);
  }
  expect(requests).toEqual([]);
  await panel.getByRole("button", { name: "Run request" }).click();
  await expect(panel).toContainText(snapshot.signals[0]!.ticker);
  await expect(panel).toContainText(snapshot.signals[0]!.headline);
  await page.clock.fastForward(3 * 60_000);
  expect(requests).toEqual(["GET /api/feed"]);
  await fits(page);
});
test("the feed console distinguishes an unpublished snapshot from a failed read", async ({
  page,
}) => {
  const empty = buildFeed(emptyMemory(), NOW);
  let reads = 0;
  await page.route("**/api/feed**", (route) => {
    reads++;
    if (reads === 1) return route.fulfill({ json: empty });
    return route.fulfill({ contentType: "text/html", body: "<html>Access checkpoint</html>" });
  });
  await page.goto("/developers#feed");
  const panel = page.locator("#feed");
  const run = panel.getByRole("button", { name: "Run request" });
  await run.click();
  await expect(panel).toContainText("No snapshot published");
  await run.click();
  await expect(panel).toContainText("Could not read the feed");
  await expect(panel).not.toContainText("No snapshot published");
  await expect(panel).not.toContainText("Access checkpoint");
  expect(reads).toBe(2);
  await fits(page);
});
test("a failed request clears the previous finding in the feed console", async ({ page }) => {
  const snapshot = feed();
  let reads = 0;
  await page.route("**/api/feed**", (route) => {
    reads++;
    return route.fulfill(
      reads === 1 ? { json: snapshot } : { status: 503, json: { error: "feed_unavailable" } },
    );
  });
  await page.goto("/developers#feed");
  const panel = page.locator("#feed");
  const run = panel.getByRole("button", { name: "Run request" });
  await run.click();
  await expect(panel).toContainText(snapshot.signals[0]!.headline);
  await run.click();
  await expect(panel).toContainText("Could not read the feed");
  await expect(panel).not.toContainText(snapshot.signals[0]!.headline);
  expect(reads).toBe(2);
});
test("a news-only snapshot distinguishes scoring availability from a completed review", async ({
  page,
}) => {
  const snapshot = feed();
  snapshot.signals = [];
  snapshot.reports[0]!.scores = {};
  snapshot.coverage.scored_matches = 0;
  snapshot.coverage.scoring = "disabled";
  snapshot.coverage.scoring_enabled = true;
  snapshot.coverage.collection_enabled = true;
  await page.route("**/api/feed**", (route) => route.fulfill({ json: snapshot }));
  await page.goto("/app");
  await expect(page.locator(".desk-status")).toContainText("AI scoring enabled");
  await page.locator(".coverage-details summary").click();
  await expect(page.locator(".coverage-details")).toContainText("No AI review in this batch.");
  await expect(page.locator(".desk-status")).toContainText("Checks every minute");
  await expect(page.getByRole("heading", { name: "Collected reporting" })).toBeVisible();
  await expect(page.getByText("Unscored", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Apple raises guidance/ })).toHaveAttribute(
    "href",
    "https://example.test/article",
  );
  await expect(page.getByRole("group", { name: "Filter signals" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Market attention" })).toHaveCount(0);
  await expect(page.getByRole("search")).toBeVisible();
  await fits(page);
});
test("the last screen explains zero early matches without fetching and stays out of ticker views", async ({
  page,
}) => {
  const snapshot = feed();
  snapshot.signals = [];
  snapshot.reports[0]!.scores = {};
  snapshot.coverage.scored_matches = 0;
  snapshot.coverage.price_check = {
    checked_at: iso(NOW - 90 * 60_000),
    status: "checked",
    requested: 64,
    received: 55,
    comparable: 4,
    quiet: 2,
    scored: 2,
    screen: {
      eligible: 5,
      selected: 5,
      missing_quote: 0,
      missing_baseline: 1,
      waiting: 0,
      gaps: 0,
      moved: 2,
      unreviewed: 0,
      rejected: 1,
      low_novelty: 1,
      qualified: 0,
    },
  };
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  const previous = page.locator(".last-screen");
  await expect(previous.locator("summary")).toContainText("Past screen");
  await previous.locator("summary").click();
  await expect(previous).toContainText("2 new TypeSafe AI reviews");
  await expect(previous.getByText("No pre-report price 1")).toBeVisible();
  await page.locator(".watch-toggle").click();
  await expect(page.getByText(/No early watches in this view/)).toBeVisible();
  await fits(page);
  expect(reads).toBe(1);
  reads = 0;
  await page.goto("/app");
  const check = page.locator(".last-screen");
  const summary = check.locator("summary");
  await expect(summary).toContainText("10:30 UTC");
  await expect(summary).toContainText("55/64 tickers priced");
  await expect(summary).toContainText("0 early matches");
  await summary.press("Enter");
  await expect(check.locator("p")).toContainText("4 had comparable prices");
  await expect(check.getByText("Low novelty 1")).toBeVisible();
  await expect(check.getByText("Moved at least 0.35% 2")).toBeVisible();
  await expect(check).not.toContainText("No fresh quote");
  await fits(page);
  expect(reads).toBe(1);
  await page.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Apple");
  await expect(page.getByRole("link", { name: /Apple raises guidance/ })).toBeVisible();
  await expect(check).toHaveCount(0);
  await expect.poll(() => reads).toBe(2);
});

test("phone research pages the list and aligns all twelve hours with their counts", async ({
  page,
}) => {
  test.skip(!test.info().project.use.hasTouch, "Phone layout");
  const snapshot = feed(
    ...Array.from({ length: 14 }, (_, i) =>
      makeReport(
        "Ford factory news item " + i,
        "https://example.test/ford-" + i,
        "TEST ONLY Motor Report",
        iso(NOW - (20 + i) * 60000),
        NOW - 60000,
      )!,
    ),
  );
  snapshot.signals = [];
  snapshot.reports[0]!.scores = {};
  snapshot.coverage.scored_matches = 0;
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/app");
  const rows = page.locator(".report-table tbody tr");
  await expect(rows).toHaveCount(12);
  await page.getByRole("button", { name: /Show more reports/ }).tap();
  await expect(rows).toHaveCount(15);
  const jump = page.getByRole("group", { name: "Jump to panel" });
  await jump.getByRole("button", { name: "Companies" }).tap();
  const table = page.getByRole("table", { name: "Company monitor" });
  await expect(table).toBeInViewport();
  const [hours, counts] = await table.evaluate((el) =>
    ["thead tr", "tbody tr"].map((selector) =>
      [...el.querySelector(selector)!.children].slice(-12).map((cell) => {
        const { x, y } = cell.getBoundingClientRect();
        return { x, y };
      }),
    ),
  );
  expect(new Set(hours!.map((h) => h.y)).size).toBe(1);
  expect(new Set(counts!.map((c) => c.y)).size).toBe(1);
  expect(new Set(counts!.map((c) => c.x)).size).toBe(12);
  expect(counts!.map((c) => c.x)).toEqual(hours!.map((h) => h.x));
  await jump.getByRole("button", { name: "Sources" }).tap();
  await expect(page.locator("#publishers-title")).toBeInViewport();
  await jump.getByRole("button", { name: "Reports" }).tap();
  await expect(rows.first()).toBeInViewport();
  await fits(page);
  expect(reads).toBe(1);
});

test("research links publishers, company counts and hourly volume without extra reads", async ({
  page,
}) => {
  const snapshot = feed(
    makeReport(
      "Ford recalls trucks after a safety review",
      "https://example.test/ford",
      "TEST ONLY Motor Report",
      iso(NOW - 4 * 3600000),
      NOW - 3 * 3600000,
    )!,
  );
  snapshot.signals = [];
  snapshot.reports[0]!.scores = {};
  snapshot.coverage.scored_matches = 0;
  snapshot.coverage.scoring = "disabled";
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/app");
  await expect(page.locator(".wordmark")).toHaveText("NewsBeat");
  await expect(page.locator(".wordmark :is(svg,img)")).toHaveCount(0);
  const publisher = page.getByRole("button", { name: "Filter by TEST ONLY Motor Report" });
  const monitor = page.getByRole("table", { name: "Company monitor" });
  await expect(monitor.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByText("2 stories in 12 hours")).toBeVisible();
  await publisher.click();
  await expect(publisher).toHaveAttribute("aria-pressed", "true");
  await expect(monitor.locator("tbody tr")).toHaveCount(1);
  await expect(monitor.getByRole("button", { name: "Research F", exact: true })).toBeVisible();
  await expect(monitor.locator(".printed")).toHaveAttribute("title", /08:00–09:00 UTC/);
  await expect(page.getByRole("link", { name: /Apple raises guidance/ })).toHaveCount(0);
  await expect(page.getByText("1 story in 12 hours")).toBeVisible();
  await page.getByRole("button", { name: "All sources" }).click();
  await expect(page.getByRole("link", { name: /Apple raises guidance/ })).toBeVisible();
  await fits(page);
  expect(reads).toBe(1);
});
test("a news-only feed links the research view to exact tickers and back", async ({ page }) => {
  const snapshot = feed();
  snapshot.signals = [];
  snapshot.reports[0]!.scores = {};
  snapshot.coverage.scoring = "disabled";
  snapshot.coverage.scored_matches = 0;
  const calls: string[] = [];
  await page.route("**/api/feed**", (route) => {
    calls.push(new URL(route.request().url()).search);
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Apple");
  await expect(page).toHaveURL(/\/app\?stock=AAPL$/);
  await expect(page.getByRole("button", { name: "AAPL", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Show all companies" }).click();
  await expect(page.getByRole("button", { name: "AAPL", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(calls).toEqual(["", "?symbol=AAPL", ""]);
  await fits(page);
});
test("a finding shows original evidence and measured response without model calls", async ({
  page,
}) => {
  let reads = 0,
    writes = 0;
  page.on("request", (r) => {
    if (r.method() !== "GET") writes++;
  });
  await page.route("**/api/feed**", (route) => {
    reads++;
    return route.fulfill({ json: feed() });
  });
  await page.goto("/app");
  const card = page.getByRole("button", { name: /AAPL.*Apple.*Early watch.*raises guidance/ });
  await expect(card).toBeVisible();
  await card.click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByRole("heading", { name: /AAPL/ })).toBeVisible();
  await expect(panel.getByRole("link", { name: /TEST ONLY Publisher/ })).toHaveAttribute(
    "href",
    "https://example.test/article",
  );
  await expect(panel).toContainText("Measured reaction +0.10%");
  await expect(panel.locator(".report-timing")).toContainText("Pickup 1m 0s");
  await expect(panel.locator(".report-timing")).toContainText("TypeSafe AI 28 Dec 12:00:00 UTC");
  await expect(panel).toContainText("Pre-report $200.00");
  await expect(panel).toContainText("Largest observed move 0.10%");
  await expect(panel.getByText("Company identity", { exact: true })).not.toBeVisible();
  await panel.getByText("TypeSafe AI judgments", { exact: true }).click();
  await expect(panel).toContainText("0.97");
  expect(reads).toBe(1);
  expect(writes).toBe(0);
  await fits(page);
});
test("ticker deep links use one scoped read and failed reads remove findings", async ({ page }) => {
  const paths: string[] = [];
  await page.route("**/api/feed**", (route) => {
    paths.push(new URL(route.request().url()).search);
    return route.fulfill(
      paths.length === 1 ? { json: feed() } : { status: 503, json: { error: "feed_unavailable" } },
    );
  });
  await page.goto("/app?stock=AAPL");
  await expect(page.getByRole("button", { name: /AAPL.*raises guidance/ })).toBeVisible();
  expect(paths).toEqual(["?symbol=AAPL"]);
  await page.getByRole("button", { name: "Refresh saved snapshot" }).click();
  await expect(
    page.getByRole("heading", { name: "The snapshot could not be read." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /AAPL.*raises guidance/ })).toHaveCount(0);
  await fits(page);
});
test("evidence expires locally without polling or paid requests", async ({ page }) => {
  await page.clock.install({ time: NOW });
  let reads = 0;
  await page.route("**/api/feed**", (route) => {
    reads++;
    return route.fulfill({ json: feed() });
  });
  await page.goto("/app");
  await expect(page.getByRole("button", { name: /AAPL.*raises guidance/ })).toBeVisible();
  await page.clock.fastForward(RETENTION_MS + 1);
  await expect(page.getByRole("button", { name: /AAPL.*raises guidance/ })).toHaveCount(0);
  await expect(
    page.getByText("No reporting within the current evidence window.", { exact: true }),
  ).toBeVisible();
  expect(reads).toBe(1);
});
test("the public sitemap and links expose only the core product", async ({ page, request }) => {
  await page.goto("/about");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How NewsBeat works");
  const story = page.getByRole("region", { name: "Why we built a terminal" });
  await expect(story).toContainText("NewsBeat is independent of Bloomberg");
  await expect(story).toContainText("does not sponsor or endorse");
  await fits(page);
  const map = await request.get("/sitemap.xml");
  expect(map.status()).toBe(200);
  const xml = await map.text();
  expect(xml.match(/<loc>/g)).toHaveLength(5);
  expect(xml).toContain("/playground</loc>");
  expect(xml).toContain("/developers</loc>");
  for (const path of [
    "/app/markets",
    "/app/analyze",
    "/crypto",
    "/pricing",
    "/api/markets",
    "/api/mcp",
    "/api/predictions/open",
  ])
    expect((await request.get(path)).status()).toBe(404);
});

test("code copies without a shell prompt or a feed request", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.abort();
  });
  await page.goto("/developers#feed");
  const panel = page.locator("#feed");
  for (const language of ["cURL", "JavaScript", "Python"]) {
    await panel.getByRole("button", { name: language, exact: true }).click();
    await panel.getByRole("button", { name: "Copy code" }).click();
    await expect(panel).toContainText("Copied");
    const snippet = await page.evaluate(() => navigator.clipboard.readText());
    expect(snippet).toEqual(await panel.locator("code").textContent());
    expect(snippet).toContain(new URL("/api/feed", page.url()).href);
    expect(snippet).not.toContain("$ ");
  }
  expect(reads).toBe(0);
});

test("section navigation works at every width, including Escape on mobile", async ({ page }) => {
  const mobile = page.viewportSize()!.width <= 720;
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Navigation menu" });
  if (mobile) {
    await menu.click();
    await expect(page.getByRole("navigation")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(page.getByRole("navigation")).toBeHidden();
    await menu.click();
  } else {
    await expect(menu).toBeHidden();
  }
  await page.getByRole("navigation").getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole("navigation")).toBeVisible({ visible: !mobile });
  await fits(page);
});

test("mobile resource shortcuts reach each section without reading the feed", async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, "Phone shortcuts");
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.abort();
  });
  await page.goto("/about");
  await page.getByText("Sections", { exact: true }).tap();
  const links = page.locator("main details a[href^='#']");
  await expect(links).toHaveCount(7);
  for (const id of await links.evaluateAll((items) => items.map((a) => a.getAttribute("href")!))) {
    await expect(page.locator(id)).toHaveCount(1);
  }
  await links.filter({ hasText: "Research signals" }).tap();
  await expect(page.locator("#research-signals")).toBeInViewport();
  await page.getByRole("button", { name: "Navigation menu" }).tap();
  await page.getByRole("navigation").getByRole("link", { name: "Playground" }).tap();
  await page.locator(".lab-jump").tap();
  await expect(page.locator("#signal-title")).toBeInViewport();
  await fits(page);
  expect(reads).toBe(0);
});

test("the offline trace and JSON agree without hitting the feed", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.abort();
  });
  await page.goto("/developers#example");
  const demo = page.locator("#example");
  await expect(demo).toContainText("Synthetic example");
  await expect(demo).toContainText("0.10%");
  await demo.getByRole("button", { name: "JSON", exact: true }).click();
  const result = JSON.parse(await demo.locator("code").innerText());
  expect(result.data_source).toBe("synthetic_offline_example");
  expect(result.feed.signals[0].ticker).toBe("NVDA");
  await fits(page);
  await demo.getByRole("button", { name: "Signal trace" }).click();
  await expect(demo).toContainText(result.feed.signals[0].headline);
  expect(reads).toBe(0);
});

test("a host checkpoint never retries or shows made-up findings", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/feed", (route) => {
    reads++;
    return route.fulfill({ status: 429, contentType: "text/html", body: "<h1>Checkpoint</h1>" });
  });
  await page.goto("/developers#feed");
  const api = page.locator("#feed");
  await api.getByRole("button", { name: "Run request" }).click();
  await expect(api).toContainText("host limited this request");
  await expect(api).not.toContainText(/NVDA|Checkpoint/);
  expect(reads).toBe(1);
  await fits(page);
});

test("the ticker tracks the wire and pauses without network requests", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const reads = await openEdition(page);
  const tape = page.locator(".tape-window");
  const strip = tape.locator(".tape-strip").first();
  await expect(strip.locator(".tape-story")).toHaveCount(2);
  await expect(strip.locator("time").first()).toHaveAttribute("datetime", iso(NOW - 600000));
  await expect(strip).toContainText("Apple raises guidance");
  await expect(strip).toHaveCSS("animation-play-state", "running");
  await page.getByRole("button", { name: "Pause headline ticker" }).click();
  await expect(strip).toHaveCSS("animation-play-state", "paused");
  await page.getByLabel("Filter by company").selectOption("F");
  await expect(strip.locator(".tape-story")).toHaveCount(1);
  await expect(strip).toContainText("Ford recalls");
  await expect(strip).not.toContainText("Apple");
  await page.getByRole("button", { name: "Resume headline ticker" }).click();
  await expect(strip).toHaveCSS("animation-play-state", "running");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(strip).toHaveCSS("animation-name", "none");
  await expect(page.getByRole("button", { name: "Pause headline ticker" })).toHaveCount(0);
  await fits(page);
  expect(reads).toEqual(["GET /api/feed"]);
});

test("checking manually retains current stories and reports only genuine additions", async ({
  page,
}) => {
  const update = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford",
    "TEST ONLY Motor Report",
    iso(NOW - 32000),
    NOW - 1000,
  )!;
  let reads = 0;
  let resolveInitial!: () => void;
  let resolveUpdate!: () => void;
  const initial = new Promise<void>((done) => {
    resolveInitial = done;
  });
  const refreshing = new Promise<void>((done) => {
    resolveUpdate = done;
  });
  await page.route("**/api/**", async (route) => {
    reads++;
    if (reads === 1) await initial;
    if (reads === 2) await refreshing;
    return route.fulfill({ json: reads === 1 ? feed() : feed(update) });
  });
  await page.goto("/");
  const rows = page.getByRole("article");
  const refresh = page.getByRole("button", { name: "Refresh news feed" });
  await expect(page.locator(".wire-placeholder")).toBeVisible();
  await expect(rows).toHaveCount(0);
  resolveInitial();
  await expect(rows).toHaveCount(1);
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await expect(rows).toHaveCount(1);
  await expect(page.locator(".wire-placeholder")).toHaveCount(0);
  resolveUpdate();
  await expect(rows).toHaveCount(2);
  await expect(page.locator(".snapshot")).toContainText("1 new headline");
  await expect(page.locator(".tape-strip").first().locator(".tape-story")).toContainText([
    "Apple raises guidance",
    update.title,
  ]);
  await refresh.click();
  await expect(page.locator(".snapshot")).toContainText("No new headlines");
  await expect(rows).toHaveCount(2);
  await fits(page);
  expect(reads).toBe(3);
});

test("the price tape ranks minute moves and filters stories without opening another feed", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const ford = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford-prices",
    "Motor Report",
    iso(NOW - 180_000),
    NOW - 120_000,
  )!;
  const snapshot = feed(ford);
  const aapl = snapshot.quotes![0]!;
  aapl.minute = { previous_close: 200.1, low: 200.01, high: 200.35 };
  snapshot.quotes!.push({
    ...aapl,
    beat_id: ford.candidates[0]!,
    symbol: "F",
    price: 12.25,
    minute: { previous_close: 12.5, high: 12.55, low: 12.2 },
  });
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  const tape = page.locator(".price-tape .tape-quote");
  await expect(tape).toHaveCount(2);
  await expect(tape.first()).toContainText("$12.25");
  await expect(tape.first()).toContainText("-2.00% 1m");
  await expect(tape.last()).toContainText("+0.05% 1m");
  await expect(tape.last()).not.toContainText("+0.60%");
  await tape.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tape.last()).toBeFocused();
  await tape.first().click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText(ford.title);
  await page.getByRole("article").getByRole("button", { name: ford.title, exact: true }).click();
  const detail = page.locator(".story-detail:visible");
  await expect(detail.locator(".minute-range")).toContainText("$12.20");
  await expect(detail.locator(".minute-range")).toContainText("$12.55");
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  await page.locator(".prices-toggle").click();
  const prices = page.locator("button.price-row");
  await expect(prices.first()).toContainText("-2.00%");
  await prices.first().click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.clock.fastForward(180_100);
  await expect(tape.first()).toContainText("Last");
  await expect(page.locator(".price-row .minute-move")).toHaveCount(0);
  await fits(page);
  expect(reads).toBe(1);
});

test("a price without an adjacent bar has no one-minute change and a mismatched quote stays hidden", async ({
  page,
}) => {
  const snapshot = feed();
  snapshot.signals = [];
  snapshot.quotes![0]!.minute = { low: 199, high: 205 };
  snapshot.quotes!.push({ ...snapshot.quotes![0]!, symbol: "NVDA", price: 1234 });
  await page.route("**/api/feed**", (route) => route.fulfill({ json: snapshot }));
  await page.goto("/");
  const tape = page.locator(".price-tape");
  await expect(tape).toContainText("AAPL");
  await expect(tape).toContainText("1m close");
  await expect(tape).not.toContainText("%");
  await expect(tape).not.toContainText("NVDA");
  await fits(page);
});

test("early watches lead fresh unscored stories without changing chronological order or fetching quotes", async ({
  page,
}) => {
  const ford = makeReport(
    "Ford recalls trucks after a safety review",
    "https://example.test/ford",
    "TEST ONLY Motor Report",
    iso(NOW - 3 * 60_000),
    NOW - 60_000,
  )!;
  const snapshot = feed(ford);
  const appleQuote = snapshot.signals[0]!.market.quote!;
  snapshot.quotes = [
    appleQuote,
    {
      ...appleQuote,
      beat_id: ford.candidates[0]!,
      symbol: "F",
      price: 12.34,
      kind: "minute_close",
      prior_close: null,
      change_percent: null,
    },
  ];
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  const board = page.locator(".board-signal");
  const stories = page.getByRole("article");
  await expect(board).toHaveCount(2);
  await expect(board.first()).toContainText("Early watch");
  await expect(board.first()).toContainText("$200.20 · IEX");
  await expect(board.last()).toContainText("$12.34 · IEX");
  await expect(board.last()).not.toContainText("Early watch");
  await expect(stories.first().locator(".wire-early")).toHaveText("Early watch · AAPL +0.10%");
  await expect(stories.last()).toContainText("Developing");
  await board.last().click();
  const detail = page.locator(".story-detail:visible");
  await expect(detail.locator("h3")).toHaveText(ford.title);
  await expect(detail.locator(".story-quote")).toContainText("F $12.34");
  await expect(detail.locator(".story-quote")).toContainText("Alpaca · IEX minute close");
  await expect(detail.locator(".story-finding")).toHaveCount(0);
  await fits(page);
  if (page.viewportSize()!.width <= 720) {
    await page.getByRole("button", { name: "Close story" }).click();
    await page.getByRole("button", { name: "Show oldest first" }).click();
    await page.getByRole("button", { name: "Show newest first" }).click();
  } else {
    await page.getByTitle("Sort by publication time").click();
  }
  await expect(stories.first()).toContainText(ford.title);
  await expect(board.first()).toContainText("Early watch");
  await fits(page);
  expect(reads).toBe(1);
});

test("the trader board links distinct developing events, topics, tickers and activity offline", async ({
  page,
}) => {
  const story = (title: string, slug: string, minutes: number) =>
    makeReport(
      title,
      "https://example.test/" + slug,
      "Wire " + slug,
      iso(NOW - minutes * 60_000),
      NOW - minutes * 60_000,
    )!;
  const recall = story("Ford recalls 25,000 trucks over faulty brakes", "brakes", 30);
  const copy = story("Faulty brakes prompt Ford to recall 25000 trucks", "copy", 15);
  const reports = deduplicate(
    [],
    [
      recall,
      copy,
      story("Tesla recalls 250 cars after a safety review", "cars", 120),
      story("Tesla recalls 700 cars after a separate safety review", "old", 181),
      story("Apple raises guidance after iPhone demand update", "outlook", 8),
      story("Ford assembly plant update", "local", 12),
    ],
  );
  const snapshot = buildFeed({ ...emptyMemory(), generated_at: iso(NOW), reports }, NOW);
  expect(snapshot.signals).toHaveLength(0);
  let reads = 0;
  await page.route("**/api/**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  const headlines = page.getByRole("article");
  const board = page.getByRole("group", { name: "News signals" });
  const topics = page.getByRole("group", { name: "Hot topics" });
  const recallTopic = topics.getByRole("button", { name: "Recalls · 2 stories" });
  await expect(headlines).toHaveCount(5);
  await expect(board.locator(".board-signal")).toHaveCount(2);
  await expect(topics.locator(".board-topic").first()).toHaveAccessibleName("Recalls · 2 stories");
  await expect(recallTopic).toHaveAttribute("title", /0 \/ 0 \/ 1 \/ 0 \/ 0 \/ 1$/);
  await page.keyboard.press("d");
  await expect(board.locator(".board-signal").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const detail = page.locator(".story-detail:visible");
  await expect(detail.locator("h3")).toHaveText(recall.title);
  await expect(detail.locator(".wire-coverage a")).toHaveAttribute("href", copy.url);
  await expect(detail.locator(".story-finding")).toHaveCount(0);
  const peers = detail.getByRole("group", { name: "Other tickers in Recalls" });
  await expect(peers.getByRole("button")).toHaveCount(1);
  await peers.getByRole("button", { name: /^TSLA/ }).click();
  await expect(detail.locator("h3")).toContainText("Tesla recalls 250 cars");
  await expect(detail.locator(".topic-tickers button")).toHaveCount(1);
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  await page.keyboard.press("t");
  await expect(recallTopic).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(recallTopic).toHaveAttribute("aria-pressed", "true");
  await expect(headlines).toHaveCount(2);
  await expect(page.locator("button.issuer-row")).toHaveCount(2);
  await expect(page.locator(".plot-readout")).toContainText("2 stories in 3 hours");
  await expect(board.locator(".board-signal")).toHaveCount(1);
  await page.getByLabel("Filter by source").selectOption("Wire copy");
  await expect(headlines).toHaveCount(1);
  await expect(headlines).toContainText(copy.title);
  await expect(topics.locator(".board-topic")).toHaveAccessibleName("Recalls · 1 story");
  await page.getByLabel("Filter by source").selectOption("");
  await page.getByRole("button", { name: "Show only news signals" }).click();
  await expect(headlines).toHaveCount(1);
  await expect(headlines).toContainText(recall.title);
  await page.keyboard.press("Escape");
  await expect(headlines).toHaveCount(5);
  await page.locator("button.issuer-row").filter({ hasText: "Tesla" }).click();
  await expect(headlines).toHaveCount(2);
  await expect(topics.locator(".board-topic")).toHaveAccessibleName("Recalls · 1 story");
  await expect(board).toHaveCount(0);
  await fits(page);
  expect(reads).toEqual(1);
});

test("developments lead the wire, publisher copies stay accessible and priority ages out locally", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const news = makeReport(
    "Ford recalls 25,000 trucks over faulty brakes",
    "https://example.test/recall",
    "Motor Wire",
    iso(NOW - 32 * 60_000),
    NOW - 30 * 60_000,
  )!;
  const copy = makeReport(
    "Faulty brakes prompt Ford to recall 25000 trucks",
    "https://example.test/second",
    "Business Post",
    iso(NOW - 21 * 60_000),
    NOW - 20 * 60_000,
  )!;
  const newer = makeReport(
    "Why Ford stock rose after earnings",
    "https://example.test/overview",
    "Business Daily",
    iso(NOW - 60000),
    NOW,
  )!;
  const snapshot = buildFeed(
    { ...emptyMemory(), generated_at: iso(NOW), reports: deduplicate([], [news, copy, newer]) },
    NOW,
  );
  let reads = 0;
  await page.route("**/api/feed**", (route) => {
    reads++;
    return route.fulfill({ json: snapshot });
  });
  await page.goto("/");
  const stories = page.getByRole("article");
  await expect(stories).toHaveCount(2);
  await expect(stories.first()).toContainText(news.title);
  await expect(stories.first()).toContainText("Developing");
  await expect(stories.first()).toContainText("+1");
  await expect(page.locator(".tape-story").first()).toContainText(news.title);
  await stories.first().locator(".select-story").click();
  await expect(page.locator(".wire-coverage a:visible")).toHaveAttribute("href", copy.url);
  await fits(page);
  if (page.viewportSize()!.width <= 720)
    await page.getByRole("button", { name: "Close story" }).click();
  const sources = page.getByLabel("Filter by source");
  await sources.selectOption("Business Post");
  await expect(stories).toHaveCount(1);
  await expect(stories.first()).toContainText(copy.title);
  await expect(stories.first().locator(".publisher")).toHaveAttribute("href", copy.url);
  await sources.selectOption("");
  await page.clock.fastForward(59 * 60_000);
  await expect(stories.first()).toContainText(newer.title);
  await expect(page.locator(".wire-developing")).toHaveCount(0);
  await expect(page.locator(".board-signal")).toHaveCount(0);
  await expect(page.locator(".issuer-leads[data-active=true]")).toHaveCount(0);
  expect(reads).toEqual(1);
  await page.goto("/app?stock=F");
  await expect(page.locator(".research-developing")).toHaveCount(0);
  await page.locator(".research-coverage summary").click();
  await expect(page.locator(".research-coverage a")).toHaveAttribute("href", copy.url);
  await page.getByRole("button", { name: "Filter by Business Post" }).click();
  await expect(page.locator(".research-headline").first()).toContainText(copy.title);
  await fits(page);
  expect(reads).toEqual(2);
});
