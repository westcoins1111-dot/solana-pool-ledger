import { readFile, readdir, writeFile } from 'node:fs/promises';
import { summarize } from './ledger.mjs';

// Follow the same address through every capture, even if another pool overtakes it.
const tracked = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const archive = new URL('./data/snapshots/', import.meta.url);
const files = (await readdir(archive)).filter(name => /^\d{4}-.+Z\.json$/.test(name)).sort();
if (!files.length) throw Error('No archived snapshots');
const points = [];
for (const file of files) {
  const snapshot = JSON.parse(await readFile(new URL(file, archive), 'utf8'));
  const pair = snapshot.pairs.find(pair => pair.base === 'SOL' && pair.quote === 'USDC');
  if (!pair?.rows.length) throw Error('Missing SOL/USDC evidence in ' + file);
  const reference = snapshot.assets.SOL.usd / snapshot.assets.USDC.usd;
  const total = summarize(pair.rows, reference, 25);
  const pool = pair.rows.find(row => row.id === tracked);
  const rest = summarize(pair.rows.filter(row => row.id !== tracked), reference, 25);
  const leader = rest.groups.toSorted((a, b) => b.gap - a.gap)[0];
  points.push({
    utc: pair.fetched.slice(0, 16).replace('T', ' '),
    share: pool ? pool.volume / total.volume : null,
    count: pair.rows.length,
    candidates: pair.candidates,
    venue: leader?.id === 'humidifi' ? 'HumidiFi' : leader?.id,
    gap: leader?.gap,
  });
}
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const rows = points.map((point, i) => {
  const y = 148 + i * 102;
  const share = point.share === null ? 'Absent from sample' : (100 * point.share).toFixed(1) + '%';
  const exclude = point.venue
    ? xml(point.venue) + '  ' + (point.gap >= 0 ? '+' : '') + point.gap.toFixed(1) + ' pp'
    : 'No remaining venue';
  return `<g transform="translate(0 ${y})">
    <text x="28" y="0" font-weight="650">${point.utc} UTC</text>
    <text x="612" y="0" text-anchor="end">${point.count} of ${point.candidates} pools qualified</text>
    <rect x="28" y="12" width="584" height="15" fill="#dae1d7"/>
    <rect x="28" y="12" width="${(584 * (point.share ?? 0)).toFixed(2)}" height="15" fill="#17664f"/>
    <text x="28" y="52" fill="#104a39" font-weight="700">${share}</text>
    <text x="612" y="52" text-anchor="end">After exclusion · ${exclude}</text>
  </g>`;
});
const footer = 132 + 102 * points.length;
const height = footer + 112;
const figure = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${height}" role="img" aria-labelledby="title desc">
  <title id="title">One Orca pool’s share of sampled SOL/USDC volume</title>
  <desc id="desc">Each green bar gives the tracked pool's share of reported rolling 24-hour volume among eligible pools. The label below each bar gives the largest venue gap after excluding this pool.</desc>
  <rect width="640" height="${height}" fill="#f7f8f1"/>
  <g font-family="Segoe UI, Arial, sans-serif" fill="#193a31" font-size="17">
    <text x="28" y="32" font-size="13" letter-spacing="2">POOL LEDGER  /  SOLANA MAINNET</text>
    <text x="28" y="74" font-size="29" font-weight="700">One Orca pool’s share of SOL/USDC volume</text>
    <text x="28" y="103">Share of each sample’s rolling 24-hour volume</text>
    ${rows.join('\n')}
    <path d="M28 ${footer} H612" stroke="#becabf"/>
    <text x="28" y="${footer + 26}" font-size="15">After exclusion, each venue’s volume and reserve shares are recalculated.</text>
    <text x="28" y="${footer + 48}" font-size="15">The label gives the largest volume share minus reserve share, in points.</text>
    <text x="28" y="${footer + 70}" font-size="15">Page-one samples. Captures less than 24 hours apart overlap.</text>
    <text x="28" y="${footer + 94}" font-size="13">Westcoins Research · Powered by CoinGecko API and GeckoTerminal</text>
  </g>
</svg>\n`;
await writeFile(new URL('./docs/sol-usdc-study.svg', import.meta.url), figure);
console.table(points);
