// Shared by the browser and the snapshot builder. No API credentials are necessary.
export const ASSETS = {
  SOL: { id: 'solana', mint: 'So11111111111111111111111111111111111111112' },
  USDC: {
    id: 'usd-coin',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  },
  USDT: { id: 'tether', mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
  JUP: {
    id: 'jupiter-exchange-solana',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  JitoSOL: {
    id: 'jito-staked-sol',
    mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  },
};
export const PAIRS = [
  ['SOL', 'USDC'],
  ['SOL', 'USDT'],
  ['JUP', 'SOL'],
  ['JitoSOL', 'SOL'],
];
const cg = 'https://api.coingecko.com/api/v3';
const gt = 'https://api.geckoterminal.com/api/v2';

function finite(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function positive(value) {
  const n = finite(value);
  return n !== null && n > 0 ? n : null;
}
export function poolRows(items, base, quote) {
  const expected = [base, quote].map((k) => 'solana_' + ASSETS[k].mint);
  const seen = new Set();
  const rows = [];
  for (const item of items) {
    const rel = item.relationships,
      a = item.attributes;
    const left = rel?.base_token?.data?.id,
      right = rel?.quote_token?.data?.id;
    const direct = left === expected[0] && right === expected[1];
    const reverse = right === expected[0] && left === expected[1];
    if (!direct && !reverse) continue;
    const id = a?.address,
      venue = rel?.dex?.data?.id;
    if (!id || !venue || seen.has(id)) continue;
    const reserve = positive(a.reserve_in_usd),
      volume = positive(a.volume_usd?.h24);
    if (reserve === null || reserve < 1000 || volume === null) continue;
    const price = positive(
      direct ? a.base_token_price_quote_token : a.quote_token_price_base_token,
    );
    rows.push({ id, venue, name: a.name, reserve, volume, price });
    seen.add(id);
  }
  return rows.sort((a, b) => b.volume - a.volume);
}
export function summarize(rows, reference, tolerance) {
  const volume = rows.reduce((n, r) => n + r.volume, 0),
    reserve = rows.reduce((n, r) => n + r.reserve, 0);
  const venues = new Map();
  let inside = 0,
    outside = 0,
    unknown = 0;
  const pools = rows.map((row) => {
    const bps =
      positive(row.price) && positive(reference)
        ? (row.price / reference - 1) * 10000
        : null;
    if (bps === null) unknown += row.volume;
    else if (Math.abs(bps) <= tolerance + 1e-8) inside += row.volume;
    else outside += row.volume;
    const group = venues.get(row.venue) || {
      id: row.venue,
      volume: 0,
      reserve: 0,
      count: 0,
    };
    group.volume += row.volume;
    group.reserve += row.reserve;
    group.count++;
    venues.set(row.venue, group);
    return { ...row, bps };
  });
  const groups = [...venues.values()]
    .map((g) => ({
      ...g,
      volumeShare: g.volume / volume,
      reserveShare: g.reserve / reserve,
      gap: (g.volume / volume - g.reserve / reserve) * 100,
    }))
    .sort((a, b) => b.volume - a.volume);
  return { pools, volume, reserve, groups, inside, outside, unknown };
}
export function snapshotId(asOf) {
  return new Date(asOf).toISOString().replace(/[:.]/g, '-');
}

export function concentration(summary, reference, tolerance) {
  const largest = summary.pools.reduce((a, b) => a.volume >= b.volume ? a : b);
  const remainder = summary.pools.filter(row => row.id !== largest.id);
  const groups = summarize(remainder, reference, tolerance).groups;
  const nextLeader = groups.length ? groups.reduce((a, b) => a.gap >= b.gap ? a : b) : null;
  return { largest, share: largest.volume / summary.volume, nextLeader };
}
async function json(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new Error('Data provider returned HTTP ' + response.status);
  return response.json();
}
export async function fetchSnapshot(progress = () => {}) {
  const started = new Date().toISOString();
  progress('Fetching CoinGecko markets…');
  const ids = Object.values(ASSETS)
    .map((x) => x.id)
    .join(',');
  const markets = await json(
    cg + '/coins/markets?vs_currency=usd&sparkline=true&ids=' + ids,
  );
  const assets = {};
  for (const [symbol, spec] of Object.entries(ASSETS)) {
    const m = markets.find((m) => m.id === spec.id);
    if (
      !m ||
      !positive(m.current_price) ||
      !Number.isFinite(Date.parse(m.last_updated))
    )
      throw new Error('Missing reference for ' + symbol);
    assets[symbol] = {
      usd: m.current_price,
      asOf: m.last_updated,
      change: finite(m.price_change_percentage_24h),
      history: (m.sparkline_in_7d?.price ?? []).filter((x) => positive(x)),
    };
  }
  const pairs = [];
  for (const [base, quote] of PAIRS) {
    progress('Reading ' + base + ' / ' + quote + ' pools…');
    const url =
      gt +
      '/search/pools?network=solana&query=' +
      encodeURIComponent(base + '/' + quote) +
      '&page=1';
    const result = await json(url);
    const rows = poolRows(result.data, base, quote);
    if (!rows.length)
      throw new Error('No eligible pools for ' + base + '/' + quote);
    pairs.push({
      base,
      quote,
      rows,
      source: url,
      candidates: result.data.length,
      fetched: new Date().toISOString(),
    });
  }
  return { version: 1, started, asOf: new Date().toISOString(), assets, pairs };
}
