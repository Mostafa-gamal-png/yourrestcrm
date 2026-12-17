'use strict';
// Read-only (2026-12-17): a representative's Android app (1.0.16) shows «فعّل تتبع خط السير لبدء العمل» with «تسجيل هذا الهاتف على
// حسابك: مطلوب» and, on «تفعيل التتبع», «التسجيل مرتبط بجهاز آخر». That text is the app's own check (ContinuousRouteTracker.verify):
// the plain GET of /api/mobile-route handed it today's route day of another device. The GET answers the newest day of today in the
// account's current scope and hides only an OPEN day whose collector has been quiet for half an hour, so another device's day came
// back when it was open and heard, or when it had ENDED and was the newest. The first run (2026-12-17) found two days of one
// representative starting at 06:00 to the millisecond (the usual phone took over a new device's day nobody heard, at the moment it
// started), and by id the GET answered the new device's ended day; since that day's release the GET puts the open day first, and this
// check does too (`getBefore20261217` shows what the earlier order answered). This prints, for every active
// representative and marketing officer whose phone reports a device conflict, or whose today has days of more than one device, or
// whose today's GET would answer another device's ended day: the role, the phone's last report (time, gate, counts, which message),
// and today's days in order (device as an ordinal, start, end, last point, last heard, points, open/quiet, which one the GET answers),
// how many days of the last week each device recorded, and equal starting times. Members are numbered in the order listed, never
// named or identified (no id, name, email, device id, place or coordinate). Nothing is written.
//   node tracking-device.cjs                                                    on the hosting account
//   TRACKING_DEVICE_DIAG_DATABASE=<file> TRACKING_DEVICE_DIAG_NOW=<ISO time> node ...   on a copy (tests)
// No YR_* variable is ever used or set: the settings check refuses any YR_* value beside settings.cjs.
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

const FIELD_ROLES = ['rep', 'marketing'];
const QUIET_MS = 30 * 60_000; // lib/mobile-route.ts MOBILE_SILENT_AFTER_MS
const riyadhDay = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'});
const journeyDate = at => riyadhDay.format(new Date(at));

function databaseFile() {
  if (process.env.TRACKING_DEVICE_DIAG_DATABASE) return path.resolve(process.env.TRACKING_DEVICE_DIAG_DATABASE);
  const home = process.env.HOME || '/home/youriedx', app = path.join(home, 'yourrest-crm');
  const {loadSettings} = require(path.join(app, 'release', 'operations', 'config.cjs'));
  return path.resolve(loadSettings(app).YR_DATABASE_PATH);
}
const scopeOf = value => value || 'all';
const isoOrEmpty = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : '';
const parse = text => { try { return JSON.parse(text || '{}') || {}; } catch { return {}; } };
/** The phone's messages that are about another device, by kind; any other text is `other` and is never printed. */
const messageKind = text => {
  const value = String(text || '');
  if (!value) return 'none';
  if (value.includes('مرتبط بجهاز آخر') || value.includes('مسجل على جهاز آخر')) return 'bound-to-another-device';
  if (value.includes('من جهاز آخر')) return 'recorded-by-another-device';
  if (value.includes('انتقل تسجيل خط السير إلى جهاز آخر')) return 'moved-to-another-device';
  if (value.includes('تعارض يوم العمل أو الجهاز')) return 'stopped-on-conflict';
  return 'other';
};
const DEVICE_KINDS = ['bound-to-another-device', 'recorded-by-another-device', 'moved-to-another-device', 'stopped-on-conflict'];
/** lib/mobile-route.ts mobileDayHeardAt: the start, the newest sample (captured or received) and the newest interruption. */
function heardAt(day, receivedAt) {
  let latest = Date.parse(day.started_at);
  for (const value of [day.last_point_at, receivedAt, ...(Array.isArray(day.gaps) ? day.gaps.map(gap => gap && gap.to) : [])]) { const at = Date.parse(value || ''); if (Number.isFinite(at) && at > latest) latest = at; }
  return new Date(latest).toISOString();
}
/** lib/mobile-route-server.ts mobileDayQuiet: an open day quiet by its own times, and still quiet with its newest received sample. */
const quiet = (day, now) => !day.ended_at && now - Date.parse(heardAt(day)) >= QUIET_MS && now - Date.parse(heardAt(day, day.max_received_at)) >= QUIET_MS;

function run(now = process.env.TRACKING_DEVICE_DIAG_NOW ? Date.parse(process.env.TRACKING_DEVICE_DIAG_NOW) : Date.now()) {
  const db = new DatabaseSync(databaseFile(), {readOnly: true}), today = journeyDate(now), weekStart = journeyDate(now - 7 * 86_400_000);
  try {
    const members = db.prepare(`SELECT id, role, region_scope FROM crm_members WHERE active = 1 AND role IN (${FIELD_ROLES.map(() => '?').join(',')}) ORDER BY id`).all(...FIELD_ROLES);
    const devices = new Map(db.prepare("SELECT member_id, app_version, reported_at, data FROM crm_member_devices WHERE platform = 'android-app'").all().map(row => [row.member_id, row]));
    const days = db.prepare(`SELECT d.id, d.member_id, d.device_id, d.date, d.region_scope, d.started_at, d.ended_at, d.last_point_at, d.data,
        (SELECT COUNT(*) FROM crm_mobile_route_points p WHERE p.day_id = d.id) AS points,
        (SELECT MAX(p.received_at) FROM crm_mobile_route_points p WHERE p.day_id = d.id) AS max_received_at
      FROM crm_mobile_route_days d WHERE d.date >= ? ORDER BY d.started_at, d.id`).all(weekStart);
    const byMember = new Map();
    for (const day of days) { day.gaps = parse(day.data).gaps; const list = byMember.get(day.member_id) || []; list.push(day); byMember.set(day.member_id, list); }
    // Equal starting times of two devices on one member's date and scope, over the whole table: the GET then picks between them by id.
    const ties = db.prepare(`SELECT COUNT(*) AS pairs, COUNT(DISTINCT a.member_id || '|' || a.date) AS memberDays, MAX(a.date) AS lastDate FROM crm_mobile_route_days a JOIN crm_mobile_route_days b
      ON b.member_id = a.member_id AND b.date = a.date AND b.region_scope = a.region_scope AND b.started_at = a.started_at AND b.id > a.id AND b.device_id <> a.device_id`).get();
    const report = {checkedAt: new Date(now).toISOString(), today, readOnly: true, fieldMembers: members.length, membersWithDaysToday: 0, membersWithTwoDevicesToday: 0,
      phonesReportingDeviceConflict: 0, getAnswersEndedDayOfAnotherDevice: 0, getAnswersOpenDayOfAnotherDevice: 0,
      equalStartsOfTwoDevices: {pairs: ties.pairs || 0, memberDays: ties.memberDays || 0, lastDate: ties.lastDate || ''}, members: []};
    for (const member of members) {
      const scope = scopeOf(member.region_scope), list = byMember.get(member.id) || [];
      const todays = list.filter(day => day.date === today && day.region_scope === scope);
      const ordinal = new Map();
      for (const day of list) if (!ordinal.has(day.device_id)) ordinal.set(day.device_id, ordinal.size + 1);
      const device = devices.get(member.id), data = device ? parse(device.data) : {};
      const error = messageKind(data.error), syncError = messageKind(data.syncError);
      // The GET (app/api/mobile-route/route.ts): the open day first, then the newest by started_at, then by id; an open day quiet
      // for half an hour is not answered. Before 2026-12-17 the open day did not come first (see the header).
      const order = (a, b) => (a.ended_at ? 1 : 0) - (b.ended_at ? 1 : 0) || (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
      const newest = [...todays].sort(order)[0] || null;
      const byStartOnly = [...todays].sort((a, b) => a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0)[0] || null;
      const answered = newest && !(quiet(newest, now)) ? newest : null;
      const devicesToday = new Set(todays.map(day => day.device_id)).size;
      const otherDeviceToday = answered && todays.some(day => day.device_id !== answered.device_id);
      const endedOther = !!answered && !!answered.ended_at && otherDeviceToday;
      const openOther = !!answered && !answered.ended_at && otherDeviceToday;
      const flagged = DEVICE_KINDS.includes(error) || DEVICE_KINDS.includes(syncError);
      if (todays.length) report.membersWithDaysToday++;
      if (devicesToday > 1) report.membersWithTwoDevicesToday++;
      if (flagged) report.phonesReportingDeviceConflict++;
      if (endedOther) report.getAnswersEndedDayOfAnotherDevice++;
      if (openOther) report.getAnswersOpenDayOfAnotherDevice++;
      if (!flagged && devicesToday < 2 && !endedOther) continue;
      const week = {};
      for (const day of list) { const key = 'device' + ordinal.get(day.device_id); week[key] = week[key] || {days: 0, firstDate: day.date, lastDate: day.date}; week[key].days++; week[key].lastDate = day.date; }
      const startCounts = new Map(); for (const day of todays) startCounts.set(day.started_at, (startCounts.get(day.started_at) || 0) + 1);
      report.members.push({
        member: report.members.length + 1,
        role: member.role,
        phone: device ? {reportedAt: isoOrEmpty(device.reported_at), appVersion: device.app_version || '', gate: data.gate || '', missing: Array.isArray(data.missing) ? data.missing : [], enrolled: data.enrolled === true, tracking: data.tracking === true, pendingCount: data.pendingCount ?? null, pendingGapCount: data.pendingGapCount ?? null, error, syncError} : null,
        today: todays.map(day => ({device: ordinal.get(day.device_id), startedAt: isoOrEmpty(day.started_at), endedAt: isoOrEmpty(day.ended_at), lastPointAt: isoOrEmpty(day.last_point_at), heardAt: heardAt(day, day.max_received_at), points: day.points, gaps: Array.isArray(day.gaps) ? day.gaps.length : 0, open: !day.ended_at, quiet: quiet(day, now), answeredByGet: !!answered && answered.id === day.id, sameStartAsAnother: startCounts.get(day.started_at) > 1})),
        get: answered ? {device: ordinal.get(answered.device_id), ended: !!answered.ended_at} : null,
        getBefore20261217: byStartOnly && !quiet(byStartOnly, now) ? {device: ordinal.get(byStartOnly.device_id), ended: !!byStartOnly.ended_at} : null,
        devicesToday,
        deviceFirstSeenToday: [...ordinal.entries()].filter(([id]) => list.find(day => day.device_id === id).date === today).map(([, n]) => n),
        lastWeek: week
      });
    }
    report.verdict = `FIELD MEMBERS ${members.length}; PHONES REPORTING A DEVICE CONFLICT ${report.phonesReportingDeviceConflict}; TWO DEVICES TODAY ${report.membersWithTwoDevicesToday}; GET ANSWERS ANOTHER DEVICE'S ENDED DAY ${report.getAnswersEndedDayOfAnotherDevice}; EQUAL STARTS OF TWO DEVICES ${report.equalStartsOfTwoDevices.pairs}`;
    return report;
  } finally { db.close(); }
}

if (require.main === module) {
  try { const report = run(); console.log(JSON.stringify(report, null, 2)); console.log(report.verdict); }
  catch (error) { console.log('DIAGNOSE STOP: ' + (error && error.message ? error.message : String(error))); process.exitCode = 1; }
}
module.exports = {run, messageKind, heardAt};
