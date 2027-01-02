"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { CompanyMonitor, groupPublishers, PublisherMonitor } from "./research-monitor";
import Activity from "./terminal-activity";
import PaneShortcuts from "./pane-shortcuts";
import HeadlineTape from "./headline-tape";
import { Icon } from "./icons";
import { currentQuote, price, quoteIndex, MinuteMove, MinuteRange } from "./stock-observation";
import { usePublishedFeed } from "./use-published-feed";
import { wireState } from "./wire-status";
import { LastScreen } from "./last-screen";
import { PickupSummary, ReportTiming } from "./report-timing";
import { STOCKS, type Signal } from "@rarebird/contracts";
import { companies } from "@/lib/report-companies";

const label = { developing: "Early watch", market_move: "Measured move", news_watch: "News watch" };
const reportPage = 12;
const time = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";
const changeTone = (value: number | null) =>
  value === null || value === 0 ? undefined : value > 0 ? "gain" : "loss";
const signed = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
type StockResult = { beat_id: string; ticker: string; label: string };
export default function NewsDesk() {
  const [publisher, setPublisher] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<string | null>(null),
    [stock, setStock] = useState<string | null>(null);
  const [query, setQuery] = useState(""),
    [results, setResults] = useState<StockResult[]>([]),
    [searching, setSearching] = useState(false),
    [searchError, setSearchError] = useState("");
  const [copied, setCopied] = useState(false),
    [copyError, setCopyError] = useState("");
  const queryInput = useRef<HTMLInputElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    searchController = useRef<AbortController | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [limit, setLimit] = useState(reportPage);
  useEffect(() => {
    const screen = window.matchMedia("(max-width: 720px)");
    const resize = () => setMobile(screen.matches);
    resize();
    screen.addEventListener("change", resize);
    const symbol = new URLSearchParams(window.location.search).get("stock");
    if (symbol && /^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol)) {
      setStock(symbol);
      setQuery(symbol);
    }
    setInitialized(true);
    return () => {
      screen.removeEventListener("change", resize);
      searchController.current?.abort();
    };
  }, []);
  const wire = usePublishedFeed(stock, initialized);
  const status = wireState(wire);
  const { feed, loading, failed, now, refresh, available } = wire;
  const scopedQuote = stock
    ? [...quoteIndex(feed?.quotes ?? [], available, now).values()].find((q) => q.symbol === stock)
    : null;
  const signals = available.filter((s) => filter === "all" || s.kind === filter);
  const reports = useMemo(
    () => feed?.reports.filter((r) => Date.parse(r.published_at) + 12 * 3600_000 > now) ?? [],
    [feed, now],
  );
  const hasScores = reports.some((r) => Object.keys(r.scores).length > 0);
  const reportingOnly = !loading && reports.length > 0 && !available.length;
  const publishers = useMemo(
    () => (reportingOnly ? groupPublishers(reports) : []),
    [reportingOnly, reports],
  );
  const selectedSource = publishers.find((p) => p.name === publisher);
  const source = selectedSource?.name ?? "";
  const visibleReports = selectedSource?.stories ?? reports;
  // Only paginate the rendered rows. Keep counts, monitors and timing on the full selection.
  const reportRows = mobile ? visibleReports.slice(0, limit) : visibleReports;
  const edition = feed?.generated_at ? Date.parse(feed.generated_at) : now;
  const current = signals.find((s) => s.id === selected);
  function closeResearch() {
    setSelected(null);
    opener.current?.focus();
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable],dialog"))
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        queryInput.current?.focus();
        queryInput.current?.select();
      } else if (
        event.key === "Escape" &&
        selected &&
        event.target instanceof Element &&
        event.target.closest(".desk-main")
      ) {
        closeResearch();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected]);
  const pauseAction = wire.paused
    ? "Resume automatic news updates"
    : "Pause automatic news updates";
  function selectPublisher(name: string) {
    setPublisher(name);
    setLimit(reportPage);
    if (mobile) {
      const reports = document.getElementById("reports-heading");
      reports?.focus({ preventScroll: true });
      reports?.scrollIntoView({ block: "start" });
    }
  }
  function choose(symbol: string | null) {
    searchController.current?.abort();
    setSearching(false);
    setResults([]);
    setSearchError("");
    setQuery(symbol ?? "");
    setStock(symbol);
    setPublisher("");
    setLimit(reportPage);
    setSelected(null);
    setFilter("all");
    if (mobile) window.scrollTo({ top: 0 });
    window.history.replaceState(
      null,
      "",
      "/app" + (symbol ? "?stock=" + encodeURIComponent(symbol) : ""),
    );
  }
  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (mobile) queryInput.current?.blur();
    searchController.current?.abort();
    if (!query.trim()) {
      choose(null);
      return;
    }
    const controller = new AbortController();
    searchController.current = controller;
    setSearching(true);
    setSearchError("");
    setResults([]);
    try {
      const response = await fetch("/api/search?q=" + encodeURIComponent(query.trim()), {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("search_unavailable");
      const value = (await response.json()) as { stocks: StockResult[] };
      if (!value.stocks.length) setSearchError("No matching company in the stock catalog.");
      else if (
        value.stocks.length === 1 ||
        value.stocks[0]!.ticker.toLowerCase() === query.trim().toLowerCase()
      )
        choose(value.stocks[0]!.ticker);
      else setResults(value.stocks);
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        setSearchError("Company search is unavailable. Try again.");
    } finally {
      if (searchController.current === controller) setSearching(false);
    }
  }
  function open(signal: Signal, button: HTMLButtonElement) {
    opener.current = button;
    setSelected(signal.id);
    setCopied(false);
    setCopyError("");
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      if (mobile) heading.current?.closest("aside")?.scrollIntoView({ block: "start" });
      else heading.current?.scrollIntoView({ block: "nearest" });
    });
  }
  async function copy(signal: Signal) {
    setCopyError("");
    const url = window.location.origin + "/app?stock=" + encodeURIComponent(signal.ticker);
    const text = `${signal.ticker} · ${signal.headline}\n\n${signal.context}\n\n${signal.evidence[0]?.source} · ${signal.evidence[0]?.url}\nResearch in Newsbeat: ${url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopyError("Clipboard unavailable. You can copy the source link directly.");
    }
  }
  return (
    <>
      <div className="research-command">
        <div className="desk-heading">
          <h1>
            {stock ? (STOCKS.find((s) => s.ticker === stock)?.label ?? stock) : "Company research"}
          </h1>
          <form className="company-search command" role="search" onSubmit={search}>
            <label className="visually-hidden" htmlFor="company-query">
              Find a company or ticker
            </label>
            <span aria-hidden="true" className="prompt">
              &gt;
            </span>
            <input
              id="company-query"
              ref={queryInput}
              aria-keyshortcuts="/"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  searchController.current?.abort();
                  setSearching(false);
                  setQuery(stock ?? "");
                  setResults([]);
                  setSearchError("");
                  e.currentTarget.blur();
                }
              }}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Company or ticker"
              enterKeyHint="search"
              autoCorrect="off"
              spellCheck={false}
              maxLength={80}
              autoComplete="off"
            />
            <kbd aria-hidden>/</kbd>
            <button className="go" disabled={searching} type="submit">
              {searching ? "…" : "Find"}
            </button>
          </form>
        </div>
        <div className="desk-status" role="status">
          <span>
            <b data-live={status === "Live"}>{status}</b>
            {feed?.generated_at && (
              <time dateTime={feed.generated_at} title={time(feed.generated_at)}>
                {feed.generated_at.slice(11, 16)} UTC
              </time>
            )}
            {feed?.coverage.collection_enabled && (
              <button
                type="button"
                className="desk-refresh"
                aria-label={pauseAction}
                title={pauseAction}
                onClick={wire.togglePause}
              >
                <Icon name={wire.paused ? "play" : "pause"} size={14} />
              </button>
            )}
            <button
              className="desk-refresh"
              title="Check for a newer edition"
              disabled={loading || wire.refreshing || wire.offline}
              onClick={() => {
                setSelected(null);
                refresh();
              }}
              aria-label="Refresh saved snapshot"
            >
              {mobile ? <Icon name="refresh" /> : "Refresh"}
            </button>
          </span>
          {feed && (
            <span>
              {feed.coverage.collection_enabled ? "Checks every minute" : "Manual collection"}
              {feed.coverage.scoring_enabled ? " · AI scoring enabled" : " · AI scoring off"}
            </span>
          )}
        </div>
      </div>
      {results.length > 0 && (
        <div className="search-results" aria-label="Company results">
          {results.map((s) => (
            <button key={s.beat_id} onClick={() => choose(s.ticker)}>
              <strong>{s.ticker}</strong> {s.label}
            </button>
          ))}
        </div>
      )}
      {searchError && (
        <p role="alert" className="inline-alert">
          {searchError}
        </p>
      )}
      <div className="screen-strip">
        <PickupSummary reports={visibleReports} at={edition} />
        {!stock && !source && feed?.coverage.price_check && (
          <LastScreen check={feed.coverage.price_check} now={now} />
        )}
      </div>
      {reportingOnly && <HeadlineTape reports={visibleReports} />}
      <div className="filter-tabs" hidden={reportingOnly} role="group" aria-label="Filter signals">
        {[
          ["all", "All signals", "All"],
          ["developing", "Early watches", "Early"],
          ["market_move", "Measured moves", "Moves"],
          ["news_watch", "News watches", "News"],
        ].map(([value, name, short]) => (
          <button
            key={value}
            aria-label={name}
            aria-pressed={filter === value}
            onClick={() => {
              setSelected(null);
              setFilter(value!);
            }}
          >
            {mobile ? short : name}
          </button>
        ))}
      </div>
      {stock && (
        <div className="stock-scope">
          <span>
            Company focus <strong>{stock}</strong>
            {scopedQuote && (
              <>
                {" "}
                · {price(scopedQuote)}{" "}
                {currentQuote(scopedQuote, now) && <MinuteMove quote={scopedQuote} />} ·{" "}
                {currentQuote(scopedQuote, now) ? "Observed" : "Last observed"}{" "}
                {time(scopedQuote.observed_at)} · Alpaca {scopedQuote.feed.toUpperCase()}
              </>
            )}
          </span>
          <button aria-label="Show all companies" onClick={() => choose(null)}>
            {mobile ? "All companies ×" : "Show all companies ×"}
          </button>
        </div>
      )}
      <div className="desk-layout" hidden={reportingOnly}>
        <section className="signal-list" aria-labelledby="signals-heading" aria-busy={loading}>
          <div className="list-heading">
            <h2 id="signals-heading">
              <span aria-hidden="true">01 / </span>Market attention
            </h2>
            <span>
              {signals.length} {signals.length === 1 ? "finding" : "findings"}
            </span>
          </div>
          {loading ? (
            <div className="desk-empty">
              <h3>Loading reports…</h3>
            </div>
          ) : failed && !feed ? (
            <div className="desk-empty">
              <h3>The snapshot could not be read.</h3>
              <p>Refresh to try the saved feed again.</p>
            </div>
          ) : signals.length === 0 ? (
            <div className="desk-empty">
              <h3>
                {feed?.generated_at
                  ? "No current signals in this view."
                  : "No published reports yet."}
              </h3>
              <p>
                {!feed?.coverage.collection_enabled
                  ? "An editor publishes each edition manually. Refresh to check for a new one."
                  : !feed.coverage.scoring_enabled
                    ? "AI scoring is off. New headlines appear automatically."
                    : "A signal needs accepted company evidence. Missing scores or market observations are shown as gaps."}
              </p>
              <a href="/developers#example">See a sample signal →</a>
            </div>
          ) : (
            signals.map((signal) => (
              <button
                className="signal-card"
                key={signal.id}
                aria-pressed={selected === signal.id}
                onClick={(event) => open(signal, event.currentTarget)}
              >
                <div className="signal-top">
                  <span className="company-id">
                    <strong>{signal.ticker}</strong>
                    <span>{signal.company}</span>
                  </span>
                  <span className={`signal-kind ${signal.kind}`}>{label[signal.kind]}</span>
                </div>
                <h3>{signal.headline}</h3>
                <div className="signal-bottom">
                  <span>
                    {signal.catalyst} · {signal.evidence[0]?.source}
                  </span>
                  <time dateTime={signal.published_at}>{time(signal.published_at)}</time>
                </div>
                <div className="signal-foot">
                  <span className={`direction ${signal.direction}`}>
                    {signal.direction === "mixed"
                      ? "Mixed / uncertain"
                      : signal.direction === "favorable"
                        ? "Favorable development"
                        : "Adverse development"}
                  </span>
                  <span>
                    Inspect evidence <span aria-hidden="true">↗</span>
                  </span>
                </div>
              </button>
            ))
          )}
        </section>
        <aside
          className="research-panel"
          data-open={current ? "true" : "false"}
          aria-labelledby="research-title"
        >
          {current ? (
            <>
              <div className="panel-top">
                <span>
                  <span aria-hidden="true">02 / </span>Research view
                </span>
                <button
                  onClick={closeResearch}
                  aria-label="Close research view"
                  aria-keyshortcuts="Escape"
                >
                  {mobile ? "Close ×" : "Esc ×"}
                </button>
              </div>
              <h2 id="research-title" ref={heading} tabIndex={-1}>
                {current.ticker}
                <span>{current.company}</span>
              </h2>
              <p className={`signal-kind ${current.kind}`}>{label[current.kind]}</p>
              <h3 className="detail-headline">{current.headline}</h3>
              <p className="detail-context">{current.context}</p>
              <div className="market-observation">
                <p className="eyebrow">Market observation</p>
                {current.market.quote ? (
                  <>
                    <div className="observation-value">
                      <strong>{price(current.market.quote)}</strong>
                      {currentQuote(current.market.quote, now) && (
                        <MinuteMove quote={current.market.quote} />
                      )}
                      {current.market.reaction_percent !== null && current.market.baseline_price ? (
                        <span>
                          Pre-report{" "}
                          {price({ ...current.market.quote, price: current.market.baseline_price })}
                        </span>
                      ) : (
                        current.market.quote.change_percent !== null && (
                          <span className={changeTone(current.market.quote.change_percent)}>
                            {signed(current.market.quote.change_percent)} vs prior close
                          </span>
                        )
                      )}
                    </div>
                    <p>
                      {currentQuote(current.market.quote, now)
                        ? "Current observation"
                        : "Last available observation"}{" "}
                      · {time(current.market.quote.observed_at)}
                    </p>
                    <p>
                      Alpaca · {current.market.quote.feed.toUpperCase()} ·{" "}
                      {current.market.quote.kind.replaceAll("_", " ")}
                    </p>
                    {currentQuote(current.market.quote, now) && (
                      <MinuteRange quote={current.market.quote} />
                    )}
                    {current.market.reaction_percent !== null && (
                      <p>
                        Measured reaction{" "}
                        <span className={changeTone(current.market.reaction_percent)}>
                          {signed(current.market.reaction_percent)}
                        </span>
                        <br />
                        {time(current.market.reaction_start!)} →{" "}
                        {time(current.market.reaction_end!)}
                        {current.market.peak_abs_percent !== undefined && (
                          <>
                            <br />
                            Largest observed move {current.market.peak_abs_percent.toFixed(2)}%
                          </>
                        )}
                      </p>
                    )}
                  </>
                ) : (
                  <p>
                    A current stock measurement is unavailable. The news evidence stands on its own.
                  </p>
                )}
              </div>
              <div className="evidence-list">
                <p className="eyebrow">Original reporting</p>
                {current.evidence.map((report) => (
                  <a href={report.url} target="_blank" rel="noreferrer" key={report.id}>
                    <span>
                      {report.source} <span aria-hidden="true">↗</span>
                    </span>
                    <strong>{report.title}</strong>
                    <ReportTiming
                      report={report}
                      reviewed={report.scores[current.beat_id]?.scored_at}
                    />
                  </a>
                ))}
              </div>
              <details className="score-details">
                <summary>TypeSafe AI judgments</summary>
                <p>Semantic evidence ratings, from 0 to 1.</p>
                <dl>
                  {(
                    [
                      ["identity", "Company identity"],
                      ["relevance", "Relevance"],
                      ["novelty", "Novelty"],
                      ["materiality", "Materiality"],
                      ["favorable", "Favorable development"],
                      ["adverse", "Adverse development"],
                    ] as const
                  ).map(([key, name]) => (
                    <div key={key}>
                      <dt>{name}</dt>
                      <dd>{current.judgment[key].toFixed(2)}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  {current.judgment.model} · {time(current.judgment.scored_at)}
                </p>
                <small className="request-hash">Request {current.judgment.request_hash}</small>
              </details>
              <button className="secondary-button copy-button" onClick={() => copy(current)}>
                {copied ? "Evidence copied ✓" : "Copy finding & source ↗"}
              </button>
              <p role="status" className="copy-status">
                {copyError || (copied ? "Includes the source and research link." : "")}
              </p>
            </>
          ) : (
            <>
              <h2 id="research-title" className="panel-top">
                <span>
                  <span aria-hidden="true">02 / </span>Evidence
                </span>
              </h2>
              <p className="panel-intro">
                Select a finding to compare the original reporting with any stock observations from
                before and after publication.
              </p>
              <a className="text-button" href="/about">
                Read the methodology →
              </a>
            </>
          )}
        </aside>
      </div>
      <div className={reportingOnly ? "research-workspace" : undefined}>
        <section className="raw-reports" aria-labelledby="reports-heading">
          <div className="term-bar">
            <span className="pane-id" aria-hidden>
              {reportingOnly ? "01" : "03"}
            </span>
            <h2 id="reports-heading" tabIndex={-1}>
              Collected reporting
            </h2>
            <span className="terminal-hint">
              {visibleReports.length} {visibleReports.length === 1 ? "report" : "reports"} · 12h
              {reports.length > 0 && !hasScores && (
                <>
                  {" "}
                  · <span>Unscored</span>
                </>
              )}
            </span>
          </div>
          {source && (
            <button className="publisher-focus" onClick={() => selectPublisher("")}>
              {source} ×
            </button>
          )}
          {visibleReports.length ? (
            <div className="monitor-scroll">
              <table className="report-table" aria-labelledby="reports-heading">
                <thead>
                  <tr>
                    <th scope="col" className="report-time">
                      Time UTC
                    </th>
                    <th scope="col" className="report-company">
                      Ticker
                    </th>
                    <th scope="col">Headline</th>
                    <th scope="col" className="report-publisher">
                      Publisher
                    </th>
                    {hasScores && (
                      <th scope="col" className="report-state">
                        AI review
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {reportRows.map((report) => (
                    <tr key={report.id}>
                      <td className="report-time">
                        <time dateTime={report.published_at} title={time(report.published_at)}>
                          <span>
                            {report.published_at.slice(11, 19)}
                            <span className="mobile-zone"> UTC</span>
                          </span>
                          <small>
                            {new Date(report.published_at).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              timeZone: "UTC",
                            })}
                          </small>
                        </time>
                      </td>
                      <td className="report-company">
                        {report.candidates.map((id) => {
                          const company = companies.get(id);
                          return (
                            company && (
                              <button
                                type="button"
                                key={id}
                                aria-label={company.ticker}
                                title={"Filter by " + company.label}
                                aria-pressed={stock === company.ticker}
                                onClick={() =>
                                  choose(stock === company.ticker ? null : company.ticker)
                                }
                              >
                                <strong>{company.ticker}</strong>
                              </button>
                            )
                          );
                        })}
                      </td>
                      <td className="research-headline">
                        {report.developing_news && (
                          <span className="wire-developing">Developing</span>
                        )}
                        <a href={report.url} target="_blank" rel="noreferrer">
                          {report.title}
                          {"\u00a0"}
                          <Icon name="external" size={14} />
                        </a>
                        {report.also_reported_by?.length ? (
                          <details className="research-coverage">
                            <summary>Also reported by ({report.also_reported_by.length})</summary>
                            {report.also_reported_by.map((copy) => (
                              <a
                                key={copy.source + copy.url}
                                href={copy.url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={
                                  copy.source + " · " + time(copy.published_at) + " · " + copy.title
                                }
                                title={copy.title}
                              >
                                <time dateTime={copy.published_at}>{time(copy.published_at)}</time>
                                <span>
                                  {copy.source} <Icon name="external" size={12} />
                                </span>
                              </a>
                            ))}
                          </details>
                        ) : null}
                      </td>
                      <td className="report-publisher">{report.source}</td>
                      {hasScores && (
                        <td className="report-state">
                          {Object.keys(report.scores).length ? "Scored" : "Unscored"}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {reportRows.length < visibleReports.length && (
                <button className="more-stories" onClick={() => setLimit(limit + reportPage)}>
                  Show more reports · {reportRows.length}/{visibleReports.length}{" "}
                  <Icon name="down" />
                </button>
              )}
            </div>
          ) : (
            <p className="no-report">
              {loading
                ? "Reading the collection…"
                : "No reporting within the current evidence window."}
            </p>
          )}
        </section>
        {reportingOnly && (
          <>
            <Activity reports={visibleReports} at={edition} pane="02" />
            <CompanyMonitor reports={visibleReports} at={edition} choose={choose} stock={stock} />
            <PublisherMonitor rows={publishers} source={source} onChange={selectPublisher} />
            <PaneShortcuts research />
          </>
        )}
      </div>
      {feed && (
        <section className="desk-coverage" aria-label="Collection coverage">
          <dl>
            <div>
              <dt>Source checks</dt>
              <dd
                className={
                  feed.coverage.sources_ok < feed.coverage.source_checks ? "loss" : undefined
                }
              >
                {feed.coverage.sources_ok}/{feed.coverage.source_checks}
              </dd>
            </div>
            <div>
              <dt>Quotes</dt>
              <dd>{feed.coverage.quotes}</dd>
            </div>
            <div>
              <dt>AI scored</dt>
              <dd>{feed.coverage.scored_matches}</dd>
            </div>
            <div>
              <dt>Unrated</dt>
              <dd>{feed.coverage.pending_matches}</dd>
            </div>
          </dl>
          <details className="coverage-details">
            <summary>Collection coverage & limits</summary>
            <p>
              {feed.coverage.scoring === "disabled" && feed.coverage.scoring_enabled
                ? "No AI review in this batch."
                : "AI scoring · " + feed.coverage.scoring + "."}{" "}
              Scored and unrated counts refer to company matches.
            </p>
            {feed.coverage.reports > feed.reports.length && (
              <p>
                This edition includes {feed.reports.length} of {feed.coverage.reports} reports.
                Developing news appears first. Other publishers covering the same story are listed
                under its headline.
              </p>
            )}
            {feed.coverage.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            <p>
              Evidence expires after twelve hours. Refresh reads saved data and does not run
              collection or AI analysis.
            </p>
          </details>
        </section>
      )}
    </>
  );
}
