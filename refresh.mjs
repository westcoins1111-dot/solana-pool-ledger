import { writeFile, rename, mkdir } from 'node:fs/promises';
import { fetchSnapshot } from './ledger.mjs';

const folder = new URL('./data/', import.meta.url);
const snapshot = await fetchSnapshot(console.log);
await mkdir(folder, { recursive: true });
const tmp = new URL('snapshot-' + process.pid + '.tmp', folder);
await writeFile(tmp, JSON.stringify(snapshot) + '\n');
await rename(tmp, new URL('snapshot.json', folder));
console.log(
  snapshot.asOf,
  snapshot.pairs
    .map((p) => p.base + '/' + p.quote + ' ' + p.rows.length)
    .join(', '),
);
