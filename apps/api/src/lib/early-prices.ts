import { STOCKS, type Quote, type Report, MINUTE_QUOTE_FRESH_MS } from "@rarebird/contracts";
import { eligibleForScoring } from "./matching.js";
import { iso, type Memory } from "./memory.js";
import { MAX_PRICE_SYMBOLS, MAX_LOOKBACK_MINUTES, type MinuteBar } from "./minute-bars.js";
import { developingNews, eligibleMatch } from "./stories.js";
import type { Mapping } from "./scoring.js";

const MINUTE = 60_000;
export const EARLY_WINDOW = 60 * MINUTE;
export const QUIET_LIMIT = 0.35;
type Screen = NonNullable<NonNullable<Memory["coverage"]["price_check"]>["screen"]>;
const stocks = new Map(STOCKS.map((s) => [s.beat_id, s.ticker]));
type Check = NonNullable<Memory["price_checks"]>[number];

// Scheduled NYSE closures, 2027–2029. Other years use the weekday schedule.
// https://www.nyse.com/trade/hours-calendars
const holidays = new Set(
  `
  2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31
  2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
  2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19
  2028-07-04 2028-09-04 2028-11-23 2028-12-25
  2029-01-01 2029-01-15 2029-02-19 2029-03-30 2029-05-28
  2029-06-19 2029-07-04 2029-09-03 2029-11-22 2029-12-25
  `
    .trim()
    .split(/\s+/),
);
const earlyCloses = new Set([
  "2027-11-26",
  "2028-07-03",
  "2028-11-24",
  "2029-07-03",
  "2029-11-23",
  "2029-12-24",
]);

const newYorkTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

// News collection starts its opening rotation before paid price checks begin.
export function tradingDayMinute(now: number) {
  const day = new Date(now).getUTCDay();
  if (day === 0 || day === 6) return -1;
  const time = newYorkTime.format(now);
  const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));
  if (minute < 450 || minute >= 960) return -1;
  // During these hours New York and UTC always have the same calendar date.
  const date = iso(now).slice(0, 10);
  if (holidays.has(date) || (earlyCloses.has(date) && minute >= 13 * 60)) return -1;
  return minute;
}

export function sessionMinute(now: number) {
  const minute = tradingDayMinute(now);
  return minute < 570 ? -1 : minute - 570;
}

export function earlyCandidate(report: Report, now: number) {
  return (
    now - Date.parse(report.published_at) < EARLY_WINDOW &&
    developingNews(report, now) &&
    eligibleForScoring(report, now)
  );
}

// Only a measurement for this exact story and venue can extend its range.
// A new article for the same ticker starts with its own pre-publication close.
function matchingCheck(memory: Memory, report: Report, stockId: string, feed: Quote["feed"]) {
  const published = Date.parse(report.published_at);
  return memory.price_checks?.find(
    (c) =>
      c.beat_id === stockId &&
      c.report_id === report.id &&
      c.feed === feed &&
      c.published_at === report.published_at &&
      Date.parse(c.baseline_at) <= published &&
      published - Date.parse(c.baseline_at) <= 3 * MINUTE &&
      Date.parse(c.observed_at) - MINUTE >= Math.max(published, Date.parse(report.first_seen_at)),
  );
}

export function priceTargets(memory: Memory, now: number, feed: Quote["feed"] = "iex") {
  const stop = Math.floor(now / MINUTE) * MINUTE;
  const candidates = memory.reports.flatMap((report) => {
    if (!earlyCandidate(report, now) || Date.parse(report.first_seen_at) > now) return [];
    const ready =
      Math.max(Date.parse(report.first_seen_at), Date.parse(report.published_at)) <= stop - MINUTE;
    return report.candidates.flatMap((stockId) => {
      const symbol = stocks.get(stockId);
      const review = report.scores[stockId];
      if (!symbol || !eligibleMatch(report, stockId)) return [];
      const check = matchingCheck(memory, report, stockId, feed);
      // A reversal cannot undo a measured move. Stop spending requests on it.
      if (check && check.peak_abs_percent >= QUIET_LIMIT) return [];
      const quote = memory.quotes[stockId];
      const prior =
        check &&
        quote?.symbol === symbol &&
        quote.beat_id === stockId &&
        quote.kind === "minute_close" &&
        quote.feed === feed &&
        quote.observed_at === check.observed_at &&
        Date.parse(check.observed_at) <= stop &&
        stop - Date.parse(check.observed_at) <= 3 * MINUTE
          ? check
          : undefined;
      const priority = !ready ? 2 : review ? 0 : 1;
      return [{ report, stockId, symbol, ready, prior, priority }];
    });
  });
  candidates.sort(
    (a, b) => a.priority - b.priority || b.report.published_at.localeCompare(a.report.published_at),
  );
  const selected = new Set<string>();
  let minutes = 4;
  const jobs = candidates
    .filter((job) => {
      if (selected.size >= MAX_PRICE_SYMBOLS && !selected.has(job.symbol)) return false;
      selected.add(job.symbol);
      // New comparisons need a baseline. Subsequent minutes need only four
      // overlapping bars, including the last measured minute for corrections.
      if (job.ready && !job.prior)
        minutes = Math.max(
          minutes,
          Math.ceil((now - Date.parse(job.report.published_at)) / MINUTE) + 4,
        );
      return true;
    })
    .slice(0, 500);
  return {
    symbols: [...selected],
    jobs,
    eligible: candidates.length,
    minutes: Math.min(minutes, MAX_LOOKBACK_MINUTES),
  };
}

function measure(
  report: Report,
  quote: Quote,
  bars: MinuteBar[],
  prior?: Check,
): Check | "waiting" | "missing_baseline" | "gaps" {
  const published = Date.parse(report.published_at);
  const firstSeen = Date.parse(report.first_seen_at);
  const last = bars.at(-1)!;
  // A full bar after discovery and an actual pre-publication close are required.
  if (last.end - MINUTE < Math.max(firstSeen, published)) return "waiting";
  if (prior && last.end < Date.parse(prior.observed_at)) return "gaps";
  const baseline = prior
    ? { end: Date.parse(prior.baseline_at), close: prior.baseline_price }
    : bars.filter((b) => b.end <= published).at(-1);
  if (!baseline || published - baseline.end > 3 * MINUTE) return "missing_baseline";
  let previous = prior ? Date.parse(prior.observed_at) : baseline.end,
    peak = 0;
  for (const b of bars) {
    if (b.end <= baseline.end) continue;
    if (b.end - previous > 3 * MINUTE) return "gaps";
    previous = Math.max(previous, b.end);
    peak = Math.max(peak, Math.abs(b.high - baseline.close), Math.abs(b.low - baseline.close));
  }
  return {
    report_id: report.id,
    beat_id: quote.beat_id,
    published_at: report.published_at,
    observed_at: quote.observed_at,
    feed: quote.feed,
    baseline_at: iso(baseline.end),
    baseline_price: baseline.close,
    peak_abs_percent: Math.max(
      prior?.peak_abs_percent ?? 0,
      Number(((peak / baseline.close) * 100).toFixed(8)),
    ),
  };
}

export function applyPrices(
  memory: Memory,
  targets: ReturnType<typeof priceTargets>,
  bySymbol: Map<string, MinuteBar[]>,
  now: number,
  feed: Quote["feed"],
) {
  const checks: Check[] = [],
    quiet: Mapping[] = [];
  const quotes: Memory["quotes"] = {};
  const screen: Screen = {
    eligible: targets.eligible,
    selected: 0,
    missing_quote: 0,
    missing_baseline: 0,
    waiting: 0,
    gaps: 0,
    moved: 0,
    unreviewed: 0,
    rejected: 0,
    low_novelty: 0,
    qualified: 0,
  };
  for (const { report, stockId, symbol, prior } of targets.jobs) {
    screen.selected++;
    const bars = bySymbol.get(symbol);
    const latest = bars?.at(-1);
    if (!bars || !latest || latest.end > now || now - latest.end >= MINUTE_QUOTE_FRESH_MS) {
      screen.missing_quote++;
      continue;
    }
    const previous = bars.at(-2);
    const quote: Quote = {
      beat_id: stockId,
      symbol,
      price: latest.close,
      observed_at: iso(latest.end),
      collected_at: iso(now),
      provider: "alpaca",
      source_url: "https://alpaca.markets/data",
      kind: "minute_close",
      feed,
      prior_close: null,
      change_percent: null,
      minute: {
        high: latest.high,
        low: latest.low,
        ...(previous?.end === latest.end - MINUTE && { previous_close: previous.close }),
      },
    };
    quotes[stockId] = quote;
    const check = measure(report, quote, bars, prior);
    if (typeof check === "string") {
      screen[check]++;
      continue;
    }
    checks.push(check);
    if (check.peak_abs_percent < QUIET_LIMIT) quiet.push({ report, stockId });
    else screen.moved++;
  }
  const received = Object.keys(quotes).length;
  const comparable = checks.length;
  // Keep the stop condition across unrelated checks and provider outages.
  // Never reuse an earlier quiet result after a missing or invalid quote.
  for (const old of memory.price_checks ?? []) {
    if (checks.length >= 500) break;
    if (
      old.feed !== feed ||
      old.peak_abs_percent < QUIET_LIMIT ||
      now - Date.parse(old.published_at) >= EARLY_WINDOW
    )
      continue;
    checks.push(old);
    const quote = memory.quotes[old.beat_id];
    if (quote?.observed_at === old.observed_at) quotes[old.beat_id] ??= quote;
  }
  memory.quotes = quotes;
  memory.price_checks = checks;
  return { quiet, screen, received, comparable };
}
