"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  NEWS_FRESH_MS,
  NEWS_INTERVAL_MS,
  STOCKS,
  type Report,
  type Quote,
  type Stock,
  type Signal,
} from "@rarebird/contracts";
import { companiesFor, forPublisher } from "@/lib/report-companies";
import { Icon } from "./icons";
import Activity, { publicationBins } from "./terminal-activity";
import PaneShortcuts from "./pane-shortcuts";
import WireStatus from "./wire-status";
import PriceTape, { CompanyPrices } from "./price-tape";
import HeadlineTape from "./headline-tape";
import TerminalSignals, { TOPIC_WINDOW } from "./terminal-signals";
import { LastScreen } from "./last-screen";
import { PickupSummary, ReportTiming } from "./report-timing";
import { newsTopic } from "@/lib/news-topic";
import { usePublishedFeed } from "./use-published-feed";
import { primarySignals, quoteIndex, reaction, StockObservation } from "./stock-observation";

const HOUR = 3600000;
const savedKey = "newsbeat.saved.v1";
const clock = (value: string) => value.slice(11, 19);
const stamp = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" }) +
  " " +
  clock(value) +
  " UTC";
const desk = (symbol: string) => "/app?stock=" + encodeURIComponent(symbol);
const pad = (n: number) => String(n).padStart(2, "0");

function DirectoryMatches({ term }: { term: string }) {
  const value = term.replace(/^\$/, "");
  if (!value) return null;
  const matches = STOCKS.filter(
    (s) =>
      s.ticker.toLowerCase() === value ||
      (!term.startsWith("$") && s.label.toLowerCase().includes(value)),
  )
    .sort(
      (a, b) => Number(b.ticker.toLowerCase() === value) - Number(a.ticker.toLowerCase() === value),
    )
    .slice(0, 6);
  if (!matches.length) return null;
  return (
    <section className="wire-directory" aria-label="Company directory">
      <h3>Company directory</h3>
      {matches.map((s) => (
        <a key={s.beat_id} href={desk(s.ticker)}>
          <strong>{s.ticker}</strong>
          {s.label}
          <Icon name="right" size={14} />
        </a>
      ))}
    </section>
  );
}

function readSaved() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(savedKey) ?? "[]");
    if (Array.isArray(ids))
      return ids.filter((id): id is string => typeof id === "string").slice(-500);
  } catch {
    /* Storage may be disabled in a private tab. */
  }
  return [];
}

function rankCompanies(reports: Report[], at: number, watchIds?: Map<string, Set<string>>) {
  const ranks = new Map<Stock, { times: number[]; leads: number }>();
  for (const r of reports) {
    const time = Date.parse(r.published_at);
    for (const stock of companiesFor(r)) {
      if (watchIds && !watchIds.get(r.id)?.has(stock.beat_id)) continue;
      const row = ranks.get(stock) ?? { times: [], leads: 0 };
      row.times.push(time);
      if (r.developing_news) row.leads++;
      ranks.set(stock, row);
    }
  }
  return Array.from(ranks, ([stock, { times, leads }]) => ({
    stock,
    leads,
    count: times.length,
    last: new Date(times[0]!).toISOString(),
    bins: publicationBins(times, at, 3),
  }));
}

function recentStories(bins: number[]) {
  const count = bins.reduce((sum, n) => sum + n, 0);
  return count + (count === 1 ? " story" : " stories") + " in the last 3 hours";
}

function Companies({
  companies,
  quotes,
  now,
  ticker,
  selected,
  select,
}: {
  selected?: Report;
  companies: ReturnType<typeof rankCompanies>;
  quotes: Map<string, Quote>;
  now: number;
  ticker: string;
  select: (ticker: string) => void;
}) {
  const [showPrices, setShowPrices] = useState(false);
  const [sort, setSort] = useState<"count" | "last" | "leads">("leads");
  const rows = useMemo(
    () =>
      [...companies].sort(
        (a, b) =>
          (sort === "leads" ? b.leads - a.leads : 0) ||
          (sort !== "last" ? b.count - a.count : 0) ||
          b.last.localeCompare(a.last),
      ),
    [companies, sort],
  );
  const peak = companies.reduce((max, row) => Math.max(max, ...row.bins), 1);
  return (
    <section className="term-panel company-monitor">
      <div className="term-bar">
        <span className="pane-id" aria-hidden>
          02
        </span>
        <h2 id="monitor-title" tabIndex={-1}>
          Company monitor
        </h2>
        <span className="panel-count">{pad(companies.length)}</span>
        <button
          type="button"
          className="prices-toggle"
          aria-pressed={showPrices}
          onClick={() => setShowPrices(!showPrices)}
        >
          Prices
        </button>
        {ticker && (
          <button className="all-tickers" onClick={() => select("")}>
            Show all
          </button>
        )}
      </div>
      <div className="company-scroll">
        {showPrices ? (
          <CompanyPrices quotes={quotes} now={now} ticker={ticker} select={select} />
        ) : (
          <>
            <div className="issuer-row terminal-labels">
              <span>Ticker</span>
              <span>Company</span>
              <span className="recent-news" title="Stories per 10 minutes over the last 3 hours">
                3h<span> news</span>
              </span>
              <button
                type="button"
                aria-label="Rank by developing stories"
                aria-pressed={sort === "leads"}
                title="Developing stories · past 90 minutes"
                onClick={() => setSort("leads")}
              >
                Dev{sort === "leads" && " ▼"}
              </button>
              <button
                type="button"
                aria-label="Rank by story count"
                aria-pressed={sort === "count"}
                onClick={() => setSort("count")}
              >
                Total{sort === "count" && " ▼"}
              </button>
              <button
                type="button"
                aria-label="Rank by last publication"
                aria-pressed={sort === "last"}
                onClick={() => setSort("last")}
              >
                UTC{sort === "last" && " ▼"}
              </button>
            </div>
            {rows.map(({ stock: s, count, last, bins, leads }) => (
              <button
                type="button"
                className="issuer-row"
                data-related={selected?.candidates.includes(s.beat_id)}
                key={s.beat_id}
                aria-pressed={ticker === s.ticker}
                onClick={() => select(ticker === s.ticker ? "" : s.ticker)}
                title={
                  ticker === s.ticker ? "Clear company filter" : "Filter headlines to " + s.label
                }
              >
                <strong>{s.ticker}</strong>
                <span>{s.label}</span>
                <svg
                  className="recent-news"
                  viewBox="0 0 90 18"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={recentStories(bins)}
                >
                  <path d="M0 17.5H90" stroke="var(--line)" strokeDasharray="4 1" />
                  <path
                    stroke="currentColor"
                    strokeWidth="4"
                    d={bins
                      .map((n, i) =>
                        n ? "M" + (i * 5 + 2) + " 18v-" + Math.max(1, (18 * n) / peak) : "",
                      )
                      .join("")}
                  />
                </svg>
                <span
                  className="issuer-leads"
                  data-active={leads > 0}
                  title={leads + " developing"}
                >
                  {leads || "–"}
                </span>
                <span className="issue-count">{count}</span>
                <span title={stamp(last)}>{last.slice(11, 16)}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

type HeadlineProps = {
  report: Report;
  index: number;
  current: boolean;
  arriving: boolean;
  saved: boolean;
  signal?: Signal;
  select: () => void;
  toggle: () => void;
};
function Headline({
  report,
  index,
  current,
  arriving,
  saved,
  signal,
  select,
  toggle,
}: HeadlineProps) {
  const issuers = companiesFor(report);
  const early =
    signal?.kind === "developing" && signal.market.reaction_percent !== null
      ? "Early watch · " + signal.ticker + " " + reaction(signal.market.reaction_percent)
      : null;
  return (
    <article
      className="headline-row"
      data-report={report.id}
      data-current={current}
      data-arrival={arriving}
      data-index={index}
    >
      <span className="row-index" aria-hidden>
        {pad(index + 1)}
      </span>
      <time title={stamp(report.published_at)} dateTime={report.published_at}>
        {clock(report.published_at)}
      </time>
      <div className="row-symbols">
        {issuers.map((s) => (
          <a
            key={s.beat_id}
            href={desk(s.ticker)}
            title={"Research " + s.label}
            aria-label={s.ticker + " " + s.label}
          >
            {s.ticker}
          </a>
        ))}
        {!issuers.length && "—"}
      </div>
      <div className="row-title">
        <button
          className="select-story"
          type="button"
          aria-pressed={current}
          onClick={select}
          aria-label={report.title}
          aria-description={early ?? (report.developing_news ? "Developing news" : undefined)}
        >
          {early ? (
            <span className="wire-developing wire-early">{early}</span>
          ) : (
            report.developing_news && (
              <span className="wire-developing wire-flag" title="Developing story">
                <span className="visually-hidden">Developing</span>
              </span>
            )
          )}
          {report.title}
        </button>
        {signal && (
          <a className="row-signal" href={desk(signal.ticker)}>
            View signal <Icon name="right" size={12} />
          </a>
        )}
      </div>
      <a
        className="publisher"
        href={report.url}
        aria-label={"Read " + report.title + " at " + report.source}
        target="_blank"
        rel="noreferrer"
        title={"Open " + report.source}
      >
        <span>{report.source}</span>
        {report.also_reported_by?.length ? (
          <small title="More publishers in story detail">+{report.also_reported_by.length}</small>
        ) : null}
        <Icon name="external" size={13} />
      </a>
      <button
        className="wire-save"
        type="button"
        aria-pressed={saved}
        aria-label={(saved ? "Unsave " : "Save ") + report.title}
        title={saved ? "Remove from saved" : "Save in this browser"}
        onClick={toggle}
      >
        <Icon name="bookmark" size={17} />
      </button>
    </article>
  );
}

function CopyStoryLink({ url }: { url: string }) {
  const [copy, setCopy] = useState("Copy link");
  async function copyStory() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("Copied");
    } catch {
      setCopy("Copy failed");
    }
  }
  return (
    <button type="button" onClick={copyStory} aria-live="polite">
      <Icon name={copy === "Copied" ? "check" : "copy"} size={15} />
      {copy}
    </button>
  );
}

type DetailProps = {
  report: Report;
  reports: Report[];
  index: number;
  total: number;
  saved: boolean;
  selectIndex: (index: number) => void;
  topics: Map<string, string>;
  wire: Report[];
  quotes: Map<string, Quote>;
  now: number;
  signal?: Signal;
  selectRelated: (r: Report) => void;
  toggle: () => void;
  close?: () => void;
};
function Detail({
  report,
  reports,
  index,
  total,
  saved,
  selectIndex,
  selectRelated,
  topics,
  wire,
  quotes,
  now,
  signal,
  toggle,
  close,
}: DetailProps) {
  const tickers = companiesFor(report);
  const topic = topics.get(report.id);
  // One shortcut per other issuer, pointing to its first visible story on this topic.
  const peers: Report[] = [];
  if (topic) {
    const seen = new Set(report.candidates);
    for (const story of wire) {
      if (
        topics.get(story.id) !== topic ||
        !story.candidates.length ||
        story.candidates.some((id) => seen.has(id))
      )
        continue;
      peers.push(story);
      story.candidates.forEach((id) => seen.add(id));
      if (peers.length === 5) break;
    }
  }
  const related = reports
    .filter((r) => r.id !== report.id && r.candidates.some((id) => report.candidates.includes(id)))
    .slice(0, 3);
  return (
    <section className="term-panel story-detail" aria-label="Story details">
      <div className="term-bar">
        <span className="pane-id" aria-hidden>
          03
        </span>
        <h2>Story detail</h2>
        <div className="detail-paging">
          <span>
            {pad(index + 1)} / {pad(total)}
          </span>
          <button
            type="button"
            aria-label="Previous story"
            disabled={index <= 0}
            onClick={() => selectIndex(index - 1)}
          >
            <Icon name="left" size={17} />
          </button>
          <button
            type="button"
            aria-label="Next story"
            disabled={index >= total - 1}
            onClick={() => selectIndex(index + 1)}
          >
            <Icon name="right" size={17} />
          </button>
          {close && (
            <button type="button" aria-label="Close story" onClick={close}>
              <Icon name="close" />
            </button>
          )}
        </div>
      </div>
      <div className="story-view" key={report.id}>
        <div className="story-issuers">
          {tickers.map((s) => (
            <a href={desk(s.ticker)} key={s.beat_id}>
              <b>{s.ticker} US</b> {s.label}
            </a>
          ))}
          <span>{report.source}</span>
          {topic && <span className="story-topic">{topic}</span>}
        </div>
        <h3>{report.title}</h3>
        {tickers.map((stock) => {
          const quote = quotes.get(stock.beat_id);
          return quote && <StockObservation key={stock.beat_id} quote={quote} now={now} />;
        })}
        {signal && (
          <a
            className="story-finding"
            href={desk(signal.ticker)}
            data-early={signal.kind === "developing"}
          >
            <b>
              {signal.ticker} ·{" "}
              {signal.kind === "market_move"
                ? "Measured move"
                : signal.kind === "developing"
                  ? "Early watch"
                  : "News watch"}{" "}
              · TypeSafe AI
            </b>
            {signal.market.reaction_percent !== null &&
              signal.market.reaction_start &&
              signal.market.reaction_end && (
                <span className="measured-reaction">
                  {reaction(signal.market.reaction_percent)} vs pre-report ·{" "}
                  {clock(signal.market.reaction_start)} → {clock(signal.market.reaction_end)} UTC
                </span>
              )}
            {signal.context} <Icon name="right" size={14} />
          </a>
        )}
        <ReportTiming report={report} reviewed={signal?.judgment.scored_at} />
        <div className="story-tools">
          <a className="read-source" target="_blank" rel="noreferrer" href={report.url}>
            Open source <Icon name="external" size={15} />
          </a>
          {tickers[0] && (
            <a href={desk(tickers[0].ticker)}>
              Research {tickers[0].ticker} <Icon name="right" size={15} />
            </a>
          )}
          <button type="button" onClick={toggle} aria-pressed={saved}>
            <Icon name="bookmark" size={15} />
            {saved ? "Saved" : "Save"}
          </button>
          <CopyStoryLink url={report.url} />
        </div>
        {report.also_reported_by?.length ? (
          <div className="wire-coverage">
            <h4>Also reported by</h4>
            {report.also_reported_by.map((copy) => (
              <a
                key={copy.source + copy.url}
                href={copy.url}
                target="_blank"
                rel="noreferrer"
                title={copy.title}
              >
                <time dateTime={copy.published_at}>{clock(copy.published_at)} UTC</time>
                <span>{copy.source}</span>
                <Icon name="external" size={13} />
              </a>
            ))}
          </div>
        ) : null}
        {peers.length > 0 && (
          <div className="topic-tickers" role="group" aria-label={"Other tickers in " + topic}>
            <span>Also in {topic}</span>
            {peers.map((story) => {
              const symbol = companiesFor(story)
                .map((s) => s.ticker)
                .join(" / ");
              return (
                <button
                  type="button"
                  key={story.id}
                  onClick={() => selectRelated(story)}
                  title={story.title}
                  aria-label={symbol + " · " + story.title}
                >
                  {symbol}{" "}
                  <time dateTime={story.published_at}>{clock(story.published_at).slice(0, 5)}</time>
                </button>
              );
            })}
          </div>
        )}
        {related.length > 0 && (
          <div className="related-stories">
            <h4>Related headlines</h4>
            {related.map((r) => (
              <button key={r.id} onClick={() => selectRelated(r)}>
                <span>{clock(r.published_at)}</span>
                <span>{r.title}</span>
                <Icon name="right" size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// Touch tablets and landscape phones place the inline detail pane below the wire.
const readerQuery = "(max-width: 720px), (max-width: 980px) and (pointer: coarse)";

export default function MarketFeed({ localTrades = false }: { localTrades?: boolean }) {
  const wire = usePublishedFeed(null, true, true);
  const { feed, published, available, loading, failed, limited, now, refresh, lastAutomatic } =
    wire;
  const [latestOnly, setLatestOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [ticker, setTicker] = useState("");
  const [topic, setTopic] = useState("");
  const [newsFilter, setNewsFilter] = useState<"all" | "news" | "early">("all");
  const leadsOnly = newsFilter === "news";
  const earlyOnly = newsFilter === "early";
  const [savedView, setSavedView] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [sessionOnly, setSessionOnly] = useState(false);
  const [limit, setLimit] = useState(21);
  const [choice, setChoice] = useState("");
  const [order, setOrder] = useState<"developing" | "oldest" | "newest">("developing");
  const ascending = order === "oldest";
  const [sheet, setSheet] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const rows = useRef<HTMLDivElement>(null);

  const lastEdition = useRef<{ ids: Set<string>; cutoff: number } | null>(null);
  const [updateNote, setUpdateNote] = useState("");

  // Compare editions only. Filtering, sorting, and saving never announce old stories as arrivals.
  useLayoutEffect(() => {
    if (!published) return;
    const previous = lastEdition.current;
    // Older headlines can return to the visible window when its mix of companies changes.
    const additions = new Set(
      published.reports
        .filter(
          (r) =>
            !previous?.ids.has(r.id) &&
            (!previous || Date.parse(r.first_seen_at) > previous.cutoff),
        )
        .map((r) => r.id),
    );
    lastEdition.current = {
      ids: new Set(published.reports.map((r) => r.id)),
      cutoff:
        published.generated_at && published.coverage.reports > published.reports.length
          ? Date.parse(published.generated_at)
          : -Infinity,
    };
    if (previous) {
      setUpdateNote(
        lastAutomatic && !additions.size
          ? ""
          : additions.size === 0
            ? "No new headlines"
            : additions.size + (additions.size === 1 ? " new headline" : " new headlines"),
      );
    }
    if (window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      let position = 0;
      rows.current?.querySelectorAll<HTMLElement>("article[data-report]").forEach((row) => {
        if (!additions.has(row.dataset.report!)) return;
        const from = previous
          ? { backgroundColor: "#885000" }
          : { opacity: 0.1, transform: "translateY(-4px)" };
        row.animate?.([from, {}], {
          duration: previous ? 950 : 270,
          delay: Math.min(position++, 8) * 52,
          easing: "ease-out",
          fill: "backwards",
        });
      });
    }
    if (!previous) return;
    const timer = window.setTimeout(() => setUpdateNote(""), 3800);
    return () => window.clearTimeout(timer);
  }, [published, lastAutomatic]);

  // A filter can be changed from the pinned toolbar deep in the phone feed.
  // Show the first match there without scrolling past a focused search field.
  function showFirstMatch() {
    const list = rows.current;
    if (!list) return;
    list.scrollTop = 0;
    const panel = list.closest(".news-wire");
    if (
      panel &&
      window.matchMedia("(max-width: 720px)").matches &&
      panel.getBoundingClientRect().top < 0
    )
      requestAnimationFrame(() => panel.scrollIntoView({ block: "start" }));
  }

  function reset() {
    setQuery("");
    setLatestOnly(false);
    setTopic("");
    setNewsFilter("all");
    setTicker("");
    setSource("");
    setChoice("");
    setLimit(21);
    showFirstMatch();
  }
  function changeSort() {
    setOrder(ascending ? "newest" : "oldest");
    changeFilter();
  }
  function changeFilter() {
    setChoice("");
    setLimit(20);
    showFirstMatch();
  }
  function toggle(id: string) {
    const next = bookmarks.has(id)
      ? [...bookmarks].filter((v) => v !== id)
      : [...bookmarks, id].slice(-500);
    setSaved(next);
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
    } catch {
      setSessionOnly(true);
    }
  }
  useEffect(() => {
    function navigate() {
      setSavedView(location.hash === "#saved");
      reset();
      setSheet(false);
      window.scrollTo({ top: 0 });
    }
    function sync() {
      setSaved(readSaved());
    }
    sync();
    navigate();
    window.addEventListener("hashchange", navigate);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const reports = useMemo(
    () =>
      (feed?.reports ?? [])
        .filter((r) => Date.parse(r.published_at) + 12 * HOUR > now)
        .sort((a, b) => b.published_at.localeCompare(a.published_at)),
    [feed, now],
  );
  const bookmarks = useMemo(() => {
    const ids = new Set(saved);
    for (const story of reports)
      for (const copy of story.also_reported_by ?? []) {
        if (ids.delete(copy.id)) ids.add(story.id);
      }
    return ids;
  }, [reports, saved]);
  const collected = feed?.generated_at;
  const at = collected ? Date.parse(collected) : now;
  const expired = !!feed?.expires_at && Date.parse(feed.expires_at) <= now;
  const freshBatch =
    feed?.coverage.collection_enabled &&
    feed.status === "current" &&
    at <= now &&
    now - at < NEWS_FRESH_MS;
  // Discovery time belongs to the grouped story, even when viewing another publisher.
  const justIn = useMemo(
    () => new Set(reports.filter((r) => r.first_seen_at === collected).map((r) => r.id)),
    [reports, collected],
  );
  const scope = useMemo(
    () =>
      reports.filter(
        (r) => (!savedView || bookmarks.has(r.id)) && (!latestOnly || justIn.has(r.id)),
      ),
    [savedView, reports, bookmarks, latestOnly, justIn],
  );
  // Always classify the original story. A publisher selection only swaps its article.
  const topics = useMemo(() => {
    const byId = new Map<string, string>();
    for (const r of scope) {
      const age = at - Date.parse(r.published_at);
      if (age < 0 || age > TOPIC_WINDOW) continue;
      const name = newsTopic(r.title);
      if (name) byId.set(r.id, name);
    }
    return byId;
  }, [scope, at]);
  const { findings, watchIds } = useMemo(
    () => primarySignals(available, scope, source, ticker),
    [available, scope, source, ticker],
  );
  const quotes = useMemo(
    () => quoteIndex(feed?.quotes ?? [], available, now),
    [feed, available, now],
  );
  const sources = [
    ...new Set(
      scope.flatMap((r) => [r.source, ...(r.also_reported_by ?? []).map((copy) => copy.source)]),
    ),
  ].sort();
  const term = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      scope.filter((story) => {
        if (earlyOnly && !watchIds.has(story.id)) return false;
        if (leadsOnly && !story.developing_news && !watchIds.has(story.id)) return false;
        const r = source ? forPublisher(story, source) : story;
        if (source && r.source !== source) return false;
        if (!term) return true;
        const stocks = companiesFor(r).filter(
          (s) => !earlyOnly || watchIds.get(story.id)?.has(s.beat_id),
        );
        if (term.startsWith("$") || term.length === 1)
          return stocks.some((s) => s.ticker.toLowerCase() === term.replace(/^\$/, ""));
        return [
          r.title,
          r.source,
          ...(source
            ? []
            : (r.also_reported_by ?? []).flatMap((copy) => [copy.title, copy.source])),
          ...stocks.flatMap((s) => [s.label, s.ticker]),
        ].some((v) => v.toLowerCase().includes(term));
      }),
    [scope, earlyOnly, leadsOnly, source, term, watchIds],
  );
  // Ticker options follow the topic, and topic options follow the ticker.
  const companies = useMemo(
    () =>
      rankCompanies(
        topic ? matches.filter((r) => topics.get(r.id) === topic) : matches,
        at,
        earlyOnly ? watchIds : undefined,
      ),
    [topic, matches, topics, at, earlyOnly, watchIds],
  );
  const shownQuotes = useMemo(() => {
    const ids = new Set(companies.map((row) => row.stock.beat_id));
    return new Map([...quotes].filter(([id]) => ids.has(id)));
  }, [companies, quotes]);
  const byTicker = useMemo(
    () =>
      ticker
        ? matches.filter((r) =>
            earlyOnly
              ? findings.get(r.id)?.kind === "developing"
              : companiesFor(r).some((s) => s.ticker === ticker),
          )
        : matches,
    [ticker, matches, earlyOnly, findings],
  );
  const visible = useMemo(
    () => (topic ? byTicker.filter((r) => topics.get(r.id) === topic) : byTicker),
    [topic, byTicker, topics],
  );
  const filtered = visible.map((r) => (source ? forPublisher(r, source) : r));
  const early = (r: Report) => findings.get(r.id)?.kind === "developing";
  const leads = visible
    .filter((r) => r.developing_news || early(r))
    .sort((a, b) => Number(early(b)) - Number(early(a)));
  const watches = leads.filter(early).length;
  const hasLeads = leads.length > 0;
  const priority = order === "developing" && hasLeads;
  if (priority || source)
    filtered.sort(
      (a, b) =>
        (priority
          ? Number(early(b)) - Number(early(a)) ||
            Number(!!b.developing_news) - Number(!!a.developing_news)
          : 0) || b.published_at.localeCompare(a.published_at),
    );
  if (ascending) filtered.reverse();
  const index = Math.max(
    0,
    filtered.findIndex((r) => r.id === choice),
  );
  const active = filtered[index];
  const rendered = Math.max(limit, index + 1);
  const scoped = !!(term || source || ticker || topic || latestOnly);
  const filtering = scoped || newsFilter !== "all";
  const coverage = feed?.coverage;
  const failedChecks = coverage && coverage.source_checks > coverage.sources_ok;
  const canBrowse = !!scope.length || (latestOnly && reports.length > 0);
  const arrivalCount = freshBatch ? visible.filter((r) => justIn.has(r.id)).length : 0;
  const initialLoad = loading && !feed;
  // An expired selection must never silently switch the reader to a different headline.
  const viewSheet = sheet && !!active && active.id === choice;
  function selectIndex(i: number, focus = false) {
    const item = filtered[i];
    if (!item) return;
    setChoice(item.id);
    if (i >= limit) setLimit(i + 20);
    if (sheet) sheetRef.current?.scrollTo(0, 0);
    else
      requestAnimationFrame(() => {
        const row = rows.current?.querySelector<HTMLButtonElement>(
          '[data-index="' + i + '"] .select-story',
        );
        if (focus) row?.focus({ preventScroll: true });
        row?.closest("article")?.scrollIntoView({ block: "nearest" });
      });
  }
  function selectStory(id: string) {
    const i = filtered.findIndex((r) => r.id === id);
    if (i !== -1) choose(i);
  }
  function choose(i: number) {
    const mobile = window.matchMedia(readerQuery).matches;
    if (mobile) {
      setChoice(filtered[i]!.id);
      setSheet(true);
    } else selectIndex(i);
  }
  function selectRelated(r: Report) {
    const i = filtered.findIndex((item) => item.id === r.id);
    if (i !== -1) selectIndex(i);
    else {
      reset();
      setChoice(r.id);
      setLimit(scope.length);
      requestAnimationFrame(() =>
        rows.current
          ?.querySelector("[aria-pressed=true].select-story")
          ?.scrollIntoView({ block: "nearest" }),
      );
    }
  }
  useEffect(() => {
    const dialog = sheetRef.current;
    if (!viewSheet || !dialog) {
      setSheet(false);
      return;
    }
    dialog.showModal();
    const mobile = window.matchMedia(readerQuery);
    function resize() {
      if (!mobile.matches) setSheet(false);
    }
    mobile.addEventListener("change", resize);
    return () => {
      mobile.removeEventListener("change", resize);
      dialog.close();
    };
  }, [viewSheet]);

  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector(".site-header nav[data-open=true]") ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      const key = event.key.toLowerCase();
      if (!sheet && key === "/") {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if (!sheet && !event.repeat && (key === "t" || key === "d")) {
        const group = key === "t" ? ".board-topic" : ".board-signal";
        const target =
          document.querySelector<HTMLButtonElement>(group + "[aria-pressed=true]") ??
          document.querySelector<HTMLButtonElement>(group);
        if (target) {
          event.preventDefault();
          target.focus();
        }
      } else if (!sheet && key === "escape") {
        reset();
      } else if (
        !sheet &&
        key === "r" &&
        !event.repeat &&
        !loading &&
        !wire.refreshing &&
        !wire.offline
      ) {
        event.preventDefault();
        refresh();
      } else if (active) {
        const focused =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("article.headline-row")
            : null;
        const rowIndex = focused ? Number(focused.dataset.index) : index;
        if (key === "arrowdown" || key === "arrowup") {
          event.preventDefault();
          selectIndex(rowIndex + (key === "arrowdown" ? 1 : -1), true);
        } else if (key === "s" && !event.repeat) {
          event.preventDefault();
          toggle((filtered[rowIndex] ?? active).id);
        } else if (
          key === "enter" &&
          !event.repeat &&
          event.target instanceof HTMLElement &&
          (event.target === document.body ||
            event.target.matches(".select-story[aria-pressed=true]"))
        ) {
          event.preventDefault();
          rows.current
            ?.querySelector<HTMLAnchorElement>("article[data-current=true] .publisher")
            ?.click();
        }
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const details = active && (
    <Detail
      report={active}
      reports={scope}
      topics={topics}
      wire={filtered}
      signal={findings.get(active.id)}
      quotes={quotes}
      now={now}
      index={index}
      total={filtered.length}
      saved={bookmarks.has(active.id)}
      selectIndex={selectIndex}
      selectRelated={selectRelated}
      toggle={() => toggle(active.id)}
      close={viewSheet ? () => setSheet(false) : undefined}
    />
  );
  return (
    <>
      <div className="command-strip">
        <form
          className="command"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (active) {
              search.current?.blur();
              selectIndex(0, true);
              if (window.matchMedia(readerQuery).matches) setSheet(true);
            } else {
              const match = rows.current?.querySelector<HTMLAnchorElement>(".wire-directory a");
              if (match) match.focus();
              else search.current?.focus();
            }
          }}
        >
          <span className="prompt" aria-hidden>
            &gt;
          </span>
          <input
            ref={search}
            value={query}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              changeFilter();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                reset();
                search.current?.blur();
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Search stories, companies or tickers"
            enterKeyHint="search"
            placeholder="News or ticker"
            maxLength={100}
          />
          {query ? (
            <button
              type="button"
              className="erase"
              onClick={() => {
                setQuery("");
                changeFilter();
                search.current?.focus();
              }}
              aria-label="Clear search"
            >
              <Icon name="close" />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
          <button className="go" type="submit">
            GO <span aria-hidden>↵</span>
          </button>
        </form>
        <WireStatus {...wire} note={updateNote} />
      </div>
      <PriceTape
        quotes={shownQuotes}
        ticker={ticker}
        select={(symbol) => {
          setTicker(symbol);
          changeFilter();
        }}
        now={now}
        local={localTrades}
        paused={wire.paused || wire.offline}
      />
      {initialLoad ? (
        <div className="tape-loading" aria-hidden="true">
          <Icon name="activity" size={16} /> Connecting…
        </div>
      ) : canBrowse && filtered.length > 0 ? (
        <HeadlineTape
          reports={filtered}
          count={arrivalCount}
          latestOnly={latestOnly}
          toggleLatest={() => {
            setLatestOnly(!latestOnly);
            changeFilter();
          }}
          onSelect={selectStory}
        />
      ) : null}
      {canBrowse && (
        <TerminalSignals
          reports={byTicker}
          topics={topics}
          at={at}
          selected={active?.id}
          signals={leads}
          findings={findings}
          quotes={quotes}
          now={now}
          topic={topic}
          leadsOnly={leadsOnly}
          onLeads={() => {
            setNewsFilter(leadsOnly ? "all" : "news");
            changeFilter();
          }}
          onTopic={(name) => {
            setTopic(name);
            changeFilter();
          }}
          onSelect={selectStory}
        />
      )}
      {canBrowse && (
        <div className="screen-strip">
          <button
            type="button"
            className="watch-toggle"
            data-active={watches > 0}
            aria-pressed={earlyOnly}
            aria-label="Show only early watches"
            title="Show stories with TypeSafe AI evidence and a measured stock move below 0.35%"
            onClick={() => {
              setNewsFilter(earlyOnly ? "all" : "early");
              changeFilter();
            }}
          >
            Early watches <b>{watches}</b> <Icon name="filter" size={13} />
          </button>
          <PickupSummary reports={filtered} at={at} />
          {!scoped && !savedView && coverage?.price_check && (
            <LastScreen check={coverage.price_check} now={now} />
          )}
        </div>
      )}
      {failedChecks && (
        <p className="wire-notice">
          Partial coverage · {coverage.sources_ok}/{coverage.source_checks} feeds
        </p>
      )}
      {sessionOnly && (
        <p className="wire-notice">Browser storage is off. Bookmarks will last for this visit.</p>
      )}
      <div className={"terminal-grid" + (canBrowse ? "" : " unpopulated")}>
        <section className="term-panel news-wire" aria-labelledby="market-heading">
          <div className="term-bar">
            <span className="pane-id" aria-hidden>
              01
            </span>
            <h1 id="market-heading" tabIndex={-1}>
              {savedView ? (
                <>
                  Saved<span> stories</span>
                </>
              ) : (
                <>
                  <span>Market </span>news
                </>
              )}
            </h1>
            {canBrowse && (
              <>
                <span className="panel-count">{pad(filtered.length)}</span>
                <button
                  type="button"
                  className="mobile-sort"
                  aria-label={
                    ascending
                      ? "Show newest first"
                      : order === "newest" && hasLeads
                        ? "Show developing first"
                        : "Show oldest first"
                  }
                  onClick={() => {
                    if (order === "newest" && hasLeads) {
                      setOrder("developing");
                      changeFilter();
                    } else changeSort();
                  }}
                >
                  {priority ? "Developing ↓" : ascending ? "Oldest ↑" : "Newest ↓"}
                </button>
                <div className="wire-options">
                  <label data-filtered={!!ticker}>
                    <span aria-hidden>
                      {ticker || "Ticker"} <Icon name="down" size={14} />
                    </span>
                    <select
                      value={ticker}
                      aria-label="Filter by company"
                      onChange={(e) => {
                        setTicker(e.currentTarget.value);
                        changeFilter();
                      }}
                    >
                      <option value="">All tickers</option>
                      {ticker && !companies.some((row) => row.stock.ticker === ticker) && (
                        <option value={ticker}>{ticker}</option>
                      )}
                      {companies.map(({ stock: s }) => (
                        <option key={s.beat_id} value={s.ticker}>
                          {s.ticker} · {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label data-filtered={!!source}>
                    <span aria-hidden>
                      Source <Icon name="down" size={14} />
                    </span>
                    <select
                      value={source}
                      aria-label="Filter by source"
                      onChange={(e) => {
                        setSource(e.currentTarget.value);
                        changeFilter();
                      }}
                    >
                      <option value="">All sources</option>
                      {source && !sources.includes(source) && (
                        <option value={source}>{source}</option>
                      )}
                      {sources.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </>
            )}
          </div>
          {filtering && canBrowse && (
            <div className="wire-filters">
              <span>
                {[
                  latestOnly && "Latest edition",
                  leadsOnly && "Developing only",
                  earlyOnly && "Early watches only",
                  topic && topic + " (3h)",
                  ticker,
                  source,
                  query.trim(),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <button onClick={reset}>
                Clear filters <Icon name="close" size={14} />
              </button>
            </div>
          )}
          <div className="headline-scroll" ref={rows} aria-busy={loading}>
            <div className="headline-row terminal-labels">
              <span className="row-index">#</span>
              <button
                className="sort-time"
                onClick={changeSort}
                title={ascending ? "Show newest first" : "Show oldest first"}
              >
                UTC {priority ? "" : ascending ? "▲" : "▼"}
              </button>
              <span>Ticker</span>
              <span className="wire-heading">
                Headline
                {hasLeads && (
                  <button
                    className="wire-priority"
                    aria-pressed={priority}
                    onClick={() => {
                      setOrder(priority ? "newest" : "developing");
                      changeFilter();
                    }}
                    title={priority ? "Sort by publication time" : "Show recent developments first"}
                  >
                    Developing first
                  </button>
                )}
              </span>
              <span>Source</span>
              <Icon name="bookmark" size={14} />
            </div>
            {initialLoad ? (
              <div className="wire-placeholder" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i}>
                    <i />
                    <i />
                    <i />
                  </div>
                ))}
              </div>
            ) : !canBrowse ? (
              <div className="wire-empty">
                <h2>
                  {failed
                    ? "The feed couldn’t load."
                    : !reports.length
                      ? expired
                        ? "This edition has expired."
                        : "No recent reports."
                      : "No saved stories yet."}
                </h2>
                <p>
                  {failed
                    ? limited
                      ? "The host limited this request. Wait a moment, then try again."
                      : "Check your connection and try the published feed again."
                    : !reports.length
                      ? process.env.NODE_ENV === "development"
                        ? "To load a local edition, set NEWSBEAT_COLLECTION_ENABLED=true in the root .env.local and run npm run collect."
                        : coverage?.collection_enabled
                          ? "Newsbeat checks for new stories every minute."
                          : "Waiting for the next edition."
                      : "Bookmark a headline to keep it here until it expires."}
                </p>
                {savedView && !failed ? (
                  <a href="/#">
                    Back to news feed <Icon name="arrow" />
                  </a>
                ) : (
                  <button type="button" onClick={refresh}>
                    <Icon name="refresh" />
                    {failed ? "Try again" : "Check for updates"}
                  </button>
                )}
              </div>
            ) : (
              <>
                {filtered.slice(0, rendered).map((r, i) => (
                  <Headline
                    key={r.id}
                    report={r}
                    index={i}
                    current={index === i}
                    arriving={!!freshBatch && justIn.has(r.id)}
                    saved={bookmarks.has(r.id)}
                    select={() => choose(i)}
                    toggle={() => toggle(r.id)}
                    signal={findings.get(r.id)}
                  />
                ))}
                {!filtered.length && (
                  <p role="status" className="wire-empty">
                    {earlyOnly
                      ? "No early watches in this view. A watch needs fresh TypeSafe AI evidence and a measured move below 0.35%."
                      : "No matching headlines."}
                  </p>
                )}
                {filtered.length > rendered && (
                  <button className="more-stories" onClick={() => setLimit(rendered + 20)}>
                    Show more headlines <Icon name="down" />
                  </button>
                )}
              </>
            )}
            {!loading && !filtered.length && term && <DirectoryMatches term={term} />}
          </div>
        </section>
        {canBrowse && (
          <>
            <aside className="terminal-sidebar" aria-label="Edition overview">
              <Companies
                companies={companies}
                quotes={shownQuotes}
                now={now}
                selected={active}
                ticker={ticker}
                select={(s) => {
                  setTicker(s);
                  changeFilter();
                  if (window.matchMedia("(min-width:721px) and (max-width:980px)").matches)
                    window.scrollTo({ top: 0 });
                }}
              />
              {collected && (
                <Activity reports={visible} at={at} key={savedView ? "saved" : "all"} />
              )}
            </aside>
            {viewSheet ? (
              <dialog
                className="story-sheet"
                ref={sheetRef}
                aria-label="Selected story"
                onClick={(event) => {
                  if (
                    event.target === event.currentTarget &&
                    event.clientY < event.currentTarget.getBoundingClientRect().top
                  )
                    setSheet(false);
                }}
                onCancel={() => setSheet(false)}
              >
                {details}
              </dialog>
            ) : (
              <div className="details-slot">
                {details || (
                  <section className="term-panel wire-empty">
                    Select a headline to see the details.
                  </section>
                )}
              </div>
            )}
            {collected && (
              <PaneShortcuts
                onSearch={() => {
                  window.scrollTo({ top: 0 });
                  search.current?.focus({ preventScroll: true });
                  search.current?.select();
                }}
              />
            )}
          </>
        )}
      </div>
      <div className="key-strip">
        <div>
          <kbd>/</kbd> Search <kbd>↑</kbd>
          <kbd>↓</kbd> Select <kbd>D</kbd> Signals <kbd>T</kbd> Topics{" "}
          <kbd className="go-key">Enter</kbd> Open source <kbd>S</kbd> Save <kbd>R</kbd> Refresh{" "}
          <kbd>Esc</kbd> Reset
        </div>
        <span>
          {coverage && (
            <>
              {coverage.reports > feed.reports.length && !savedView && (
                <>
                  {feed.reports.length}/{coverage.reports} stories ·{" "}
                </>
              )}
              {coverage.collection_enabled
                ? NEWS_INTERVAL_MS / 60_000 + " min updates"
                : "Manual updates"}{" "}
              · 12h
            </>
          )}
        </span>
      </div>
    </>
  );
}
