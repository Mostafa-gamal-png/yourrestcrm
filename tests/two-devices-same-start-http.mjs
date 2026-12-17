// A representative's usual phone refused all day with «التسجيل مرتبط بجهاز آخر» (2026-12-17, read live by scripts/diagnose/tracking-device.cjs:
// two days of today, both starting at 06:00 to the millisecond). Against the BUILT release (run the build first), on a temporary database with
// made-up people and places, the server's clock shifted to 08:31 of a working day, and two stand-ins of the Android app 1.0.16
// (scripts/lib/phone-standin.mjs: the same requests, the same checks of the answers):
//  1. A second device of the representative, enrolled on an earlier day, starts today's day from 06:00 and is never heard (no fix, no
//     interruption), so the day is quiet at once.
//  2. The usual phone, enrolled on earlier days too, is enrolled («تفعيل التتبع»): it takes the quiet day over at the moment it was last
//     heard, which is the moment it started, so both days start at 06:00. The other device's day sorts after the phone's by id.
//  3. The phone uploads what it records and is enrolled again (the button pressed a second time) without being refused: the GET answers the
//     phone's open day, never the other device's ended one. Before the release of 2026-12-17 both were refused with the screenshot's text.
//  4. The other device asks too: the GET answers the phone's open day, so that device's page is a companion and its app stays stopped.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bootBuiltApp} from '../scripts/lib/built-app.mjs';
import {PhoneStandIn, Failure, riyadhDate, windowStart} from '../scripts/lib/phone-standin.mjs';

// The stand-in plays these lines of the app; a change to any of them must be mirrored in scripts/lib/phone-standin.mjs.
const tracker = fs.readFileSync('mobile/android/app/src/main/java/org/yourrest/crm/ContinuousRouteTracker.java', 'utf8');
for (const marker of [
  'JSONObject day=response.optJSONObject("day");if(day!=null&&(!member.equals(day.optString("memberId"))||!deviceId.equals(day.optString("deviceId"))))throw new RouteApi.Failure(409,"التسجيل مرتبط بجهاز آخر");',
  'JSONObject response=api.call(null);\n                resetEmptyOwnerForAccount(response,member,expected);\n                recoverEmptyScopeForEnrollment(response,member);verify(response,member);',
  'JSONObject auth=api.call(null);verify(auth,owner);',
]) assert.ok(tracker.includes(marker), 'the phone stand-in no longer matches the app: ' + marker.slice(0, 90));

const members = [{id: 'owner', role: 'admin', name: 'مدير النظام'}, {id: 'mgr', role: 'manager', name: 'مدير المبيعات'},
  {id: 'sup1', role: 'supervisor', sup: 'mgr', region: 'eastern', name: 'المشرف'}, {id: 'rep1', role: 'rep', sup: 'sup1', region: 'eastern', name: 'مندوب'}];
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// A Sunday to Thursday at least four days ahead, at 08:31 in Riyadh.
let day = Date.now() + 4 * 86400_000;
while (![0, 1, 2, 3, 4].includes(new Date(riyadhDate(day) + 'T12:00:00Z').getUTCDay())) day += 86400_000;
const d0 = riyadhDate(day), sixAm = new Date(windowStart(d0)).toISOString();
const offset = Date.parse(d0 + 'T08:31:00+03:00') - Date.now(), clock = () => Date.now() + offset;
const earlier = windowStart(d0) - 3 * 86400_000;

const app = await bootBuiltApp({members}, {env: {NODE_OPTIONS: '--import ' + new URL('../scripts/lib/shifted-clock.mjs', import.meta.url).href, TEST_CLOCK_OFFSET_MS: String(offset)}});
try {
  const session = await app.login('rep1');
  const send = (method, body, cookie) => app.as(cookie)('/api/mobile-route', {method, ...(body ? {body} : {})});
  /** A device of rep1 enrolled three days ago, whose create key for today is `key`. */
  const device = key => {
    const phone = new PhoneStandIn({send, clock}); phone.signIn(session);
    Object.assign(phone.meta, {memberId: 'rep1', regionScope: 'eastern', memberRole: 'rep', enabled: '1', loggedOut: '0', userStopped: '0'}); phone.enrolledSince(earlier);
    phone.days.set(d0, {key, day: null}); return phone;
  };
  const other = device('ffffffff-ffff-4fff-bfff-ffffffffffff'), phone = device('00000000-0000-4000-8000-000000000000');
  const days = async () => (await app.db.prepare('SELECT id,device_id AS deviceId,started_at AS startedAt,ended_at AS endedAt FROM crm_mobile_route_days WHERE member_id=? AND date=? ORDER BY id').bind('rep1', d0).all()).results;

  // 1. The other device starts today's day from 06:00 and is never heard.
  const otherDay = await other.ensureDay(d0);
  check([otherDay.startedAt, otherDay.deviceId, otherDay.endedAt], [sixAm, other.deviceId, null], '1: the other device\'s day starts at 06:00');
  check((await send('GET', null, session)).json().day, null, '1: quiet since 06:00, the day is not reported to any device');

  // 2. «تفعيل التتبع» on the usual phone: it takes the day over at 06:00.
  Object.assign(phone.meta, {enabled: '0'});
  check((await phone.enroll('rep1')).enabled, true, '2: the phone is enrolled');
  const stored = await days(), mine = stored.find(d => d.deviceId === phone.deviceId), theirs = stored.find(d => d.deviceId === other.deviceId);
  check([mine.startedAt, mine.endedAt, theirs.startedAt, theirs.endedAt], [sixAm, null, sixAm, sixAm], '2: both days start at 06:00; the other device\'s ended at its own start');
  ok(theirs.id > mine.id, '2: the other device\'s day sorts after the phone\'s by id (the order that answered it before)');

  // 3. The phone records, uploads, and the button pressed again does not refuse it.
  const ids = [];
  for (let n = 0; n < 3; n++) { await sleep(25); ok(phone.capture(clock(), 26.4 + n * 0.0003, 50.1 + n * 0.0002), '3: captured'); ids.push(phone.points.at(-1).id); }
  check(await phone.sync(), null, '3: the phone uploads (before 2026-12-17: refused with «التسجيل مرتبط بجهاز آخر»)');
  const points = (await app.db.prepare('SELECT point_id AS id FROM crm_mobile_route_points WHERE day_id=?').bind(mine.id).all()).results.map(r => r.id);
  check([points.length, ids.every(id => points.includes(id))], [3, true], '3: every point on the phone\'s day, once');
  const again = await phone.enroll('rep1');
  check([again.enabled, again.error, again.pendingCount], [true, '', 0], '3: «تفعيل التتبع» again: enrolled, no error');
  const answer = (await send('GET', null, session)).json();
  check([answer.day?.id, answer.day?.deviceId, answer.day?.endedAt], [mine.id, phone.deviceId, null], '3: the GET answers the phone\'s open day');
  await sleep(25); ok(phone.capture(clock(), 26.41, 50.11), '3: one more point'); check(await phone.sync(), null, '3: a second upload');

  // 4. The other device: refused because the phone records (its page is a companion; its app stays stopped).
  const refused = await other.sync();
  ok(refused instanceof Failure && refused.status === 409 && refused.message === 'التسجيل مرتبط بجهاز آخر', '4: the other device is told another device records');
  console.log(JSON.stringify({suite: 'two-devices-same-start-http', checks, passed: true}));
} finally { await app.stop(); }
