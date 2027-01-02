import { liveTradesEnabled } from "@rarebird/api";
import MarketFeed from "@/components/market-feed";
import "./home.css";

export default function Home() {
  return (
    <main id="main" tabIndex={-1} className="shell wire">
      <MarketFeed localTrades={liveTradesEnabled()} />
    </main>
  );
}
