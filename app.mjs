import { ASSETS, fetchSnapshot, summarize, snapshotId, concentration } from './ledger.mjs';

const el = (id) => document.getElementById(id);
const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2,
});
const decimal = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 });
const pct = (value) => (100 * value).toFixed(1) + '%';
const signed = (value) => (value > 0 ? '+' : '') + value.toFixed(1);
const time = (iso) =>
  new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }) + ' UTC';
const labels = {
  orca: 'Orca',
  humidifi: 'HumidiFi',
  'raydium-clmm': 'Raydium CLMM',
  raydium: 'Raydium',
  meteora: 'Meteora',
  'meteora-dlmm-pro': 'Meteora DLMM Pro',
  zerofi: 'ZeroFi',
  'pancakeswap-v3-solana': 'PancakeSwap V3',
  pumpswap: 'PumpSwap',
  'jup-lend-amm': 'Jup Lend AMM',
};
const venueName = (id) => labels[id] || id;
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
};

let snapshot, pair, summary, reference, note;
let archived = false;
const query = new URLSearchParams(location.search);
const limits = [10, 25, 50, 100];
let selected = 0,
  tolerance = limits.includes(Number(query.get('band')))
    ? Number(query.get('band'))
    : 25;

function updateLink() {
  const url = new URL(location.href);
  const p = snapshot.pairs[selected];
  url.searchParams.set('pair', p.base + '-' + p.quote);
  url.searchParams.set('band', String(tolerance));
  if (archived) url.searchParams.set('snapshot', snapshotId(snapshot.asOf));
  else url.searchParams.delete('snapshot');
  history.replaceState(null, '', url);
}

function buttons(parent, choices, current, label, change) {
  const container = el(parent);
  if (!container.children.length) {
    choices.forEach((choice, index) => {
      const button = node('button', label(choice));
      button.type = 'button';
      button.addEventListener('click', () => change(index));
      container.append(button);
    });
  }
  Array.from(container.children).forEach((b, i) =>
    b.setAttribute('aria-pressed', String(i === current)),
  );
}

function renderBands() {
  buttons(
    'bands',
    limits,
    limits.indexOf(tolerance),
    (x) => '±' + x + ' bp',
    (i) => {
      tolerance = limits[i];
      updateLink();
      draw();
    },
  );
  el('inside').textContent = pct(summary.inside / summary.volume);
  const parts = [
    ['In band', 'flow', summary.inside],
    ['Outside band', 'depth', summary.outside],
    ['Unpriced', 'unknown', summary.unknown],
  ];
  el('bandBar').replaceChildren();
  el('bandKey').replaceChildren();
  for (const [title, style, amount] of parts) {
    const bar = node('i', null, style);
    bar.style.width = pct(amount / summary.volume);
    el('bandBar').append(bar);
    const key = node('div', null, 'band-row'),
      label = node('span');
    label.append(node('i', null, 'sw ' + style), title);
    key.append(
      label,
      node('b', compact.format(amount) + ' · ' + pct(amount / summary.volume)),
    );
    el('bandKey').append(key);
  }
}

function renderVenues() {
  el('venues').replaceChildren();
  for (const g of summary.groups) {
    const row = node('div', null, 'venue-row');
    const title = node('div', null, 'venue-title');
    title.append(
      node('strong', venueName(g.id)),
      node('small', signed(g.gap) + ' pp'),
    );
    row.append(title);
    for (const [style, share] of [
      ['flow', g.volumeShare],
      ['depth', g.reserveShare],
    ]) {
      const line = node('div', null, 'bar-row');
      const track = node('div', null, 'track'),
        bar = node('i', null, style);
      bar.style.width = pct(share);
      track.append(bar);
      line.setAttribute(
        'aria-label',
        (style === 'flow' ? 'Volume ' : 'Reserves ') + pct(share),
      );
      line.append(track, node('span', pct(share)));
      row.append(line);
    }
    el('venues').append(row);
  }
}

function sparkline(values) {
  el('spark').replaceChildren();
  if (values.length < 2) {
    el('spark').textContent = 'History unavailable';
    return;
  }
  const low = Math.min(...values),
    high = Math.max(...values);
  const points = values
    .map(
      (v, i) =>
        (1 + (i * 398) / (values.length - 1)).toFixed(2) +
        ',' +
        (high === low ? 32 : 64 - ((v - low) * 60) / (high - low)).toFixed(2),
    )
    .join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 400 70');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    pair.base +
      ' seven-day USD prices from ' +
      decimal.format(low) +
      ' to ' +
      decimal.format(high),
  );
  const line = document.createElementNS(svg.namespaceURI, 'polyline');
  line.setAttribute('points', points);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#bfe993');
  line.setAttribute('stroke-width', '2.2');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(line);
  el('spark').append(svg);
}

function visiblePools() {
  const order = el('order').value;
  const rows = summary.pools.filter(
    (r) => !el('venue').value || r.venue === el('venue').value,
  );
  const value = (r) =>
    order === 'bps' ? (r.bps == null ? -1 : Math.abs(r.bps)) : r[order];
  return rows.sort((a, b) => value(b) - value(a));
}

function renderEvidence() {
  const body = el('rows');
  body.replaceChildren();
  const rows = visiblePools();
  for (const row of rows) {
    const tr = node('tr'),
      first = node('td');
    const link = node('a', row.id.slice(0, 5) + '…' + row.id.slice(-5) + ' ↗');
    link.href =
      'https://www.geckoterminal.com/solana/pools/' +
      encodeURIComponent(row.id);
    link.title = row.name + ' · ' + row.id;
    link.setAttribute(
      'aria-label',
      'Open pool ' + row.id + ' on GeckoTerminal',
    );
    first.append(link);
    tr.append(first);
    [
      venueName(row.venue),
      compact.format(row.volume),
      compact.format(row.reserve),
      row.price == null ? 'Unpriced' : decimal.format(row.price),
      row.bps == null ? '—' : signed(row.bps),
    ].forEach((v) => tr.append(node('td', v)));
    body.append(tr);
  }
  el('evidenceNote').textContent =
    rows.length +
    ' rows · Marks in ' +
    pair.quote +
    ' per ' +
    pair.base +
    ' · CSV follows the active filter and sort.';
}

function draw(resetVenue = false) {
  pair = snapshot.pairs[selected];
  const base = snapshot.assets[pair.base],
    quote = snapshot.assets[pair.quote];
  reference = base.usd / quote.usd;
  summary = summarize(pair.rows, reference, tolerance);
  const leader = summary.groups.reduce((a, b) => (a.gap >= b.gap ? a : b));
  const market = pair.base + ' / ' + pair.quote;
  buttons(
    'pairs',
    snapshot.pairs,
    selected,
    (p) => p.base + ' / ' + p.quote,
    (i) => {
      selected = i;
      updateLink();
      el('status').textContent = '';
      draw(true);
    },
  );
  el('stamp').textContent = 'Snapshot · ' + time(snapshot.asOf);
  el('pairLabel').textContent = market + ' · Venue finding';
  const {largest, share: largestShare, nextLeader} = concentration(summary, reference, tolerance);
  const head = 'One ' + venueName(largest.venue) + ' pool accounts for ' +
    pct(largestShare) + ' of sampled volume.';
  const detail =
    venueName(leader.id) +
    ' handles ' +
    pct(leader.volumeShare) +
    ' of sampled volume with ' +
    pct(leader.reserveShare) +
    ' of reserves, a ' +
    signed(leader.gap) +
    ' percentage-point gap.' +
    (nextLeader ? ' Excluding the largest pool, ' + venueName(nextLeader.id) +
      ' leads the remaining sample by volume share minus reserve share (' + signed(nextLeader.gap) + ' pp).' : '');
  el('headline').textContent = head;
  el('leadCopy').textContent = detail;
  const share = new URL(location.pathname, location.origin);
  share.searchParams.set('pair', pair.base + '-' + pair.quote);
  share.searchParams.set('band', String(tolerance));
  if (archived) share.searchParams.set('snapshot', snapshotId(snapshot.asOf));
  const shareLabel = archived ? 'Published snapshot' : 'Live capture · attach the full evidence JSON. Web link opens the published example';
  el('shareHint').textContent = archived ? 'The note links to this dated snapshot.' :
    'Attach the full evidence JSON when sharing this live capture. The web link opens the published example.';
  note =
    market +
    ' on Solana · ' +
    time(snapshot.asOf) +
    '\n' +
    head + ' ' + detail +
    '\n' +
    summary.pools.length +
    ' eligible pools from page one. ' +
    pct(summary.inside / summary.volume) +
    ' of sampled volume belongs to pools now within ±' +
    tolerance +
    ' bp of the reference.\n' +
    shareLabel + ' · ' + share.href +
    '\nPowered by CoinGecko API (https://www.coingecko.com/en/api) and GeckoTerminal (https://www.geckoterminal.com/).';
  el('priceLabel').textContent = pair.base + ' market price · 7 days · USD';
  el('usd').textContent = '$' + decimal.format(base.usd);
  el('change').textContent =
    base.change == null ? '' : signed(base.change) + '% in 24h';
  sparkline(base.history);
  el('volume').textContent = compact.format(summary.volume);
  el('reserve').textContent = compact.format(summary.reserve);
  el('reference').textContent = decimal.format(reference) + ' ' + pair.quote;
  el('count').textContent = summary.pools.length + ' / ' + pair.candidates;
  renderVenues();
  renderBands();
  const previous = resetVenue ? '' : el('venue').value;
  el('venue').replaceChildren(
    new Option('All venues', ''),
    ...summary.groups.map((g) => new Option(venueName(g.id), g.id)),
  );
  el('venue').value = summary.groups.some((g) => g.id === previous)
    ? previous
    : '';
  el('coverage').textContent =
    summary.pools.length +
    ' of ' +
    pair.candidates +
    ' search results matched the mint, reserve and volume rules for ' +
    market +
    '. Select an address to inspect the pool.';
  renderEvidence();
  el('timing').textContent =
    'Pool search retrieved ' +
    time(pair.fetched) +
    '. CoinGecko market timestamps were ' +
    time(base.asOf) +
    ' for ' +
    pair.base +
    ' and ' +
    time(quote.asOf) +
    ' for ' +
    pair.quote +
    '. The providers update independently. Refresh retrieves a complete new snapshot when both services are available.';
  el('rawSource').href = pair.source;
  el('marketSource').href =
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&sparkline=true&ids=' +
    ASSETS[pair.base].id +
    ',' +
    ASSETS[pair.quote].id;
  el('csv').disabled = el('copy').disabled = el('bundle').disabled = false;
}

function downloadEvidence() {
  const csv = [
    [
      'pair',
      'network',
      'pool_address',
      'venue',
      'volume_24h_usd',
      'reserve_usd',
      'quote_per_base',
      'reference_quote_per_base',
      'gap_bp',
      'pool_retrieved_at',
      'base_reference_as_of',
      'quote_reference_as_of',
      'pool_source',
      'reference_source',
    ],
  ];
  visiblePools().forEach((r) =>
    csv.push([
      pair.base + '/' + pair.quote,
      'solana',
      r.id,
      r.venue,
      r.volume,
      r.reserve,
      r.price,
      reference,
      r.bps,
      pair.fetched,
      snapshot.assets[pair.base].asOf,
      snapshot.assets[pair.quote].asOf,
      'https://www.geckoterminal.com/solana/pools/' + r.id,
      el('marketSource').href,
    ]),
  );
  const escape = (value) => {
    const s = String(value ?? '');
    const safe =
      typeof value === 'string' && /^[=+@\-\t\r]/.test(s) ? "'" + s : s;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const file = new Blob(
    [csv.map((row) => row.map(escape).join(',')).join('\r\n') + '\r\n'],
    { type: 'text/csv;charset=utf-8' },
  );
  const link = node('a');
  link.href = URL.createObjectURL(file);
  link.download =
    'pool-ledger-' +
    pair.base +
    '-' +
    pair.quote +
    '-' +
    snapshot.asOf.slice(0, 10) +
    '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

el('order').addEventListener('change', renderEvidence);
el('venue').addEventListener('change', renderEvidence);
el('csv').addEventListener('click', downloadEvidence);
el('bundle').addEventListener('click', () => {
  const evidence = { pair: pair.base + '-' + pair.quote, bandBps: tolerance, note, snapshot };
  const link = node('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], {type: 'application/json'}));
  link.download = 'pool-ledger-' + snapshotId(snapshot.asOf) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
el('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(note);
    el('status').textContent =
      'Research note copied with the snapshot date and sources.';
  } catch {
    el('status').textContent = note;
  }
});
el('refresh').addEventListener('click', async () => {
  el('refresh').disabled = true;
  try {
    snapshot = await fetchSnapshot((message) => {
      el('status').textContent = message;
    });
    archived = false;
    updateLink();
    draw();
    el('status').textContent = 'All four markets refreshed.';
  } catch {
    el('status').textContent = snapshot
      ? 'Refresh unavailable. The dated snapshot above is still available.'
      : 'Providers unavailable. Try refreshing again.';
  } finally {
    el('refresh').disabled = false;
  }
});
try {
  const id = query.get('snapshot');
  if (id !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(id)) throw Error('Invalid snapshot');
  const response = await fetch(id ? './data/snapshots/' + id + '.json' : './data/snapshot.json');
  if (!response.ok) throw new Error('Snapshot unavailable');
  snapshot = await response.json();
  if (id && snapshotId(snapshot.asOf) !== id) throw Error('Wrong snapshot');
  archived = true;
  const initialPair = snapshot.pairs.findIndex(
    (p) => p.base + '-' + p.quote === query.get('pair'),
  );
  selected = Math.max(0, initialPair);
  updateLink();
  draw(true);
} catch {
  snapshot = null;
  el('status').textContent =
    'The requested snapshot could not load. Refresh data to start a separate live capture.';
} finally {
  el('refresh').disabled = false;
}
