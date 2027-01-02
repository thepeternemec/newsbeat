import { createHash } from "node:crypto";
import type { Report } from "@rarebird/contracts";
import { EDGAR_SOURCE, filingStocks } from "./providers/edgar.js";
import { developingHeadline, groupStories, headlineText, withSources } from "./stories.js";
import { RETENTION_MS, iso } from "./memory.js";
import { matchStocks, reviewedCandidates } from "./company-matcher.js";
// Shared company rules live in company-matcher.ts so the playground can run them locally.
export { matchStocks, companySearchTerm } from "./company-matcher.js";

function stripAttribution(title: string, publisher: string) {
  let value = title.toLowerCase().trim();
  if (publisher && value.endsWith(publisher.toLowerCase()))
    value = value.slice(0, -publisher.length).replace(/\s*[-–—|]\s*$/, "");
  return value
    .replace(/\s+by (?:reuters|associated press|afp|bloomberg)$/, "")
    .replace(/^(?:breaking(?: news)?|just in|flash|update\s*\d+)\s*[:|–—-]\s*/, "");
}

export function headlineKey(title: string, publisher = "") {
  // Retain units and decimal points before comparing publisher rewrites.
  return stripAttribution(headlineText(title), publisher)
    .replace(/\.(?!\d)|\$(?=[a-z])/g, " ")
    .replace(/[^\p{L}\p{N}\p{Sc}%.]+/gu, " ")
    .trim();
}
// Two filings can have identical item summaries but different accession numbers.
export const reportKey = (r: Pick<Report, "title" | "source" | "url">) =>
  r.source === EDGAR_SOURCE ? "edgar:" + r.url : headlineKey(r.title, r.source);

export function mappingId(r: Report, id: string) {
  // Keep the original reservation key so upgrading cannot retry previously paid work.
  const key =
    r.source === EDGAR_SOURCE
      ? reportKey(r)
      : stripAttribution(r.title.normalize("NFKC"), r.source)
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
  return createHash("sha256")
    .update(JSON.stringify([key, id]))
    .digest("hex");
}
export function makeReport(
  title: string,
  url: string,
  source: string,
  published: string,
  now: number,
): Report | null {
  const time = Date.parse(published);
  if (
    !Number.isFinite(time) ||
    time > now ||
    time <= now - RETENTION_MS ||
    title.length < 12 ||
    title.length > 500 ||
    !source ||
    source.length > 120 ||
    url.length > 1000
  )
    return null;
  let link: URL;
  try {
    link = new URL(url);
    if (!/^https?:$/.test(link.protocol) || link.username || link.password) return null;
  } catch {
    return null;
  }
  for (const key of [...link.searchParams.keys()])
    if (/^utm_|^fbclid$|^gclid$/.test(key)) link.searchParams.delete(key);
  link.hash = "";
  const candidates = (
    source === EDGAR_SOURCE ? filingStocks(link.toString()) : matchStocks(title)
  ).map((s) => s.beat_id);
  if (
    !candidates.length ||
    /^(?:paid (?:post|content)|advertorial|sponsored)\s*[:|–—-]/i.test(title)
  )
    return null;
  return {
    id:
      "r_" +
      createHash("sha256")
        .update(
          JSON.stringify([
            reportKey({ title, source, url: link.toString() }),
            candidates.slice().sort(),
          ]),
        )
        .digest("hex")
        .slice(0, 24),
    title: title.trim(),
    url: link.toString(),
    source,
    published_at: iso(time),
    first_seen_at: iso(now),
    candidates,
    scores: {},
  };
}
// Cheap triage only. A matching verb isn't a judgment about market impact.
const events = [
  /\b(?:primary (?:trial )?endpoints?|priority review|share repurchase|senior notes|bond offering|loan agreement|financing|permits?|security flaw|vulnerability|data leak|inquiry|judge)\b/i,
  /\b(?:earnings|guidance|quarterly results|buyback|dividends?|offering|bankruptcy|refinanc\w*|merger|acquir\w*|acquisition|takeover)\b/i,
  /\b(?:FDA|approv\w*|recalls?|clinical trial|lawsuit|sues?|investigat\w*|probe|settlement|files?|filing|ruling)\b/i,
  /\b(?:launch\w*|announc\w*|wins?|appoint\w*|resign\w*|layoffs?|cuts? jobs|agreement|partnership|contracts?|outage|cyberattacks?|breach|halts?|suspends?)\b/i,
];
const hasEvent = (title: string) => events.some((pattern) => pattern.test(title));
export const developing = (r: Report) => r.source === EDGAR_SOURCE || hasEvent(r.title);

const noise = [
  /\b(?:Black Friday|Cyber Monday|record[- ]low|all[- ]time low) (?:price|deal)s?\b.*\b(?:Amazon|Walmart|Best Buy) deals?\b/i,
  /\b(?:stock[- ]price (?:prediction|forecast)s?|outage (?:roundup|ranking)s?)\b/i,
  /\b(?:for|now) (?:just|only) [$£€]\d{1,4}(?:\.\d{2})?\b(?![.,]\d|\s*(?:million|billion|trillion|per share|a share)\b)/i,
  /\b(?:class action (?:alert|reminder)|investor alert|lead plaintiff|shareholder alert|reminds investors|deadline to (?:join|lead))\b/i,
  /\b(?:promo code|best deals|deals (?:our|to shop)|best of the .{1,20} sales|(?:now available|launches?|debuts?|expands)(?: from [^,]{1,35})? (?:on|to) Amazon(?: Japan)?(?: and|$))\b/i,
  /\b(?:options spot-on|contracts were traded|stock price today|technical analysis|should (?:you|i) buy|is it too late to buy|(?:bull|bear) says)\b/i,
];
const business = [
  /\b(?:sales|production|deliveries|profit\w*|revenue|delivered|prices? notes|rights to (?:its )?stock|tariffs?|strike|expansion|factory|investment|invests?|funding|orders?|exports?|delays?|supply)\b/i,
  /\b(?:court|CEO|CFO|regulator\w*|antitrust|restrictions?|bans?|banned|security flaw|hack\w*|patent|licens\w*|competition)\b/i,
  /\b(?:to build|to open|confirms?|bid|unveils?|plans?|expands?|negotiat\w*|in talks|shuts? down|resumes?|warns?|raises?|slashes?|cuts|seeks?|rejects?|backs?|misses?|beats? estimates|rul(?:es|ed)|partners?|signs?|rolls? out)\b/i,
];

// Apply to broad Google searches only. Direct filings have their own issuer check.
export function isCompanyNews(title: string) {
  return (
    title.length <= 500 &&
    !noise.some((pattern) => pattern.test(title)) &&
    (hasEvent(title) ||
      business.some((pattern) => pattern.test(title)) ||
      developingHeadline(title))
  );
}
// Remove outdated, unscored name collisions from the rolling edition on
// publication. Never rewrite a saved judgment or infer a filer from its name.
export function screenPriorReports(reports: Report[]) {
  return reports.flatMap((report) => {
    if (report.source === EDGAR_SOURCE || Object.keys(report.scores).length) return [report];
    if (noise.some((pattern) => pattern.test(report.title))) return [];
    const candidates = reviewedCandidates(report.title, report.candidates);
    if (candidates === null) return [report];
    return candidates.length ? [{ ...report, candidates }] : [];
  });
}
export const eligibleForScoring = (r: Report, now: number) =>
  now - Date.parse(r.published_at) < 2 * 3600_000 &&
  !/^(?:stock market today|how much|should (?:you|i)|top \d+ stocks|\d+ stocks to)\b/i.test(
    r.title,
  ) &&
  (developing(r) ||
    !/\b(?:stock price today|technical analysis|price target|stocks? (?:rose|fell|gained|slid|soared)|shares? (?:rose|fell|gained|slid|soared))\b/i.test(
      r.title,
    ));
export function deduplicate(previous: Report[], incoming: Report[]) {
  const rows = new Map<string, Report>();
  const seenIds = new Set<string>();
  for (const report of [...previous, ...incoming].sort(
    (a, b) =>
      Date.parse(a.first_seen_at) - Date.parse(b.first_seen_at) ||
      Date.parse(a.published_at) - Date.parse(b.published_at),
  )) {
    const key = JSON.stringify([reportKey(report), [...report.candidates].sort()]),
      old = rows.get(key);
    if (!old) {
      // A cached "$25K" used the same ID as "25K". Preserve the original and its price checks.
      const id = seenIds.has(report.id)
        ? "r_" +
          createHash("sha256")
            .update("units:" + key)
            .digest("hex")
            .slice(0, 24)
        : report.id;
      seenIds.add(id);
      rows.set(key, id === report.id ? report : { ...report, id });
    } else
      rows.set(key, {
        ...withSources(old, report),
        scores: { ...report.scores, ...old.scores },
        published_at: iso(Math.min(Date.parse(old.published_at), Date.parse(report.published_at))),
      });
  }
  return groupStories([...rows.values()])
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .slice(0, 500);
}
