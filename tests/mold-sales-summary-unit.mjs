// The molds the ERP invoiced, for the products application's `sales-summary` route (2026-12-20, yourrest-products#89), the CRM's side
// without a server: the day the receiver takes (2000-2100, a real calendar day), one saved line's kind, quantity and value (a return the
// mirror of its sale, rounded half away from zero), the days of the saved documents (each day and kind once, moving before fixed, a day
// with no mold line left out, what cannot be read counted and left out), and, the rule agreed with the products session, that the lines of
// every document the import saves add up to its total (a seeded sweep of quantities with up to six decimals and totals to the halala, the
// unit price worked out exactly as lib/erp-sales-server.ts works it out); the period (the earliest to the latest day given), the calls (at
// most 3000 days each, so a history of any length goes through, the worst case under the receiver's 8000 rows and 1 MB), the answer read,
// the route missing, what one check does (moldSalesPlan) and the state read safely. Then the client against the stand-in production API
// (scripts/lib/products-mock.mjs, the PHP's checks field for field): before the release 400 fields ["route"]; signed and stored after
// it, replaced by period; the receiver's refusals (a day and kind twice, a day outside the period, a period over 3700 days); a body over
// 64 KB goes through (the route's own 1 MB) and one over 1 MB is refused before it is sent. And the read-only diagnose
// (scripts/diagnose/mold-sales-summary.cjs) keeps the same rule: the same days from the same rows. Synthetic data only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {request as httpsRequest} from 'node:https';
import {MOLD_SALES_BODY_LIMIT, MOLD_SALES_CALL_DAYS, MOLD_SALES_KINDS, MOLD_SALES_ROW_LIMIT, MOLD_SALES_SPAN_DAYS, moldSalesCalls, moldSalesDate, moldSalesDays, moldSalesLine, moldSalesPeriod, moldSalesPlan,
  moldSalesRouteMissing, moldSalesSpan, moldSalesSummaryAnswer, readMoldSalesState} from '../portable/mold-sales-summary.mjs';
import {callProducts, moldConfig} from '../portable/mold-client.mjs';
import {startProductsMock} from '../scripts/lib/products-mock.mjs';

const require = createRequire(import.meta.url);
const diagnose = require('../scripts/diagnose/mold-sales-summary.cjs');
let checks = 0;
const plain = value => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, message) => { assert.deepEqual(plain(actual), plain(expected), message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
const M = 'قوالب البلوك المتحركة', F = 'قوالب البلوك الثابتة';
const row = (date, items) => ({date, data: JSON.stringify({items, discount: 0, notes: ''})});
const item = (product, quantity, unitPrice) => ({product, description: 'قالب', quantity, unitPrice});

// ---- the kinds and the day
eq(MOLD_SALES_KINDS, {[M]: 'moving', [F]: 'fixed'}, 'the two mold products and their kinds');
eq(['2026-03-05', '2000-01-01', '2100-12-31', '2028-02-29'].map(moldSalesDate), ['2026-03-05', '2000-01-01', '2100-12-31', '2028-02-29'], 'days the receiver takes');
eq(['1999-12-31', '2101-01-01', '2026-02-30', '2027-02-29', '2026-3-05', '2026-03-05 ', '05/03/2026', 20260305, null, undefined].map(moldSalesDate), Array(10).fill(null), 'a year outside 2000-2100, a day that does not exist, another shape, not text: none');

// ---- one line
eq(moldSalesLine(item('لمامة البلوك', 1, 1000)), null, 'not a mold: not counted');
eq(moldSalesLine(null), null, 'nothing: not counted');
eq(moldSalesLine(item(M, 3, 18000)), {kind: 'moving', micro: 3_000_000, halalas: 5_400_000}, 'a sale: the quantity in millionths, the value in halalas');
eq(moldSalesLine(item(F, -1, 12000)), {kind: 'fixed', micro: -1_000_000, halalas: -1_200_000}, 'a return: below zero');
eq([moldSalesLine(item(M, 1, 0.005)).halalas, moldSalesLine(item(M, -1, 0.005)).halalas], [1, -1], 'half a halala: away from zero, so a return mirrors its sale');
eq(moldSalesLine(item(M, 0.333333, 30000)).micro, 333_333, 'six decimals of a quantity kept');
for (const bad of [item(M, 1, -5), item(M, '2', 1000), item(M, 2, '1000'), item(M, NaN, 1), item(M, 1, Infinity), item(M, 1e8, 1)]) eq(moldSalesLine(bad), 'bad', 'a mold line whose numbers cannot be read: ' + JSON.stringify(bad));

// ---- the days
const rows = [
  row('2026-03-05', [item(M, 3, 18000), item('لمامة البلوك', 1, 999.99), item(F, 2, 9000)]),
  row('2026-03-05', [item(F, -1, 12000)]),
  row('2026-03-04', [item(M, 0.1, 1000), item(M, 0.2, 1000)]),
  row('2026-03-06', [item('خلاطات البلوك', 4, 100)]),
  row('2026-03-07', [item(M, 2, 500), item(M, -2, 500)]),
  {date: '2026-03-08', data: '{not json'},
  {date: '2026-03-08', data: JSON.stringify({notes: 'no items'})},
  row('1999-12-31', [item(M, 1, 100)]),
  row('2026-02-30', [item('لمامة البلوك', 1, 100)]),
  row('2026-03-09', [item(M, 1, -1), item(F, 1, 100)]),
];
const summary = moldSalesDays(rows);
eq(summary.days, [
  {date: '2026-03-04', kind: 'moving', quantity: 0.3, amountHalalas: 30000},
  {date: '2026-03-05', kind: 'moving', quantity: 3, amountHalalas: 5_400_000},
  {date: '2026-03-05', kind: 'fixed', quantity: 1, amountHalalas: 600_000},
  {date: '2026-03-07', kind: 'moving', quantity: 0, amountHalalas: 0},
  {date: '2026-03-09', kind: 'fixed', quantity: 1, amountHalalas: 10000},
], 'each day and kind once, by day then moving before fixed; a sale and a return of one day netted; 0.1 + 0.2 is exactly 0.3; a day with only other products left out; a day with mold lines netting to nothing still sent');
eq(summary.skipped, {badDate: 1, badData: 2, badLine: 1}, 'left out and counted: a mold document dated 1999 (a bad day without a mold line is not counted), two documents with no readable lines, one mold line with a negative price');
eq(moldSalesDays([]).days, [], 'no rows: no days');
eq(moldSalesDays([{date: '2026-01-01', data: {items: [item(M, 1, 10)]}}]).days, [{date: '2026-01-01', kind: 'moving', quantity: 1, amountHalalas: 1000}], 'data already read as an object');

// ---- the rule agreed with the products session: the lines of every saved document add up to its total
// lib/erp-sales-server.ts: quantity signed by the document type, unitPrice = |totalCents / 100 / quantity|; a seeded sweep.
let seed = 20261220;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let sweep = 0;
for (let n = 0; n < 20000; n++) {
  const returned = random() < 0.3, sign = returned ? -1 : 1;
  const quantity = sign * Math.max(1, Math.round(random() * 2_000_000)) / (random() < 0.5 ? 1 : random() < 0.5 ? 1000 : 1_000_000);
  const totalCents = sign * Math.round(random() * 5_000_000_000);
  const stored = {product: random() < 0.5 ? M : F, description: '', quantity, unitPrice: quantity ? Math.abs(totalCents / 100 / quantity) : 0};
  const line = moldSalesLine(stored);
  assert.equal(line.halalas, totalCents, `the line's value gives back its total: quantity ${quantity}, total ${totalCents}`);
  assert.equal(line.micro, Math.round(Math.abs(quantity) * 1e6) * sign, 'the quantity in millionths');
  assert.equal(diagnose.salesLine(stored).halalas, totalCents, 'the diagnose reads it the same');
  sweep++;
}
eq(sweep, 20000, 'twenty thousand lines, sales and returns, quantities with up to six decimals, totals up to fifty million riyals: each value is its total exactly');

// ---- the period and the calls
eq(moldSalesPeriod('2026-03-09', null, '2025-01-01', 'bad', '2026-12-31'), {from: '2025-01-01', to: '2026-12-31'}, 'the earliest to the latest day given; what is not a day ignored');
eq(moldSalesPeriod(null, undefined, 'x'), null, 'no day: no period');
eq(moldSalesSpan('2026-01-01', '2026-12-31'), 365, 'both days counted');
let calls = moldSalesCalls({from: '2026-03-04', to: '2026-03-09'}, summary.days);
eq(calls, [{from: '2026-03-04', to: '2026-03-09', days: summary.days}], 'a short period: one call with every day');
calls = moldSalesCalls({from: '2018-01-01', to: '2026-12-31'}, [{date: '2018-01-01', kind: 'moving', quantity: 1, amountHalalas: 1}, {date: '2026-03-20', kind: 'fixed', quantity: 1, amountHalalas: 1}, {date: '2026-12-31', kind: 'moving', quantity: 1, amountHalalas: 1}]);
eq(calls.map(call => [call.from, call.to, call.days.map(day => day.date)]), [['2018-01-01', '2026-03-19', ['2018-01-01']], ['2026-03-20', '2026-12-31', ['2026-03-20', '2026-12-31']]], 'nine years: pieces of 3000 days that meet without a gap, each day in its own piece');
ok(calls.every(call => moldSalesSpan(call.from, call.to) <= MOLD_SALES_CALL_DAYS && MOLD_SALES_CALL_DAYS < MOLD_SALES_SPAN_DAYS), 'every piece within the receiver\'s 3700 days');
eq(moldSalesCalls({from: '2026-01-01', to: '2026-01-01'}, []).map(call => [call.from, call.to, call.days.length]), [['2026-01-01', '2026-01-01', 0]], 'one day, nothing sold: sent empty, so what the receiver held for it goes');
const worstDays = [];
for (let n = 0; n < MOLD_SALES_CALL_DAYS; n++) for (const kind of ['moving', 'fixed']) worstDays.push({date: new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10), kind, quantity: -123456789.123456, amountHalalas: -8999999999999999});
const worst = moldSalesCalls({from: '2026-01-01', to: worstDays.at(-1).date}, worstDays);
eq(worst.length, 1, 'the worst piece: 3000 days, both kinds every day, the largest numbers');
ok(worst[0].days.length <= MOLD_SALES_ROW_LIMIT && Buffer.byteLength(JSON.stringify(worst[0])) < MOLD_SALES_BODY_LIMIT, `under 8000 rows and 1 MB (${worst[0].days.length} rows, ${Buffer.byteLength(JSON.stringify(worst[0]))} bytes)`);

// ---- the answer and the route missing
eq(moldSalesSummaryAnswer({from: '2026-03-01', to: '2026-03-31', received: 4, removed: 2, stored: 4}), {from: '2026-03-01', to: '2026-03-31', received: 4, removed: 2, stored: 4}, 'the answer read');
for (const bad of [null, {}, {from: '2026-03-01', to: '2026-03-31', received: 4, removed: 2}, {from: '2026-03-01', to: '2026-03-31', received: -1, removed: 0, stored: 0}, {from: 'x', to: '2026-03-31', received: 1, removed: 0, stored: 1}, {from: '2026-03-01', to: '2026-03-31', received: 1.5, removed: 0, stored: 1}, {request: {}}]) eq(moldSalesSummaryAnswer(bad), null, 'not the contract\'s answer: ' + JSON.stringify(bad));
ok(moldSalesRouteMissing({kind: 'rejected', code: 'invalid_payload', fields: ['route']}), 'before the release: 400 invalid_payload, fields ["route"]');
for (const other of [{kind: 'rejected', code: 'invalid_payload', fields: ['days.0.kind']}, {kind: 'rejected', code: 'invalid_payload', fields: ['route', 'from']}, {kind: 'retry', code: 'invalid_payload', fields: ['route']}, {kind: 'rejected', code: 'payload_too_large', fields: []}]) ok(!moldSalesRouteMissing(other), 'anything else is not the route missing: ' + JSON.stringify(other));

// ---- what one check does
const at = '2026-12-20T10:00:00.000Z', minus = ms => new Date(Date.parse(at) - ms).toISOString(), empty = readMoldSalesState('');
eq(moldSalesPlan(empty, null, at), {kind: 'none', reason: 'no_import_state'}, 'no import state: nothing');
eq(moldSalesPlan(empty, 0, at), {kind: 'send', reason: 'first'}, 'never sent: the whole history (revision 0 too)');
const sent = {...empty, sentRevision: 7, sentAt: minus(3600_000)};
eq(moldSalesPlan(sent, 7, at), {kind: 'none', reason: 'unchanged'}, 'the revision sent, within the day: nothing');
eq(moldSalesPlan(sent, 8, at), {kind: 'send', reason: 'changed'}, 'the revision moved: send');
eq(moldSalesPlan({...sent, sentAt: minus(24 * 3600_000)}, 7, at), {kind: 'send', reason: 'daily'}, 'a day after the last send: again');
eq(moldSalesPlan({...sent, routeMissingAt: minus(59 * 60_000)}, 8, at), {kind: 'wait', reason: 'route_not_available'}, 'the route missing within the hour: wait');
eq(moldSalesPlan({...sent, routeMissingAt: minus(60 * 60_000)}, 8, at), {kind: 'send', reason: 'changed'}, 'an hour later: ask again');
eq(moldSalesPlan({...sent, refusedAt: minus(30 * 60_000)}, 8, at), {kind: 'wait', reason: 'refused'}, 'refused within the hour: wait');
eq(moldSalesPlan({...sent, refusedAt: minus(61 * 60_000)}, 8, at), {kind: 'send', reason: 'changed'}, 'an hour after a refusal: again');
eq(moldSalesPlan({...sent, routeMissingAt: minus(60_000)}, 7, at, {force: true}), {kind: 'send', reason: 'forced'}, 'forced: whatever the state');

// ---- the state read safely
eq(readMoldSalesState('{oops'), empty, 'unreadable: the empty state (the next check sends it all)');
eq(readMoldSalesState('[1]').sentRevision, null, 'not an object: empty');
eq(readMoldSalesState(JSON.stringify({sentRevision: 3.5, sentAt: 'yesterday', sentFrom: '2026-13-01', sentTo: '2026-12-01', routeMissingAt: at, lastError: 'x'})), {...empty, sentTo: '2026-12-01', routeMissingAt: at}, 'each value checked on its own');
const digest = 'ab'.repeat(32);
eq([empty.sentDigest, readMoldSalesState(JSON.stringify({sentDigest: digest})).sentDigest], [null, digest], 'the digest of the last send kept');
eq(['AB'.repeat(32), 'ab'.repeat(31), 'ab'.repeat(33), 12, null].map(value => readMoldSalesState(JSON.stringify({sentDigest: value})).sentDigest), [null, null, null, null, null], 'anything but 64 small hexadecimal digits: none (the next change sends)');
eq(Object.keys(empty).sort(), ['last', 'lastError', 'refusedAt', 'routeLoggedAt', 'routeMissingAt', 'sentAt', 'sentDigest', 'sentFrom', 'sentRevision', 'sentTo', 'warnedAt'], 'what the state holds: no amount, no invoice (a digest of the calls)');

// ---- the client against the stand-in production API
const mock = await startProductsMock();
const authority = readFileSync(mock.ca);
const fetch = (url, init) => new Promise((resolve, reject) => {
  const req = httpsRequest(url, {method: init.method, headers: init.headers, ca: authority, signal: init.signal}, res => {
    const headers = new Headers(Object.entries(res.headers).flatMap(([key, value]) => Array.isArray(value) ? value.map(entry => [key, entry]) : [[key, value]]));
    const parts = []; res.on('data', part => parts.push(part)); res.on('end', () => resolve({status: res.statusCode, headers, arrayBuffer: async () => Buffer.concat(parts)}));
  });
  req.on('error', error => reject(init.signal?.aborted ? Object.assign(new Error('timeout'), {name: 'TimeoutError'}) : error));
  req.end(init.body);
});
const link = moldConfig({YR_PRODUCTS_API_URL: mock.url, YR_PRODUCTS_SECRET: mock.state.secret});
const send = body => callProducts(link, 'sales-summary', body, {fetch, timeoutMs: 30_000});
const routeCalls = () => mock.state.calls.filter(call => call.route === 'sales-summary');
try {
  let answer = await send({from: '2026-03-04', to: '2026-03-09', days: summary.days});
  eq([answer.kind, answer.code, answer.fields, answer.http], ['rejected', 'invalid_payload', ['route'], 400], 'before the products release: 400 fields ["route"]');
  ok(moldSalesRouteMissing(answer), 'read as the route missing');
  mock.setSalesSummary(true);
  answer = await send({from: '2026-03-04', to: '2026-03-09', days: summary.days});
  eq([answer.kind, answer.json], ['ok', {from: '2026-03-04', to: '2026-03-09', received: 5, removed: 0, stored: 5}], 'after it: stored');
  ok(routeCalls().at(-1).signed, 'signed with the shared secret');
  eq(mock.salesSummary().days.map(day => [day.date, day.kind, day.quantity, day.amountHalalas]), [['2026-03-04', 'moving', '0.300000', 30000], ['2026-03-05', 'fixed', '1.000000', 600000], ['2026-03-05', 'moving', '3.000000', 5400000], ['2026-03-07', 'moving', '0.000000', 0], ['2026-03-09', 'fixed', '1.000000', 10000]], 'what the receiver holds, the quantity to six decimals');
  answer = await send({from: '2026-03-05', to: '2026-03-07', days: [{date: '2026-03-06', kind: 'fixed', quantity: 2, amountHalalas: 1}]});
  eq(answer.json, {from: '2026-03-05', to: '2026-03-07', received: 1, removed: 3, stored: 1}, 'a period sent again replaces what it held: three days out, one in');
  eq(mock.salesSummary().days.map(day => day.date + ' ' + day.kind), ['2026-03-04 moving', '2026-03-06 fixed', '2026-03-09 fixed'], 'the days outside the period kept');
  eq(mock.salesSummary().meta, {coveredFrom: '2026-03-04', coveredTo: '2026-03-09', lastFrom: '2026-03-05', lastTo: '2026-03-07', lastRows: 1}, 'its covered period: the widest sent');
  answer = await send({from: '2026-03-05', to: '2026-03-07', days: [{date: '2026-03-06', kind: 'fixed', quantity: 2, amountHalalas: 1}]});
  eq(answer.json, {from: '2026-03-05', to: '2026-03-07', received: 1, removed: 1, stored: 1}, 'the same summary again changes nothing');
  const before = JSON.stringify(mock.salesSummary());
  for (const [body, fields, what] of [
    [{from: '2026-03-01', to: '2026-03-31', days: [{date: '2026-03-02', kind: 'moving', quantity: 1, amountHalalas: 1}, {date: '2026-03-02', kind: 'moving', quantity: 2, amountHalalas: 2}]}, ['days.1'], 'a day and kind twice'],
    [{from: '2026-03-01', to: '2026-03-31', days: [{date: '2026-04-01', kind: 'moving', quantity: 1, amountHalalas: 1}]}, ['days.0.date'], 'a day outside the period'],
    [{from: '2026-03-01', to: '2026-03-31', days: [{date: '2026-03-02', kind: 'other', quantity: '1', amountHalalas: 1.5}]}, ['days.0.kind', 'days.0.quantity', 'days.0.amountHalalas'], 'a kind, a quantity and a value the receiver does not take'],
    [{from: '2016-01-01', to: '2026-02-17', days: []}, ['from', 'to'], 'a period over 3700 days'],
    [{from: '2026-03-31', to: '2026-03-01', days: []}, ['from', 'to'], 'a period the wrong way round'],
    [{from: '2026-03-01', to: '2026-03-31', days: 'x'}, ['days'], 'days not a list'],
  ]) {
    answer = await send(body);
    eq([answer.kind, answer.code, answer.fields], ['rejected', 'invalid_payload', fields], 'refused: ' + what);
  }
  eq(JSON.stringify(mock.salesSummary()), before, 'a refusal stores nothing');
  const big = [];
  for (let n = 0; n < 1500; n++) big.push({date: new Date(Date.UTC(2022, 0, 1) + n * 86400000).toISOString().slice(0, 10), kind: 'moving', quantity: 1.5, amountHalalas: 1234567});
  const bigBody = {from: big[0].date, to: big.at(-1).date, days: big};
  ok(Buffer.byteLength(JSON.stringify(bigBody)) > 64 * 1024, 'a body over the other routes\' 64 KB');
  answer = await send(bigBody);
  eq([answer.kind, answer.json?.stored], ['ok', 1500], 'goes through: this route takes 1 MB');
  const sentCount = routeCalls().length, huge = {from: '2026-01-01', to: '2026-01-01', days: [], pad: 'x'.repeat(MOLD_SALES_BODY_LIMIT)};
  answer = await send(huge);
  eq([answer.kind, answer.code, answer.http, routeCalls().length], ['rejected', 'payload_too_large', 0, sentCount], 'over 1 MB: refused before it is sent');
} finally { await mock.stop(); }

// ---- the diagnose keeps the same rule
eq(diagnose.summarize(rows), moldSalesDays(rows), 'the diagnose: the same days and the same left out, from the same rows');
eq(['2026-03-05', '1999-12-31', '2026-02-30', 'x'].map(diagnose.salesDate), ['2026-03-05', '1999-12-31', '2026-02-30', 'x'].map(moldSalesDate), 'the same days taken');
for (const line of [item(M, 1, 0.005), item(F, -0.000001, 3), item(M, 1, -5), item('x', 1, 1), item(M, 1e8, 1)]) eq(diagnose.salesLine(line), moldSalesLine(line), 'the same line: ' + JSON.stringify(line));

// ---- the diagnose after the release: proof of a send is an audit line with the last send's counts, never the state row alone
{
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), {DatabaseSync} = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mold-sales-diag-')), file = path.join(dir, 'db.sqlite');
  try {
    const sql = new DatabaseSync(file);
    for (const name of fs.readdirSync('drizzle').filter(name => name.endsWith('.sql')).sort()) sql.exec(fs.readFileSync('drizzle/' + name, 'utf8'));
    const run = () => { process.env.MOLD_SALES_DIAG_DATABASE = file; try { return diagnose.run(); } finally { delete process.env.MOLD_SALES_DIAG_DATABASE; } };
    let report = run();
    eq([report.stateSaved, report.sending.auditLines, report.sending.last, /NOT SENT YET$/.test(report.verdict)], [false, 0, null, true], 'before any check: not sent');
    const missing = {sentRevision: 0, sentAt: '2026-12-20T08:00:00.000Z', routeMissingAt: '2026-12-20T08:01:00.000Z', lastError: null};
    sql.prepare("INSERT INTO crm_settings(id,owner_id) VALUES('mold-sales-summary',?)").run(JSON.stringify(missing));
    report = run();
    eq([report.stateSaved, report.sending.routeMissing, report.sending.auditLines, /NOT SENT YET \(ROUTE NOT AVAILABLE\)$/.test(report.verdict)], [true, true, 0, true], 'the state row alone (the route missing): saved, not sent');
    const sentState = {sentRevision: 5, sentAt: '2026-12-20T08:10:00.000Z', sentFrom: '2026-07-14', sentTo: '2026-12-19', sentDigest: 'ab'.repeat(32), routeMissingAt: null, lastError: null,
      last: {at: '2026-12-20T08:10:00.000Z', reason: 'first', from: '2026-07-14', to: '2026-12-19', calls: 1, days: 69, received: 69, removed: 0, stored: 69}};
    sql.prepare("UPDATE crm_settings SET owner_id=? WHERE id='mold-sales-summary'").run(JSON.stringify(sentState));
    sql.prepare("INSERT INTO crm_audit(id,record_id,actor,action,detail,created_at) VALUES('a1','mold-sales-summary','system','mold-sales-summary:sync','{}','2026-12-20T08:10:00.000Z')").run();
    sql.close();
    report = run();
    eq(report.sending, {sentAt: '2026-12-20T08:10', sentRevision: 5, routeMissing: false, refused: false, lastError: null,
      last: {at: '2026-12-20T08:10', reason: 'first', from: '2026-07-14', to: '2026-12-19', calls: 1, days: 69, received: 69, removed: 0, stored: 69}, auditLines: 1, newestAuditAt: '2026-12-20T08:10'}, 'after a send: its day, counts and the audit line');
    ok(report.verdict.endsWith('SENT: 1 (LAST 2026-12-20T08:10 first, 2026-07-14 TO 2026-12-19, DAYS 69, RECEIVED 69, STORED 69, REMOVED 0)'), 'the verdict says it');
    ok(!JSON.stringify(report.sending).includes('abab'), 'the digest is not printed');
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

// ---- the hosting tools copy mold-client.mjs with mold-rules.mjs only (scripts/mold-link, the mold diagnoses): the client must need no
// other file of the CRM. The first gate of this change failed seven tests on it (the client imported mold-sales-summary.mjs).
const localImports = file => [...readFileSync(new URL('../portable/' + file, import.meta.url), 'utf8').matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)].map(match => match[1]);
eq(localImports('mold-client.mjs'), ['./mold-rules.mjs'], 'the client imports mold-rules.mjs and nothing else of the CRM');
eq(localImports('mold-rules.mjs'), [], 'and the rules import nothing of the CRM');

console.log(`mold sales summary unit: ${checks} checks passed`);
