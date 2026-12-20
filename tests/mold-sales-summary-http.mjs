// The molds the ERP invoiced, sent to the products application (lib/mold-sales-summary-server.ts, route sales-summary of 2026-12-20,
// yourrest-products#89) over real HTTP against the BUILT release (run `pnpm build` first), sending to the stand-in production API
// (scripts/lib/products-mock.mjs, the PHP's checks): the first page load starts the checks and, with nothing saved, asks nothing; an ERP
// sales import confirmed through the sales page (preview, then commit, as the page sends them) answers before anything is sent, and a few
// seconds later the summary goes; before the products release that is one call answered 400 fields ["route"], one info line, no error,
// no audit line, and nothing asked again within the hour; once the route is there the next import sends the whole history (the first to
// the last saved invoice, both representatives, sales and returns netted, the other products left out), and the products application
// holds exactly those days; a corrected file (the sales manager's «دايمًا كامل») that removes an invoice clears its day there; each send is
// one audit line (the period and counts, no amount); the secret is in no log line. Synthetic data only: a temporary SQLite, ERP reports
// built here as real XLSX bytes.
import assert from 'node:assert/strict';
import {zipSync, strToU8} from 'fflate';
import {bootBuiltApp} from '../scripts/lib/built-app.mjs';
import {startProductsMock} from '../scripts/lib/products-mock.mjs';

const members = [{id: 'owner', role: 'admin', name: 'مدير النظام'}, {id: 'sm', role: 'manager', name: 'مدير المبيعات'}, {id: 'sup', role: 'supervisor', sup: 'sm', name: 'المشرف'}, {id: 'rep1', role: 'rep', sup: 'sup', name: 'مندوب ألف'}, {id: 'rep2', role: 'rep', sup: 'sup', name: 'مندوب باء'}];
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
const until = async (condition, what, ms = 25_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 250)); } throw new Error('timed out waiting for ' + what); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const M = 'قوالب البلوك المتحركة', F = 'قوالب البلوك الثابتة', X = 'خلاطات البلوك';

// The ERP's invoices report, as tests/erp-sales-replace-http.mjs builds it: one row a line; a return's quantity and total below zero.
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const HEADERS = ['رقم الفاتورة', 'التاريخ', 'النوع', 'رقم الصنف', 'اسم الصنف', 'الفئة', 'الكمية', 'الوحدة', 'سعر الوحدة', 'الخصم', 'الإجمالي', 'القيمة المضافة', 'رقم العميل', 'اسم العميل', 'رقم الموظف', 'اسم الموظف', 'الوصف'];
function report(lines) {
  const cells = l => { const sign = l.returned ? -1 : 1; return [l.reference, l.date, l.returned ? 'مردود مبيعات' : 'فاتورة مبيعات', 'I1', 'صنف', l.category, String(sign * l.quantity), 'حبة', l.price.toFixed(2), '0', (sign * l.quantity * l.price).toFixed(2), '0', 'C1', 'مصنع تجريبي', l.employee || 'E1', l.name || 'مندوب ألف', '']; };
  const row = values => `<row>${values.map(v => `<c t="str"><v>${escape(v)}</v></c>`).join('')}</row>`;
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${[HEADERS, ...lines.map(cells)].map(row).join('')}</sheetData></worksheet>`),
  }, {mtime: new Date('2026-01-01T00:00:00Z')})).toString('base64');
}
const julyFile = [
  {reference: 'A-1', date: '2026-07-14', category: M, quantity: 2, price: 18000},
  {reference: 'A-1', date: '2026-07-14', category: X, quantity: 1, price: 999.99},
  {reference: 'B-1', date: '2026-07-14', category: M, quantity: 1, price: 18500.5, employee: 'E2', name: 'مندوب باء'},
  {reference: 'A-2', date: '2026-07-20', category: F, quantity: 1.5, price: 12000},
];
const augustFile = [
  {reference: 'A-3', date: '2026-08-02', category: F, quantity: 1, price: 12000},
  {reference: 'R-1', date: '2026-08-02', category: F, quantity: 1, price: 12000, returned: true},
  {reference: 'A-4', date: '2026-08-09', category: M, quantity: 3, price: 17000},
  {reference: 'A-5', date: '2026-08-21', category: X, quantity: 2, price: 500},
];
// The August file exported again after A-4 was cancelled in the ERP: the sales manager's «دايمًا كامل» removes it.
const augustCorrected = augustFile.filter(line => line.reference !== 'A-4');

const mock = await startProductsMock();
const settings = {YR_PRODUCTS_API_URL: mock.url, YR_PRODUCTS_SECRET: mock.state.secret, NODE_EXTRA_CA_CERTS: mock.ca};
const app = await bootBuiltApp({members}, {env: settings});
const sends = () => mock.state.calls.filter(call => call.route === 'sales-summary');
const bodyOf = call => JSON.parse(call.body);
try {
  const owner = app.as(await app.login('owner')), sm = app.as(await app.login('sm'));
  const audit = async () => (await app.db.prepare("SELECT detail FROM crm_audit WHERE record_id='mold-sales-summary' AND action='mold-sales-summary:sync' ORDER BY created_at").all()).results.map(row => JSON.parse(row.detail));
  const state = async () => JSON.parse((await app.db.prepare("SELECT owner_id AS state FROM crm_settings WHERE id='mold-sales-summary'").first())?.state ?? 'null');
  const setState = async change => app.db.prepare("UPDATE crm_settings SET owner_id=? WHERE id='mold-sales-summary'").bind(JSON.stringify({...await state(), ...change})).run();
  const mappings = [{employeeId: 'E1', repId: 'rep1'}, {employeeId: 'E2', repId: 'rep2'}];
  /** One import as the sales page sends it: the preview, then the commit with its token. Returns the commit's answer and how many
   *  summaries had been sent when it answered. */
  const importFile = async (lines, name) => {
    const body = {action: 'preview', fileName: name, base64: report(lines), employeeMappings: mappings, categoryMappings: [], wholeCompany: true};
    const shown = await sm('/api/sales/import', {method: 'POST', body});
    check(shown.status, 200, name + ': preview');
    const before = sends().length, reply = await sm('/api/sales/import', {method: 'POST', body: {...body, action: 'commit', previewToken: shown.json().previewToken, requestId: crypto.randomUUID(), replaceExisting: true}});
    return {reply, sentWhenAnswered: sends().length - before};
  };
  const held = () => mock.salesSummary().days.map(day => [day.date, day.kind, day.quantity, day.amountHalalas]);

  // ---- the first page load: the checks start; nothing saved, nothing asked
  check((await owner('/api/crm')).status, 200, 'the page loads');
  await until(async () => (await state())?.sentRevision === 0, 'the first check (nothing saved yet)');
  check(sends().length, 0, 'nothing saved: nothing asked');

  // ---- an import before the products release: answered first, then one call 400 fields ["route"], no error
  let done = await importFile(julyFile, 'July.xlsx');
  check([done.reply.status, done.reply.json().importedCount, done.sentWhenAnswered], [200, 3, 0], 'the import answers before anything is sent');
  await until(() => sends().length === 1, 'the summary after the import');
  check([sends()[0].answer.http, sends()[0].answer.body.error.fields], [400, ['route']], 'the products application before its release: 400 fields ["route"]');
  await until(async () => (await state())?.routeMissingAt, 'the state noting the missing route');
  check(await audit(), [], 'not recorded as a send');
  const routeLine = /"event":"mold-sales-summary","status":"route_not_available_yet"/g;
  await until(() => routeLine.test(app.log()), 'the info line');
  check(app.log().match(routeLine).length, 1, 'one info line (the salesmen list says its own)');
  ok(!/"event":"mold-sales-summary","status":"failed"/.test(app.log()), 'no error in the log');
  done = await importFile(augustFile, 'August.xlsx');
  check(done.reply.status, 200, 'another import within the hour: saved');
  await pause(7_000);
  check(sends().length, 1, 'within the hour: production is not asked again');

  // ---- the route released: the next import an hour later sends the whole history
  mock.setSalesSummary(true);
  await setState({routeMissingAt: new Date(Date.now() - 61 * 60_000).toISOString()});
  done = await importFile(augustFile, 'August-again.xlsx');
  check([done.reply.status, done.reply.json().importedCount, done.reply.json().duplicateCount], [200, 0, 4], 'the same August file again: nothing new (its four documents saved), yet the revision moves');
  await until(() => sends().length === 2, 'the whole history once the route is there');
  check(bodyOf(sends()[1]), {from: '2026-07-14', to: '2026-08-21', days: [
    {date: '2026-07-14', kind: 'moving', quantity: 3, amountHalalas: 5_450_050},
    {date: '2026-07-20', kind: 'fixed', quantity: 1.5, amountHalalas: 1_800_000},
    {date: '2026-08-02', kind: 'fixed', quantity: 0, amountHalalas: 0},
    {date: '2026-08-09', kind: 'moving', quantity: 3, amountHalalas: 5_100_000},
  ]}, 'the first to the last saved invoice; both representatives; the return netted against its sale; the mixers left out');
  check([sends()[1].signed, sends()[1].answer.http, sends()[1].answer.body], [true, 200, {from: '2026-07-14', to: '2026-08-21', received: 4, removed: 0, stored: 4}], 'signed; stored');
  check(held(), [['2026-07-14', 'moving', '3.000000', 5_450_050], ['2026-07-20', 'fixed', '1.500000', 1_800_000], ['2026-08-02', 'fixed', '0.000000', 0], ['2026-08-09', 'moving', '3.000000', 5_100_000]], 'what the products application holds');
  await until(async () => (await audit()).length === 1, 'the audit line');
  const [line] = await audit();
  check(Object.keys(line).sort(), ['calls', 'days', 'from', 'label', 'reason', 'received', 'removed', 'revision', 'stored', 'to'], 'the audit line: the period and counts, no amount');
  check([line.reason, line.from, line.to, line.days, line.stored], ['changed', '2026-07-14', '2026-08-21', 4, 4], 'its values');
  await until(() => /"event":"mold-sales-summary","status":"route_available"/.test(app.log()), 'the log says the route is there now');

  // ---- a corrected file removes an invoice: its day goes from the products application
  done = await importFile(augustCorrected, 'August-corrected.xlsx');
  check([done.reply.status, done.sentWhenAnswered], [200, 0], 'the corrected file imported, answered before anything is sent');
  check((await app.db.prepare("SELECT COUNT(*) AS n FROM crm_erp_sales WHERE reference='A-4'").first()).n, 0, 'A-4 removed from the CRM');
  await until(() => sends().length === 3, 'the summary after the correction');
  check(bodyOf(sends()[2]).days.map(day => day.date), ['2026-07-14', '2026-07-20', '2026-08-02'], 'the whole period again, without the removed day');
  check(held().map(day => day[0]), ['2026-07-14', '2026-07-20', '2026-08-02'], 'the products application no longer holds it');
  await until(async () => (await audit()).length === 2, 'the second audit line');
  check(((await audit())[1]).removed, 4, 'the receiver replaced the four days it held');

  // ---- nothing changed: the page loads, nothing more is sent
  check((await owner('/api/crm')).status, 200, 'the page loads again');
  await pause(6_500);
  check(sends().length, 3, 'nothing changed: nothing sent');
  ok(!app.log().includes(mock.state.secret), 'the secret is in no log line');
  ok(!/5450050|5100000|مصنع تجريبي/.test(JSON.stringify(await audit()) + JSON.stringify(await state())), 'no amount or customer in the audit lines or the state');
} finally { await app.stop(); await mock.stop(); }

console.log(JSON.stringify({ok: true, checks, builtRelease: true, realProductionTested: false}));
