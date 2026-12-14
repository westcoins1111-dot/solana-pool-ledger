# Solana Pool Ledger

A market research dashboard for writers and analysts covering Solana DEXs. Choose a token pair to see which venues handle a larger share of its trading than of its reserves. Inspect the underlying pool addresses, test a price band, then copy a dated research note or export the evidence.

[Open Pool Ledger](https://westcoins1111-dot.github.io/solana-pool-ledger/)

![SOL and USDC overview with a venue finding, reference price and sample totals](docs/overview.png)

## A finding you can reproduce

The [two-capture study](https://westcoins1111-dot.github.io/solana-pool-ledger/#study) follows one Orca pool through two overlapping rolling windows. Its share was 52.5% in both page-one SOL/USDC samples (14 and 15 eligible pools). After removing the same address and recalculating both denominators, HumidiFi had the largest venue gap at +25.4 and +23.6 percentage points. Run `node study.mjs` to regenerate the [shareable chart](docs/sol-usdc-study.svg) from every dated JSON in `data/snapshots/`. The pool address remains fixed if the market leader changes.

In the **13 December 2026, 20:42 UTC** snapshot, 14 of the first 20 SOL/USDC search results qualified. Together they accounted for $76.14 million in reported 24h volume and $40.60 million in reserves. One Orca pool accounted for 52.5% of sampled volume. Excluding it moves HumidiFi to the top of the remaining venues by volume share minus reserve share (+25.4 percentage points). In the full sample, Orca had 52.5% of the volume and 35.1% of the reserves, a gap of +17.4 percentage points. These figures describe this sample at collection time. A fresh query can change the result. [Inspect the saved observations](data/snapshots/2026-12-13T20-42-52-826Z.json).

A different question arises in JUP/SOL. All six eligible pool marks were roughly 25 basis points below the USD-derived reference in the saved snapshot. Changing the band from ±25 bp to ±10 bp moved the share of volume belonging to in-band pools from 100% to 0%. Independent market and pool timestamps matter when interpreting small price differences. [Explore JUP/SOL at ±10 bp](https://westcoins1111-dot.github.io/solana-pool-ledger/?pair=JUP-SOL&band=10&snapshot=2026-12-13T20-42-52-826Z).

![Venue comparison and price-band controls for Jupiter against SOL](docs/comparison.png)

## Run locally

Use Python 3 to serve the static directory from a local HTTP origin.

```sh
git clone https://github.com/westcoins1111-dot/solana-pool-ledger.git
cd solana-pool-ledger
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000` in a modern browser. The bundled snapshot works immediately. **Refresh data** requests all four markets and replaces the current view after all providers succeed. A failed refresh leaves the displayed snapshot and its date intact. Published notes link to a dated archive. Browser refreshes are local observations. Attach the **full evidence JSON** to a live note to share its exact inputs, pair and band. The CSV follows the visible table filter.

To replace the shipped snapshot and check the calculations, use Node.js 22 or newer in the repository root. The builder writes to a temporary file first and renames it only after every pair has been collected.

```sh
node refresh.mjs
node --test
```

No package installation, wallet, API key or environment variable is required. [Environment example](.env.example).

## How CoinGecko API is used

A single CoinGecko markets request retrieves the USD price, market update time, 24h price change and seven-day USD price history for the five reference assets. The reference for a pair is the base asset's USD price divided by the quote asset's USD price. Each pool's signed difference in basis points is 10,000 times (pool mark / reference − 1). The sparkline shows the base asset's USD market history. [CoinGecko markets endpoint](https://docs.coingecko.com/reference/coins-markets).

GeckoTerminal's public API supplies the pool addresses, DEX identifiers, 24h volumes, USD reserves, mint relationships and relative token prices. The displayed venue shares divide each venue's totals by those of all eligible pools for the selected pair. The price band classifies each pool by its current mark and weights it by its reported 24h volume. It measures neither past trade execution prices nor arbitrage profitability. [GeckoTerminal API](https://api.geckoterminal.com/docs/index.html).

## How Solana is used

Pool Ledger queries GeckoTerminal's Solana mainnet index for SOL/USDC, SOL/USDT, JUP/SOL and JitoSOL/SOL. It matches both mint addresses in either order, including the wrapped SOL mint for SOL. The displayed price always means quote tokens per base token. Every included pool address links to its onchain market on GeckoTerminal. [Mint mappings and calculations](ledger.mjs).

Only page one of each search is used. Pools need positive reported 24h volume and at least $1,000 in reported reserves. Addresses are deduplicated within each pair. A missing mark stays in the volume denominator as unpriced. Source retrieval and market update times are shown separately. Reserves are a USD valuation, and cannot establish how much a trader could execute at a particular price.

![Source pool table with venue filters, sorting, CSV export and links to pool evidence](docs/evidence.png)

## Project and attribution

Westcoins built Pool Ledger during the December 2026 Long Tail hackathon for the Analytics, Data & Media track. The site uses static HTML, CSS and native JavaScript. The browser and Node builder share the same parsing and calculation code.

Market data and all screenshots are [powered by CoinGecko API](https://www.coingecko.com/en/api) and [powered by GeckoTerminal](https://www.geckoterminal.com/).
