'use strict';
// Read-only (2026-12-19): the owner sent the ERP's short quotations report («ReportsQuoteD», 20 columns) and asked that the quotes
// import read it. That report carries the lines (quantity, price, the line's net) but no VAT rate, no document discount, no validity and
// no terms, so the import has to take a rate and must not undo what an earlier import of the full report saved. This counts, over the
// quotes already in the CRM: how many came from the ERP import, their tax rates (rate -> count), how many carry a document discount or
// a line discount, how many had their totals differ from the CRM's own sums, how many have terms or a validity after their date, the
// ERP quotes per month of their date and how many are dated from 2026-12-01 (the short report's month), and the time of the newest
// import; the CRM's own quotes by tax rate beside them. Since 2026-12-20 (the owner imported the short report after the release): how
// many quotes the short report wrote, and the quote imports recorded (crm_erp_imports): their count and the newest five with their time
// and their counts (added, updated, unchanged, edited, excluded, refused). Counts, rates, months and times only: no quote number,
// customer, item, amount, name, file name or id is printed. Nothing is written. Also since 2026-12-20 (the owner imported a newer ERP
// customers file, after which one quote the short report saved this morning was refused): whether each ERP quote's customer is still the
// customer its ERP code points to now (the CRM's current codes, a stored mapping deciding a shared code, as the import matches): the same
// customer, another one (the code moved), no customer, or a code still shared; counted for all and for those dated from 2026-12-01.
// And (2026-12-20, before the release that moves such quotes, the owner: «انقلهم») of the quotes whose code moved: how many that release
// would move when an import is confirmed by someone who reaches every customer and representative, and why the rest would stay: linked
// by hand to a record that is not a customer, edited by hand (their quote fields no longer what the import wrote: the import's own
// check, lib/erp-quotes.ts canonicalQuoteFields), or a representative who is no longer an active representative or marketing officer.
// And (2026-12-20, the owner's short report from the start of the year would update 56 quotes saved from the full report): of the quotes
// the full report saved that are still under their customer, how many have a representative other than the one their ERP employee is
// mapped to now (or no saved mapping), a «performed by» other than their representative, a branch other than their customer's, a
// document discount, a price with more than two decimals, or a line with no item code, category or unit; counts only.
// And (2026-12-20, after the release that keeps a quote's saved money, the owner's preview of the year's short report still updates 59
// quotes, 58 of them for their lines while the totals stay): the shape of the saved quotes' lines, for those the full report saved and
// those the short report saved apart: how many quotes and lines, how many have several lines, of those how many are in the order of
// their item codes (or the reverse), how many repeat a code, have a line priced 0 or a quantity with a fraction, have a code with a dash,
// and the item codes by shape (digits, digits-dash-digits, other); compared with the same counts of the short report itself. Counts only.
//   node erp-quotes.cjs                                          on the hosting account
//   ERP_QUOTES_DIAG_DATABASE=<file> node erp-quotes.cjs           on a copy (tests)
// No YR_* variable is ever used or set: the settings check refuses any YR_* value beside settings.cjs.
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {createHash} = require('node:crypto');

const SHORT_REPORT_FROM = '2026-12-01';

function databaseFile() {
  if (process.env.ERP_QUOTES_DIAG_DATABASE) return path.resolve(process.env.ERP_QUOTES_DIAG_DATABASE);
  const home = process.env.HOME || '/home/youriedx', app = path.join(home, 'yourrest-crm');
  const {loadSettings} = require(path.join(app, 'release', 'operations', 'config.cjs'));
  return path.resolve(loadSettings(app).YR_DATABASE_PATH);
}
const parse = text => { try { const value = JSON.parse(text || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } };
const count = (map, key) => { map[key] = (map[key] || 0) + 1; };
/** A tax rate as a short label ("15", "0", "missing"), never anything else of the quote. */
const rateLabel = value => { const n = Number(value); return value === undefined || value === null || value === '' || !Number.isFinite(n) ? 'missing' : String(Math.round(n * 1000) / 1000); };
const dayOf = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '';
/** The import's customer code key (lib/customer-identity.ts customerCodeKey). */
const codeKey = value => String(value ?? '').normalize('NFKC').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660))).trim().toUpperCase();
const sorted = map => Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
/** The import's hand-edit check (lib/erp-quotes.ts canonicalQuoteFields and sha256), the same text and the same hash. */
const QUOTE_FIELDS = ['number', 'date', 'validUntil', 'status', 'items', 'discount', 'taxRate', 'terms', 'subtotal', 'tax', 'total'];
function canonicalQuoteFields(source) {
  const items = Array.isArray(source.items) ? source.items : [];
  return JSON.stringify(QUOTE_FIELDS.map(field => field === 'items'
    ? items.map(item => [String(item.description ?? ''), Number(item.quantity), Number(item.price), String(item.code ?? ''), String(item.category ?? ''), String(item.unit ?? '')])
    : ['number', 'date', 'validUntil', 'status', 'terms'].includes(field) ? String(source[field] ?? '') : Number(source[field])));
}
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

function run() {
  const db = new DatabaseSync(databaseFile(), {readOnly: true});
  try {
    const rows = db.prepare("SELECT q.data, q.parent_id, q.assigned_to, q.branch, p.kind AS parent_kind, p.branch AS parent_branch FROM crm_records q LEFT JOIN crm_records p ON p.id = q.parent_id WHERE q.kind = 'quote'").all();
    const employeeKey = value => String(value ?? '').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) - (d >= '۰' ? 0x6f0 : 0x660)));
    const mapped = new Map(db.prepare('SELECT employee_id, rep_id FROM crm_erp_employee_mappings').all().map(m => [employeeKey(m.employee_id), m.rep_id]));
    const fullReport = {stillUnderCustomer: 0, repDiffersFromMapping: 0, noSavedMapping: 0, performedByDiffers: 0, branchDiffers: 0, documentDiscount: 0, documentDiscountOnly: 0, priceOverTwoDecimals: 0, lineWithoutCode: 0, lineWithoutCategory: 0, lineWithoutUnit: 0};
    const activeField = new Set(db.prepare("SELECT id FROM crm_members WHERE active = 1 AND role IN ('rep', 'marketing')").all().map(member => member.id));
    const moveCheck = {wouldMove: 0, linkedByHand: 0, editedByHand: 0, repNotActive: 0};
    // The customers a code points to now (lib/customer-identity.ts uniqueCustomerCodes: current codes, a mapping picking one holder).
    const holders = new Map();
    for (const customer of db.prepare("SELECT id, data FROM crm_records WHERE kind = 'customer'").all()) {
      const key = codeKey(parse(customer.data).code); if (!key) continue;
      const list = holders.get(key) || []; list.push(customer.id); holders.set(key, list);
    }
    for (const mapping of db.prepare('SELECT code_key, customer_id FROM crm_customer_code_mappings').all()) {
      const list = holders.get(mapping.code_key) || []; if (list.includes(mapping.customer_id)) holders.set(mapping.code_key, [mapping.customer_id]);
    }
    const customerNow = {all: {same: 0, moved: 0, none: 0, shared: 0}, fromShortReportMonth: {same: 0, moved: 0, none: 0, shared: 0}};
    const erp = {count: 0, taxRates: {}, documentDiscount: 0, lineDiscount: 0, totalsDiffer: 0, validUntilAdjusted: 0, validityAfterDate: 0, withTerms: 0, byMonth: {}, fromShortReportMonth: 0, firstDate: '', lastDate: '', newestImportAt: '', shortReport: 0};
    const own = {count: 0, taxRates: {}};
    const shape = () => ({quotes: 0, lines: 0, multi: 0, multiSorted: 0, multiSortedDesc: 0, dupCode: 0, zeroPrice: 0, fractionalQty: 0, quotesWithDashCode: 0, codeShapes: {digits: 0, digitsDash: 0, other: 0}});
    const lineShapes = {full: shape(), short: shape()};
    for (const row of rows) {
      const data = parse(row.data), marker = data._erp && typeof data._erp === 'object' ? data._erp : null;
      if (!marker || marker.source !== 'erp') { own.count++; count(own.taxRates, rateLabel(data.taxRate)); continue; }
      erp.count++;
      if (marker.report === 'short') erp.shortReport++;
      {
        const lines = lineShapes[marker.report === 'short' ? 'short' : 'full'], items = Array.isArray(data.items) ? data.items : [];
        const codes = items.map(item => String(item.code ?? '')), byCode = [...codes].sort();
        lines.quotes++; lines.lines += codes.length;
        if (codes.length > 1) { lines.multi++; if (codes.join('\n') === byCode.join('\n')) lines.multiSorted++; if (codes.join('\n') === [...byCode].reverse().join('\n')) lines.multiSortedDesc++; }
        if (new Set(codes).size < codes.length) lines.dupCode++;
        if (items.some(item => !Number(item.price))) lines.zeroPrice++;
        if (items.some(item => !Number.isInteger(Number(item.quantity)))) lines.fractionalQty++;
        if (codes.some(code => code.includes('-'))) lines.quotesWithDashCode++;
        for (const code of codes) lines.codeShapes[/^\d+$/.test(code) ? 'digits' : /^\d+-\d+$/.test(code) ? 'digitsDash' : 'other']++;
      }
      count(erp.taxRates, rateLabel(data.taxRate));
      if (Number(marker.documentDiscount) > 0) erp.documentDiscount++;
      if (Number(marker.lineDiscount) > 0) erp.lineDiscount++;
      if (marker.totalsDiffer === true) erp.totalsDiffer++;
      if (marker.validUntilAdjusted === true) erp.validUntilAdjusted++;
      const date = dayOf(data.date), validUntil = dayOf(data.validUntil);
      if (date && validUntil && validUntil > date) erp.validityAfterDate++;
      if (String(data.terms || '').trim()) erp.withTerms++;
      const list = holders.get(codeKey(marker.customerCode)) || [];
      const state = !list.length ? 'none' : list.length > 1 ? 'shared' : list[0] === row.parent_id ? 'same' : 'moved';
      customerNow.all[state]++; if (date && date >= SHORT_REPORT_FROM) customerNow.fromShortReportMonth[state]++;
      if (state === 'same' && marker.report !== 'short') {
        fullReport.stillUnderCustomer++;
        const items = Array.isArray(data.items) ? data.items : [], rep = mapped.get(employeeKey(marker.employeeCode));
        const repDiffers = rep === undefined ? (fullReport.noSavedMapping++, false) : rep !== row.assigned_to;
        if (repDiffers) fullReport.repDiffersFromMapping++;
        if (data.performedBy !== row.assigned_to) fullReport.performedByDiffers++;
        if (row.branch !== row.parent_branch) fullReport.branchDiffers++;
        if (Number(marker.documentDiscount) > 0) { fullReport.documentDiscount++; if (!repDiffers && row.branch === row.parent_branch && data.performedBy === row.assigned_to) fullReport.documentDiscountOnly++; }
        if (items.some(item => Math.abs(Number(item.price) * 100 - Math.round(Number(item.price) * 100)) > 1e-6)) fullReport.priceOverTwoDecimals++;
        if (items.some(item => !item.code)) fullReport.lineWithoutCode++;
        if (items.some(item => !item.category)) fullReport.lineWithoutCategory++;
        if (items.some(item => !item.unit)) fullReport.lineWithoutUnit++;
      }
      if (state === 'moved') {
        if (row.parent_kind !== 'customer') moveCheck.linkedByHand++;
        else if (sha256(canonicalQuoteFields(data)) !== marker.appliedHash) moveCheck.editedByHand++;
        else if (!activeField.has(row.assigned_to)) moveCheck.repNotActive++;
        else moveCheck.wouldMove++;
      }
      if (date) {
        count(erp.byMonth, date.slice(0, 7));
        if (date >= SHORT_REPORT_FROM) erp.fromShortReportMonth++;
        if (!erp.firstDate || date < erp.firstDate) erp.firstDate = date;
        if (!erp.lastDate || date > erp.lastDate) erp.lastDate = date;
      }
      const at = Date.parse(marker.updatedAt || marker.importedAt || '');
      if (Number.isFinite(at)) { const iso = new Date(at).toISOString(); if (!erp.newestImportAt || iso > erp.newestImportAt) erp.newestImportAt = iso; }
    }
    // The quote imports confirmed (a preview writes nothing): their times and counts, newest first.
    const recorded = db.prepare("SELECT result, created_at FROM crm_erp_imports WHERE id LIKE 'erp-quotes-import-%' ORDER BY created_at DESC").all();
    const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    const imports = {count: recorded.length, newest: recorded.slice(0, 5).map(row => { const r = parse(row.result); return {at: String(row.created_at || ''), added: number(r.addedCount), updated: number(r.updatedCount), unchanged: number(r.unchangedCount), edited: number(r.editedCount), excluded: number(r.excludedCount), refused: number(r.refusedCount)}; })};
    erp.taxRates = sorted(erp.taxRates); erp.byMonth = sorted(erp.byMonth); own.taxRates = sorted(own.taxRates);
    const rates = Object.keys(erp.taxRates);
    const verdict = !erp.count ? 'NO ERP QUOTES SAVED YET'
      : `ERP QUOTES: ${erp.count} / RATES: ${rates.join(', ')} / DOCUMENT DISCOUNT: ${erp.documentDiscount} / FROM ${SHORT_REPORT_FROM}: ${erp.fromShortReportMonth} / SHORT REPORT: ${erp.shortReport} / CUSTOMER MOVED: ${customerNow.all.moved}, NONE: ${customerNow.all.none}, SHARED: ${customerNow.all.shared} / WOULD MOVE: ${moveCheck.wouldMove} (LINKED: ${moveCheck.linkedByHand}, EDITED: ${moveCheck.editedByHand}, REP NOT ACTIVE: ${moveCheck.repNotActive}) / QUOTE IMPORTS: ${imports.count}${imports.newest[0] ? ', LAST ' + imports.newest[0].at : ''}`;
    return {readOnly: true, quotes: rows.length, erp, own, customerNow, moveCheck, fullReport, lineShapes, imports, verdict};
  } finally { db.close(); }
}

if (require.main === module) {
  try { const report = run(); console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); }
  catch (error) { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; }
}
module.exports = {run, rateLabel, canonicalQuoteFields, sha256};
