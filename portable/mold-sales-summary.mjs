// The molds the ERP invoiced, for the products application's `sales-summary` route (agreed on 2026-12-20, yourrest-products#89,
// docs/MOLD-REQUESTS-CONTRACT-AR.md there): for each day and kind (moving or fixed block molds, the CRM's two mold products) the net
// quantity and the net value in whole halalas before VAT, returns taken off. Read from what crm_erp_sales holds and nothing else: a
// document the import did not save, a category not mapped or mapped to «استبعاد», and office sales never reach that table, so they never
// reach the summary. Each saved line is {product, quantity, unitPrice} with the quantity signed (a return below zero) and the unit price
// the line's net over its quantity (lib/erp-sales-server.ts), so a line's value is round(quantity × unitPrice × 100), which gives back the
// line's total as the ERP wrote it. The receiver stores everything or nothing (one wrong row refuses the call), so every row is checked
// here first: a day outside 2000-2100 or not a calendar day, a line whose numbers cannot be read, are left out and counted. Pure: used
// by the server (lib/mold-sales-summary-server.ts) and its tests; the read-only diagnose (scripts/diagnose/mold-sales-summary.cjs)
// keeps the same rule and a test holds the two equal.

/** The CRM's mold products and the kind the receiver knows them by. */
export const MOLD_SALES_KINDS = Object.freeze({'قوالب البلوك المتحركة': 'moving', 'قوالب البلوك الثابتة': 'fixed'});
const KIND_ORDER = ['moving', 'fixed'];
/** The receiver's limits: 8000 rows and 1 MB a call, a period of at most 3700 days. A call here covers at most 3000 days, so it holds
 *  at most 6000 rows (two kinds a day) and stays far under 1 MB. */
export const MOLD_SALES_ROW_LIMIT = 8000, MOLD_SALES_SPAN_DAYS = 3700, MOLD_SALES_CALL_DAYS = 3000, MOLD_SALES_BODY_LIMIT = 1024 * 1024;
const DAY_MS = 24 * 3600_000;

/** A day as the receiver takes it (YYYY-MM-DD, a year from 2000 to 2100, a real calendar day), else null.
 *  @param {unknown} value @returns {string | null} */
export function moldSalesDate(value) {
  if (typeof value !== 'string' || !/^(20\d{2}|2100)-\d{2}-\d{2}$/.test(value)) return null;
  const instant = new Date(value + 'T00:00:00Z');
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value ? value : null;
}
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS);
/** Rounded half away from zero, so a return is always the mirror of its sale. */
const round = value => Math.sign(value) * Math.round(Math.abs(value));

/**
 * One saved line's share: its kind, its quantity in millionths (the import reads six decimals) and its value in halalas; null when the
 * line is not a mold, and 'bad' when a mold line's numbers cannot be read.
 * @param {unknown} item
 * @returns {{kind: string, micro: number, halalas: number} | null | 'bad'}
 */
export function moldSalesLine(item) {
  if (!item || typeof item !== 'object') return null;
  const kind = Object.hasOwn(MOLD_SALES_KINDS, item.product) ? MOLD_SALES_KINDS[item.product] : null;
  if (!kind) return null;
  const quantity = item.quantity, price = item.unitPrice;
  if (typeof quantity !== 'number' || typeof price !== 'number' || !Number.isFinite(quantity) || !Number.isFinite(price) || price < 0) return 'bad';
  const micro = round(quantity * 1e6), halalas = round(quantity * price * 100);
  if (!Number.isSafeInteger(micro) || !Number.isSafeInteger(halalas) || Math.abs(quantity) >= 1e8) return 'bad';
  return {kind, micro, halalas};
}

/**
 * The days of the saved ERP documents, from their rows ({date, data}: data as stored, text or object). Each day and kind once, by day and
 * then moving before fixed; a day with no mold line is not there. skipped counts what was left out: documents whose day the receiver
 * would refuse (badDate) or whose data cannot be read (badData), and mold lines whose numbers cannot be read (badLine).
 * @param {Iterable<{date: unknown, data: unknown}>} rows
 */
export function moldSalesDays(rows) {
  const totals = new Map(), skipped = {badDate: 0, badData: 0, badLine: 0};
  for (const row of rows) {
    let data = row.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
    const items = data && typeof data === 'object' && Array.isArray(data.items) ? data.items : null;
    if (!items) { skipped.badData++; continue; }
    const lines = items.map(moldSalesLine).filter(Boolean);
    if (!lines.length) continue;
    const date = moldSalesDate(row.date);
    if (!date) { skipped.badDate++; continue; }
    for (const line of lines) {
      if (line === 'bad') { skipped.badLine++; continue; }
      const key = date + '|' + line.kind, total = totals.get(key) || {date, kind: line.kind, micro: 0, halalas: 0};
      total.micro += line.micro; total.halalas += line.halalas; totals.set(key, total);
    }
  }
  const days = [...totals.values()]
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .map(total => ({date: total.date, kind: total.kind, quantity: total.micro / 1e6, amountHalalas: total.halalas}));
  return {days, skipped};
}

/** The period a send covers: from the earliest to the latest of the days given (the saved invoices' first and last day, and what the last
 *  send covered, so a day whose invoices were all removed since is sent empty); null when there is none.
 *  @param {...unknown} days @returns {{from: string, to: string} | null} */
export function moldSalesPeriod(...days) {
  /** @type {string[]} */
  const valid = [];
  for (const day of days) { const date = moldSalesDate(day); if (date) valid.push(date); }
  valid.sort();
  return valid.length ? {from: valid[0], to: valid[valid.length - 1]} : null;
}

/**
 * The calls for a period: [from, to] cut into pieces of at most MOLD_SALES_CALL_DAYS days, each with the days inside it, so a history of
 * any length goes through. Each call replaces its own piece on the receiver, so together they replace the whole period.
 * @param {{from: string, to: string}} period
 * @param {{date: string, kind: string, quantity: number, amountHalalas: number}[]} days
 */
export function moldSalesCalls(period, days) {
  const calls = [];
  for (let from = period.from; from <= period.to; from = addDays(from, MOLD_SALES_CALL_DAYS)) {
    const last = addDays(from, MOLD_SALES_CALL_DAYS - 1), to = last < period.to ? last : period.to;
    calls.push({from, to, days: days.filter(day => day.date >= from && day.date <= to)});
  }
  return calls;
}
export const moldSalesSpan = (from, to) => daysBetween(from, to) + 1;

/** The receiver's answer to a call that went through: {from, to, received, removed, stored}; null for anything else. */
export function moldSalesSummaryAnswer(json) {
  if (!json || typeof json !== 'object') return null;
  if (!moldSalesDate(json.from) || !moldSalesDate(json.to)) return null;
  if (!['received', 'removed', 'stored'].every(key => Number.isSafeInteger(json[key]) && json[key] >= 0)) return null;
  return {from: json.from, to: json.to, received: json.received, removed: json.removed, stored: json.stored};
}
/** The products application before its release of the route: 400 invalid_payload with fields ["route"] and nothing else. */
export const moldSalesRouteMissing = answer => answer.kind === 'rejected' && answer.code === 'invalid_payload' && Array.isArray(answer.fields) && answer.fields.length === 1 && answer.fields[0] === 'route';

/** How long the CRM waits before asking again: an hour after the route was missing or the receiver refused what was sent (a refusal is
 *  this side's fault and repeating it at once changes nothing); a failed call (no answer, a server error) waits for the next check. A full
 *  send at least once a day even when nothing changed, so the receiver heals from anything that happened to it. */
export const MOLD_SALES_ROUTE_RETRY_MS = 3600_000, MOLD_SALES_REFUSED_RETRY_MS = 3600_000, MOLD_SALES_DAY_MS = DAY_MS;

/**
 * What one check does. state: what the CRM remembers (readMoldSalesState); revision: crm_erp_import_state's revision now (moved by every
 * import that writes crm_erp_sales, in the same batch), null when the table of the import state has no row yet.
 * @returns {{kind: 'send', reason: 'first'|'changed'|'daily'|'forced'} | {kind: 'none'|'wait', reason: string}}
 */
export function moldSalesPlan(state, revision, at, {force = false} = {}) {
  if (revision === null || revision === undefined) return {kind: 'none', reason: 'no_import_state'};
  const now = Date.parse(at), since = value => value ? now - Date.parse(value) : Infinity;
  if (!force && state.routeMissingAt && since(state.routeMissingAt) < MOLD_SALES_ROUTE_RETRY_MS) return {kind: 'wait', reason: 'route_not_available'};
  if (!force && state.refusedAt && since(state.refusedAt) < MOLD_SALES_REFUSED_RETRY_MS) return {kind: 'wait', reason: 'refused'};
  if (force) return {kind: 'send', reason: 'forced'};
  if (state.sentRevision === null || state.sentRevision === undefined) return {kind: 'send', reason: 'first'};
  if (state.sentRevision !== revision) return {kind: 'send', reason: 'changed'};
  if (since(state.sentAt) >= MOLD_SALES_DAY_MS) return {kind: 'send', reason: 'daily'};
  return {kind: 'none', reason: 'unchanged'};
}

/** What the CRM remembers (a row of crm_settings), read safely: anything unreadable is the empty state, so the next check sends it all. */
export function readMoldSalesState(text) {
  const empty = {sentRevision: null, sentAt: null, sentFrom: null, sentTo: null, routeMissingAt: null, routeLoggedAt: null, refusedAt: null, lastError: null, warnedAt: null, last: null};
  let value;
  try { value = JSON.parse(text); } catch { return empty; }
  if (!value || typeof value !== 'object') return empty;
  const time = key => typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key])) ? value[key] : null;
  return {...empty, sentRevision: Number.isSafeInteger(value.sentRevision) ? value.sentRevision : null, sentAt: time('sentAt'), sentFrom: moldSalesDate(value.sentFrom), sentTo: moldSalesDate(value.sentTo),
    routeMissingAt: time('routeMissingAt'), routeLoggedAt: time('routeLoggedAt'), refusedAt: time('refusedAt'), warnedAt: time('warnedAt'),
    lastError: value.lastError && typeof value.lastError === 'object' ? value.lastError : null, last: value.last && typeof value.last === 'object' ? value.last : null};
}
