import { z } from "zod";
export { STOCKS } from "./stocks.js";

// The scheduled wire and price screen share a minute. Operator batches retain the longer window.
export const NEWS_INTERVAL_MS = 60_000;
export const NEWS_FRESH_MS = 3 * NEWS_INTERVAL_MS;
export const REFRESH_MS = 10 * 60_000;
export const DEVELOPING_NEWS_MS = 90 * 60_000;
export const FRESH_MS = REFRESH_MS + 2 * 60_000;

export type Stock = { beat_id: string; ticker: string; label: string; keywords: string[] };
const timestamp = z.string().datetime();
const score = z.number().finite().min(0).max(1);
export const JudgmentSchema = z.object({
  identity: score,
  relevance: score,
  novelty: score,
  materiality: score,
  favorable: score,
  adverse: score,
  model: z.string().max(200),
  request_hash: z.string(),
  scored_at: timestamp,
  sequence: z.number().int().nonnegative(),
});
export type Judgment = z.infer<typeof JudgmentSchema>;
const StorySource = z.object({
  id: z.string(),
  title: z.string().min(12).max(500),
  url: z.string().url().max(1000),
  source: z.string().min(1).max(120),
  published_at: timestamp,
  first_seen_at: timestamp,
});
export const ReportSchema = StorySource.extend({
  also_reported_by: z.array(StorySource).max(4).optional(),
  developing_news: z.boolean().optional(),
  candidates: z.array(z.string()).max(4),
  scores: z.record(JudgmentSchema),
});
export type Report = z.infer<typeof ReportSchema>;
const price = z.number().finite().positive();
export const QuoteSchema = z.object({
  beat_id: z.string(),
  symbol: z.string(),
  price,
  observed_at: timestamp,
  collected_at: timestamp,
  provider: z.literal("alpaca"),
  source_url: z.string().url(),
  kind: z.enum(["trade", "minute_close", "daily_close"]),
  feed: z.enum(["iex", "sip"]),
  prior_close: price.nullable(),
  change_percent: z.number().finite().nullable(),
  minute: z.object({ previous_close: price.optional(), high: price, low: price }).optional(),
});
export type Quote = z.infer<typeof QuoteSchema>;
export const MINUTE_QUOTE_FRESH_MS = 3 * NEWS_INTERVAL_MS;
export const quoteFreshMs = (quote: Quote) =>
  quote.kind === "minute_close" ? MINUTE_QUOTE_FRESH_MS : FRESH_MS;
export const SignalSchema = z.object({
  id: z.string(),
  beat_id: z.string(),
  ticker: z.string(),
  company: z.string(),
  kind: z.enum(["developing", "market_move", "news_watch"]),
  headline: z.string(),
  context: z.string(),
  catalyst: z.string(),
  direction: z.enum(["favorable", "adverse", "mixed"]),
  priority: z.number().finite(),
  published_at: timestamp,
  expires_at: timestamp,
  evidence: z.array(ReportSchema).max(5),
  judgment: JudgmentSchema,
  market: z.object({
    quote: QuoteSchema.nullable(),
    status: z.enum(["current", "last_observation", "unavailable"]),
    reaction_percent: z.number().finite().nullable(),
    reaction_start: timestamp.nullable(),
    reaction_end: timestamp.nullable(),
    baseline_at: timestamp.nullable(),
    baseline_price: z.number().positive().finite().optional(),
    peak_abs_percent: z.number().finite().nonnegative().optional(),
  }),
});
export type Signal = z.infer<typeof SignalSchema>;
export const FeedSchema = z.object({
  version: z.literal(1),
  generated_at: timestamp.nullable(),
  expires_at: timestamp.nullable(),
  status: z.enum(["current", "stale", "unavailable"]),
  coverage: z.object({
    collection_enabled: z.boolean(),
    scoring_enabled: z.boolean(),
    news_round: z.number().int().nonnegative().optional(),
    source_checks: z.number().int().nonnegative(),
    sources_ok: z.number().int().nonnegative(),
    reports: z.number().int().nonnegative(),
    scored_matches: z.number().int().nonnegative(),
    pending_matches: z.number().int().nonnegative(),
    quotes: z.number().int().nonnegative(),
    price_check: z
      .object({
        checked_at: timestamp,
        requested: z.number().int().nonnegative(),
        received: z.number().int().nonnegative(),
        comparable: z.number().int().nonnegative(),
        quiet: z.number().int().nonnegative(),
        scored: z.number().int().nonnegative(),
        // Counts of story/company pairs at checked_at, distinct from quote counts.
        screen: z
          .object({
            eligible: z.number().int().nonnegative(),
            selected: z.number().int().nonnegative(),
            missing_quote: z.number().int().nonnegative(),
            missing_baseline: z.number().int().nonnegative(),
            waiting: z.number().int().nonnegative(),
            gaps: z.number().int().nonnegative(),
            moved: z.number().int().nonnegative(),
            unreviewed: z.number().int().nonnegative(),
            rejected: z.number().int().nonnegative(),
            low_novelty: z.number().int().nonnegative(),
            qualified: z.number().int().nonnegative(),
          })
          .optional(),
        status: z.enum([
          "checked",
          "unavailable",
          "no_data",
          "budget_limit",
          "scoring_failed",
          "scoring_off",
        ]),
      })
      .optional(),
    scoring: z.enum(["ready", "partial", "disabled", "unavailable"]),
    notes: z.array(z.string()),
  }),
  quotes: z.array(QuoteSchema).max(80).optional(),
  signals: z.array(SignalSchema).max(80),
  reports: z.array(ReportSchema).max(100),
});
export type Feed = z.infer<typeof FeedSchema>;

// These are semantic evidence filters, not probabilities of future returns.
export const useful = (j: Judgment | undefined): j is Judgment =>
  !!j && j.identity >= 0.9 && j.relevance >= 0.65 && j.materiality >= 0.4;
