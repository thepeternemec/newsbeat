import type { Metadata } from "next";
import { createSignalExamples } from "../../../../examples/news-to-signal.mjs";
import headlines from "../../../../examples/headlines.json";
import { HeadlineLab, SignalLab } from "./playground";
import "./playground.css";

export const metadata: Metadata = {
  title: "Playground",
  description:
    "Test a headline against the NewsBeat company matcher and compare five fictional stock news scenarios.",
  alternates: { canonical: "/playground" },
};

const repo = "https://github.com/thepeternemec/newsbeat";

export default function Playground() {
  return (
    <main id="main" className="shell playground">
      <header>
        <h1>NewsBeat playground</h1>
        <p>Fictional data · No sign-in or API keys</p>
        <a className="lab-jump" href="#signal-title">
          Signals ↓
        </a>
      </header>
      <HeadlineLab examples={headlines} />
      <SignalLab examples={createSignalExamples()} />
      <section className="lab-contribute" aria-labelledby="contribute-title">
        <h2 id="contribute-title">Help improve NewsBeat</h2>
        <p>
          A useful example shows where one word changes the match. Tell us what makes yours tricky.
          GitHub issues and tests are public, so only share fictional headlines.
        </p>
        <div>
          <a href={repo + "/issues/new?template=headline_example.yml"}>Report a mismatch ↗</a>
          <a href={repo + "/edit/main/examples/headlines.json"}>Add a test ↗</a>
          <a href="https://github.com/thepeternemec/newsbeat/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22%20no%3Aassignee%20-linked%3Apr">
            Find a first issue ↗
          </a>
          <a href={repo + "/discussions"}>Ask a question ↗</a>
        </div>
      </section>
    </main>
  );
}
