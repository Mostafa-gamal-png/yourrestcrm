// The molds the ERP invoiced, sent to the products application (lib/mold-sales-summary-server.ts, route sales-summary of 2026-12-20,
// yourrest-products#89) on the server, without a build: the module transpiled as tests/mold-salesmen-server-unit.mjs transpiles its own
// (the same two stand-ins for the database and the link) over every drizzle migration in an in-memory SQLite, against the stand-in
// production API (scripts/lib/products-mock.mjs, the PHP's checks). Before the products release: asked once, «not available yet» logged
// once, no error, no audit line, not asked again within the hour. Then the first check sends the whole history (the first to the last saved
// invoice, every saved document whatever its representative or region), the days the receiver stores are the documents' days; nothing
// when nothing changed; an import (the revision moved) sends again, recomputed; the earliest invoices removed: the period still starts
// where the last send did, so their days go empty; a lost answer, a server error and a refusal keep the revision unsent and the next
// check sends the table as it is then (a refusal waits an hour); a history over 3000 days goes as two calls; the whole period again a day
// later; two checks at once send once; an exception is a failure by its name; a document whose day the receiver would refuse is left
// out and said in the log; the revision moved by what changes no mold day sends nothing and writes nothing (an answer lost before
// forgets that, so the next check sends); the link not configured sends nothing; the timers (a check every ten minutes, one five seconds after a nudge,
// never two timers); the audit line holds counts and days, no amount; the secret is in no log line. Synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {request as httpsRequest} from 'node:https';
import ts from 'typescript';
import {moldConfig} from '../portable/mold-client.mjs';
import {startProductsMock} from '../scripts/lib/products-mock.mjs';

let checks = 0;
const plain = value => value === undefined ? value : JSON.parse(JSON.stringify(value));
const eq = (actual, expected, message) => { assert.deepEqual(plain(actual), plain(expected), message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

const root = process.cwd(), runtime = path.join(root, '.sites-runtime');
fs.mkdirSync(runtime, {recursive: true});
const out = fs.mkdtempSync(path.join(runtime, 'mold-sales-summary-server-unit-')), compiled = new Set();
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}));
const stubs = {'./crm-server': 'export function database(){return globalThis.testDb;}', './mold-requests-server': 'export function productsLink(){return globalThis.testLink;}'};
for (const [name, source] of Object.entries(stubs)) fs.writeFileSync(path.join(out, name.slice(2) + '.stub.mjs'), source);
function compile(relative) {
  const dest = path.join(out, relative.replace(/\.tsx?$/, '.mjs'));
  if (compiled.has(relative)) return dest;
  compiled.add(relative);
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  const code = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText
    .replace(/from (['"])([^'"]+)\1/g, (match, quote, specifier) => {
      if (stubs[specifier]) return 'from ' + JSON.stringify(path.join(out, specifier.slice(2) + '.stub.mjs'));
      if (specifier.startsWith('@/portable/')) return 'from ' + JSON.stringify(path.join(root, specifier.slice(2)));
      if (!specifier.startsWith('./') && !specifier.startsWith('@/')) return match;
      const source = specifier.startsWith('@/') ? specifier.slice(2) : path.join(path.dirname(relative), specifier);
      return 'from ' + JSON.stringify(compile(fs.existsSync(path.join(root, source + '.ts')) ? source + '.ts' : source + '.tsx'));
    });
  fs.writeFileSync(dest, code);
  return dest;
}
const server = await import(compile('lib/mold-sales-summary-server.ts'));

const sql = new DatabaseSync(':memory:');
for (const file of fs.readdirSync('drizzle').filter(file => file.endsWith('.sql')).sort()) sql.exec(fs.readFileSync('drizzle/' + file, 'utf8'));
let failNext = false;
globalThis.testDb = {prepare(text) {
  if (failNext) { failNext = false; const error = new Error('SQLITE_BUSY: crm_erp_sales is locked by rep-secret@example.invalid'); error.name = 'D1Error'; throw error; }
  let args = [];
  const statement = {bind(...values) { args = values; return statement; }, async all() { return {results: sql.prepare(text).all(...args)}; }, async first() { return sql.prepare(text).get(...args) ?? null; }, async run() { const result = sql.prepare(text).run(...args); return {meta: {changes: Number(result.changes)}}; }};
  return statement;
}};
const db = globalThis.testDb, created = '2026-11-01T00:00:00.000Z';
for (const [id, region] of [['rep-east', 'eastern'], ['rep-west', 'western']]) sql.prepare("INSERT INTO crm_members(id,user_id,email,name,role,branch,supervisor_id,active,target,created_at,region_scope) VALUES(?,?,?,?,'rep','الرئيسي',NULL,1,0,?,?)").run(id, 'opaque-' + id, id + '@example.invalid', 'مندوب ' + id, created, region);
sql.prepare("INSERT INTO crm_erp_imports(id,actor_id,fingerprint,file_name,result,created_at) VALUES('erp-import-fixture','rep-east','f','x.xlsx','{}',?)").run(created);
const M = 'قوالب البلوك المتحركة', F = 'قوالب البلوك الثابتة';
let serial = 0;
/** A saved ERP document as the import writes it (lib/erp-sales-server.ts): lines signed by the type, the unit price the line's net over
 *  its quantity; the revision moved as the import moves it. */
function saveDocument(date, lines, {type = 'sale', rep = 'rep-east', bump = true} = {}) {
  const sign = type === 'return' ? -1 : 1, items = lines.map(([product, quantity, totalCents]) => ({product, description: 'صنف', quantity: sign * Math.abs(quantity), unitPrice: Math.abs(sign * Math.abs(totalCents) / 100 / (sign * Math.abs(quantity)))}));
  const total = lines.reduce((sum, [, , cents]) => sum + sign * Math.abs(cents), 0), key = 'doc-' + ++serial;
  sql.prepare("INSERT INTO crm_erp_sales(id,document_key,content_hash,mapped_hash,reference,document_type,date,employee_id,rep_id,branch,region_scope,customer_code,customer_name,data,total_cents,import_id,created_by,created_at) VALUES(?,?,'h','m',?,?,?,'E1',?,'الرئيسي',?,'C1','مصنع تجريبي',?,?,'erp-import-fixture','rep-east',?)")
    .run('erp-sale-' + key, key, 'INV-' + serial, type, date, rep, rep === 'rep-east' ? 'eastern' : 'western', JSON.stringify({items, discount: 0, notes: '', employeeId: 'E1', employeeName: 'موظف', sourceLineCount: items.length}), total, created);
  if (bump) sql.exec("UPDATE crm_erp_import_state SET revision=revision+1 WHERE id='yourrest-industries'");
  return key;
}
const removeDocument = key => { sql.prepare('DELETE FROM crm_erp_sales WHERE document_key=?').run(key); sql.exec("UPDATE crm_erp_import_state SET revision=revision+1 WHERE id='yourrest-industries'"); };
const at = minutes => () => new Date(Date.parse('2026-12-20T08:00:00.000Z') + minutes * 60_000).toISOString();

const mock = await startProductsMock();
const authority = fs.readFileSync(mock.ca);
const fetch = (url, init) => new Promise((resolve, reject) => {
  const req = httpsRequest(url, {method: init.method, headers: init.headers, ca: authority, signal: init.signal}, res => {
    const headers = new Headers(Object.entries(res.headers).flatMap(([key, value]) => Array.isArray(value) ? value.map(item => [key, item]) : [[key, value]]));
    const parts = []; res.on('data', part => parts.push(part)); res.on('end', () => resolve({status: res.statusCode, headers, arrayBuffer: async () => Buffer.concat(parts)}));
  });
  req.on('error', error => reject(init.signal?.aborted ? Object.assign(new Error('timeout'), {name: 'TimeoutError'}) : error));
  req.end(init.body);
});
const link = moldConfig({YR_PRODUCTS_API_URL: mock.url, YR_PRODUCTS_SECRET: mock.state.secret});
const lines = [], log = {info: line => lines.push(['info', line]), warn: line => lines.push(['warn', line])};
const sync = (minutes, extra = {}) => server.syncMoldSalesSummary(db, link, {now: at(minutes), fetch, log, ...extra});
const sends = () => mock.state.calls.filter(call => call.route === 'sales-summary');
const lastBody = () => JSON.parse(sends().at(-1).body);
const held = () => mock.salesSummary().days.map(day => [day.date, day.kind, Number(day.quantity), day.amountHalalas]);
const audit = () => sql.prepare("SELECT detail FROM crm_audit WHERE record_id='mold-sales-summary' AND action='mold-sales-summary:sync' ORDER BY created_at,rowid").all().map(row => JSON.parse(row.detail));
const state = () => server.readMoldSalesSummaryState(db);

try {
  // ---- nothing saved yet, the route not there: nothing to send
  let result = await sync(0);
  eq([result.sent, result.reason, sends().length], [false, 'empty', 0], 'no saved invoice and nothing sent before: nothing asked');
  eq((await sync(1)).reason, 'unchanged', 'and not again until an import moves the revision');

  // ---- the first documents; the products application before its release
  const first = saveDocument('2026-07-14', [[M, 2, 3_600_000], ['لمامة البلوك', 1, 99_999]]);
  saveDocument('2026-07-14', [[M, 1, 1_850_050]], {rep: 'rep-west'});
  saveDocument('2026-08-02', [[F, 1, 1_200_000], [M, 0.5, 900_000]]);
  saveDocument('2026-08-02', [[F, 1, 1_200_000]], {type: 'return'});
  saveDocument('2026-09-10', [['خلاطات البلوك', 3, 450_000]]);
  result = await sync(2);
  eq([result.sent, result.reason, sends().length, sends()[0].answer.http, sends()[0].answer.body.error.fields], [false, 'route_not_available', 1, 400, ['route']], 'before the products release: asked once, 400 fields ["route"]');
  eq(lines.map(line => [line[0], JSON.parse(line[1]).status]), [['info', 'route_not_available_yet']], 'one info line, no warning');
  eq([audit().length, (await state()).sentRevision, typeof (await state()).routeMissingAt], [0, 0, 'string'], 'not recorded as a send; the revision of the empty check kept as sent');
  eq((await sync(30)).reason, 'route_not_available', 'within the hour: not asked again');
  eq(sends().length, 1, 'no second call');

  // ---- the route released: the whole history an hour later
  mock.setSalesSummary(true);
  result = await sync(63);
  eq([result.sent, result.reason, result.from, result.to, result.calls, result.days, result.stored, result.removed], [true, 'changed', '2026-07-14', '2026-09-10', 1, 3, 3, 0], 'an hour later: the whole period, the first to the last saved invoice (a document without molds still widens it)');
  eq(lastBody(), {from: '2026-07-14', to: '2026-09-10', days: [
    {date: '2026-07-14', kind: 'moving', quantity: 3, amountHalalas: 5_450_050},
    {date: '2026-08-02', kind: 'moving', quantity: 0.5, amountHalalas: 900_000},
    {date: '2026-08-02', kind: 'fixed', quantity: 0, amountHalalas: 0},
  ]}, 'each day and kind: both representatives and regions, the other products left out (the day of mixers only is not there), a return netted against its sale');
  ok(sends().at(-1).signed, 'signed with the shared secret');
  eq(held(), [['2026-07-14', 'moving', 3, 5_450_050], ['2026-08-02', 'fixed', 0, 0], ['2026-08-02', 'moving', 0.5, 900_000]], 'what the products application holds');
  eq(lines.slice(1).map(line => JSON.parse(line[1]).status), ['route_available'], 'the log says the route is there now');
  eq(audit(), [{label: 'إرسال ملخص مبيعات القوالب لتطبيق الإنتاج', reason: 'changed', revision: 5, from: '2026-07-14', to: '2026-09-10', calls: 1, days: 3, received: 3, removed: 0, stored: 3}], 'one audit line: the period, counts and the revision, no amount');
  let saved = await state();
  eq([saved.sentRevision, saved.sentFrom, saved.sentTo, saved.routeMissingAt, saved.lastError], [5, '2026-07-14', '2026-09-10', null, null], 'the state: what was sent');

  // ---- nothing changed: nothing sent
  const count = sends().length;
  eq((await sync(64)).reason, 'unchanged', 'nothing changed');
  eq(sends().length, count, 'nothing asked');

  // ---- the revision moved by what changes no mold day (a manual sale, a KPI evidence, a customer's identity, a document of other
  // products inside the period): nothing asked, no audit line, the revision remembered, the daily send still a day after the last one
  const sentBefore = saved, auditBefore = audit().length;
  sql.exec("UPDATE crm_erp_import_state SET revision=revision+1 WHERE id='yourrest-industries'");
  saveDocument('2026-08-15', [['خلاطات البلوك', 1, 100_000]]);
  result = await sync(65);
  eq([result.sent, result.reason, sends().length, audit().length], [false, 'same_days', count, auditBefore], 'the same calls as the last send: nothing asked, nothing written');
  saved = await state();
  eq([saved.sentRevision, saved.sentAt, saved.sentDigest], [7, sentBefore.sentAt, sentBefore.sentDigest], 'the revision remembered; when and what was last sent unchanged');
  ok(/^[0-9a-f]{64}$/.test(saved.sentDigest), 'the digest of the last send is a SHA-256');
  eq((await sync(66)).reason, 'unchanged', 'and the next check has nothing to do');

  // ---- an import: sent again, recomputed from the table
  saveDocument('2026-10-01', [[F, 3, 3_000_000]]);
  result = await sync(70);
  eq([result.reason, result.from, result.to, result.removed, result.stored], ['changed', '2026-07-14', '2026-10-01', 3, 4], 'an import: the whole period again, to its new last day');
  eq(held().at(-1), ['2026-10-01', 'fixed', 3, 3_000_000], 'the new day held');

  // ---- the earliest invoices removed (a corrected file): their day goes empty
  removeDocument(first);
  sql.exec("DELETE FROM crm_erp_sales WHERE date='2026-07-14'");
  result = await sync(75);
  eq([result.from, result.to, lastBody().days.some(day => day.date === '2026-07-14')], ['2026-07-14', '2026-10-01', false], 'the period still starts where the last send did; the removed day is not in it');
  eq(held().map(day => day[0]), ['2026-08-02', '2026-08-02', '2026-10-01'], 'so the products application no longer holds it');

  // ---- a lost answer: the revision stays unsent, the next check sends the table as it is then
  saveDocument('2026-10-05', [[M, 1, 1_000_000]]);
  mock.state.lose.set('sales-summary', 1);
  result = await sync(80);
  eq([result.sent, result.reason, result.error], [false, 'failed', 'network'], 'the answer lost: a failure');
  eq(held().some(day => day[0] === '2026-10-05'), true, 'though production stored it');
  saved = await state();
  eq([saved.sentRevision, saved.lastError.code, saved.refusedAt], [9, 'network', null], 'the revision not marked sent; not a refusal');
  saveDocument('2026-10-06', [[M, 1, 1_000_000]]);
  result = await sync(90);
  eq([result.sent, result.reason, result.to], [true, 'changed', '2026-10-06'], 'the next check: recomputed, with what came meanwhile');
  eq(held().filter(day => day[0] >= '2026-10-05').map(day => day[0]), ['2026-10-05', '2026-10-06'], 'once each');

  // ---- a server error: the next check (ten minutes) sends again
  saveDocument('2026-10-07', [[M, 1, 1_000_000]]);
  mock.answerNext('sales-summary', 503, {error: {code: 'server_error', message: 'x'}});
  eq((await sync(100)).error, 'server_error', 'a server error: a failure');
  eq([(await sync(110)).sent, (await state()).lastError], [true, null], 'ten minutes later: sent');

  // ---- an answer lost, then its document removed: the days are those of the last send again, yet they go, since the receiver may hold
  // what the lost call carried
  const extra = saveDocument('2026-10-07', [[F, 2, 2_000_000]]);
  mock.state.lose.set('sales-summary', 1);
  eq([(await sync(112)).error, (await state()).sentDigest, held().filter(day => day[0] === '2026-10-07').map(day => day[1]).sort()], ['network', null, ['fixed', 'moving']], 'lost: the digest forgotten, the receiver holds the lost day');
  removeDocument(extra);
  result = await sync(115);
  eq([result.sent, result.reason], [true, 'changed'], 'the days of the last send again: sent all the same');
  eq(held().filter(day => day[0] === '2026-10-07').map(day => day[1]), ['moving'], 'the removed document\'s fixed molds gone there');

  // ---- a refusal: an hour before asking again, one warning
  saveDocument('2026-10-08', [[M, 1, 1_000_000]]);
  mock.answerNext('sales-summary', 400, {error: {code: 'invalid_payload', message: 'x', fields: Array.from({length: 14}, (_, n) => 'days.' + n + '.kind')}});
  result = await sync(120);
  eq([result.reason, result.fields.length, (await state()).lastError.fields.length, typeof (await state()).refusedAt], ['failed', 10, 10, 'string'], 'refused, fourteen fields named: ten kept');
  eq((await sync(130)).reason, 'refused', 'within the hour: not asked again');
  const warnings = lines.filter(line => line[0] === 'warn').map(line => JSON.parse(line[1]));
  eq(warnings.map(line => [line.status, line.code, line.http]), [['failed', 'network', 0]], 'one warning an hour at most: the lost answer said, the server error and the refusal within its hour not');
  result = await sync(181);
  eq([result.sent, (await state()).refusedAt], [true, null], 'an hour later: sent');

  // ---- the whole period again a day later; two checks at once send once
  const before = sends().length, one = sync(181 + 24 * 60), two = sync(181 + 24 * 60);
  ok(one === two, 'a check that comes while one runs waits for it (the same promise)');
  result = await one;
  eq([result.reason, sends().length - before], ['daily', 1], 'a day later: the whole period again, one call');

  // ---- an exception is a failure by its name, never thrown, never its message
  failNext = true;
  result = await sync(181 + 24 * 60 + 1, {force: true});
  eq(result, {sent: false, reason: 'failed', error: 'D1Error'}, 'an exception: a failure named by its class only');
  ok(!JSON.stringify(result).includes('rep-secret'), 'nothing of its message');

  // ---- a document whose day the receiver would refuse: left out, said in the log
  saveDocument('1999-12-31', [[M, 1, 100]]);
  saveDocument('2026-10-08', [[M, 1, 1_000_000]]);
  result = await sync(181 + 24 * 60 + 2);
  eq([result.sent, result.from, lastBody().days.some(day => day.date < '2000-01-01')], [true, '2026-07-14', false], 'sent without it; the period from the receiver\'s first day');
  eq(JSON.parse(lines.filter(line => line[0] === 'warn').at(-1)[1]), {event: 'mold-sales-summary', status: 'rows_left_out', badDate: 1, badData: 0, badLine: 0}, 'a warning with the counts');
  eq(audit().at(-1).skipped, {badDate: 1, badData: 0, badLine: 0}, 'and the audit line counts it');
  sql.exec("DELETE FROM crm_erp_sales WHERE date='1999-12-31'");

  // ---- a history over 3000 days: two calls that meet
  saveDocument('2018-01-02', [[F, 1, 500_000]]);
  result = await sync(181 + 24 * 60 + 3);
  const two2 = sends().slice(-2).map(call => JSON.parse(call.body));
  eq([result.calls, two2.map(body => [body.from, body.to])], [2, [['2018-01-02', '2026-03-20'], ['2026-03-21', '2026-10-08']]], 'nine years: two calls of at most 3000 days that meet');
  eq(held()[0], ['2018-01-02', 'fixed', 1, 500_000], 'the oldest day held');
  eq(audit().at(-1).calls, 2, 'the audit line counts the calls');

  // ---- the link not configured: nothing
  eq(await server.syncMoldSalesSummary(db, moldConfig({}), {now: at(5000), fetch, log}), {sent: false, reason: 'not_configured'}, 'no settings: nothing asked');

  // ---- the timers: a check every ten minutes and one shortly after a nudge, never two timers
  const intervals = [], timeouts = [], cleared = [];
  const realInterval = globalThis.setInterval, realTimeout = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  globalThis.setInterval = (fn, ms) => { const timer = {fn, ms, unref() {}}; intervals.push(timer); return timer; };
  globalThis.setTimeout = (fn, ms) => { const timer = {fn, ms, unref() {}}; timeouts.push(timer); return timer; };
  globalThis.clearTimeout = timer => { cleared.push(timer); };
  try {
    delete globalThis.__yourrestMoldSalesSummary;
    globalThis.testLink = moldConfig({});
    server.keepMoldSalesSummarySynced(db, () => moldConfig({}));
    eq([intervals.length, intervals[0].ms, timeouts.length, timeouts[0].ms], [1, server.MOLD_SALES_CHECK_MS, 1, server.MOLD_SALES_SETTLE_MS], 'the first start: a check every ten minutes, and one five seconds later');
    server.keepMoldSalesSummarySynced(db, () => moldConfig({}));
    eq([intervals.length, timeouts.length], [1, 1], 'started again without a nudge: nothing more');
    server.nudgeMoldSalesSummary({soon: true});
    eq([intervals.length, timeouts.length, cleared.length], [1, 2, 1], 'a nudge: the waiting check replaced (a burst of imports sends once)');
    timeouts.at(-1).fn(); intervals[0].fn();
    await new Promise(resolve => realTimeout(resolve, 20));
    eq(globalThis.__yourrestMoldSalesSummary.settle, undefined, 'the check ran (the link off: nothing sent), nothing waits');
  } finally {
    globalThis.setInterval = realInterval; globalThis.setTimeout = realTimeout; globalThis.clearTimeout = realClear;
    delete globalThis.__yourrestMoldSalesSummary;
  }
  const everything = lines.map(line => line[1]).join('\n') + sql.prepare("SELECT group_concat(detail) AS d FROM crm_audit").get().d + sql.prepare("SELECT owner_id FROM crm_settings WHERE id='mold-sales-summary'").get().owner_id;
  ok(!everything.includes(mock.state.secret) && !everything.includes(mock.url), 'the secret and the address are in no log line, audit line or state');
  ok(!/5450050|amountHalalas|مصنع|INV-/.test(everything), 'no amount, customer or invoice in them either');
} finally { await mock.stop(); }

console.log(JSON.stringify({ok: true, checks}));
