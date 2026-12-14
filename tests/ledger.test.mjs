import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ASSETS, PAIRS, poolRows, summarize, concentration, snapshotId } from '../ledger.mjs';

function record(
  id,
  left,
  right,
  reserve = '1000',
  volume = '100',
  direct = '2',
  reverse = '0.5',
) {
  const token = (symbol) => ({ data: { id: 'solana_' + ASSETS[symbol].mint } });
  return {
    attributes: {
      address: id,
      name: 'Display name is not identity',
      reserve_in_usd: reserve,
      volume_usd: { h24: volume },
      base_token_price_quote_token: direct,
      quote_token_price_base_token: reverse,
    },
    relationships: {
      base_token: token(left),
      quote_token: token(right),
      dex: { data: { id: 'venue' } },
    },
  };
}

test('matches both mints in either order, de-duplicates, and enforces reserve and volume requirements', () => {
  const records = [
    record('a', 'SOL', 'USDC'),
    record('a', 'SOL', 'USDC'),
    record('b', 'USDC', 'SOL'),
    record('other', 'SOL', 'USDT'),
    record('wrong', 'JitoSOL', 'USDC'),
    record('small', 'SOL', 'USDC', 999),
    record('empty', 'SOL', 'USDC', 1000, 0),
    record('bad', 'SOL', 'USDC', 'Infinity'),
    record('no-mark', 'SOL', 'USDC', 1000, 110, null),
  ];
  const rows = poolRows(records, 'SOL', 'USDC');
  assert.deepEqual(
    rows.map((r) => [r.id, r.price]),
    [
      ['no-mark', null],
      ['a', 2],
      ['b', 0.5],
    ],
  );
});

test('measures shares and signed gaps, treats the exact boundary as inside and carries unpriced volume', () => {
  const rows = [
    { venue: 'a', volume: 60, reserve: 15, price: 100.25 },
    { venue: 'a', volume: 20, reserve: 10, price: 99.74 },
    { venue: 'b', volume: 20, reserve: 75, price: null },
  ];
  const result = summarize(rows, 100, 25);
  assert.deepEqual(
    [result.inside, result.outside, result.unknown],
    [60, 20, 20],
  );
  assert.equal(result.groups[0].count, 2);
  assert.ok(Math.abs(result.groups[0].gap - 55) < 1e-9);
  assert.ok(result.pools[1].bps < -25);
  assert.equal(summarize(rows, 0, 100).unknown, 100);
});

test('the shipped snapshot covers every configured pair with consistent totals and source records', async () => {
  const s = JSON.parse(
    await readFile(new URL('../data/snapshot.json', import.meta.url), 'utf8'),
  );
  const archive = await readFile(new URL('../data/snapshots/' + snapshotId(s.asOf) + '.json', import.meta.url), 'utf8');
  assert.deepEqual(JSON.parse(archive), s);
  assert.deepEqual(
    s.pairs.map((p) => [p.base, p.quote]),
    PAIRS,
  );
  for (const p of s.pairs) {
    assert.ok(p.rows.length > 0 && p.rows.length <= p.candidates);
    assert.equal(new Set(p.rows.map((r) => r.id)).size, p.rows.length);
    assert.ok(p.rows.every((r) => r.reserve >= 1000 && r.volume > 0));
    const ref = s.assets[p.base].usd / s.assets[p.quote].usd;
    const stat = summarize(p.rows, ref, 25);
    assert.ok(
      Math.abs(stat.volume - stat.inside - stat.outside - stat.unknown) <
        Math.max(1, stat.volume) * 1e-10,
    );
    assert.ok(Math.abs(stat.groups.reduce((acc, g) => acc + g.gap, 0)) < 1e-9);
  }
});

test('concentration recalculates both denominators after the largest pool is removed', () => {
  const rows = [
    { id: 'largest', venue: 'A', volume: 60, reserve: 40, price: 1 },
    { id: 'other', venue: 'B', volume: 30, reserve: 20, price: 1 },
    { id: 'third', venue: 'C', volume: 10, reserve: 40, price: 1 },
  ];
  const result = concentration(summarize(rows, 1, 10), 1, 10);
  assert.equal(result.share, 0.6);
  assert.equal(result.nextLeader.id, 'B');
  assert.ok(Math.abs(result.nextLeader.gap - (0.75 - 1/3) * 100) < 1e-8);
  assert.equal(concentration(summarize(rows.slice(0, 1), 1, 10), 1, 10).nextLeader, null);
});
