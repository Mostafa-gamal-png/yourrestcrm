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
// customer, item, amount, name, file name or id is printed. Nothing is written.
//   node erp-quotes.cjs                                          on the hosting account
//   ERP_QUOTES_DIAG_DATABASE=<file> node erp-quotes.cjs           on a copy (tests)
// No YR_* variable is ever used or set: the settings check refuses any YR_* value beside settings.cjs.
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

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
const sorted = map => Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));

function run() {
  const db = new DatabaseSync(databaseFile(), {readOnly: true});
  try {
    const rows = db.prepare("SELECT data FROM crm_records WHERE kind = 'quote'").all();
    const erp = {count: 0, taxRates: {}, documentDiscount: 0, lineDiscount: 0, totalsDiffer: 0, validUntilAdjusted: 0, validityAfterDate: 0, withTerms: 0, byMonth: {}, fromShortReportMonth: 0, firstDate: '', lastDate: '', newestImportAt: '', shortReport: 0};
    const own = {count: 0, taxRates: {}};
    for (const row of rows) {
      const data = parse(row.data), marker = data._erp && typeof data._erp === 'object' ? data._erp : null;
      if (!marker || marker.source !== 'erp') { own.count++; count(own.taxRates, rateLabel(data.taxRate)); continue; }
      erp.count++;
      if (marker.report === 'short') erp.shortReport++;
      count(erp.taxRates, rateLabel(data.taxRate));
      if (Number(marker.documentDiscount) > 0) erp.documentDiscount++;
      if (Number(marker.lineDiscount) > 0) erp.lineDiscount++;
      if (marker.totalsDiffer === true) erp.totalsDiffer++;
      if (marker.validUntilAdjusted === true) erp.validUntilAdjusted++;
      const date = dayOf(data.date), validUntil = dayOf(data.validUntil);
      if (date && validUntil && validUntil > date) erp.validityAfterDate++;
      if (String(data.terms || '').trim()) erp.withTerms++;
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
      : `ERP QUOTES: ${erp.count} / RATES: ${rates.join(', ')} / DOCUMENT DISCOUNT: ${erp.documentDiscount} / FROM ${SHORT_REPORT_FROM}: ${erp.fromShortReportMonth} / SHORT REPORT: ${erp.shortReport} / QUOTE IMPORTS: ${imports.count}${imports.newest[0] ? ', LAST ' + imports.newest[0].at : ''}`;
    return {readOnly: true, quotes: rows.length, erp, own, imports, verdict};
  } finally { db.close(); }
}

if (require.main === module) {
  try { const report = run(); console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); }
  catch (error) { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; }
}
module.exports = {run, rateLabel};
