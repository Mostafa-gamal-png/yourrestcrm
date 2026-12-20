// The read-only count of the quotes already saved by the ERP quotes import (scripts/diagnose/erp-quotes.cjs) on a synthetic database
// built from the real migrations: ERP quotes at two rates, one with a document discount, one with a line discount and totals that differ,
// one with terms and a validity, one dated in December, a CRM quote of its own, a customer (never read). Counts, rates, months and times
// only: no quote number, customer, item, amount, name or id printed, and the database unchanged. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';

const root = process.cwd(), require = createRequire(import.meta.url);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yr-diagnose-erp-quotes-')), file = path.join(temp, 'database.sqlite');
process.on('exit', () => fs.rmSync(temp, {recursive: true, force: true}));
let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

const db = new DatabaseSync(file, {enableForeignKeyConstraints: false});
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) db.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
const created = '2026-11-01T08:00:00.000Z';
let n = 0;
const record = (kind, data) => db.prepare('INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
  .run('SECRET-ID-' + (++n), kind, kind === 'quote' ? 'SECRET-ID-1' : null, 'SECRET-REP', 'main', JSON.stringify(data), created, created);
const marker = extra => ({source: 'erp', key: 'QUT-SECRET', code: 'Qut-SECRET', customerCode: 'SECRET-CODE', customerName: 'SECRET-CUSTOMER', employeeName: 'SECRET-EMPLOYEE', documentDiscount: 0, lineDiscount: 0, totalsDiffer: false, validUntilAdjusted: false, importedAt: '2026-11-12T09:00:00.000Z', ...extra});
const quote = (extra, erp) => ({number: 'Qut-SECRET', date: '2026-11-03', validUntil: '2026-11-03', status: 'sent', items: [{description: 'SECRET-ITEM', quantity: 1, price: 777.77}], discount: 0, taxRate: 15, terms: '', subtotal: 777.77, tax: 116.67, total: 894.44, ...extra, ...(erp ? {_erp: erp} : {})});
record('customer', {name: 'SECRET-CUSTOMER', code: 'SECRET-CODE'});
record('quote', quote({}, marker({validUntilAdjusted: true})));
record('quote', quote({validUntil: '2026-11-18', terms: 'شروط الدفع: SECRET-TERMS'}, marker({documentDiscount: 50})));
record('quote', quote({date: '2026-12-05', validUntil: '2026-12-05'}, marker({lineDiscount: 20, totalsDiffer: true, updatedAt: '2026-12-10T10:00:00.000Z'})));
record('quote', quote({taxRate: 0}, marker({})));
record('quote', quote({}, null));
record('quote', quote({taxRate: undefined}, {source: 'other'}));
record('quote', quote({date: '2026-12-07', validUntil: '2026-12-07'}, marker({report: 'short', importedAt: '2026-12-20T07:00:00.000Z'})));
const imported = (id, at, result) => db.prepare('INSERT INTO crm_erp_imports(id,actor_id,fingerprint,file_name,result,created_at) VALUES(?,?,?,?,?,?)').run(id, 'SECRET-ACTOR', 'SECRET-FP', 'SECRET-FILE.xlsx', JSON.stringify(result), at);
imported('erp-quotes-import-SECRET-1', '2026-11-12T12:30:14.615Z', {ok: true, importId: 'SECRET', addedCount: 200, updatedCount: 0, unchangedCount: 0, editedCount: 0, excludedCount: 3, refusedCount: 5});
imported('erp-quotes-import-SECRET-2', '2026-12-20T07:00:00.000Z', {ok: true, addedCount: 1, updatedCount: 0, unchangedCount: 0, editedCount: 0, excludedCount: 0, refusedCount: 2});
imported('erp-import-SECRET-3', '2026-12-20T08:00:00.000Z', {ok: true, addedCount: 99});
db.close();
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before = digest();

process.env.ERP_QUOTES_DIAG_DATABASE = file;
const {run, rateLabel} = require(path.join(root, 'scripts/diagnose/erp-quotes.cjs'));
eq([rateLabel(15), rateLabel('15'), rateLabel(0), rateLabel(undefined), rateLabel(''), rateLabel('x'), rateLabel(14.9999)], ['15', '15', '0', 'missing', 'missing', 'missing', '15'], 'tax rates as short labels');
const report = run();
eq(report.readOnly, true, 'read-only');
eq(report.quotes, 7, 'every quote counted, the customer not');
eq([report.erp.count, report.own.count], [5, 2], 'ERP quotes are those with the import\'s marker only');
eq(report.erp.taxRates, {0: 1, 15: 4}, 'the ERP quotes by tax rate');
eq(report.own.taxRates, {15: 1, missing: 1}, 'the CRM\'s own quotes by tax rate');
eq([report.erp.documentDiscount, report.erp.lineDiscount, report.erp.totalsDiffer, report.erp.validUntilAdjusted, report.erp.validityAfterDate, report.erp.withTerms], [1, 1, 1, 1, 1, 1], 'discounts, differing totals, validity and terms');
eq(report.erp.byMonth, {'2026-11': 3, '2026-12': 2}, 'per month of the quote\'s date');
eq([report.erp.fromShortReportMonth, report.erp.firstDate, report.erp.lastDate, report.erp.newestImportAt], [2, '2026-11-03', '2026-12-07', '2026-12-20T07:00:00.000Z'], 'December, the dates and the newest import');
eq(report.erp.shortReport, 1, 'the quotes the short report wrote');
eq(report.imports, {count: 2, newest: [{at: '2026-12-20T07:00:00.000Z', added: 1, updated: 0, unchanged: 0, edited: 0, excluded: 0, refused: 2}, {at: '2026-11-12T12:30:14.615Z', added: 200, updated: 0, unchanged: 0, edited: 0, excluded: 3, refused: 5}]}, 'the quote imports recorded (not the sales imports), newest first, counts and times only');
eq(report.verdict, 'ERP QUOTES: 5 / RATES: 0, 15 / DOCUMENT DISCOUNT: 1 / FROM 2026-12-01: 2 / SHORT REPORT: 1 / CUSTOMER MOVED: 0, NONE: 0, SHARED: 0 / WOULD MOVE: 0 (LINKED: 0, EDITED: 0, REP NOT ACTIVE: 0) / QUOTE IMPORTS: 2, LAST 2026-12-20T07:00:00.000Z', 'the verdict');
eq(report.customerNow, {all: {same: 5, moved: 0, none: 0, shared: 0}, fromShortReportMonth: {same: 2, moved: 0, none: 0, shared: 0}}, 'every ERP quote is under the customer its code points to');
const printed = JSON.stringify(report);
ok(!printed.includes('SECRET') && !printed.includes('777') && !printed.includes('894'), 'no number, customer, item, name, id or amount printed');
eq(digest(), before, 'the database is unchanged');

const empty = path.join(temp, 'empty.sqlite'), fresh = new DatabaseSync(empty);
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) fresh.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
fresh.close();
process.env.ERP_QUOTES_DIAG_DATABASE = empty;
eq(run().verdict, 'NO ERP QUOTES SAVED YET', 'a database with no ERP quote says so');
// The customer a code points to now: the same, moved to another customer, no customer, shared, and a shared code decided by a mapping.
const moved = path.join(temp, 'moved.sqlite'), m = new DatabaseSync(moved, {enableForeignKeyConstraints: false});
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) m.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
const put = (id, kind, parent, data) => m.prepare('INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id, kind, parent, 'SECRET-REP', 'main', JSON.stringify(data), created, created);
put('SECRET-A', 'customer', null, {name: 'SECRET-A', code: '١٠١'});
put('SECRET-B', 'customer', null, {name: 'SECRET-B', code: '102'});
put('SECRET-C', 'customer', null, {name: 'SECRET-C', code: '103'});
put('SECRET-D', 'customer', null, {name: 'SECRET-D', code: '103'});
put('SECRET-E', 'customer', null, {name: 'SECRET-E', code: '104'});
put('SECRET-F', 'customer', null, {name: 'SECRET-F', code: '104'});
m.prepare("INSERT INTO crm_customer_code_mappings(code_key,customer_id,version,updated_by,updated_at) VALUES('104','SECRET-F',1,'SECRET','x')").run();
// The import's own hand-edit hash (appliedHash), from the diagnose's copy of it (checked against lib/erp-quotes.ts below).
const {canonicalQuoteFields, sha256} = require(path.join(root, 'scripts/diagnose/erp-quotes.cjs'));
const applied = data => ({...data, _erp: {...data._erp, appliedHash: sha256(canonicalQuoteFields(data))}});
const q = (id, parent, code, date, change = x => x) => put(id, 'quote', parent, change(applied(quote({date, validUntil: date}, marker({customerCode: code})))));
m.prepare("INSERT INTO crm_members(id,email,name,role,branch,active,created_at) VALUES('SECRET-REP','secret-rep@example.test','SECRET','rep','main',1,'x'),('SECRET-GONE','secret-gone@example.test','SECRET','rep','main',0,'x')").run();
put('SECRET-OPP', 'opportunity', 'SECRET-A', {title: 'SECRET'});
q('SECRET-Q1', 'SECRET-A', '101', '2026-12-03');
q('SECRET-Q2', 'SECRET-A', '102', '2026-12-04');
q('SECRET-Q3', 'SECRET-A', '999', '2026-11-04');
q('SECRET-Q4', 'SECRET-C', '103', '2026-11-05');
q('SECRET-Q5', 'SECRET-F', ' 104 ', '2026-12-06');
// Code 102 moved to SECRET-B: one linked by hand to an opportunity, one edited by hand, one of a representative who left.
q('SECRET-Q6', 'SECRET-OPP', '102', '2026-11-06');
q('SECRET-Q7', 'SECRET-A', '102', '2026-11-07', data => ({...data, status: 'accepted'}));
q('SECRET-Q8', 'SECRET-A', '102', '2026-11-08');
m.prepare("UPDATE crm_records SET assigned_to='SECRET-GONE' WHERE id='SECRET-Q8'").run();
// Q1: its employee mapped to another representative, a branch other than its customer's, a document discount and a price of three decimals.
m.prepare("INSERT INTO crm_erp_employee_mappings(employee_id,rep_id,updated_by,updated_at) VALUES('٧٠٠١','SECRET-GONE','SECRET','x')").run();
m.prepare("UPDATE crm_records SET branch='other', data=json_set(data,'$._erp.employeeCode','7001','$._erp.documentDiscount',50,'$.items[0].price',1.125,'$.performedBy','SECRET-REP') WHERE id='SECRET-Q1'").run();
m.close();
process.env.ERP_QUOTES_DIAG_DATABASE = moved;
const movedReport = run();
eq(movedReport.customerNow, {all: {same: 2, moved: 4, none: 1, shared: 1}, fromShortReportMonth: {same: 2, moved: 1, none: 0, shared: 0}}, 'the same customer (Arabic digits; a mapping deciding a shared code), the code moved, no customer, still shared');
eq(movedReport.moveCheck, {wouldMove: 1, linkedByHand: 1, editedByHand: 1, repNotActive: 1}, 'of the moved: one the release would move, one linked by hand, one edited by hand, one of a representative who left');
ok(movedReport.verdict.includes('WOULD MOVE: 1 (LINKED: 1, EDITED: 1, REP NOT ACTIVE: 1)'), 'the verdict says how many would move and why the rest stay');
eq(movedReport.fullReport, {stillUnderCustomer: 2, repDiffersFromMapping: 1, noSavedMapping: 1, performedByDiffers: 1, branchDiffers: 1, documentDiscount: 1, documentDiscountOnly: 0, priceOverTwoDecimals: 1, lineWithoutCode: 2, lineWithoutCategory: 2, lineWithoutUnit: 2},
  'of the full report\'s quotes still under their customer: a representative other than the mapped one, no mapping, «performed by», branch, document discount, prices');
// The diagnose's hand-edit hash is the import's own (lib/erp-quotes.ts), compiled here: Arabic text, a missing field, a number as text.
{
  // Compiled inside the project (.sites-runtime, as the other compiled tests) so its packages resolve; removed on exit.
  const runtime = path.join(root, '.sites-runtime'); fs.mkdirSync(runtime, {recursive: true});
  const ts = (await import('typescript')).default, out = fs.mkdtempSync(path.join(runtime, 'diagnose-erp-quotes-')), seen = new Set();
  process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}));
  const compile = relative => {
    if (seen.has(relative)) return; seen.add(relative);
    const src = path.join(root, relative), dest = path.join(out, relative.replace(/\.tsx?$/, '.mjs')); fs.mkdirSync(path.dirname(dest), {recursive: true});
    let code = ts.transpileModule(fs.readFileSync(src, 'utf8'), {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText;
    code = code.replace(/from (['"])([^'"]+)\1/g, (match, quoteMark, imp) => {
      if (!imp.startsWith('.') && !imp.startsWith('@/')) return match;
      let child = imp.startsWith('@/') ? imp.slice(2) : path.relative(root, path.resolve(path.dirname(src), imp));
      if (!/\.tsx?$/.test(child)) child += fs.existsSync(path.join(root, child + '.ts')) ? '.ts' : '.tsx';
      compile(child); return 'from ' + JSON.stringify(path.join(out, child.replace(/\.tsx?$/, '.mjs')));
    });
    fs.writeFileSync(dest, code);
  };
  compile('lib/erp-quotes.ts');
  const Q = await import(path.join(out, 'lib/erp-quotes.mjs'));
  const samples = [quote({}, null), quote({terms: 'شروط الدفع: نقدًا', items: [{description: 'قالب «خاص»', quantity: '2', price: 10.5, code: 'A-1', category: 'ب', unit: 'حبة'}, {quantity: 1}]}, null), {number: 'Qut-1', items: 'x'}, {}];
  for (const [i, sample] of samples.entries()) eq(sha256(canonicalQuoteFields(sample)), await Q.sha256(Q.canonicalQuoteFields(sample)), 'the diagnose hashes a quote as the import does (' + (i + 1) + ')');
}
ok(!JSON.stringify(movedReport).includes('SECRET'), 'no customer, id or code printed');
// The shape of the saved quotes' lines (2026-12-20), the full report's and the short report's apart: several lines in their codes' order,
// in the reverse order or neither; a repeated code, a line priced 0, a quantity with a fraction, a code with a dash; the codes' shapes.
{
  const shapes = path.join(temp, 'shapes.sqlite'), s = new DatabaseSync(shapes, {enableForeignKeyConstraints: false});
  for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) s.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
  let k = 0;
  const add = (items, extra = {}) => s.prepare('INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('SECRET-S' + (++k), 'quote', 'SECRET-CUSTOMER', 'SECRET-REP', 'main', JSON.stringify(quote({items: items.map(([code, quantity, price]) => ({description: 'SECRET-ITEM', code, quantity, price}))}, extra.erp === null ? null : marker(extra))), created, created);
  add([['11', 1, 5], ['2-1', 1.5, 0], ['11', 1, 5]]);
  add([['A', 1, 5], ['B', 2, 5]]);
  add([['9', 1, 5], ['10', 1, 5]]);
  add([['5', 1, 3]], {report: 'short'});
  add([['7', 1, 3], ['6', 1, 3]], {erp: null});
  s.close();
  process.env.ERP_QUOTES_DIAG_DATABASE = shapes;
  const shaped = run();
  eq(shaped.lineShapes, {
    full: {quotes: 3, lines: 7, multi: 3, multiSorted: 1, multiSortedDesc: 1, dupCode: 1, zeroPrice: 1, fractionalQty: 1, quotesWithDashCode: 1, codeShapes: {digits: 4, digitsDash: 1, other: 2}},
    short: {quotes: 1, lines: 1, multi: 0, multiSorted: 0, multiSortedDesc: 0, dupCode: 0, zeroPrice: 0, fractionalQty: 0, quotesWithDashCode: 0, codeShapes: {digits: 1, digitsDash: 0, other: 0}},
  }, 'the lines\' shapes of the quotes the full report and the short report saved; a CRM quote of its own is not counted');
  ok(!JSON.stringify(shaped).includes('SECRET'), 'no customer, item, id or code of a quote printed in the shapes');
}

console.log(JSON.stringify({ok: true, checks, realHostingTested: false}));
