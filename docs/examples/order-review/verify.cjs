'use strict';

// Independently check the published synthetic input and recorded assertions.
// This does not call Codex or prove provider execution from a complete trace.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const record = JSON.parse(fs.readFileSync(path.join(__dirname, 'record.json'), 'utf8'));
const csv = fs.readFileSync(path.join(__dirname, 'orders.csv'), 'utf8');
assert.equal(createHash('sha256').update(csv).digest('hex'), record.input.sha256);
const [header, ...lines] = csv.trimEnd().split('\n');
assert.equal(header, 'order_id,channel,amount');
const unique = [...new Set(lines)];
const rows = unique.map(line => {
  const [id, channel, amount] = line.split(',');
  return {id, channel, amount:amount === '' ? null : Number(amount)};
});
const amounts = rows.filter(row => row.amount !== null).map(row => row.amount).sort((a, b) => a - b);
const total = amounts.reduce((sum, amount) => sum + amount, 0);
const round = value => Number(value.toFixed(2));
const channels = Object.fromEntries([...new Set(rows.map(row => row.channel))].map(channel => {
  const orders = rows.filter(row => row.channel === channel);
  const known = orders.filter(row => row.amount !== null);
  const subtotal = known.reduce((sum, row) => sum + row.amount, 0);
  return [channel, {orders:orders.length, knownAmounts:known.length, subtotal, sharePercentRounded:round(subtotal / total * 100)}];
}));
assert.deepEqual({
  rawRows:lines.length,
  uniqueOrders:new Set(rows.map(row => row.id)).size,
  duplicateRows:lines.length - unique.length,
  duplicateOrder:lines.find((line, index) => lines.indexOf(line) !== index).split(',')[0],
  missingAmountOrders:rows.filter(row => row.amount === null).map(row => row.id),
  knownAmountCount:amounts.length,
  knownTotal:total,
  meanRounded:round(total / amounts.length),
  median:amounts[Math.floor(amounts.length / 2)],
  channels
}, record.expectedArithmetic);

assert.deepEqual(record.phases.map(phase => phase.versions), [
  {profile:1, quality:1, totals:1, brief:1},
  {profile:1, quality:1, totals:2, brief:2},
  {profile:1, quality:1, totals:3, brief:3}
]);
for (const phase of record.phases.slice(1)) assert.deepEqual(phase.affected, ['totals', 'brief']);
assert.deepEqual(record.checkpoint.versions, {profile:1, quality:1});
assert.deepEqual(record.finalArtifacts.totals.inputVersions, {profile:1, quality:1});
assert.deepEqual(record.finalArtifacts.brief.inputVersions, {totals:3});
for (const artifact of Object.values(record.finalArtifacts)) assert.equal(artifact.provider, 'codex');
assert.deepEqual(record.finalArtifacts.totals.checkpointApprovals, [record.checkpoint]);
assert.equal(record.screenshots.sameRun, false);
console.log('Verified: 9 input rows, 8 orders, 7 known amounts, 900 total; 570 + 330 = 900.');
console.log('Recorded revisions: profile/quality v1; totals/brief v1 → v2 → v3. No model was called.');
