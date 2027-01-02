import { STOCKS } from "@rarebird/contracts";
import { z } from "zod";
import { boundedFetch } from "./bounded-fetch.js";

export type MinuteBar = { end: number; close: number; high: number; low: number };

const MINUTE = 60_000;
export const MAX_PRICE_SYMBOLS = 64;
// Under one hour of news plus a pre-publication close and three minutes of slack.
export const MAX_LOOKBACK_MINUTES = 64;
const tickers = new Set(STOCKS.map((s) => s.ticker));
const price = z.number().finite().positive();
const candle = z.object({ t: z.string().datetime(), o: price, h: price, l: price, c: price });
const page = z.object({
  bars: z.record(z.unknown()).nullable(),
  next_page_token: z.null().optional(),
});

export function credentials() {
  const key = process.env.ALPACA_API_KEY?.trim() || process.env.APCA_API_KEY_ID?.trim();
  const secret = process.env.ALPACA_SECRET_KEY?.trim() || process.env.APCA_API_SECRET_KEY?.trim();
  return key && secret ? { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret } : null;
}

export function stocksConfigured(): boolean {
  return credentials() !== null;
}

function series(rows: unknown, start: number, stop: number) {
  if (!Array.isArray(rows)) return [];
  const byEnd = new Map<number, MinuteBar>();
  for (const row of rows) {
    // Drop a compromised series rather than treating a missing spike as quiet trading.
    const parsed = candle.safeParse(row);
    if (!parsed.success) return [];
    const { t, o, h, l, c } = parsed.data;
    const time = Date.parse(t);
    if (time < start || time >= stop) continue;
    const end = time + MINUTE;
    if (time % MINUTE !== 0 || byEnd.has(end) || l > Math.min(o, c) || h < Math.max(o, c))
      return [];
    byEnd.set(end, { end, close: c, high: h, low: l });
  }
  return [...byEnd.values()].sort((a, b) => a.end - b.end);
}

export async function fetchMinuteBars(
  symbols: string[],
  now: number,
  feed: "iex" | "sip",
  fetcher: typeof fetch = fetch,
  minutes = MAX_LOOKBACK_MINUTES,
): Promise<Map<string, MinuteBar[]>> {
  const result = new Map<string, MinuteBar[]>();
  const headers = credentials();
  const requested = [...new Set(symbols.filter((s) => tickers.has(s)))].slice(0, MAX_PRICE_SYMBOLS);
  if (!headers || !requested.length) return result;
  try {
    // Alpaca timestamps bars by start. The last requested bar must already have ended.
    const stop = Math.floor(now / MINUTE) * MINUTE;
    const lookback = Math.min(MAX_LOOKBACK_MINUTES, Math.max(4, Math.ceil(minutes)));
    const start = stop - lookback * MINUTE;
    const params = new URLSearchParams({
      symbols: requested.join(","),
      feed,
      timeframe: "1Min",
      adjustment: "raw",
      asof: "-", // Disable historical symbol remapping.
      start: new Date(start).toISOString(),
      end: new Date(stop - MINUTE).toISOString(),
      sort: "asc",
      // One page across all tickers, even on a fully traded tape. No pagination or retries.
      limit: String(requested.length * lookback + 1),
    });
    const request = boundedFetch(fetcher, AbortSignal.timeout(6000), 800_000);
    const response = await request("https://data.alpaca.markets/v2/stocks/bars?" + params, {
      headers: { ...headers, Accept: "application/json" },
    });
    if (!response.ok) throw new Error();
    const { bars } = page.parse(await response.json());
    for (const symbol of requested) {
      const rows = series(bars?.[symbol], start, stop);
      if (rows.length) result.set(symbol, rows);
    }
    return result;
  } catch {
    throw new Error("stock_bars_unavailable");
  }
}
