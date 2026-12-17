// The read-only check of the phones refused with «التسجيل مرتبط بجهاز آخر» (scripts/diagnose/tracking-device.cjs) on a synthetic
// database built from the real migrations: a representative whose today has two days that start at the same moment (the GET answers
// the ended one of the other device), one whose phone took the day over from another one that is recording again, one steady phone,
// one quiet phone, an inactive representative and a supervisor (never read). Ordinals, counts, flags and times only: no name, email,
// member id or device id printed, and the database unchanged. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';

const root = process.cwd(), require = createRequire(import.meta.url);
const {run, messageKind, heardAt} = require(path.join(root, 'scripts/diagnose/tracking-device.cjs'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yr-diagnose-tracking-device-')), file = path.join(temp, 'database.sqlite');
process.on('exit', () => fs.rmSync(temp, {recursive: true, force: true}));
let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

const db = new DatabaseSync(file);
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(n => /^\d+.*\.sql$/.test(n)).sort()) db.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8').replaceAll('--> statement-breakpoint', ''));
// 10:42 in Riyadh on a Thursday.
const now = '2026-12-17T07:42:00.000Z', today = '2026-12-17', created = '2026-10-01T08:00:00.000Z';
const columns = db.prepare('PRAGMA table_info(crm_members)').all().map(c => c.name);
const member = (id, role, active = 1) => {
  const values = {id, user_id: 'u-' + id, email: id + '@yourrest.org', name: 'SECRET-NAME-' + id, role, branch: 'main', region_scope: 'all', active, target: 0, created_at: created, updated_at: created};
  const keys = Object.keys(values).filter(k => columns.includes(k));
  db.prepare(`INSERT INTO crm_members(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map(k => values[k]));
};
const PHONE = 'aaaaaaaa-1111-4111-8111-111111111111', TABLET = 'bbbbbbbb-2222-4222-8222-222222222222';
const day = (id, memberId, device, date, startedAt, endedAt, lastPointAt = null, gaps = []) => db.prepare('INSERT INTO crm_mobile_route_days(id,member_id,device_id,date,region_scope,started_at,ended_at,last_point_at,data) VALUES(?,?,?,?,?,?,?,?,?)')
  .run(id, memberId, device, date, 'all', startedAt, endedAt, lastPointAt, JSON.stringify({gaps, trackingWindow: '06-18'}));
let serial = 0;
const point = (dayId, capturedAt, receivedAt = capturedAt) => db.prepare('INSERT INTO crm_mobile_route_points(day_id,point_id,captured_at,received_at,latitude,longitude,accuracy) VALUES(?,?,?,?,?,?,?)').run(dayId, 'p' + (++serial), capturedAt, receivedAt, 24.7, 46.7, 10);
const device = (memberId, data) => db.prepare('INSERT INTO crm_member_devices(member_id,platform,app_version,reported_at,data) VALUES(?,?,?,?,?)').run(memberId, 'android-app', '1.0.16', '2026-12-17T07:41:00.000Z', JSON.stringify(data));

member('rep-tie-1', 'rep');
member('rep-taken-1', 'rep');
member('rep-steady-1', 'rep');
member('rep-quiet-1', 'rep');
member('rep-gone-1', 'rep', 0);
member('sup-1', 'supervisor');
// Two days of the same start: the tablet's began at 06:00 and was never heard, the phone took it over at the same moment and recorded;
// the tablet's id sorts after the phone's, so the GET of before 2026-12-17 answered the tablet's ended day.
day('mobile-tie-a', 'rep-tie-1', PHONE, today, '2026-12-17T03:00:00.000Z', null, '2026-12-17T07:40:00.000Z'); point('mobile-tie-a', '2026-12-17T07:40:00.000Z');
day('mobile-tie-b', 'rep-tie-1', TABLET, today, '2026-12-17T03:00:00.000Z', '2026-12-17T03:00:00.000Z');
day('mobile-tie-old', 'rep-tie-1', TABLET, '2026-12-15', '2026-12-15T03:00:00.000Z', '2026-12-15T15:00:00.000Z');
device('rep-tie-1', {gate: 'setup', missing: ['enrollment'], enrolled: false, tracking: false, pendingCount: 0, pendingGapCount: 0, error: 'التسجيل مرتبط بجهاز آخر', syncError: ''});
// The phone took the day over at 05:00 and is heard now.
day('mobile-taken-a', 'rep-taken-1', TABLET, today, '2026-12-17T03:00:00.000Z', '2026-12-17T04:30:00.000Z', '2026-12-17T04:30:00.000Z');
day('mobile-taken-b', 'rep-taken-1', PHONE, today, '2026-12-17T04:30:00.000Z', null, null, [{from: '2026-12-17T04:30:00.000Z', to: '2026-12-17T07:30:00.000Z', reason: 'gps_unavailable'}]);
device('rep-taken-1', {gate: 'ok', enrolled: true, tracking: true, error: '', syncError: ''});
day('mobile-steady', 'rep-steady-1', PHONE, today, '2026-12-17T03:00:00.000Z', null, '2026-12-17T07:41:00.000Z');
device('rep-steady-1', {gate: 'ok', enrolled: true, tracking: true, error: '', syncError: ''});
// Quiet since 07:00 by its times, but a backlog arrived at 07:30: not quiet.
day('mobile-quiet', 'rep-quiet-1', PHONE, today, '2026-12-17T03:00:00.000Z', null, '2026-12-17T07:00:00.000Z'); point('mobile-quiet', '2026-12-17T07:00:00.000Z', '2026-12-17T07:30:00.000Z');
device('rep-quiet-1', {gate: 'ok', enrolled: true, tracking: true, error: 'رسالة أخرى', syncError: ''});
day('mobile-gone', 'rep-gone-1', PHONE, today, '2026-12-17T03:00:00.000Z', null);
device('rep-gone-1', {gate: 'setup', error: 'التسجيل مرتبط بجهاز آخر'});
day('mobile-sup', 'sup-1', PHONE, today, '2026-12-17T03:00:00.000Z', null);
db.close();
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before = digest();

eq([messageKind(''), messageKind('التسجيل مرتبط بجهاز آخر'), messageKind('التتبع مسجل على جهاز آخر'), messageKind('خط السير يُسجَّل الآن من جهاز آخر على حسابك.'), messageKind('انتقل تسجيل خط السير إلى جهاز آخر على حسابك.'), messageKind('توقف التسجيل؛ راجع تعارض يوم العمل أو الجهاز.'), messageKind('خطأ آخر')],
  ['none', 'bound-to-another-device', 'bound-to-another-device', 'recorded-by-another-device', 'moved-to-another-device', 'stopped-on-conflict', 'other'], 'the phone messages by kind');
eq(heardAt({started_at: '2026-12-17T03:00:00.000Z', last_point_at: '2026-12-17T04:00:00.000Z', gaps: [{to: '2026-12-17T05:00:00.000Z'}]}, '2026-12-17T04:30:00.000Z'), '2026-12-17T05:00:00.000Z', 'heard at: the newest of the start, the sample, its receipt and an interruption');

process.env.TRACKING_DEVICE_DIAG_DATABASE = file; process.env.TRACKING_DEVICE_DIAG_NOW = now;
const report = run(), printed = JSON.stringify(report);
eq([report.readOnly, report.today, report.fieldMembers], [true, today, 4], 'active representatives and marketing officers only, today in Riyadh');
eq([report.membersWithDaysToday, report.membersWithTwoDevicesToday, report.phonesReportingDeviceConflict, report.getAnswersEndedDayOfAnotherDevice, report.getAnswersOpenDayOfAnotherDevice], [4, 2, 1, 0, 2], 'the counts: the GET answers the open day first');
eq(report.equalStartsOfTwoDevices, {pairs: 1, memberDays: 1, lastDate: today}, 'one pair of days of two devices with the same start');
eq(report.members.map(m => m.member), [1, 2], 'the steady and the quiet phones are not listed, nor the inactive representative or the supervisor; members are numbered');
const tie = report.members.find(m => m.phone && m.phone.error === 'bound-to-another-device');
eq(tie.phone, {reportedAt: '2026-12-17T07:41:00.000Z', appVersion: '1.0.16', gate: 'setup', missing: ['enrollment'], enrolled: false, tracking: false, pendingCount: 0, pendingGapCount: 0, error: 'bound-to-another-device', syncError: 'none'}, 'the phone report by kind');
eq(tie.today.map(d => [d.device, d.open, d.answeredByGet, d.sameStartAsAnother, d.points]), [[2, true, true, true, 1], [1, false, false, true, 0]], 'the GET answers the phone\'s open day, not the other device\'s ended day that started at the same moment');
eq(tie.getBefore20261217, {device: 1, ended: true}, 'the earlier order answered the other device\'s ended day');
eq([tie.get, tie.devicesToday, tie.deviceFirstSeenToday, tie.lastWeek], [{device: 2, ended: false}, 2, [2], {device1: {days: 2, firstDate: '2026-12-15', lastDate: today}, device2: {days: 1, firstDate: today, lastDate: today}}], 'the tablet recorded two days of the week, the phone first today');
const taken = report.members.find(m => m !== tie);
eq([taken.get, taken.today.map(d => [d.device, d.open, d.quiet, d.heardAt])], [{device: 2, ended: false}, [[1, false, false, '2026-12-17T04:30:00.000Z'], [2, true, false, '2026-12-17T07:30:00.000Z']]], 'a taken-over day: the GET answers the open day of the phone that took it');
ok(!printed.includes('SECRET-NAME') && !printed.includes('@yourrest.org') && !printed.includes('rep-') && !printed.includes('mobile-') && !printed.includes('aaaaaaaa') && !printed.includes('bbbbbbbb'), 'no name, email, member id, day id or device id');
ok(!printed.includes('مرتبط') && !printed.includes('رسالة أخرى') && !printed.includes('24.7'), 'no message text and no place');
eq(report.verdict, "FIELD MEMBERS 4; PHONES REPORTING A DEVICE CONFLICT 1; TWO DEVICES TODAY 2; GET ANSWERS ANOTHER DEVICE'S ENDED DAY 0; EQUAL STARTS OF TWO DEVICES 1", 'the verdict');
eq(digest(), before, 'the database is unchanged');

console.log(JSON.stringify({ok: true, checks, realHostingTested: false}));
