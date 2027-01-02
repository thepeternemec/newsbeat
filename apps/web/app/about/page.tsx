import { MINUTE_QUOTE_FRESH_MS } from "@rarebird/contracts";
import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import "./about.css";

export const metadata: Metadata = {
  title: "How NewsBeat works",
  description:
    "How NewsBeat matches company headlines to U.S. stocks and measures market reactions.",
  alternates: { canonical: "/about" },
};

export default function About() {
  return (
    <main id="main" className="shell method">
      <header className="method-head">
        <h1>How NewsBeat works</h1>
        <details className="method-index">
          <summary>Sections</summary>
          <ol>
            <li>
              <a href="#news-feed">News feed</a>
            </li>
            <li>
              <a href="#research-signals">Research signals</a>
            </li>
            <li>
              <a href="#prices">Price comparison</a>
            </li>
            <li>
              <a href="#keys">Terminal keys</a>
            </li>
            <li>
              <a href="#edition">Edition settings</a>
            </li>
            <li>
              <a href="#checks">Evidence checks</a>
            </li>
            <li>
              <a href="#story">Why we built a terminal</a>
            </li>
          </ol>
        </details>
        <div>
          <a href="/">
            Market news <Icon name="arrow" size={14} />
          </a>
          <a href="/app">
            Research <Icon name="arrow" size={14} />
          </a>
          <a href="/developers">
            Feed API <Icon name="arrow" size={14} />
          </a>
        </div>
      </header>
      <div className="method-grid">
        <div>
          <section id="news-feed">
            <h2>
              <span aria-hidden>01 /</span> News feed
            </h2>
            <dl>
              <div>
                <dt>Source</dt>
                <dd>
                  Google News, SEC filings and publisher feeds. Select a headline to inspect it,
                  then use Open source to read the report.
                </dd>
              </div>
              <div>
                <dt>Developing news</dt>
                <dd>
                  Recent filings and company updates such as recalls, deals and guidance changes
                  lead the wire for 90 minutes from publication. This label describes the news. It
                  does not confirm a price reaction.
                </dd>
              </div>
              <div>
                <dt>News signals</dt>
                <dd>
                  Choose a ticker in the signal strip to inspect its story. Select News signals to
                  show only developments from the past 90 minutes. The Dev column ranks companies by
                  those stories.
                </dd>
              </div>
              <div>
                <dt>Hot topics</dt>
                <dd>
                  Headline keywords identify one main topic per story when possible. Counts cover
                  distinct stories in your filtered edition during the three hours before the
                  snapshot. Each bar spans 30 minutes, with the newest on the right.
                </dd>
              </div>
              <div>
                <dt>Coverage</dt>
                <dd>
                  When publishers report the same event, open the story to compare their sources.
                  Changes to the terms or outcome can appear as separate updates.
                </dd>
              </div>
              <div>
                <dt>News pickup</dt>
                <dd>
                  Pickup is the time between the publisher’s timestamp and the first collection that
                  found the story. The median covers visible stories published in the hour ending at
                  the edition time. The count beside it shows how many took under two minutes.
                  Select News signals to measure developing stories alone. NewsBeat checks one
                  source per minute. Publishers and search indexes can post stories later. Each
                  grouped story counts once. Inconsistent timestamps are excluded. All times are
                  UTC.
                </dd>
              </div>
              <div>
                <dt>Ticker</dt>
                <dd>
                  NewsBeat matches company names and symbols, then groups duplicate reports. Check
                  the original source if a match looks wrong.
                </dd>
              </div>
            </dl>
          </section>
          <section id="research-signals">
            <h2>
              <span aria-hidden>02 /</span> Research signals
            </h2>
            <p>These labels apply only to reports that pass all three evidence checks.</p>
            <dl>
              <div>
                <dt>Early watch</dt>
                <dd>
                  News under an hour old with a novelty score of at least 0.65. The observed highs
                  and lows stayed within 0.35% of the last close before publication. A sharp move
                  that reverses rules it out. Select Early watches to see current matches. Open the
                  last screen for batch counts and reasons other stories missed the cut. The
                  TypeSafe AI timestamp records the review. Later price changes can happen for
                  unrelated reasons.
                </dd>
              </div>
              <div>
                <dt>Measured move</dt>
                <dd>The stock rose or fell by at least 0.50% from the pre-report price.</dd>
              </div>
              <div>
                <dt>News watch</dt>
                <dd>
                  Other qualifying reports, including those without a comparable pair of quotes.
                </dd>
              </div>
            </dl>
          </section>
          <section id="prices">
            <h2>
              <span aria-hidden>03 /</span> Price comparison
            </h2>
            <dl>
              <div>
                <dt>Stock prices</dt>
                <dd>
                  Select a price to filter headlines or choose Prices in the company monitor to rank
                  the largest one-minute moves. The tape uses Alpaca observations for stocks with
                  developing news. IEX covers one exchange. Times are UTC.
                </dd>
              </div>
              <div>
                <dt>One-minute move</dt>
                <dd>
                  The percentage compares consecutive minute closes. A gap leaves it blank. The
                  range marks the close between that minute’s low and high. Older prices appear as
                  last observations.
                </dd>
              </div>
              <div>
                <dt>Baseline</dt>
                <dd>
                  The last one-minute close at or before publication, up to three minutes earlier.
                </dd>
              </div>
              <div>
                <dt>Follow-up</dt>
                <dd>
                  An early watch needs a full minute of trading after discovery. The latest close
                  must be less than {MINUTE_QUOTE_FRESH_MS / 60_000} minutes old.
                </dd>
              </div>
              <div>
                <dt>Missing quote</dt>
                <dd>Without both observations, the market reaction is unknown.</dd>
              </div>
            </dl>
            <p>Timing alone cannot establish that the story caused the move.</p>
          </section>
          <section id="keys">
            <h2>
              <span aria-hidden>04 /</span> Terminal keys
            </h2>
            <dl>
              <div>
                <dt>1 · 2 · 3 · 4</dt>
                <dd>Switch to News, Research, Saved or API. Press ? for this guide.</dd>
              </div>
              <div>
                <dt>/</dt>
                <dd>
                  Search by company, ticker, publisher or headline. Prefix a ticker with $ for an
                  exact match.
                </dd>
              </div>
              <div>
                <dt>↑ · ↓</dt>
                <dd>
                  Select a report. Press Enter to open its source. On a phone, tap the headline for
                  details.
                </dd>
              </div>
              <div>
                <dt>D · T</dt>
                <dd>
                  Jump to news signals or hot topics. Move left or right and press Enter to select.
                </dd>
              </div>
              <div>
                <dt>S · R · Esc</dt>
                <dd>Save or unsave the selected story, refresh the batch or clear the filters.</dd>
              </div>
            </dl>
          </section>
        </div>
        <div className="method-facts">
          <section id="edition">
            <h2>
              <span aria-hidden>05 /</span> Edition settings
            </h2>
            <dl>
              <div>
                <dt>Coverage</dt>
                <dd>U.S. stocks</dd>
              </div>
              <div>
                <dt>Companies in directory</dt>
                <dd>1,528</dd>
              </div>
              <div>
                <dt>Story window</dt>
                <dd>12 hours</dd>
              </div>
              <div>
                <dt>Time zone</dt>
                <dd>UTC</dd>
              </div>
              <div>
                <dt>Scheduled news checks</dt>
                <dd>Every minute · rotating sources</dd>
              </div>
            </dl>
            <p>
              The terminal checks for new editions once a minute while the tab is visible. Use the
              pause button to stop or resume updates. The green new count filters to stories first
              seen in the latest edition. Select a scrolling headline to open it. Saved stories
              expire 12 hours after publication.
            </p>
          </section>
          <section id="checks">
            <h2>
              <span aria-hidden>06 /</span> Evidence checks
            </h2>
            <p>
              On weekdays from 9:30 a.m. to 4 p.m. New York time, NewsBeat checks prices every
              minute for stocks with qualifying developments from the past hour. One Alpaca request
              covers the selected stocks. If none qualify, NewsBeat skips the request. TypeSafe AI
              reviews a limited number of stories where prices stayed quiet. These are the minimum
              scores for a signal.
            </p>
            <dl>
              <div>
                <dt>Company identity</dt>
                <dd>0.90</dd>
              </div>
              <div>
                <dt>Relevance</dt>
                <dd>0.65</dd>
              </div>
              <div>
                <dt>Materiality</dt>
                <dd>0.40</dd>
              </div>
            </dl>
            <p>Scores describe the reporting. They do not predict returns.</p>
          </section>
          <section id="story" aria-labelledby="story-title">
            <h2 id="story-title">
              <span aria-hidden>07 /</span> Why we built a terminal
            </h2>
            <p>
              It’s the opening bell. Four headlines repeat the same earnings numbers. The fifth says
              the company just cut its outlook. That fifth headline is why we built NewsBeat.
            </p>
            <p>
              NewsBeat started as a feed of links to original reporting. As the feed grew, we wanted
              to see the new detail, the ticker and the stock’s reaction on one screen.
            </p>
            <p>
              We love how the Bloomberg Terminal lets traders scan a busy screen without losing
              their bearings. That idea inspired our compact rows, consistent columns and keyboard
              shortcuts. Our thanks to the team at Bloomberg.
            </p>
            <p>
              NewsBeat is independent of Bloomberg, which does not sponsor or endorse the project.
              Bloomberg and Bloomberg Terminal are trademarks of Bloomberg Finance L.P. or its
              subsidiaries.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
