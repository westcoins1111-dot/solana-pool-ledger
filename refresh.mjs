import { writeFile, rename, mkdir } from 'node:fs/promises';
import { fetchSnapshot, snapshotId } from './ledger.mjs';

const folder = new URL('./data/', import.meta.url);
const snapshot = await fetchSnapshot(console.log);
const archive = new URL('snapshots/', folder);
await mkdir(archive, { recursive: true });
const json = JSON.stringify(snapshot) + '\n';
await writeFile(new URL(snapshotId(snapshot.asOf) + '.json', archive), json, { flag: 'wx' });
const tmp = new URL('snapshot-' + process.pid + '.tmp', folder);
await writeFile(tmp, json);
await rename(tmp, new URL('snapshot.json', folder));
console.log(
  snapshot.asOf,
  snapshot.pairs
    .map((p) => p.base + '/' + p.quote + ' ' + p.rows.length)
    .join(', '),
);
