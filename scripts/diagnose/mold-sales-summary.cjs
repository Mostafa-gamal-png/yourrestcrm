'use strict';
// Read-only (2026-12-20): before the release that sends the molds the ERP invoiced to the products application (route sales-summary,
// yourrest-products#89; lib/mold-sales-summary-server.ts), what that release would send from the live crm_erp_sales, and whether the
// rule agreed with the products session holds for every saved document: a line's value is round(quantity × unitPrice × 100), so the
// lines of a document must add up to its saved total (total_cents). It counts the saved ERP documents, their first and last day, the
// documents whose day the receiver would refuse or whose data cannot be read, the documents whose lines do not add up to their total
// (and the largest difference in halalas), the documents and lines that hold a mold (sales and returns apart), the mold lines whose
// numbers cannot be read or whose quantity has more than six decimals, the day-and-kind rows the summary would hold and the calls it
// would take, the import state's revision, whether the CRM has a state for the route yet, and after the release what was sent (its
// days, counts and the last error's code: sendingState). Counts, days and halalas of a difference
// only: no invoice, customer, item, amount, name or id is printed. Nothing is written. The rule is portable/mold-sales-summary.mjs's,
// kept here line for line (the live release does not have that file yet); tests/mold-sales-summary-unit.mjs holds the two equal.
//   node mold-sales-summary.cjs                                     on the hosting account
//   MOLD_SALES_DIAG_DATABASE=<file> node mold-sales-summary.cjs      on a copy (tests)
// No YR_* variable is ever used or set: the settings check refuses any YR_* value beside settings.cjs.
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

const KINDS = {'قوالب البلوك المتحركة': 'moving', 'قوالب البلوك الثابتة': 'fixed'};
const CALL_DAYS = 3000;
const DAY_MS = 24 * 3600_000;

function databaseFile() {
  if (process.env.MOLD_SALES_DIAG_DATABASE) return path.resolve(process.env.MOLD_SALES_DIAG_DATABASE);
  const home = process.env.HOME || '/home/youriedx', app = path.join(home, 'yourrest-crm');
  const {loadSettings} = require(path.join(app, 'release', 'operations', 'config.cjs'));
  return path.resolve(loadSettings(app).YR_DATABASE_PATH);
}
/** portable/mold-sales-summary.mjs moldSalesDate. */
function salesDate(value) {
  if (typeof value !== 'string' || !/^(20\d{2}|2100)-\d{2}-\d{2}$/.test(value)) return null;
  const instant = new Date(value + 'T00:00:00Z');
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value ? value : null;
}
const round = value => Math.sign(value) * Math.round(Math.abs(value));
/** portable/mold-sales-summary.mjs moldSalesLine. */
function salesLine(item) {
  if (!item || typeof item !== 'object') return null;
  const kind = Object.hasOwn(KINDS, item.product) ? KINDS[item.product] : null;
  if (!kind) return null;
  const quantity = item.quantity, price = item.unitPrice;
  if (typeof quantity !== 'number' || typeof price !== 'number' || !Number.isFinite(quantity) || !Number.isFinite(price) || price < 0) return 'bad';
  const micro = round(quantity * 1e6), halalas = round(quantity * price * 100);
  if (!Number.isSafeInteger(micro) || !Number.isSafeInteger(halalas) || Math.abs(quantity) >= 1e8) return 'bad';
  return {kind, micro, halalas};
}
/** portable/mold-sales-summary.mjs moldSalesDays: the day-and-kind rows and what was left out. */
function summarize(rows) {
  const totals = new Map(), skipped = {badDate: 0, badData: 0, badLine: 0};
  for (const row of rows) {
    let data = row.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
    const items = data && typeof data === 'object' && Array.isArray(data.items) ? data.items : null;
    if (!items) { skipped.badData++; continue; }
    const lines = items.map(salesLine).filter(Boolean);
    if (!lines.length) continue;
    const date = salesDate(row.date);
    if (!date) { skipped.badDate++; continue; }
    for (const line of lines) {
      if (line === 'bad') { skipped.badLine++; continue; }
      const key = date + '|' + line.kind, total = totals.get(key) || {date, kind: line.kind, micro: 0, halalas: 0};
      total.micro += line.micro; total.halalas += line.halalas; totals.set(key, total);
    }
  }
  const order = ['moving', 'fixed'];
  const days = [...totals.values()].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : order.indexOf(a.kind) - order.indexOf(b.kind))
    .map(total => ({date: total.date, kind: total.kind, quantity: total.micro / 1e6, amountHalalas: total.halalas}));
  return {days, skipped};
}
const decimals = value => { const text = String(value); const exp = /e-(\d+)$/.exec(text); if (exp) return Number(exp[1]); const dot = text.indexOf('.'); return dot < 0 ? 0 : text.length - dot - 1; };

/** After the release (2026-12-20): what the CRM's state row and audit lines say of the sends, as dates, flags and counts only (the
 *  state holds no amount, customer or invoice; nothing of lastError but its code and HTTP status is read). A send that went through is
 *  proved by an audit line and by sentAt with the last send's counts; the state row alone is not (it is written when the route is missing
 *  or a call fails too). */
function sendingState(text, db) {
  let value = null;
  try { value = text ? JSON.parse(text) : null; } catch { value = null; }
  const object = value && typeof value === 'object' ? value : {};
  const day = key => typeof object[key] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(object[key]) ? object[key].slice(0, 16) : null;
  const count = key => Number.isSafeInteger(object.last && object.last[key]) ? object.last[key] : null;
  const last = object.last && typeof object.last === 'object' ? {at: typeof object.last.at === 'string' ? object.last.at.slice(0, 16) : null, reason: typeof object.last.reason === 'string' ? object.last.reason.slice(0, 20) : null,
    from: typeof object.last.from === 'string' ? object.last.from.slice(0, 10) : null, to: typeof object.last.to === 'string' ? object.last.to.slice(0, 10) : null,
    calls: count('calls'), days: count('days'), received: count('received'), removed: count('removed'), stored: count('stored')} : null;
  const error = object.lastError && typeof object.lastError === 'object' ? {code: typeof object.lastError.code === 'string' ? object.lastError.code.slice(0, 40) : null, http: Number.isSafeInteger(object.lastError.http) ? object.lastError.http : null} : null;
  const audits = db.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS newest FROM crm_audit WHERE record_id='mold-sales-summary' AND action='mold-sales-summary:sync'").get();
  return {sentAt: day('sentAt'), sentRevision: Number.isSafeInteger(object.sentRevision) ? object.sentRevision : null, routeMissing: !!object.routeMissingAt, refused: !!object.refusedAt, lastError: error, last,
    auditLines: Number(audits.n), newestAuditAt: typeof audits.newest === 'string' ? audits.newest.slice(0, 16) : null};
}
const sendingVerdict = sending => sending.auditLines && sending.last
  ? `SENT: ${sending.auditLines} (LAST ${sending.last.at} ${sending.last.reason}, ${sending.last.from} TO ${sending.last.to}, DAYS ${sending.last.days}, RECEIVED ${sending.last.received}, STORED ${sending.last.stored}, REMOVED ${sending.last.removed})${sending.lastError ? ' / LAST ERROR: ' + sending.lastError.code + ' ' + sending.lastError.http : ''}`
  : `NOT SENT YET${sending.routeMissing ? ' (ROUTE NOT AVAILABLE)' : ''}${sending.lastError ? ' (LAST ERROR: ' + sending.lastError.code + ' ' + sending.lastError.http + ')' : ''}`;

function run() {
  const db = new DatabaseSync(databaseFile(), {readOnly: true});
  try {
    const rows = db.prepare('SELECT date, document_type, data, total_cents FROM crm_erp_sales ORDER BY date, id').all();
    const report = {documents: rows.length, first: null, last: null, badDate: 0, badData: 0, totals: {match: 0, mismatch: 0, maxDifferenceHalalas: 0},
      molds: {documents: 0, sales: 0, returns: 0, lines: 0, badLines: 0, moreThanSixDecimals: 0, signAgainstType: 0}};
    for (const row of rows) {
      const date = salesDate(row.date);
      if (!date) report.badDate++;
      else { if (!report.first || date < report.first) report.first = date; if (!report.last || date > report.last) report.last = date; }
      let data = null;
      try { data = JSON.parse(row.data); } catch { data = null; }
      const items = data && typeof data === 'object' && Array.isArray(data.items) ? data.items : null;
      if (!items) { report.badData++; continue; }
      // The document's lines against its saved total: every line, mold or not (the total holds only the lines the import kept).
      let sum = 0, readable = true;
      for (const item of items) {
        const q = item && item.quantity, p = item && item.unitPrice;
        if (typeof q !== 'number' || typeof p !== 'number' || !Number.isFinite(q) || !Number.isFinite(p)) { readable = false; continue; }
        sum += round(q * p * 100);
      }
      const difference = Math.abs(sum - Number(row.total_cents));
      if (readable && difference === 0) report.totals.match++;
      else { report.totals.mismatch++; if (readable && difference > report.totals.maxDifferenceHalalas) report.totals.maxDifferenceHalalas = difference; }
      const moldItems = items.filter(item => item && typeof item === 'object' && Object.hasOwn(KINDS, item.product));
      if (!moldItems.length) continue;
      report.molds.documents++;
      if (row.document_type === 'return') report.molds.returns++; else report.molds.sales++;
      for (const item of moldItems) {
        report.molds.lines++;
        if (salesLine(item) === 'bad') report.molds.badLines++;
        if (typeof item.quantity === 'number' && decimals(Math.abs(item.quantity)) > 6) report.molds.moreThanSixDecimals++;
        if (typeof item.quantity === 'number' && (row.document_type === 'return' ? item.quantity > 0 : item.quantity < 0)) report.molds.signAgainstType++;
      }
    }
    const summary = summarize(rows);
    const span = report.first ? Math.round((Date.parse(report.last + 'T00:00:00Z') - Date.parse(report.first + 'T00:00:00Z')) / DAY_MS) + 1 : 0;
    const would = {dayKindRows: summary.days.length, moving: summary.days.filter(day => day.kind === 'moving').length, fixed: summary.days.filter(day => day.kind === 'fixed').length,
      spanDays: span, calls: span ? Math.ceil(span / CALL_DAYS) : 0, bodyBytes: Buffer.byteLength(JSON.stringify({from: report.first, to: report.last, days: summary.days})), skipped: summary.skipped};
    const state = db.prepare("SELECT revision FROM crm_erp_import_state WHERE id='yourrest-industries'").get();
    const sent = db.prepare("SELECT owner_id AS state FROM crm_settings WHERE id='mold-sales-summary'").get();
    const sending = sendingState(sent ? sent.state : null, db);
    const verdict = `ERP DOCUMENTS: ${report.documents} / FROM ${report.first || '-'} TO ${report.last || '-'} / TOTALS MATCH: ${report.totals.match}, MISMATCH: ${report.totals.mismatch} (MAX ${report.totals.maxDifferenceHalalas} HALALAS) / MOLD DOCUMENTS: ${report.molds.documents} (RETURNS ${report.molds.returns}) / DAY-KIND ROWS: ${would.dayKindRows} / CALLS: ${would.calls} / LEFT OUT: ${summary.skipped.badDate + summary.skipped.badData + summary.skipped.badLine}`;
    return {readOnly: true, ...report, wouldSend: would, revision: state ? Number(state.revision) : null, stateSaved: !!sent, sending, verdict: verdict + ' / ' + sendingVerdict(sending)};
  } finally { db.close(); }
}

if (require.main === module) {
  try { const report = run(); console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); }
  catch (error) { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; }
}
module.exports = {run, summarize, salesLine, salesDate, sendingVerdict};
