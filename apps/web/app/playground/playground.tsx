"use client";

import { useState } from "react";
import { STOCKS } from "@rarebird/contracts";
import { matchStocks } from "@rarebird/api/matcher";

type Example = { headline: string; expected: string[] };

const symbols = new Set(STOCKS.map(({ ticker }) => ticker));

function CaseBuilder({ headline, actual }: { headline: string; actual: string[] }) {
  const [input, setInput] = useState("");
  const raw = input.trim().toUpperCase();
  const expected = raw === "NONE" ? [] : raw.split(/[,\s]+/).filter(Boolean);
  const unknown = expected.find((ticker) => !symbols.has(ticker));
  const same =
    expected.length === actual.length && expected.every((ticker) => actual.includes(ticker));

  function help() {
    if (!expected.length && raw !== "NONE")
      return "Enter the tickers you expect or choose No stock.";
    if (expected.length > 4) return "The matcher returns up to four tickers.";
    if (new Set(expected).size !== expected.length) return "List each ticker once.";
    if (unknown) return `Unknown ticker ${unknown}. Check the stock symbol.`;
  }
  const hint = help();
  const draft = same
    ? JSON.stringify({ headline, expected })
    : [
        "Fictional headline",
        headline,
        "",
        "Expected tickers",
        expected.join(", ") || "None",
        "",
        "Observed tickers",
        actual.join(", ") || "None",
      ].join("\n");

  return (
    <div className="lab-case">
      <label className="lab-caption" htmlFor="expected">
        Expected tickers <span aria-hidden="true">Build a test</span>
      </label>
      <div className="lab-answer">
        <input
          id="expected"
          placeholder="MSFT, NVDA"
          spellCheck={false}
          autoComplete="off"
          maxLength={70}
          value={input}
          onChange={(event) => setInput(event.target.value)}
        />
        <button type="button" onClick={() => setInput("None")}>
          No stock
        </button>
      </div>
      <p role="status" aria-label="Test result">
        {hint ??
          (same
            ? "Matches. Put a comma after the last example on GitHub and paste your test before the closing ]."
            : "Mismatch. Paste this report into the GitHub issue form.")}
      </p>
      {!hint && <Draft key={draft} text={draft} test={same} />}
    </div>
  );
}

function Draft({ text, test }: { text: string; test: boolean }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied");
    } catch {
      setStatus("Select the text above and copy it manually.");
    }
  }

  return (
    <>
      <textarea
        readOnly
        aria-label={test ? "Test JSON" : "Mismatch report"}
        rows={test ? 3 : 8}
        value={text}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="lab-answer">
        <button type="button" onClick={copy}>
          {test ? "Copy test" : "Copy report"}
        </button>
        <a
          href={
            test
              ? "https://github.com/thepeternemec/newsbeat/edit/main/examples/headlines.json"
              : "https://github.com/thepeternemec/newsbeat/issues/new?template=headline_example.yml"
          }
        >
          {test ? "Edit examples ↗" : "Open issue form ↗"}
        </a>
        <span role="status">{status}</span>
      </div>
    </>
  );
}

export function HeadlineLab({ examples }: { examples: Example[] }) {
  const [text, setText] = useState(examples[0].headline);
  const [matches, setMatches] = useState(() => matchStocks(text));
  const [submitted, setSubmitted] = useState(true);

  function run(headline: string) {
    setText(headline);
    setMatches(matchStocks(headline.trim()));
    setSubmitted(true);
  }

  return (
    <section aria-labelledby="match-title">
      <h2 id="match-title">01 / Match a headline</h2>
      <p>
        Try a fictional headline. Compare the result with your own tickers to make a test or report
        a mix-up. Your draft stays in this browser.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(text);
        }}
      >
        <label className="lab-caption" htmlFor="headline">
          Headline <span>12–500 characters</span>
        </label>
        <textarea
          id="headline"
          spellCheck={false}
          value={text}
          minLength={12}
          maxLength={500}
          required
          rows={2}
          onChange={(event) => {
            setText(event.target.value);
            setSubmitted(false);
          }}
        />
        <div className="lab-answer">
          <button type="submit" disabled={text.trim().length < 12}>
            Match headline
          </button>
          <div role="status" aria-label="Company matches">
            {!submitted
              ? text.trim().length < 12
                ? "Type at least 12 characters"
                : "Ready to test"
              : matches.length === 0
                ? "No company match"
                : matches.map(({ ticker, label }) => (
                    <div key={ticker}>
                      <strong>{ticker}</strong> · {label}
                    </div>
                  ))}
          </div>
        </div>
      </form>
      {submitted &&
        (examples.some(({ headline }) => headline.toLowerCase() === text.trim().toLowerCase()) ? (
          <p className="lab-known">
            Already in the examples. Change the headline to try a new case.
          </p>
        ) : (
          <CaseBuilder
            key={text}
            headline={text.trim()}
            actual={matches.map((stock) => stock.ticker)}
          />
        ))}
      <div className="lab-caption">
        Try an example <span>Expected</span>
      </div>
      <div className="lab-list">
        {examples.map(({ headline, expected }) => (
          <button
            type="button"
            key={headline}
            aria-pressed={submitted && headline === text}
            onClick={() => run(headline)}
          >
            <span>{headline}</span>
            <span>{expected.join(", ") || "None"}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

type Scenario = {
  id: string;
  label: string;
  headline: string;
  kind: string;
  reaction: number | null;
  explanation: string;
};

const labels: Record<string, string> = {
  developing: "Early watch",
  market_move: "Market move",
  news_watch: "News watch",
};

export function SignalLab({ examples }: { examples: Scenario[] }) {
  const [selected, select] = useState(examples[0]);
  return (
    <section aria-labelledby="signal-title">
      <h2 id="signal-title">02 / Compare signals</h2>
      <p>
        One NVIDIA story, five scenarios. Pick a row to see how price history and news freshness
        affect the signal.
      </p>
      <div className="lab-caption">
        Sample story <span>NVDA · 14:20 UTC</span>
      </div>
      <div className="lab-story">{selected.headline}</div>
      <div className="lab-caption lab-scenarios">
        <span>Scenario</span>
        <span>Change</span>
        <span>Signal</span>
      </div>
      <div className="lab-list">
        {examples.map((scenario) => {
          const { reaction, kind, id, label } = scenario;
          return (
            <button
              type="button"
              className="lab-scenarios"
              key={id}
              aria-pressed={id === selected.id}
              onClick={() => select(scenario)}
            >
              <span>{label}</span>
              <span className={reaction === null ? "" : reaction < 0 ? "lab-down" : "lab-up"}>
                {reaction === null
                  ? "Unknown"
                  : (reaction > 0 ? "+" : "") + reaction.toFixed(2) + "%"}
              </span>
              <span>{labels[kind]}</span>
            </button>
          );
        })}
      </div>
      <div className="lab-reason" role="status" aria-label="Signal explanation">
        <strong>{labels[selected.kind]}</strong>
        <p>{selected.explanation}</p>
        <p className="lab-replay">
          Replay after <a href="https://github.com/thepeternemec/newsbeat#quickstart">setup</a>
        </p>
        <code>npm run demo -- --scenario {selected.id}</code>
      </div>
      <p>
        <a href="https://github.com/thepeternemec/newsbeat/blob/main/examples/news-to-signal.mjs">
          View the example code ↗
        </a>
      </p>
    </section>
  );
}
