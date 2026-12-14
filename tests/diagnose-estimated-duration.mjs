// The read-only count of the stops that ended without a confirmed departure and of the visits linked to them
// (scripts/diagnose/estimated-duration.cjs) on a synthetic database built from the real migrations, with made-up coordinates only:
// a stop the report estimates from its confirmed arrival, one from its first accurate reading inside, one with a single reading inside,
// one with inaccurate readings only, one with no factory location, one of an earlier day never closed, a completed stop, a stop open
// today, and recorded visits linked to them or to none. Its estimate is held equal to lib/journeys.ts journeyEstimate over many
// generated stops, the database is unchanged, and nothing but counts, minutes, months and times is printed. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const root = process.cwd(), require = createRequire(import.meta.url);
const {run, estimate} = require(path.join(root, 'scripts/diagnose/estimated-duration.cjs'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yr-diagnose-estimated-duration-')), file = path.join(temp, 'database.sqlite');
process.on('exit', () => fs.rmSync(temp, {recursive: true, force: true}));
let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

// lib/journeys.ts as the application runs it (type imports dropped by the transpiler, tracking-window beside it).
for (const name of ['journeys', 'tracking-window']) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'lib', name + '.ts'), 'utf8'), {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText
    .replace(/from (['"])\.\/([^'"]+)\1/g, (_, q, imp) => 'from ' + JSON.stringify('./' + imp + '.mjs'));
  fs.writeFileSync(path.join(temp, name + '.mjs'), code);
}
const {journeyEstimate} = await import(pathToFileURL(path.join(temp, 'journeys.mjs')).href);

// Made-up places: a factory at 24.5000, 46.5000 and readings around it.
const FACTORY = {latitude: 24.5, longitude: 46.5}, NEAR = {latitude: 24.5003, longitude: 46.5002}, FAR = {latitude: 24.52, longitude: 46.53};
const data = (extra = {}) => ({arrivalAt: null, departureAt: null, durationSeconds: null, durationUncertain: false, observedSeconds: 0, gaps: [], events: [], ...extra});
const at = (hhmm, day = '2026-12-10') => `${day}T${hhmm}:00.000Z`;

// The same answer as the application, stop by stop, over generated stops (a fixed seed: the same cases every run).
let seed = 7;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let compared = 0, estimatedCases = 0;
for (let n = 0; n < 400; n++) {
  const selected = Date.parse('2026-12-10T05:00:00.000Z') + Math.floor(random() * 3600) * 1000;
  const closed = random() < 0.85 ? new Date(selected + Math.floor(random() * 7200) * 1000).toISOString() : null;
  const located = random() < 0.9;
  const stop = {id: 's' + n, date: random() < 0.8 ? '2026-12-10' : '2026-12-14', selectedAt: new Date(selected).toISOString(), closedAt: closed,
    state: random() < 0.7 ? 'interrupted' : (random() < 0.5 ? 'onsite' : 'en_route'),
    snapshot: {customerName: 'x', region: 'central', latitude: located ? FACTORY.latitude : null, longitude: located ? FACTORY.longitude : null},
    data: data(random() < 0.3 ? {arrivalAt: new Date(selected + 600000).toISOString()} : random() < 0.1 ? {departureAt: new Date(selected + 3000000).toISOString()} : {})};
  const points = Array.from({length: Math.floor(random() * 16)}, (_, i) => ({id: 'p' + i, capturedAt: new Date(selected - 600000 + Math.floor(random() * 9000) * 1000).toISOString(),
    latitude: FACTORY.latitude + (random() - 0.5) * 0.002, longitude: FACTORY.longitude + (random() - 0.5) * 0.002, accuracy: [5, 20, 60, 75, 76, 120, NaN][Math.floor(random() * 7)]}));
  const mine = estimate(stop, points, '2026-12-14'), theirs = journeyEstimate(stop, points, '2026-12-14');
  eq(mine && {from: mine.from, to: mine.to, seconds: mine.seconds, fromArrival: mine.fromArrival}, theirs, 'the diagnose estimates stop ' + n + ' as the report does');
  compared++; if (theirs) estimatedCases++;
}
ok(estimatedCases > 20 && estimatedCases < 380, 'the generated stops include estimated and not estimated ones (' + estimatedCases + ' of ' + compared + ')');

// The synthetic database.
const db = new DatabaseSync(file);
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) db.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
const created = '2026-10-01T08:00:00.000Z', columns = db.prepare('PRAGMA table_info(crm_members)').all().map(c => c.name);
// Two representatives: a member has one open stop at most (crm_journey_one_open), and two are left open here.
for (const id of ['rep-1', 'rep-2']) {
  const memberValues = {id, user_id: 'u-' + id, email: id + '@example.test', name: 'SECRET-REP-NAME', role: 'rep', branch: 'main', region_scope: 'all', active: 1, target: 0, created_at: created, updated_at: created};
  const memberKeys = Object.keys(memberValues).filter(k => columns.includes(k));
  db.prepare(`INSERT INTO crm_members(${memberKeys.join(',')}) VALUES(${memberKeys.map(() => '?').join(',')})`).run(...memberKeys.map(k => memberValues[k]));
}
const record = (id, kind, values) => db.prepare('INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id, kind, null, 'rep-1', 'main', JSON.stringify(values), created, created);
record('cust-1', 'customer', {name: 'SECRET-CUSTOMER-NAME', region: 'central'});
const stop = (id, date, selectedAt, closedAt, state, journeyData, located = true, member = 'rep-1') => db.prepare('INSERT INTO crm_journey_stops(id,member_id,date,customer_id,region_scope,snapshot,selected_at,closed_at,state,data) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run(id, member, date, 'cust-1', 'all', JSON.stringify({customerName: 'SECRET-CUSTOMER-NAME', region: 'central', latitude: located ? FACTORY.latitude : null, longitude: located ? FACTORY.longitude : null}), selectedAt, closedAt, state, JSON.stringify(journeyData));
let serial = 0;
const point = (stopId, capturedAt, where, accuracy) => db.prepare('INSERT INTO crm_journey_points(stop_id,point_id,captured_at,received_at,latitude,longitude,accuracy) VALUES(?,?,?,?,?,?,?)').run(stopId, 'pt-' + (++serial), capturedAt, capturedAt, where.latitude, where.longitude, accuracy);
const visit = (id, values) => record(id, 'activity', {type: 'visit', date: '2026-12-10', ...values});

// From the confirmed arrival (10:10) to the last accurate reading inside (10:40): 30 minutes.
stop('stop-arrival', '2026-12-10', at('10:00'), at('10:50'), 'interrupted', data({arrivalAt: at('10:10'), durationUncertain: true, events: [{type: 'selected', at: at('10:00')}, {type: 'interrupted', at: at('10:50'), reason: 'customer_changed'}]}));
point('stop-arrival', at('10:05'), FAR, 10); point('stop-arrival', at('10:12'), NEAR, 10); point('stop-arrival', at('10:40'), NEAR, 15); point('stop-arrival', at('10:45'), NEAR, 200);
visit('v-arrival', {journeyStopId: 'stop-arrival', timingSource: 'journey', startedAt: at('10:10'), endedAt: ''});
// From the first accurate reading inside (11:04) to the last (11:12): 8 minutes, the case of the screenshot's kind.
stop('stop-first-inside', '2026-12-10', at('11:00'), at('11:13'), 'interrupted', data({events: [{type: 'selected', at: at('11:00')}, {type: 'interrupted', at: at('11:13'), reason: 'customer_changed'}]}));
point('stop-first-inside', at('11:02'), FAR, 60); point('stop-first-inside', at('11:04'), NEAR, 20); point('stop-first-inside', at('11:12'), NEAR, 30);
visit('v-first-inside', {journeyStopId: 'stop-first-inside', timingSource: 'journey', startedAt: '', endedAt: ''});
// One reading inside only: no estimate.
stop('stop-one', '2026-12-10', at('12:00'), at('12:30'), 'interrupted', data({events: [{type: 'selected', at: at('12:00')}, {type: 'interrupted', at: at('12:30'), reason: 'tracking_window_ended'}]}));
point('stop-one', at('12:10'), NEAR, 10); point('stop-one', at('12:20'), FAR, 10);
visit('v-one', {journeyStopId: 'stop-one', timingSource: 'journey', startedAt: '', endedAt: ''});
// Inaccurate readings only: no estimate.
// A reason that is not a plain word is never printed: «unknown».
stop('stop-blurred', '2026-12-10', at('13:00'), at('13:30'), 'interrupted', data({events: [{type: 'selected', at: at('13:00')}, {type: 'interrupted', at: at('13:30'), reason: 'SECRET reason <b>'}]}));
point('stop-blurred', at('13:05'), NEAR, 76); point('stop-blurred', at('13:15'), NEAR, 90);
// No factory location: no estimate.
stop('stop-unlocated', '2026-12-10', at('14:00'), at('14:30'), 'interrupted', data({events: [{type: 'selected', at: at('14:00')}, {type: 'interrupted', at: at('14:30'), reason: 'manual_end'}]}), false);
point('stop-unlocated', at('14:05'), NEAR, 10); point('stop-unlocated', at('14:15'), NEAR, 10);
// An earlier day never closed (state still «onsite»): an incomplete record, estimated 20 minutes.
stop('stop-unclosed', '2026-12-11', at('09:00', '2026-12-11'), null, 'onsite', data({arrivalAt: at('09:05', '2026-12-11')}));
point('stop-unclosed', at('09:06', '2026-12-11'), NEAR, 10); point('stop-unclosed', at('09:25', '2026-12-11'), NEAR, 10);
visit('v-unclosed', {journeyStopId: 'stop-unclosed', timingSource: 'journey', startedAt: at('09:05', '2026-12-11'), endedAt: ''});
// Readings before the customer was chosen only: none in the window.
stop('stop-early', '2026-12-10', at('16:00'), at('16:20'), 'interrupted', data({events: [{type: 'selected', at: at('16:00')}, {type: 'interrupted', at: at('16:20'), reason: 'customer_changed'}]}));
point('stop-early', at('15:50'), NEAR, 10); point('stop-early', at('15:55'), NEAR, 10);
// Accurate readings 100 m away whose 70 m circle reaches past 150 m.
const HUNDRED = {latitude: 24.5009, longitude: 46.5};
stop('stop-circle', '2026-12-10', at('17:00'), at('17:40'), 'interrupted', data({events: [{type: 'selected', at: at('17:00')}, {type: 'interrupted', at: at('17:40'), reason: 'day_ended'}]}));
point('stop-circle', at('17:10'), HUNDRED, 70); point('stop-circle', at('17:20'), HUNDRED, 70);
// Accurate readings about 600 m away.
const SIX_HUNDRED = {latitude: 24.5054, longitude: 46.5};
stop('stop-far', '2026-12-10', at('18:00'), at('18:10'), 'interrupted', data({events: [{type: 'selected', at: at('18:00')}, {type: 'interrupted', at: at('18:10'), reason: 'customer_changed'}]}));
point('stop-far', at('18:02'), SIX_HUNDRED, 10); point('stop-far', at('18:08'), FAR, 10);
// Completed: a confirmed departure, never estimated.
stop('stop-done', '2026-12-10', at('15:00'), at('15:40'), 'completed', data({arrivalAt: at('15:05'), departureAt: at('15:35'), durationSeconds: 1800}));
point('stop-done', at('15:06'), NEAR, 10); point('stop-done', at('15:30'), NEAR, 10);
visit('v-done', {journeyStopId: 'stop-done', timingSource: 'journey', startedAt: at('15:05'), endedAt: at('15:35'), durationSeconds: 1800});
// Open today: not an incomplete record yet.
stop('stop-today', '2026-12-14', at('06:00', '2026-12-14'), null, 'onsite', data({arrivalAt: at('06:05', '2026-12-14')}), true, 'rep-2');
point('stop-today', at('06:06', '2026-12-14'), NEAR, 10); point('stop-today', at('06:20', '2026-12-14'), NEAR, 10);
visit('v-today', {journeyStopId: 'stop-today', timingSource: 'journey', startedAt: at('06:05', '2026-12-14'), endedAt: ''});
// A visit timed by its form, linked to no stop.
visit('v-form', {timingSource: 'form', startedAt: at('16:00'), endedAt: at('16:20'), durationSeconds: 1200});
db.close();
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before = digest();

process.env.ESTIMATE_DIAG_DATABASE = file; process.env.ESTIMATE_DIAG_NOW = '2026-12-14T07:00:00.000Z';
const report = run(), printed = JSON.stringify(report);
eq(report.readOnly, true, 'the report says it read only');
eq(report.today, '2026-12-14', 'today is the day in Riyadh');
eq(report.stops, {total: 11, firstDate: '2026-12-10', lastDate: '2026-12-14', openToday: 1, completed: 1, interruptedAfterDeparture: 0, incomplete: 9, incompleteClosed: 8, incompleteDayEndedUnclosed: 1, unreadable: 0,
  incompleteWithoutFactoryLocation: 1, estimated: 3, estimatedFromArrival: 2, estimatedFromFirstInside: 1, notEstimatedFewerThanTwoInside: 5, notEstimatedZeroSeconds: 0, incompleteWithArrival: 2}, 'the stops by kind');
eq(report.estimateMinutes, {min: 8, median: 20, p90: 30, max: 30, buckets: {under5: 0, from5to15: 1, from15to30: 1, from30to60: 1, over60: 0}}, 'the estimated minutes');
eq(report.byMonth, {'2026-12': {incomplete: 9, estimated: 3}}, 'by month');
eq(report.confirmedMinutes, {count: 1, median: 30, p90: 30, max: 30}, 'the confirmed durations of the completed stops');
eq(report.completedSpanMinutes, {count: 1, median: 30, p90: 30, max: 30}, 'arrival to departure of the completed stops');
eq(report.arrivalToCloseMinutes, {count: 1, median: 40, p90: 40, max: 40}, 'from the confirmed arrival to the close');
eq(report.estimateEndToCloseMinutes, {count: 2, median: 1, p90: 10, max: 10}, 'from the estimate\'s end to the close');
eq(report.selectedToCloseMinutes, {count: 8, median: 30, p90: 50, max: 50}, 'from choosing the customer to the close of an incomplete stop');
eq(report.closeReasons, {customer_changed: 4, tracking_window_ended: 1, unknown: 1, manual_end: 1, never_closed: 1, day_ended: 1}, 'why the incomplete stops closed');
eq(report.closeReasonsNotEstimated, {tracking_window_ended: 1, unknown: 1, customer_changed: 2, day_ended: 1}, 'why the located ones with no estimate closed');
eq(report.whyNoEstimate, {noReadingsInWindow: 1, noAccurateReading: 1, oneReadingInside: 1, accurateWithin150ButCircleTooWide: 1, nearestAccurate150to300m: 0, nearestAccurate300to1000m: 1, nearestAccurate1to5km: 0, nearestAccurateOver5km: 0}, 'why there is no estimate');
eq(report.visits, {recorded: 7, linkedToStop: 6, linkedWithConfirmedEnd: 1, linkedWithoutEnd: 4, linkedWithoutEndShowingEstimate: 3, linkedWithoutEndStillNoDuration: 1, linkedToOpenStopToday: 1, linkedWithoutEndOnDepartedStop: 0, linkedStopMissing: 0}, 'the visits by kind');
eq(report.readings, {ofIncompleteStops: 19, ofIncompleteStopsLinkedToVisits: 11, maxOnOneIncompleteStop: 4, accurateInsideOfEstimatedStops: 6, allStops: 25}, 'the readings');
ok(report.verdict.includes('INCOMPLETE STOPS 9 (ESTIMATED 3)') && report.verdict.includes('MEDIAN MINUTES: ESTIMATE 20, CONFIRMED 30, ESTIMATE END TO CLOSE 1') && report.verdict.includes('VISITS WITHOUT A CONFIRMED END 4 (WOULD SHOW AN ESTIMATE 3)'), 'the verdict line');
for (const secret of ['SECRET-REP-NAME', 'SECRET-CUSTOMER-NAME', 'rep-1', 'rep-2', 'cust-1', 'stop-', 'v-', '24.5', '46.5', 'example.test', 'SECRET reason']) ok(!printed.includes(secret), 'nothing printed names ' + secret);
eq(digest(), before, 'the database is unchanged');

console.log(`diagnose estimated-duration: ${checks} checks passed (${compared} stops compared with lib/journeys.ts)`);
