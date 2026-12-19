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

const db = new DatabaseSync(file);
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
db.close();
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before = digest();

process.env.ERP_QUOTES_DIAG_DATABASE = file;
const {run, rateLabel} = require(path.join(root, 'scripts/diagnose/erp-quotes.cjs'));
eq([rateLabel(15), rateLabel('15'), rateLabel(0), rateLabel(undefined), rateLabel(''), rateLabel('x'), rateLabel(14.9999)], ['15', '15', '0', 'missing', 'missing', 'missing', '15'], 'tax rates as short labels');
const report = run();
eq(report.readOnly, true, 'read-only');
eq(report.quotes, 6, 'every quote counted, the customer not');
eq([report.erp.count, report.own.count], [4, 2], 'ERP quotes are those with the import\'s marker only');
eq(report.erp.taxRates, {0: 1, 15: 3}, 'the ERP quotes by tax rate');
eq(report.own.taxRates, {15: 1, missing: 1}, 'the CRM\'s own quotes by tax rate');
eq([report.erp.documentDiscount, report.erp.lineDiscount, report.erp.totalsDiffer, report.erp.validUntilAdjusted, report.erp.validityAfterDate, report.erp.withTerms], [1, 1, 1, 1, 1, 1], 'discounts, differing totals, validity and terms');
eq(report.erp.byMonth, {'2026-11': 3, '2026-12': 1}, 'per month of the quote\'s date');
eq([report.erp.fromShortReportMonth, report.erp.firstDate, report.erp.lastDate, report.erp.newestImportAt], [1, '2026-11-03', '2026-12-05', '2026-12-10T10:00:00.000Z'], 'December, the dates and the newest import');
eq(report.verdict, 'ERP QUOTES: 4 / RATES: 0, 15 / DOCUMENT DISCOUNT: 1 / FROM 2026-12-01: 1', 'the verdict');
const printed = JSON.stringify(report);
ok(!printed.includes('SECRET') && !printed.includes('777') && !printed.includes('894'), 'no number, customer, item, name, id or amount printed');
eq(digest(), before, 'the database is unchanged');

const empty = path.join(temp, 'empty.sqlite'), fresh = new DatabaseSync(empty);
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) fresh.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
fresh.close();
process.env.ERP_QUOTES_DIAG_DATABASE = empty;
eq(run().verdict, 'NO ERP QUOTES SAVED YET', 'a database with no ERP quote says so');

console.log(JSON.stringify({ok: true, checks, realHostingTested: false}));
