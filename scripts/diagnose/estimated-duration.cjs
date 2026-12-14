'use strict';
// Read-only (the owner, 2026-12-14: «تمام موافق» to «عدّ حي للزيارات المتأثرة»): how many stops of «تقرير يوم المندوب» ended without a
// confirmed departure, how many of them the report now shows an estimated duration for (update-estimated-duration-20261213), and how
// many recorded visits are linked to them: the visits «جدول الزيارات» shows as «غير مكتملة». The estimate is the report's own rule
// (journeyEstimate in lib/journeys.ts, repeated here line for line; tests/diagnose-estimated-duration.mjs holds the two equal): from
// the confirmed arrival, else the first accurate reading inside the factory area, to the last accurate reading inside it, two readings
// at least. It also measures the readings such visits carry, to size reading them when the visits table is drawn. It prints counts,
// minutes, months and times only: no member, customer, place, coordinate or record id. Nothing is written.
//   node estimated-duration.cjs                                             on the hosting account
//   ESTIMATE_DIAG_DATABASE=<file> ESTIMATE_DIAG_NOW=<ISO time> node ...    on a copy (tests)
// No YR_* variable is ever used or set: the settings check refuses any YR_* value beside settings.cjs.
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

const ENTER_METERS = 150, MAX_ACCURACY = 75;
const riyadhDay = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'});
const journeyDate = at => riyadhDay.format(new Date(at));

function databaseFile() {
  if (process.env.ESTIMATE_DIAG_DATABASE) return path.resolve(process.env.ESTIMATE_DIAG_DATABASE);
  const home = process.env.HOME || '/home/youriedx', app = path.join(home, 'yourrest-crm');
  const {loadSettings} = require(path.join(app, 'release', 'operations', 'config.cjs'));
  return path.resolve(loadSettings(app).YR_DATABASE_PATH);
}
function distanceMeters(a, b) {
  const rad = Math.PI / 180, dlat = (b.latitude - a.latitude) * rad, dlon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dlon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
const stopState = (stop, day) => stop.date !== day && !stop.closedAt ? 'interrupted' : stop.state;
/** lib/journeys.ts journeyEstimate, the same steps: null, or {from, to, seconds, fromArrival}. */
function estimate(stop, points, day) {
  if (stop.data.departureAt || stopState(stop, day) !== 'interrupted') return null;
  const {latitude, longitude} = stop.snapshot; if (latitude === null || longitude === null || latitude === undefined || longitude === undefined) return null;
  const from = Date.parse(stop.selectedAt), until = stop.closedAt ? Date.parse(stop.closedAt) : Infinity;
  const inside = points.filter(point => { const at = Date.parse(point.capturedAt); return at >= from && at <= until && Number.isFinite(point.accuracy) && point.accuracy <= MAX_ACCURACY && distanceMeters(point, {latitude, longitude}) + point.accuracy <= ENTER_METERS; })
    .map(point => point.capturedAt).sort((a, b) => Date.parse(a) - Date.parse(b));
  if (inside.length < 2) return null;
  const start = stop.data.arrivalAt || inside[0], end = inside.at(-1), seconds = Math.floor((Date.parse(end) - Date.parse(start)) / 1000);
  return seconds > 0 ? {from: start, to: end, seconds, fromArrival: !!stop.data.arrivalAt, inside: inside.length} : null;
}
const parse = text => { try { return JSON.parse(text || '{}'); } catch { return null; } };
const median = sorted => sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : null;

function run(now = process.env.ESTIMATE_DIAG_NOW ? Date.parse(process.env.ESTIMATE_DIAG_NOW) : Date.now()) {
  const db = new DatabaseSync(databaseFile(), {readOnly: true}), today = journeyDate(now);
  try {
    const report = {checkedAt: new Date(now).toISOString(), today, readOnly: true,
      stops: {total: 0, firstDate: '', lastDate: '', openToday: 0, completed: 0, interruptedAfterDeparture: 0, incomplete: 0, incompleteClosed: 0, incompleteDayEndedUnclosed: 0, unreadable: 0,
        incompleteWithoutFactoryLocation: 0, estimated: 0, estimatedFromArrival: 0, estimatedFromFirstInside: 0, notEstimatedFewerThanTwoInside: 0, notEstimatedZeroSeconds: 0, incompleteWithArrival: 0},
      estimateMinutes: {min: null, median: null, p90: null, max: null, buckets: {under5: 0, from5to15: 0, from15to30: 0, from30to60: 0, over60: 0}},
      byMonth: {},
      visits: {recorded: 0, linkedToStop: 0, linkedWithConfirmedEnd: 0, linkedWithoutEnd: 0, linkedWithoutEndShowingEstimate: 0, linkedWithoutEndStillNoDuration: 0, linkedToOpenStopToday: 0, linkedWithoutEndOnDepartedStop: 0, linkedStopMissing: 0},
      readings: {ofIncompleteStops: 0, ofIncompleteStopsLinkedToVisits: 0, maxOnOneIncompleteStop: 0, accurateInsideOfEstimatedStops: 0, allStops: 0},
      verdict: ''};
    const stops = db.prepare('SELECT id, date, snapshot, selected_at AS selectedAt, closed_at AS closedAt, state, data FROM crm_journey_stops ORDER BY date, selected_at').all();
    const pointsOf = db.prepare('SELECT captured_at AS capturedAt, latitude, longitude, accuracy FROM crm_journey_points WHERE stop_id = ?');
    report.readings.allStops = db.prepare('SELECT COUNT(*) AS n FROM crm_journey_points').get().n;
    const byStop = new Map(), minutes = [];
    for (const row of stops) {
      report.stops.total++;
      if (!report.stops.firstDate) report.stops.firstDate = row.date;
      report.stops.lastDate = row.date;
      const snapshot = parse(row.snapshot), data = parse(row.data);
      if (!snapshot || !data) { report.stops.unreadable++; continue; }
      const stop = {...row, snapshot, data}, state = stopState(stop, today), month = String(row.date).slice(0, 7);
      const entry = {state, incomplete: false, estimated: null, departure: !!data.departureAt};
      byStop.set(row.id, entry);
      if (state === 'completed') { report.stops.completed++; continue; }
      if (state !== 'interrupted') { report.stops.openToday++; continue; }
      if (data.departureAt) { report.stops.interruptedAfterDeparture++; continue; }
      entry.incomplete = true;
      report.stops.incomplete++;
      if (row.closedAt) report.stops.incompleteClosed++; else report.stops.incompleteDayEndedUnclosed++;
      if (data.arrivalAt) report.stops.incompleteWithArrival++;
      const months = report.byMonth[month] || (report.byMonth[month] = {incomplete: 0, estimated: 0});
      months.incomplete++;
      if (snapshot.latitude === null || snapshot.longitude === null || snapshot.latitude === undefined || snapshot.longitude === undefined) { report.stops.incompleteWithoutFactoryLocation++; continue; }
      const points = pointsOf.all(row.id);
      report.readings.ofIncompleteStops += points.length;
      entry.readings = points.length;
      if (points.length > report.readings.maxOnOneIncompleteStop) report.readings.maxOnOneIncompleteStop = points.length;
      const result = estimate(stop, points, today);
      if (!result) {
        const inside = points.filter(p => Number.isFinite(p.accuracy) && p.accuracy <= MAX_ACCURACY && distanceMeters(p, snapshot) + p.accuracy <= ENTER_METERS).length;
        if (inside >= 2) report.stops.notEstimatedZeroSeconds++; else report.stops.notEstimatedFewerThanTwoInside++;
        continue;
      }
      entry.estimated = result;
      report.stops.estimated++; months.estimated++;
      if (result.fromArrival) report.stops.estimatedFromArrival++; else report.stops.estimatedFromFirstInside++;
      report.readings.accurateInsideOfEstimatedStops += result.inside;
      const m = result.seconds / 60; minutes.push(m);
      const b = report.estimateMinutes.buckets;
      if (m < 5) b.under5++; else if (m < 15) b.from5to15++; else if (m < 30) b.from15to30++; else if (m < 60) b.from30to60++; else b.over60++;
    }
    minutes.sort((a, b) => a - b);
    const round = value => value === null ? null : Math.round(value * 10) / 10;
    Object.assign(report.estimateMinutes, {min: round(minutes[0] ?? null), median: round(median(minutes)), p90: round(percentile(minutes, 0.9)), max: round(minutes.at(-1) ?? null)});
    const visits = db.prepare("SELECT data FROM crm_records WHERE kind = 'activity' AND json_extract(data, '$.type') = 'visit'").all();
    for (const row of visits) {
      report.visits.recorded++;
      const data = parse(row.data); if (!data || !data.journeyStopId) continue;
      report.visits.linkedToStop++;
      const stop = byStop.get(data.journeyStopId);
      if (!stop) { report.visits.linkedStopMissing++; continue; }
      if (data.endedAt) { report.visits.linkedWithConfirmedEnd++; continue; }
      if (!stop.incomplete) { if (stop.state === 'interrupted' || stop.state === 'completed') report.visits.linkedWithoutEndOnDepartedStop++; else report.visits.linkedToOpenStopToday++; continue; }
      report.visits.linkedWithoutEnd++;
      report.readings.ofIncompleteStopsLinkedToVisits += stop.readings || 0;
      if (stop.estimated) report.visits.linkedWithoutEndShowingEstimate++; else report.visits.linkedWithoutEndStillNoDuration++;
    }
    report.verdict = `INCOMPLETE STOPS ${report.stops.incomplete} (ESTIMATED ${report.stops.estimated}); VISITS WITHOUT A CONFIRMED END ${report.visits.linkedWithoutEnd} (WOULD SHOW AN ESTIMATE ${report.visits.linkedWithoutEndShowingEstimate}); READINGS OF INCOMPLETE STOPS ${report.readings.ofIncompleteStops}`;
    return report;
  } finally { db.close(); }
}

if (require.main === module) {
  try { const report = run(); console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); }
  catch (error) { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; }
}
module.exports = {run, estimate, distanceMeters, stopState};
