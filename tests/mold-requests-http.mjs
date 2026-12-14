// Mold manufacturing requests over real HTTP against the BUILT release (run `pnpm build` first), sending to a stand-in production API
// (scripts/lib/products-mock.mjs, HTTPS with a throwaway CA) that checks the signature and fields as the PHP does: a representative
// asks for a mold for a customer of their own region, it is saved then signed and sent with the customer's Yourrest number; who sees
// and who may change it; a repeated tap; edits while received; production starting first (409, the edit withdrawn); cancelling;
// production unreachable (kept waiting on the §6 timetable, resend, the last known status with its reason); production without its
// secret; a release without the link settings (sending off, the rest of the CRM unaffected); the secret never in a page or answer.
// Since 2026-11-01: every role asks (customer service from its branch's customers), and the sales manager (since 2026-12-14 the
// administrator too, in his place) approves a request waiting for them, or withdraws the approval until production approves (production's approval route, the approval chain).
// Since 2026-11-02: a request's city as the sheet writes it, customer names up to 200 characters, a request deleted in production read as
// cancelled, the real reason when production refuses an approval (cancelled there, 404), and a request that waited through a restart
// sent as soon as any page loads. And once sent (accepted, or an attempt that may have arrived) a request's data is edited by the
// production manager only: the update is refused with production_only's text and production is not asked; a request production never
// stored (refused at its door, or never attempted) is still edited before its first send; a change queued by the earlier release that
// meets 409 production_only is final, shown with the reason, never sent again, and production's status from the answer is stored (or,
// without a usable status, production is still known to hold the request, whose status is then pulled); where the CRM never learned what
// production accepted, its refused copy stays marked unconfirmed through later errors; a queued change production refuses for its data
// (400) is dropped for good; the stand-in answers the CRM's ORIGINAL data again with 200 created:false even after the production
// manager edited the request there, and other data with 409; the update's refusal carries the request; the update's own SQL guard
// refuses a save once a send was claimed after its check; the sales manager's list shows each request's data as production holds it
// now (edited there); cancelling and design files are as before.
// Since 2026-11-03 (yourrest-products): every new request carries how the customer pays (cash or deferred, required; sent beside
// customer, salesman and specs; shown with each request waiting for the sales manager), and a request asked for before is resent exactly
// as first sent (200 created:false); a cancellation the production manager restores: the next status pull shows the request active again
// (cancelling and files back), a reason used before is refused here without asking production, a new one cancels it; a cancellation
// waiting for its resend is dropped once the CRM saw the request cancelled and then restored, while one that never reached production
// is still sent; and production answering a cancellation with the request not cancelled (restored, the reason used) is said, not retried,
// as no longer cancellable once the request was approved since; a cancellation waiting while a pull already saw it cancelled is settled,
// not sent again, and the restore is the next pull's (audited); a restore the release before this one already pulled (it stored the status
// alone, the CRM's cancelled marks kept) is settled by this release's next pull, while a cancellation still waiting, or a request
// production holds cancelled, is never cleared. Since production's second update of 2026-11-03: the quotation and PO numbers and their
// files (see its section): nothing asked or sent before the update, the update learned from an answer, an older request resent byte for
// byte; since 2026-11-05 no number (one from a page loaded before refused, a stored one kept and sent), a new request of any role kept in
// the CRM until its first quotation or PO file (no resend, timetable or page sends it), released by that file (the request, then its
// files), «missing» from production's flag with the file attached afterwards, and a quotation's or PO's file keeping the approvals while a
// design file undoes them. Who sees which request
// (the owner, 2026-11-03: two managers sharing a region, customer service's request in the waiting list only) and «رابط التصميم» removed
// (refused when sent, an older request's link kept and resent byte for byte). Since 2026-11-08 (the owner: «إجباري على الكل») every new
// request, of any role, is kept in the CRM until its first design file of its own (the customer's signature does not count): the first
// request below goes that way (saved, kept, released by its design file); the sections about a request's own flow use requests as the
// release before saved them (`create`: no data.designRequired), and the design file's hold has its own checks with the quotation's.
// Since 2026-11-09 (the owner: «عنوان لكل طلب قالب») every request carries its delivery address (its own section), and a customer not
// in the CRM never blocks a request (its own section, at the end).
// Synthetic isolated fixtures only: temporary SQLite, mocked sendmail, no production data, no real production application.
import assert from 'node:assert/strict';
import {bootBuiltApp} from '../scripts/lib/built-app.mjs';
import {startProductsMock} from '../scripts/lib/products-mock.mjs';
import {moldStatusObject} from '../portable/mold-rules.mjs';
import {signatureInput, signaturePng, withSignature} from '../scripts/lib/signature-png.mjs';
import {asBefore} from '../scripts/lib/mold-before.mjs';

const members = [
  {id: 'owner', role: 'admin'}, {id: 'sm', role: 'manager'},
  {id: 'sup', role: 'supervisor', sup: 'sm'}, {id: 'sup2', role: 'supervisor', sup: 'sm'},
  {id: 'rep', role: 'rep', sup: 'sup', region: 'eastern', name: 'أنور عبد الحكيم'}, {id: 'rep2', role: 'rep', sup: 'sup2'},
  {id: 'csm', role: 'customer_service_manager', sup: 'sm'}, {id: 'cs', role: 'customer_service', sup: 'csm'},
];
const roleOf = (who, roster = members) => roster.find(member => member.id === who)?.role;
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
/** A multipart body as the page's upload sends it (a design file, or the quotation's or PO's with its category). */
const multipart = async fields => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value && typeof value === 'object' && 'bytes' in value) form.set(key, new Blob([value.bytes]), value.name); else form.set(key, value);
  const encoded = new Response(form);
  return {body: Buffer.from(await encoded.arrayBuffer()), headers: {'Content-Type': encoded.headers.get('content-type')}};
};
const pdf = text => Buffer.from('%PDF-1.7 synthetic ' + text);
/** The design-files upload of a request, as the page sends it, through the given session. */
const uploader = as => async (id, name, bytes, category, who = 'rep') => { const encoded = await multipart({requestId: crypto.randomUUID(), id, ...(category ? {category} : {}), file: {name, bytes}}); return as(who)('/api/mold-requests/design-files', {method: 'POST', body: encoded.body, headers: encoded.headers}); };
// «رابط التصميم» is no longer asked for (2026-11-03): the form sends no design link. An older request's own is kept (see below).
const specs = {description: '200*400*27.5TH MM OPEN', core: 'open', vibrators: 2, model: 'old', halfBlock: 'none', moldWidth: 1380, gelbaSize: 795, moldNo: 'YR099-9', quantity: 1, notes: 'أول طلب'};
const DESIGN_URL_GONE = 'أُلغي رابط التصميم من الطلب؛ حدّث الصفحة وأرفق التصميم ملفًا.';
const mock = await startProductsMock();
const settings = {YR_PRODUCTS_API_URL: mock.url, YR_PRODUCTS_SECRET: mock.state.secret, NODE_EXTRA_CA_CERTS: mock.ca};
const app = await bootBuiltApp({members}, {env: settings});
try {
  const sessions = {};
  for (const member of members) sessions[member.id] = await app.login(member.id);
  const as = id => app.as(sessions[id]);
  const now = new Date().toISOString();
  const customer = (id, assignedTo, region) => app.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,?,'الرئيسي',?,?,?,1,'fixture')")
    .bind(id, assignedTo, JSON.stringify({name: 'مصنع ' + id, region, city: 'الدمام', address: 'حي الصناعية', phone: '0551234567', email: 'factory@example.com', code: 'ERP-' + id, branch: 'الرئيسي', assignedTo}), now, now).run();
  await customer('east1', 'rep', 'الشرقية'); await customer('west1', 'rep2', 'الغربية'); await customer('east2', 'rep', 'الشرقية');
  const number = async id => (await app.db.prepare('SELECT number FROM crm_customer_numbers WHERE customer_id=?').bind(id).first()).number;
  const get = async (who, query = '') => as(who)('/api/mold-requests' + query);
  const list = async who => (await get(who)).json();
  // A sales role's create, or edit, carries the customer's signature as the form sends it (2026-11-04: see its own section below).
  const post = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(roleOf(who), {requestId: crypto.randomUUID(), ...body})});
  // How the customer pays is chosen with every request (2026-11-03). save: the save alone (kept for its design file since 2026-11-08);
  // create: a request as the release before saved it, sent (asBefore).
  // A page of this release also sends the city and the customer's code (2026-11-14): given in `extra` as city and customer (never specs'
  // keys); without them the request is asked as a page loaded before 2026-11-09 asks it (customerId alone: that customer's own city and
  // code). A page of this release sends the customer typed, never customerId (2026-11-21: its own section near the end).
  const save = (who, customerId, {city, customer: typed, ...extra} = {}, ...payment) => post(who, {action: 'create', customerId, ...(typed ? {customer: typed} : {}), ...(city !== undefined ? {city} : {}), specs: {...specs, ...extra}, payment: payment.length ? payment[0] : 'cash'});
  const create = async (who, ...rest) => asBefore(app.db, body => post(who, body), await save(who, ...rest));
  const upload = uploader(as);
  const stored = async id => app.db.prepare('SELECT * FROM crm_mold_requests WHERE id=?').bind(id).first();
  const age = id => app.db.prepare("UPDATE crm_mold_requests SET remote_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(id).run();
  const calls = route => mock.state.calls.filter(call => call.route === route).length;

  // ---- who reaches the page
  check((await app.request('/api/mold-requests')).status, 401, 'anonymous: 401');
  check([(await get('cs')).status, (await get('csm')).status], [200, 200], 'customer service has the page too');
  check((await app.request('/api/mold-requests', {method: 'POST', headers: {Cookie: sessions.rep}, body: {action: 'create'}})).status, 403, 'no origin: refused');
  const empty = await list('rep');
  check([empty.requests, empty.linkReady, empty.canCreate, empty.statusError], [[], true, true, null], 'a representative: an empty list, the link ready, may ask');
  check([(await list('sup')).canCreate, (await list('cs')).canCreate, (await list('owner')).canCreate], [true, true, true], 'everyone asks');

  // ---- a request: saved (signed), kept until its design file (2026-11-08), then sent
  let res = await save('rep', 'east1');
  let body = await res.json();
  check([res.status, body.send, body.request.sending.state, body.request.sending.held, body.request.remote, calls('requests'), calls('design-files'), body.request.can.resend, body.request.can.attach], [200, {kind: 'none', code: 'design_file', fields: []}, 'waiting', 'design_file', null, 0, 0, false, true], 'saved with the customer\'s signature and kept for its design file: nothing sent, not even the signature; the attach action, no resend');
  res = await upload(body.request.id, 'رسم القالب.pdf', pdf('first design'));
  body = await res.json();
  check([res.status, body.file.state, body.request.sending.state, body.request.sending.held, body.request.remote.orderNo, body.request.remote.status, body.request.editable], [200, 'sent', 'sent', undefined, 92, 'received', true], 'its design file sends it: delivered, order 92, received, still editable; the file follows');
  check(mock.state.calls.filter(call => ['requests', 'design-files'].includes(call.route)).map(call => call.route === 'requests' ? 'request' : JSON.parse(call.body).name), ['request', 'توقيع العميل - م. خالد العتيبي.png', 'رسم القالب.pdf'], 'the request first, then the customer\'s signature, then the design file');
  check([body.request.remote.waitingStep, body.request.remote.approvals], ['sales', {required: true, sales: null, production: null, admin: null}], 'it waits for the sales manager\'s approval');
  const first = body.request.id;
  ok(/^mr-[0-9a-f-]{36}$/.test(first), 'the CRM request id is the contract crmRequestId');
  const sent = JSON.parse(mock.state.calls.findLast(call => call.route === 'requests').body);
  // Since 2026-11-14 a new request for a CRM customer carries its code (customer.erpCode) with its Yourrest number (the products team
  // confirmed it, schema 20): the request's data marks it (erpWithCrm).
  check(sent.customer, {crmNumber: await number('east1'), name: 'مصنع east1', address: 'حي الصناعية', city: 'Damam - الدمام', erpCode: 'ERP-east1'}, 'the customer by its Yourrest number with its code (since 2026-11-14), never its phone or email; one of the sheet\'s cities as the sheet writes it');
  check(JSON.parse((await stored(first)).data).erpWithCrm, true, 'the request is marked to send its customer\'s code, so every retry sends the same bytes');
  check(JSON.parse((await stored(first)).data).customer.city, 'Damam - الدمام', 'and stored that way, so a resend sends the same bytes');
  check(sent.salesman, {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, 'the representative');
  ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/.test(sent.requestedAt), 'requestedAt in Riyadh time with its offset');
  ok(mock.state.calls.every(call => call.signed || call.route === ''), 'every call was signed with the shared secret');
  check((await app.db.prepare("SELECT COUNT(*) AS n FROM crm_audit WHERE record_id=? AND action='mold-request:create'").bind(first).first()).n, 1, 'audited');

  // ---- what may not be asked
  check((await create('rep', 'west1')).status, 404, 'a customer outside the representative\'s region: 404');
  res = await create('rep', 'east1', {moldWidth: 999, core: 'half', designUrl: 'http://x'});
  body = await res.json();
  check([res.status, Object.keys(body.fields).sort(), body.fields.designUrl], [400, ['core', 'designUrl', 'moldWidth'], DESIGN_URL_GONE], 'wrong fields: 400 naming each one (a design link, from a page loaded before, says it was removed)');
  // «رابط التصميم» is no longer asked for (2026-11-03): a valid link from a page loaded before is refused too, nothing saved or sent.
  const linked = calls('requests');
  res = await create('rep', 'east1', {description: 'with a link', designUrl: 'https://drive.google.com/new'});
  body = await res.json();
  check([res.status, body.fields, body.error, calls('requests') - linked, (await app.db.prepare("SELECT COUNT(*) AS n FROM crm_mold_requests WHERE json_extract(data,'$.specs.description')='with a link'").first()).n], [400, {designUrl: DESIGN_URL_GONE}, DESIGN_URL_GONE, 0, 0], 'a design link on a new request: refused, said so, nothing saved or sent');
  check([JSON.parse((await stored(first)).data).specs.designUrl, Object.hasOwn(sent.specs, 'designUrl')], ['', false], 'a new request carries no design link and sends none');
  // How the customer pays is required (2026-11-03): none, or anything but cash or deferred, is refused before anything is saved or sent.
  const PAYMENT_REQUIRED = 'اختر طريقة الدفع: نقدي أو آجل', unpaid = calls('requests');
  for (const payment of [undefined, 'card', 'CASH', null]) {
    res = await create('rep', 'east1', {description: 'no payment'}, payment);
    body = await res.json();
    check([res.status, body.fields, body.error], [400, {payment: PAYMENT_REQUIRED}, PAYMENT_REQUIRED], 'payment ' + payment + ': 400 with the field\'s message');
  }
  body = await (await create('rep', 'east1', {moldWidth: 999}, undefined)).json();
  check(Object.keys(body.fields).sort(), ['moldWidth', 'payment'], 'named with the other wrong fields at once');
  check([calls('requests') - unpaid, (await app.db.prepare("SELECT COUNT(*) AS n FROM crm_mold_requests WHERE json_extract(data,'$.specs.description')='no payment'").first()).n], [0, 0], 'nothing saved or sent');
  check([sent.payment, Object.keys(sent), JSON.parse((await stored(first)).data).payment, (await list('rep')).requests.find(item => item.id === first).payment], ['cash', ['crmRequestId', 'requestedAt', 'customer', 'salesman', 'specs', 'payment'], 'cash', 'cash'],
    'the first request: its payment in the body beside customer, salesman and specs; stored with the request; on its view');
  const requestId = crypto.randomUUID(), once = withSignature('rep', {action: 'create', customerId: 'east2', specs, payment: 'cash', requestId});
  const before = calls('requests');
  const firstTap = await (await as('rep')('/api/mold-requests', {method: 'POST', body: once})).json();
  const secondTap = await (await as('rep')('/api/mold-requests', {method: 'POST', body: once})).json();
  check([secondTap.request.id, secondTap.request.sending.held, calls('requests') - before, (await app.db.prepare("SELECT COUNT(*) AS n FROM crm_mold_requests WHERE customer_id='east2'").first()).n], [firstTap.request.id, 'design_file', 0, 1], 'the same tap twice: one request (kept for its design file, nothing sent)');
  check((await as('rep')('/api/mold-requests', {method: 'POST', body: {...once, specs: {...specs, quantity: 4}}})).status, 409, 'the same receipt with other data: 409');

  // ---- who sees it
  const ids = async who => (await list(who)).requests.map(item => item.id).sort();
  check(await ids('rep2'), [], 'another representative: none');
  check([(await ids('sup')).length, (await ids('sm')).length, (await ids('owner')).length, (await ids('sup2')).length], [2, 2, 2, 0], 'his supervisor, the manager and the administrator: both; another supervisor: none');
  check((await post('sup', {action: 'update', payment: 'cash', id: first, version: 1, specs})).status, 403, 'only the representative who asked may change it');

  // ---- a customer name up to 200 characters, as production and the customers list take it
  await app.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('long1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع ' + 'ط'.repeat(190), region: 'الشرقية', city: 'الخبر', code: 'L-1'}), now, now).run();
  // Since 2026-11-14 its city is chosen from the sheet's (its own, «الخبر», is not one); chosen by its id (its own code).
  res = await create('rep', 'long1', {description: 'long name', city: 'Damam - الدمام'});
  body = await res.json();
  const long = JSON.parse(mock.state.calls.findLast(call => call.route === 'requests').body).customer;
  check([res.status, body.send.kind, [...long.name].length, long.city], [200, 'ok', 195, 'Damam - الدمام'], 'a 195-character customer name is asked for and sent whole; the city chosen');

  // ---- once sent, the production manager alone edits it: the CRM refuses the update and production is not asked
  const PRODUCTION_ONLY = 'بيانات الطلب يعدّلها مدير الإنتاج فقط؛ الطلب أُرسل للإنتاج، فتعديله من تطبيق المنتجات.';
  const PRODUCTION_ONLY_SENT = 'بيانات الطلب يعدّلها مدير الإنتاج فقط؛ التعديل لم يصل للإنتاج ولن يُعاد إرساله.';
  const CANCELLED_THERE = 'أُلغي الطلب في تطبيق الإنتاج؛ لم يعد التعديل أو الإلغاء ممكنًا.', CANCEL_LOCKED = 'اكتملت الاعتمادات أو بدأ الإنتاج قبل وصول الإلغاء؛ لم يعد الإلغاء ممكنًا.';
  // A send queued for its next try an hour away: no page load or timer sends it before the test's own resend.
  const nextTry = () => new Date(Date.now() + 3600_000).toISOString();
  const audits = async (id, action) => (await app.db.prepare('SELECT COUNT(*) AS n FROM crm_audit WHERE record_id=? AND action=?').bind(id, 'mold-request:' + action).first()).n;
  const sentRevision = mock.row(first).revision, requestsBefore = calls('requests');
  check((await list('rep')).requests.find(item => item.id === first).can, {edit: false, cancel: true, resend: false, approve: false, withdraw: false, attach: true, deleteFile: true}, 'sent, approvals pending: no edit; cancelling and design files as before');
  res = await post('rep', {action: 'update', payment: 'cash', id: first, version: 1, specs: {...specs, quantity: 2}});
  body = await res.json();
  check([res.status, body.error, calls('requests') - requestsBefore, JSON.parse((await stored(first)).data).specs.quantity, (await stored(first)).version, mock.row(first).revision, await audits(first, 'update')],
    [409, PRODUCTION_ONLY, 0, 1, 1, sentRevision, 0], 'the update of a sent request: 409 with production_only\'s text; nothing saved, audited or sent');
  check([body.request?.id, body.request?.can.edit, body.request?.can.cancel], [first, false, true], 'the refusal carries the request as it stands, so the screen drops its edit at once');
  check((await post('rep', {action: 'update', payment: 'cash', id: first, version: 99, specs: {...specs, quantity: 2}})).status, 409, 'whatever copy the screen held');
  // The same data again (a retry whose answer was lost): the stand-in answers 200 created:false, as production does, and nothing changes.
  await app.db.prepare("UPDATE crm_mold_requests SET outbox='send',next_attempt_at=? WHERE id=?").bind(nextTry(), first).run();
  body = await (await post('rep', {action: 'resend', id: first})).json();
  check([body.send.kind, body.request.sending.state, body.request.can.edit, mock.row(first).revision, calls('requests') - requestsBefore], ['ok', 'sent', false, sentRevision, 1], 'a retry of the same data: 200 created false at production, nothing changes there');
  // The production manager edits it there; the CRM's ORIGINAL again (an attempt whose answer was lost, say) is still a safe retry: 200
  // created false, production keeps its edit, and the CRM shows no refusal (the products side, 2026-11-02).
  const editedThere = mock.edit(first, {quantity: 5, notes: 'عدّلها مدير الإنتاج'});
  await app.db.prepare("UPDATE crm_mold_requests SET outbox='send',next_attempt_at=? WHERE id=?").bind(nextTry(), first).run();
  body = await (await post('rep', {action: 'resend', id: first})).json();
  check([body.send.kind, body.request.sending.state, body.request.sending.error, body.request.unconfirmed, body.request.specs.quantity, mock.row(first).quantity, mock.row(first).notes, mock.row(first).revision],
    ['ok', 'sent', null, false, 1, 5, 'عدّلها مدير الإنتاج', editedThere.revision], 'the original after a production edit: 200 created false, production keeps the edit, no refusal shown');

  // ---- a request production never stored is still the requester's to edit, until its first send reaches production
  mock.answerNext('requests', 400, {error: {code: 'invalid_payload', message: 'Some fields are missing or invalid.', fields: ['specs.notes']}});
  const unsent = (await (await create('rep', 'east2', {description: 'refused first'})).json()).request;
  check([unsent.sending.state, unsent.sending.error.code, unsent.sending.error.notStored, unsent.remote, unsent.can.edit, unsent.can.cancel], ['rejected', 'invalid_payload', true, null, true, true], 'refused at production\'s door (400) before it stored it: still editable');
  res = await post('rep', {action: 'update', payment: 'cash', id: unsent.id, version: unsent.version, specs: {...specs, description: 'refused first', notes: 'بدون ملاحظات خاصة'}});
  body = await res.json();
  check([res.status, body.send.kind, body.request.sending.state, body.request.specs.notes, body.request.remote.status, body.request.can.edit, await audits(unsent.id, 'update')], [200, 'ok', 'sent', 'بدون ملاحظات خاصة', 'received', false, 1], 'the edit is saved and sent; production holds it now, so no more edits');
  check(JSON.parse(mock.state.calls.findLast(call => call.route === 'requests').body).specs.notes, 'بدون ملاحظات خاصة', 'production received the edited data');
  check((await post('rep', {action: 'update', payment: 'cash', id: unsent.id, version: body.request.version, specs: {...specs, description: 'refused first'}})).status, 409, 'and the next edit is refused');

  // ---- the update's own guard (MOLD_NEVER_SENT_SQL): a send claimed between the check and the save keeps the request as it is. The test
  //  holds the database's write lock: the update reads the request (never sent), passes its check and waits at its save; a send's claim is
  //  committed meanwhile; the save then finds the request perhaps sent, and is refused as a sent request is.
  mock.answerNext('requests', 400, {error: {code: 'invalid_payload', message: 'Some fields are missing or invalid.', fields: ['specs.notes']}});
  const raced = (await (await create('rep', 'east2', {description: 'raced'})).json()).request;
  check(raced.can.edit, true, 'refused at production\'s door: still editable');
  await app.db.exec('BEGIN IMMEDIATE');
  let committed = false, racedUpdate;
  try {
    // Nothing on the update's way to its save writes: a refusal of its specifications answers while the lock is held.
    check((await post('rep', {action: 'update', payment: 'cash', id: raced.id, version: raced.version, specs: {...specs, description: 'raced', quantity: 0}})).status, 400, 'the update\'s way to its save only reads');
    await app.db.prepare("UPDATE crm_mold_requests SET last_attempt_at=?,next_attempt_at=?,mutation_id='raced-claim' WHERE id=?").bind(new Date().toISOString(), new Date(Date.now() + 60_000).toISOString(), raced.id).run();
    racedUpdate = post('rep', {action: 'update', payment: 'cash', id: raced.id, version: raced.version, specs: {...specs, description: 'raced', quantity: 3}});
    check(await Promise.race([racedUpdate.then(() => 'answered'), new Promise(resolve => setTimeout(resolve, 1500, 'waiting'))]), 'waiting', 'the update passed its check and waits at its save');
    await app.db.exec('COMMIT'); committed = true;
  } finally { if (!committed) await app.db.exec('ROLLBACK'); }
  res = await racedUpdate;
  body = await res.json();
  check([res.status, body.error, body.request.can.edit, JSON.parse((await stored(raced.id)).data).specs.quantity, (await stored(raced.id)).mutation_id, await audits(raced.id, 'update')],
    [409, PRODUCTION_ONLY, false, 1, 'raced-claim', 0], 'its SQL guard refused the save: production_only, nothing saved or audited, the send\'s claim intact');
  await app.db.prepare('UPDATE crm_mold_requests SET next_attempt_at=NULL WHERE id=?').bind(raced.id).run();

  // ---- production starts: the status is pulled once when the list opens
  mock.produce(first, {stages: ['laserCutting', 'box'], moldSerial: '093', productionDate: '2026-11-01'});
  await age(first);
  const statusCalls = calls('status');
  const opened = (await list('rep')).requests.find(item => item.id === first);
  check([calls('status') - statusCalls, opened.remote.status, opened.remote.stagesDone, opened.remote.moldSerial, opened.remote.stages.box, opened.editable, opened.can], [1, 'in_production', 2, '093', {done: true, at: '2026-11-02'}, false, {edit: false, cancel: false, resend: false, approve: false, withdraw: false, attach: false, deleteFile: false}], 'one status call; stages with dates, the serial; edit and cancel closed');
  await list('rep');
  check(calls('status') - statusCalls, 1, 'opened again within a minute: the stored status, no new call');
  res = await post('rep', {action: 'update', payment: 'cash', id: first, version: (await stored(first)).version, specs: {...specs, quantity: 3}});
  check(res.status, 409, 'the CRM itself refuses an edit once production has started');

  // ---- a change the earlier release queued (saved while it was editable) meets 409 production_only: final, shown, never sent again
  const second = (await (await create('rep', 'east2', {description: 'second mold'})).json()).request;
  check((await post('sm', {action: 'approve', id: second.id})).status, 200, 'the sales manager approves it');
  await app.db.prepare("UPDATE crm_mold_requests SET data=?,outbox='send',attempts=0,first_failed_at=NULL,next_attempt_at=?,last_error=NULL,version=version+1 WHERE id=?")
    .bind(JSON.stringify({...JSON.parse((await stored(second.id)).data), specs: {...specs, description: 'second mold', quantity: 7}}), nextTry(), second.id).run();
  mock.approve(second.id, 'production');
  const queued = calls('requests');
  res = await post('rep', {action: 'resend', id: second.id});
  body = await res.json();
  check([res.status, body.send.kind, body.request.specs.quantity, body.request.sending.state, body.request.sending.error.code, body.request.sending.error.reason, body.request.sending.error.final, body.request.unconfirmed, body.request.remote.waitingStep, body.request.can.edit, body.request.can.resend],
    [409, 'locked', 1, 'sent', 'request_locked', 'production_only', true, false, 'admin', false, false], '409 production_only: final; the data back to what production accepted; production\'s status from the answer stored (production approved meanwhile)');
  check(body.error, PRODUCTION_ONLY_SENT, 'said with production_only\'s text, claiming nothing about whose data is shown');
  let settled = await stored(second.id);
  check([settled.outbox, settled.next_attempt_at, JSON.parse(settled.last_error).reason, calls('requests') - queued, mock.row(second.id).quantity], [null, null, 'production_only', 1, 1], 'nothing waits, nothing is tried again; production keeps its data');
  await list('owner'); await new Promise(resolve => setTimeout(resolve, 300));
  check([calls('requests') - queued, (await list('rep')).requests.find(item => item.id === second.id).sending.error.reason], [1, 'production_only'], 'a page load later: still not sent again, and the request still says why');
  // The same where the earlier attempt's answer was lost (the CRM never learned production stored it): the CRM keeps its copy and says
  // plainly that production's may differ; production holds the request, so its status is pulled from now on.
  const lost = (await (await create('rep', 'east1', {description: 'answer lost'})).json()).request, lostAt = new Date().toISOString();
  await app.db.prepare("UPDATE crm_mold_requests SET data=?,accepted=NULL,remote=NULL,remote_at=NULL,outbox='send',attempts=1,first_failed_at=?,next_attempt_at=?,last_attempt_at=?,last_error=?,version=version+1 WHERE id=?")
    .bind(JSON.stringify({...JSON.parse((await stored(lost.id)).data), specs: {...specs, description: 'answer lost', quantity: 4}}), lostAt, nextTry(), lostAt, JSON.stringify({code: 'timeout', http: 0, at: lostAt}), lost.id).run();
  check((await list('rep')).requests.find(item => item.id === lost.id).can.edit, false, 'an attempt whose answer was lost: no edit');
  res = await post('rep', {action: 'resend', id: lost.id});
  body = await res.json();
  settled = await stored(lost.id);
  check([res.status, body.request.specs.quantity, body.request.remote.orderNo, body.request.sending.error.reason, body.request.unconfirmed, settled.outbox, JSON.parse(settled.accepted).unconfirmed, JSON.parse(settled.accepted).specs.quantity, JSON.parse(settled.data).unconfirmed],
    [409, 4, lost.remote.orderNo, 'production_only', true, null, true, 4, undefined], 'final too: the CRM\'s refused copy stays with the reason, marked unconfirmed (never production\'s data), and production holds it');
  await age(lost.id);
  const pulls = calls('status');
  await list('rep');
  check(calls('status') - pulls, 1, 'its status is pulled again');
  // Production starts on it while the CRM's status (pulled a moment ago) still reads received: a cancellation is refused there (409
  // without production_only). Its error replaces production_only's, yet the request still says its specifications are not production's.
  mock.produce(lost.id, {stages: ['laserCutting']});
  res = await post('rep', {action: 'cancel', id: lost.id, version: (await stored(lost.id)).version, reason: ''});
  body = await res.json();
  check([res.status, body.error, body.request.cancelled, body.request.sending.error.code, body.request.sending.error.reason, body.request.unconfirmed, body.request.specs.quantity], [409, CANCEL_LOCKED, false, 'request_locked', undefined, true, 4],
    'the cancellation refused: said as a cancellation (no «edit» arriving late, no claim about the data); the request still marked unconfirmed');

  // ---- 409 production_only without a usable status (none, or another request's): production still holds the request, so it is not left
  //  stranded: accepted (unconfirmed), its status pulled next, the sales manager may approve it, its design files go
  const bare = (await (await create('rep', 'east1', {description: 'bare refusal'})).json()).request, bareAt = new Date().toISOString();
  await app.db.prepare("UPDATE crm_mold_requests SET data=?,accepted=NULL,remote=NULL,remote_at=NULL,outbox='send',attempts=1,first_failed_at=?,next_attempt_at=?,last_attempt_at=?,last_error=?,version=version+1 WHERE id=?")
    .bind(JSON.stringify({...JSON.parse((await stored(bare.id)).data), specs: {...specs, description: 'bare refusal', quantity: 2}}), bareAt, nextTry(), bareAt, JSON.stringify({code: 'timeout', http: 0, at: bareAt}), bare.id).run();
  const foreign = (await list('rep')).requests.find(item => item.id === first).remote;
  mock.answerNext('requests', 409, {error: {code: 'request_locked', message: 'The request\'s data is edited by the production manager only.', details: {reason: 'production_only', request: foreign}}});
  res = await post('rep', {action: 'resend', id: bare.id});
  body = await res.json();
  settled = await stored(bare.id);
  check([res.status, body.error, body.request.remote, body.request.unconfirmed, settled.outbox, settled.remote, settled.remote_at, JSON.parse(settled.accepted).unconfirmed], [409, PRODUCTION_ONLY_SENT, null, true, null, null, null, true],
    'another request\'s status is not taken for this one; production still holds it (accepted, unconfirmed), nothing waits');
  const barePulls = calls('status');
  const bareListed = (await list('sm')).requests.find(item => item.id === bare.id);
  check([calls('status') - barePulls, bareListed.remote?.orderNo, bareListed.remote?.waitingStep, bareListed.can.approve], [1, bare.remote.orderNo, 'sales', true], 'its status pulled at once; it waits for the sales manager, who may approve it');

  // ---- a change queued before this release on a request production holds, refused for its data (400): no edit can fix it, so it is
  //  dropped for good, the data back to what production accepted, with the reason; nothing blocks the sales manager's approval
  const dropped = (await (await create('rep', 'east1', {description: 'dropped change'})).json()).request;
  await app.db.prepare("UPDATE crm_mold_requests SET data=?,outbox='send',attempts=0,first_failed_at=NULL,next_attempt_at=?,last_error=NULL,version=version+1 WHERE id=?")
    .bind(JSON.stringify({...JSON.parse((await stored(dropped.id)).data), specs: {...specs, description: 'dropped change', quantity: 8}}), nextTry(), dropped.id).run();
  check((await post('sm', {action: 'approve', id: dropped.id})).status, 409, 'while the change waits, the sales manager\'s approval waits too');
  mock.answerNext('requests', 400, {error: {code: 'invalid_payload', message: 'Some fields are missing or invalid.', fields: ['specs.notes']}});
  res = await post('rep', {action: 'resend', id: dropped.id});
  body = await res.json();
  settled = await stored(dropped.id);
  check([res.status, body.send.kind, body.request.sending.state, body.request.sending.error.code, body.request.sending.error.fields, body.request.sending.error.final, body.request.specs.quantity, body.request.can.edit, body.request.can.resend, settled.outbox, settled.next_attempt_at],
    [200, 'rejected', 'sent', 'invalid_payload', ['specs.notes'], true, 1, false, false, null, null], 'refused for its data: dropped for good with the reason; the data back to what production accepted');
  const droppedTries = calls('requests');
  await list('owner'); await new Promise(resolve => setTimeout(resolve, 300));
  check([calls('requests') - droppedTries, (await post('sm', {action: 'approve', id: dropped.id})).status], [0, 200], 'never sent again; the sales manager approves it');

  // ---- cancelling while received
  const third = (await (await create('rep', 'east1', {description: 'third mold'})).json()).request;
  res = await post('rep', {action: 'cancel', id: third.id, version: third.version, reason: 'العميل أجّل'});
  body = await res.json();
  check([res.status, body.request.cancelled, body.request.remote.status, body.request.can.edit], [200, true, 'cancelled', false], 'cancelled in production too');
  check((await post('rep', {action: 'cancel', id: third.id, version: body.request.version, reason: ''})).status, 409, 'cancelled already');

  // ---- 2026-11-03: a request asked for before the payment existed is resent exactly as first sent: 200 created:false
  const riyadhNow = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 19) + '+03:00', older = 'mr-' + crypto.randomUUID(), olderAt = new Date().toISOString();
  const olderData = {requestedAt: riyadhNow(), customer: {crmNumber: await number('east2'), name: 'مصنع east2', address: 'حي الصناعية', city: 'Damam - الدمام'}, salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs: {...specs, designUrl: 'https://drive.google.com/x', description: 'asked before payment'}};
  await app.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','east2',?,'send',?,'rep',?,?,1)").bind(older, JSON.stringify(olderData), olderAt, olderAt, olderAt).run();
  body = await (await post('rep', {action: 'resend', id: older})).json();
  const olderFirst = mock.state.calls.findLast(call => call.route === 'requests').body;
  check([body.send.kind, body.request.payment, mock.row(older).payment, Object.hasOwn(JSON.parse(olderFirst), 'payment')], ['ok', null, null, false], 'the earlier release\'s request goes without a payment; production stores none');
  check([JSON.parse(olderFirst).specs.designUrl, body.request.specs.designUrl], ['https://drive.google.com/x', 'https://drive.google.com/x'], 'and with its own design link, shown on its view (read-only on the screen)');
  await app.db.prepare("UPDATE crm_mold_requests SET outbox='send',next_attempt_at=? WHERE id=?").bind(nextTry(), older).run();
  const olderRevision = mock.row(older).revision;
  res = await post('rep', {action: 'resend', id: older});
  body = await res.json();
  check([res.status, body.send.kind, body.request.sending.state, body.request.sending.error, mock.state.calls.findLast(call => call.route === 'requests').body, mock.row(older).revision], [200, 'ok', 'sent', null, olderFirst, olderRevision], 'resent byte for byte as first sent (no payment added, its design link kept): 200 created false, nothing changes');
  // An older request with a design link that never reached production, edited from today's form (which sends no link): the link stays
  // as stored and goes with the edit; a page loaded before that changes it is refused, the stored link untouched.
  const linkedOlder = 'mr-' + crypto.randomUUID();
  await app.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','east2',?,'send',?,'rep',?,?,1)")
    .bind(linkedOlder, JSON.stringify({...olderData, specs: {...olderData.specs, description: 'older, never sent, with a link'}, payment: 'cash'}), nextTry(), olderAt, olderAt).run();
  res = await post('rep', {action: 'update', id: linkedOlder, version: 1, payment: 'cash', specs: {...specs, designUrl: 'https://drive.google.com/changed', description: 'older, never sent, with a link'}});
  body = await res.json();
  check([res.status, body.fields, JSON.parse((await stored(linkedOlder)).data).specs.designUrl, (await stored(linkedOlder)).version], [400, {designUrl: DESIGN_URL_GONE}, 'https://drive.google.com/x', 1], 'a page loaded before changing the link: refused, the stored link untouched');
  body = await (await post('rep', {action: 'update', id: linkedOlder, version: 1, payment: 'cash', specs: {...specs, quantity: 3, description: 'older, never sent, with a link'}})).json();
  const linkedSent = JSON.parse(mock.state.calls.findLast(call => call.route === 'requests').body);
  check([body.send.kind, JSON.parse((await stored(linkedOlder)).data).specs.designUrl, linkedSent.crmRequestId, linkedSent.specs.designUrl, linkedSent.specs.quantity, body.request.specs.designUrl],
    ['ok', 'https://drive.google.com/x', linkedOlder, 'https://drive.google.com/x', 3, 'https://drive.google.com/x'], 'today\'s form edits it (no link sent): the stored link kept as it is, sent with the edit');

  // ---- 2026-11-03: the production manager restores a cancelled request; the next status pull shows it active again
  const SAME_REASON = 'أعاد مدير الإنتاج الطلب؛ لإلغائه مرة أخرى اكتب سببًا جديدًا';
  const restoredAudits = async (id, action = 'restored') => (await app.db.prepare('SELECT detail FROM crm_audit WHERE record_id=? AND action=?').bind(id, 'mold-request:' + action).all()).results.map(row => JSON.parse(row.detail));
  const back = (await (await create('rep', 'east1', {description: 'restored mold'})).json()).request;
  check((await post('sm', {action: 'approve', id: back.id})).status, 200, 'the sales manager approves it');
  body = await (await post('rep', {action: 'cancel', id: back.id, version: (await stored(back.id)).version, reason: 'العميل أجّل'})).json();
  check([body.request.cancelled, body.request.remote.status, body.request.can.cancel, body.request.can.attach], [true, 'cancelled', false, false], 'cancelled: nothing more to do');
  await age(back.id);
  check((await list('rep')).requests.find(item => item.id === back.id).cancelled, true, 'a pull while production keeps it cancelled: still cancelled');
  mock.restore(back.id);
  await age(back.id);
  const pullsBefore = calls('status'), active = (await list('rep')).requests.find(item => item.id === back.id), backRow = await stored(back.id);
  check([calls('status') - pullsBefore, active.cancelled, active.cancelReason, active.remote.status, active.remote.waitingStep, !!active.remote.approvals.sales, active.editable, active.can.cancel, active.can.attach, active.can.edit],
    [1, false, '', 'received', 'production', true, true, true, true, false], 'the cancelled request is still read from status: restored, it shows where it stood (the approval kept); cancelling and files back');
  check([active.sending.state, active.sending.error.code, active.sending.error.reason, active.cancelReasons, backRow.cancelled_at, backRow.cancel_reason, backRow.outbox], ['sent', 'restored', 'restored', ['العميل أجّل'], null, '', null], 'its cancelled marks cleared, why kept; the earlier reason travels for the screen');
  const backAudit = await restoredAudits(back.id);
  check([backAudit.length, backAudit[0]?.label, backAudit[0]?.cancelReason, backAudit[0]?.cancelDropped, backAudit[0]?.status], [1, 'أعاده مدير الإنتاج بعد الإلغاء', 'العميل أجّل', false, 'received'], 'audited «أعاده مدير الإنتاج بعد الإلغاء» with the cancellation it undid');
  await age(back.id); await list('rep');
  check((await restoredAudits(back.id)).length, 1, 'a later pull audits nothing more');
  // the same reason again (spaces aside): refused here, production not asked; a new reason cancels it
  const cancelsBefore = calls('cancel');
  res = await post('rep', {action: 'cancel', id: back.id, version: active.version, reason: '  العميل   أجّل '});
  body = await res.json();
  check([res.status, body.error, body.request.cancelled, calls('cancel') - cancelsBefore, (await stored(back.id)).cancelled_at, await audits(back.id, 'cancel')], [409, SAME_REASON, false, 0, null, 1], 'a reason used before: 409 with the message, nothing saved or sent');
  res = await post('rep', {action: 'cancel', id: back.id, version: active.version, reason: 'سبب جديد'});
  body = await res.json();
  check([res.status, body.request.cancelled, body.request.remote.status, mock.row(back.id).cancelReason, calls('cancel') - cancelsBefore], [200, true, 'cancelled', 'سبب جديد', 1], 'a new reason: cancelled again, in production too');

  // ---- a cancellation waiting for its resend, after the CRM saw the request cancelled and then restored: dropped, never sent again
  const dropped2 = (await (await create('rep', 'east1', {description: 'queued cancel dropped'})).json()).request;
  mock.loseNext('cancel');
  body = await (await post('rep', {action: 'cancel', id: dropped2.id, version: dropped2.version, reason: 'تأجيل'})).json();
  check([body.request.cancelled, body.request.sending.outbox, body.request.sending.error.code, mock.row(dropped2.id).cancelled], [true, 'cancel', 'network', true], 'the cancellation reached production but its answer was lost: it waits for its resend');
  await age(dropped2.id); await list('rep');
  check([JSON.parse((await stored(dropped2.id)).remote).status, (await stored(dropped2.id)).outbox], ['cancelled', 'cancel'], 'the CRM sees it cancelled in status; the cancellation still waits');
  mock.restore(dropped2.id);
  await age(dropped2.id);
  const droppedView = (await list('rep')).requests.find(item => item.id === dropped2.id), droppedRow = await stored(dropped2.id), cancelCalls = calls('cancel');
  check([droppedView.cancelled, droppedView.sending.state, droppedView.sending.outbox, droppedView.sending.error.reason, droppedView.can.cancel, droppedRow.outbox, droppedRow.next_attempt_at, droppedRow.cancelled_at],
    [false, 'sent', null, 'cancel_dropped', true, null, null, null], 'restored: the waiting cancellation is dropped (why kept), the request active again');
  check((await restoredAudits(dropped2.id))[0]?.cancelDropped, true, 'audited with the cancellation dropped');
  await app.db.prepare("UPDATE crm_mold_requests SET next_attempt_at='2026-01-01T00:00:00.000Z' WHERE id=? AND outbox IS NOT NULL").bind(dropped2.id).run();
  await list('owner'); await new Promise(resolve => setTimeout(resolve, 300));
  check([calls('cancel') - cancelCalls, mock.row(dropped2.id).cancelled], [0, false], 'never sent again; production keeps it restored');

  // ---- a cancellation that never reached production: the status (never cancelled there) drops nothing; it is still sent
  const kept = (await (await create('rep', 'east1', {description: 'queued cancel kept'})).json()).request;
  mock.state.down = true;
  body = await (await post('rep', {action: 'cancel', id: kept.id, version: kept.version, reason: 'المصنع متوقف'})).json();
  mock.state.down = false;
  check([body.request.cancelled, body.request.sending.outbox, mock.row(kept.id).cancelled], [true, 'cancel', false], 'production unreachable: the cancellation waits; production never saw it');
  await age(kept.id);
  const keptView = (await list('rep')).requests.find(item => item.id === kept.id);
  check([keptView.remote.status, keptView.cancelled, keptView.sending.outbox, (await stored(kept.id)).outbox], ['received', true, 'cancel', 'cancel'], 'a status saying received (never cancelled there) leaves the user\'s cancellation waiting');
  body = await (await post('rep', {action: 'resend', id: kept.id})).json();
  check([body.send.kind, body.request.cancelled, body.request.remote.status, body.request.sending.outbox, mock.row(kept.id).cancelled], ['ok', true, 'cancelled', null, true], 'its resend cancels it in production');

  // ---- production answers a cancellation with the request NOT cancelled (restored meanwhile, this reason used): said, not retried
  const same = (await (await create('rep', 'east1', {description: 'same reason'})).json()).request;
  mock.loseNext('cancel');
  await post('rep', {action: 'cancel', id: same.id, version: same.version, reason: 'تأجيل العميل'});
  check([mock.row(same.id).cancelled, (await stored(same.id)).outbox], [true, 'cancel'], 'cancelled in production, its answer lost; the CRM never saw it cancelled');
  mock.restore(same.id);
  const sameCalls = calls('cancel');
  res = await post('rep', {action: 'resend', id: same.id});
  body = await res.json();
  const sameRow = await stored(same.id);
  check([res.status, body.error, body.send.kind, body.request.cancelled, body.request.remote.status, body.request.sending.error.code, body.request.sending.error.reason, body.request.can.cancel, body.request.cancelReasons, calls('cancel') - sameCalls],
    [409, SAME_REASON, 'restored', false, 'received', 'restored', 'same_reason', true, ['تأجيل العميل'], 1], '200 with the request not cancelled: not marked cancelled; a new reason is asked for');
  check([sameRow.outbox, sameRow.next_attempt_at, sameRow.cancelled_at, mock.row(same.id).cancelled, (await restoredAudits(same.id, 'cancel-restored')).length], [null, null, null, false, 1], 'nothing waits or is tried again; audited');

  // ---- the same, once the request was approved after the restore (no pull saw either): production still answers 200 with the request as
  //  it is (confirmed, not cancelled), never 409; the CRM says it can no longer be cancelled, not «write a new reason»
  const RESTORED_LOCKED = 'أعاده مدير الإنتاج بعد الإلغاء، واكتملت الاعتمادات أو بدأ الإنتاج؛ لم يعد الإلغاء ممكنًا.';
  const approvedSince = (await (await create('rep', 'east1', {description: 'same reason, approved since'})).json()).request;
  mock.loseNext('cancel');
  await post('rep', {action: 'cancel', id: approvedSince.id, version: approvedSince.version, reason: 'العميل اعتذر'});
  check([mock.row(approvedSince.id).cancelled, (await stored(approvedSince.id)).outbox], [true, 'cancel'], 'cancelled in production, its answer lost');
  mock.restore(approvedSince.id);
  for (const step of ['sales', 'production', 'admin']) mock.approve(approvedSince.id, step);
  const approvedCalls = calls('cancel');
  res = await post('rep', {action: 'resend', id: approvedSince.id});
  body = await res.json();
  const approvedRow = await stored(approvedSince.id);
  check([res.status, body.error, body.send.kind, body.request.cancelled, body.request.remote.status, body.request.editable, body.request.can.cancel, body.request.sending.error.code, body.request.sending.error.reason, calls('cancel') - approvedCalls],
    [409, RESTORED_LOCKED, 'restored', false, 'confirmed', false, false, 'restored', 'same_reason', 1], 'production answered 200 not cancelled (confirmed): the CRM says it can no longer be cancelled');
  check([approvedRow.outbox, approvedRow.next_attempt_at, approvedRow.cancelled_at, mock.row(approvedSince.id).cancelled], [null, null, null, false], 'nothing waits or is tried again; production keeps it confirmed');

  // ---- a cancellation whose answer was lost, seen cancelled by a pull, then restored and approved before its retry: production already
  //  had it cancelled, so the retry is not sent (no 409, no «approvals complete before the cancellation arrived»); the next pull settles
  //  the restore with its audit
  const seenFirst = (await (await create('rep', 'east1', {description: 'seen cancelled, restored, approved'})).json()).request;
  mock.loseNext('cancel');
  await post('rep', {action: 'cancel', id: seenFirst.id, version: seenFirst.version, reason: 'تأخر التوريد'});
  await age(seenFirst.id); await list('rep');
  check([JSON.parse((await stored(seenFirst.id)).remote).status, (await stored(seenFirst.id)).outbox], ['cancelled', 'cancel'], 'the pull saw it cancelled; the cancellation still waits for its retry');
  mock.restore(seenFirst.id);
  for (const step of ['sales', 'production', 'admin']) mock.approve(seenFirst.id, step);
  const seenCalls = calls('cancel');
  res = await post('rep', {action: 'resend', id: seenFirst.id});
  body = await res.json();
  check([res.status, body.send.kind, body.error, calls('cancel') - seenCalls, body.request.sending.outbox, body.request.sending.error, (await stored(seenFirst.id)).outbox], [200, 'ok', undefined, 0, null, null, null], 'the retry is settled as delivered, not sent: production had it cancelled');
  await age(seenFirst.id);
  const seenView = (await list('rep')).requests.find(item => item.id === seenFirst.id), seenAudit = await restoredAudits(seenFirst.id);
  check([seenView.cancelled, seenView.remote.status, seenView.can.cancel, seenView.sending.error.code, seenView.sending.error.reason, seenAudit.length, seenAudit[0]?.label, seenAudit[0]?.cancelReason, seenAudit[0]?.status, (await restoredAudits(seenFirst.id, 'cancel-restored')).length],
    [false, 'confirmed', false, 'restored', 'restored', 1, 'أعاده مدير الإنتاج بعد الإلغاء', 'تأخر التوريد', 'confirmed', 0], 'the next pull settles the restore: active again, audited «أعاده مدير الإنتاج بعد الإلغاء»');
  check([calls('cancel') - seenCalls, mock.row(seenFirst.id).cancelled], [0, false], 'production keeps it restored and approved');

  // ---- a restore the release before this one already pulled (it pulled cancelled requests too and stored their status alone, leaving
  //  the CRM's cancelled marks): the next pull of this release settles it as restored (audited, the reason kept, approval allowed)
  const pulledEarlier = (await (await create('rep', 'east1', {description: 'restored, pulled by the earlier release'})).json()).request;
  body = await (await post('rep', {action: 'cancel', id: pulledEarlier.id, version: pulledEarlier.version, reason: 'العميل سافر'})).json();
  check([body.request.cancelled, body.request.remote.status, mock.row(pulledEarlier.id).cancelled], [true, 'cancelled', true], 'cancelled in the CRM and in production');
  const restoredStatus = moldStatusObject(mock.restore(pulledEarlier.id));
  // The earlier release's pull: newerRemote alone (no restore statements), some time after the cancellation; this release's pull comes a minute or more later.
  const earlierPull = async (id, status) => app.db.prepare("UPDATE crm_mold_requests SET cancelled_at='2026-01-01T00:00:00.000Z',remote=?,remote_at='2026-01-01T00:05:00.000Z' WHERE id=?").bind(JSON.stringify(status), id).run();
  await earlierPull(pulledEarlier.id, restoredStatus);
  const oldState = await stored(pulledEarlier.id);
  check([JSON.parse(oldState.remote).status, oldState.cancelled_at !== null, oldState.cancel_reason, oldState.outbox], ['received', true, 'العميل سافر', null], 'the earlier release\'s state: production\'s status not cancelled, the CRM\'s cancelled marks kept');
  check((await post('sm', {action: 'approve', id: pulledEarlier.id})).status, 409, 'before this release\'s pull the sales manager is refused (the request reads as cancelled)');
  const pulledView = (await list('rep')).requests.find(item => item.id === pulledEarlier.id), pulledRow = await stored(pulledEarlier.id), pulledAudit = await restoredAudits(pulledEarlier.id);
  check([pulledView.cancelled, pulledView.cancelReason, pulledView.remote.status, pulledView.can.cancel, pulledView.can.attach, pulledView.sending.error?.code, pulledView.sending.error?.reason, pulledView.cancelReasons, pulledRow.cancelled_at, pulledRow.cancel_reason, pulledRow.outbox],
    [false, '', 'received', true, true, 'restored', 'restored', ['العميل سافر'], null, '', null], 'this release\'s pull: active again, cancelling and files back, why kept');
  check([pulledAudit.length, pulledAudit[0]?.label, pulledAudit[0]?.cancelledInCrm, pulledAudit[0]?.cancelReason, pulledAudit[0]?.cancelDropped, pulledAudit[0]?.status], [1, 'أعاده مدير الإنتاج بعد الإلغاء', true, 'العميل سافر', false, 'received'], 'audited with the reason it undid');
  check((await list('sm')).requests.find(item => item.id === pulledEarlier.id).can.approve, true, 'the sales manager may approve it');
  res = await post('sm', {action: 'approve', id: pulledEarlier.id});
  check([res.status, !!mock.row(pulledEarlier.id).approvals.sales], [200, true], 'and approves it, in production too');
  await age(pulledEarlier.id); await list('rep');
  check((await restoredAudits(pulledEarlier.id)).length, 1, 'a later pull audits nothing more');
  // never cleared: a cancellation still waiting to be sent (production never saw it), even with a status not cancelled stored after it
  const waitingCancel = (await (await create('rep', 'east1', {description: 'cancel still waiting'})).json()).request;
  mock.state.down = true;
  await post('rep', {action: 'cancel', id: waitingCancel.id, version: waitingCancel.version, reason: 'المصنع مقفول'});
  mock.state.down = false;
  await earlierPull(waitingCancel.id, JSON.parse((await stored(waitingCancel.id)).remote));
  await list('rep');
  const waitingRow = await stored(waitingCancel.id);
  check([waitingRow.cancelled_at !== null, waitingRow.cancel_reason, waitingRow.outbox, (await restoredAudits(waitingCancel.id)).length, mock.row(waitingCancel.id).cancelled], [true, 'المصنع مقفول', 'cancel', 0, false], 'a cancellation still waiting: kept');
  body = await (await post('rep', {action: 'resend', id: waitingCancel.id})).json();
  check([body.send.kind, body.request.cancelled, body.request.remote.status, body.request.sending.outbox, mock.row(waitingCancel.id).cancelled], ['ok', true, 'cancelled', null, true], 'and still sent: its resend cancels it in production');
  // never cleared: a request production holds cancelled, whatever status not cancelled was stored after the cancellation
  const heldCancelled = (await (await create('rep', 'east1', {description: 'production holds it cancelled'})).json()).request;
  await post('rep', {action: 'cancel', id: heldCancelled.id, version: heldCancelled.version, reason: 'العميل رفض'});
  const staleStatus = {...JSON.parse((await stored(heldCancelled.id)).remote), status: 'received', waitingStep: 'sales', revision: 0};
  await earlierPull(heldCancelled.id, staleStatus);
  await list('rep');
  const heldRow = await stored(heldCancelled.id), heldView = (await list('rep')).requests.find(item => item.id === heldCancelled.id);
  check([heldRow.cancelled_at !== null, heldRow.cancel_reason, JSON.parse(heldRow.remote).status, heldView.cancelled, (await restoredAudits(heldCancelled.id)).length, mock.row(heldCancelled.id).cancelled], [true, 'العميل رفض', 'cancelled', true, 0, true], 'production holds it cancelled: still cancelled in the CRM, nothing audited');

  // ---- deleted in the products application: read as cancelled there, nothing left to change
  const removed = (await (await create('rep', 'east1', {description: 'removed in production'})).json()).request;
  mock.remove(removed.id);
  await age(removed.id);
  const gone = (await list('rep')).requests.find(item => item.id === removed.id);
  check([gone.remote.status, gone.remote.waitingStep, gone.cancelled, gone.editable, gone.can], ['cancelled', 'cancelled', false, false, {edit: false, cancel: false, resend: false, approve: false, withdraw: false, attach: false, deleteFile: false}], 'deleted in production: cancelled there; no edit, cancel or approval');
  res = await post('rep', {action: 'update', payment: 'cash', id: removed.id, version: removed.version, specs: {...specs, quantity: 9}});
  body = await res.json();
  check([res.status, body.error, body.request.can.edit], [409, CANCELLED_THERE, false], 'an edit is refused, said as cancelled there (not «edit it in the products application»)');
  // deleted there while the CRM still showed it received: the CRM refuses the edit itself, production is not asked
  const eighth = (await (await create('rep', 'east1', {description: 'eighth mold'})).json()).request;
  mock.remove(eighth.id);
  const beforeEighth = calls('requests');
  res = await post('rep', {action: 'update', payment: 'cash', id: eighth.id, version: eighth.version, specs: {...specs, description: 'eighth mold', quantity: 6}});
  check([res.status, (await res.json()).error, calls('requests') - beforeEighth, JSON.parse((await stored(eighth.id)).data).specs.quantity], [409, PRODUCTION_ONLY, 0, 1], 'an edit of a sent request deleted in production meanwhile: refused here, nothing sent');

  // ---- the sales manager approves; production and the administrator follow in their application
  const fourth = (await (await create('rep', 'east1', {description: 'fourth mold'})).json()).request;
  const can = async (who, id) => (await list(who)).requests.find(item => item.id === id)?.can;
  // The administrator approves too since 2026-12-14 (the owner: «مدير المبيعات نزل اجازة عايز اعمد القوالب مكانه ينفع كمدير نظام»).
  check([(await can('sm', fourth.id)).approve, (await can('rep', fourth.id)).approve, (await can('owner', fourth.id)).approve, (await can('sup', fourth.id)).approve], [true, false, true, false], 'the sales manager and the administrator approve');
  for (const who of ['rep', 'sup']) {
    res = await post(who, {action: 'approve', id: fourth.id});
    check([res.status, (await res.json()).error], [403, 'اعتماد طلبات القوالب لمدير المبيعات ومدير النظام'], who + ' cannot approve');
  }
  // The administrator approves a request of the sales manager's team in his place (its manager active and covering it), production
  // records it under the administrator's own name, and he withdraws it as the manager would.
  const byAdmin = (await (await create('rep', 'east1', {description: 'approved by the administrator'})).json()).request;
  const adminCalls = calls('approval');
  res = await post('owner', {action: 'approve', id: byAdmin.id, termsAccepted: true});
  body = await res.json();
  check([res.status, body.request.remote.waitingStep, body.request.remote.approvals.sales.by, body.request.can.approve, body.request.can.withdraw, calls('approval') - adminCalls], [200, 'production', 'owner@yourrest.org (owner)', false, true, 1], 'the administrator approves a request of the sales manager\'s team');
  check(JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body), {crmRequestId: byAdmin.id, action: 'approve', by: {name: 'owner', email: 'owner@yourrest.org'}}, 'production is asked with the administrator\'s name and email');
  check((await app.db.prepare("SELECT actor FROM crm_audit WHERE record_id=? AND action='mold-request:approve'").bind(byAdmin.id).first()).actor, 'owner', 'audited under the administrator');
  check([(await can('sm', byAdmin.id)).withdraw, (await can('sm', byAdmin.id)).approve], [true, false], 'the sales manager sees it approved and may withdraw it too');
  body = await (await post('owner', {action: 'withdraw', id: byAdmin.id})).json();
  check([body.request.remote.waitingStep, body.request.remote.approvals.sales, (await can('sm', byAdmin.id)).approve, (await can('owner', byAdmin.id)).approve], ['sales', null, true, true], 'the administrator withdraws it: back to the sales step for either of them');
  check((await post('owner', {action: 'approve', id: byAdmin.id})).status, 200, 'approved again by the administrator');
  for (const step of ['production', 'admin']) mock.approve(byAdmin.id, step);
  const approvals = calls('approval'), approveOnce = {action: 'approve', id: fourth.id, termsAccepted: true, requestId: crypto.randomUUID()};
  res = await as('sm')('/api/mold-requests', {method: 'POST', body: approveOnce});
  body = await res.json();
  check([res.status, body.request.remote.waitingStep, body.request.remote.status, body.request.remote.approvals.sales.by, body.request.can.approve, body.request.can.withdraw], [200, 'production', 'received', 'sm@yourrest.org (sm)', false, true], 'approved: it waits for production, still received; withdrawable');
  check(JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body), {crmRequestId: fourth.id, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}, 'production\'s approval route, signed, with the sales manager\'s name and email');
  check((await app.db.prepare("SELECT COUNT(*) AS n FROM crm_audit WHERE record_id=? AND action='mold-request:approve'").bind(fourth.id).first()).n, 1, 'audited');
  check([(await as('sm')('/api/mold-requests', {method: 'POST', body: approveOnce})).status, calls('approval') - approvals], [200, 1], 'the same tap twice: production asked once');
  check((await post('sm', {action: 'approve', id: fourth.id})).status, 409, 'approved already: not waiting for the sales manager');
  body = await (await post('sm', {action: 'withdraw', id: fourth.id})).json();
  check([body.request.remote.waitingStep, body.request.remote.approvals.sales, body.request.can.approve], ['sales', null, true], 'withdrawn: back to the sales manager');
  // The sales manager's optional note with the approval (2026-11-29, the products application's #80): up to 500 characters, its ends
  // trimmed, sent with approve only and never empty; production keeps it with the approval and never answers it.
  mock.setApprovalNote(true);
  let noteCalls = calls('approval');
  res = await post('sm', {action: 'approve', id: fourth.id, termsAccepted: true, note: 'ن'.repeat(501)});
  check([res.status, (await res.json()).error, calls('approval') - noteCalls], [400, 'الملاحظة مع الاعتماد حتى 500 حرف', 0], 'a note over 500 characters: refused, production not asked');
  check([(await post('sm', {action: 'withdraw', id: fourth.id, note: 'لا'})).status, calls('approval') - noteCalls], [400, 0], 'no note with a withdrawal');
  res = await post('sm', {action: 'approve', id: fourth.id, termsAccepted: true, note: '  جاهز للإنتاج يوم الأحد \n مع التغليف  '});
  body = await res.json();
  check([res.status, JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body).note, mock.row(fourth.id).approvals.sales.note], [200, 'جاهز للإنتاج يوم الأحد \n مع التغليف', 'جاهز للإنتاج يوم الأحد \n مع التغليف'], 'the note sent with its ends trimmed, and production keeps it with the approval');
  check(['note' in (body.request.remote.approvals.sales || {}), JSON.stringify(body).includes('جاهز للإنتاج')], [false, false], 'production never answers it, so the CRM\'s status carries none');
  const noted = await app.db.prepare("SELECT detail FROM crm_audit WHERE record_id=? AND action='mold-request:approve' ORDER BY created_at DESC LIMIT 1").bind(fourth.id).first();
  check(JSON.parse(noted.detail).note, 'جاهز للإنتاج يوم الأحد \n مع التغليف', 'the CRM\'s history keeps the note with the approval');
  body = await (await post('sm', {action: 'withdraw', id: fourth.id})).json();
  check(body.request.remote.waitingStep, 'sales', 'withdrawn again');
  noteCalls = calls('approval');
  check((await post('sm', {action: 'approve', id: fourth.id, termsAccepted: true, note: '   '})).status, 200, 'a note of spaces only: approved');
  check([calls('approval') - noteCalls, 'note' in JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body)], [1, false], 'and no note sent');
  await post('sm', {action: 'withdraw', id: fourth.id});
  mock.setApprovalNote(false);
  await post('sm', {action: 'approve', id: fourth.id});
  res = await post('rep', {action: 'update', payment: 'cash', id: fourth.id, version: fourth.version, specs: {...specs, description: 'fourth mold', quantity: 5}});
  check([res.status, (await res.json()).error, mock.row(fourth.id).quantity, !!mock.row(fourth.id).approvals.sales], [409, PRODUCTION_ONLY, 1, true], 'an edit during the approvals is refused: production keeps its data and the sales manager\'s approval');
  mock.approve(fourth.id, 'production');
  res = await post('sm', {action: 'withdraw', id: fourth.id});
  body = await res.json();
  check([res.status, body.request.remote.waitingStep, body.request.can.withdraw], [409, 'admin', false], 'production approved first: the withdrawal is refused and the request shows where it waits');
  ok(/اعتمد الإنتاج/.test(body.error), 'with a clear message');

  // ---- approved, then deleted in production before the CRM knew: refused for the real reason, and the CRM catches up
  const sixth = (await (await create('rep', 'east1', {description: 'sixth mold'})).json()).request;
  check((await post('sm', {action: 'approve', id: sixth.id})).status, 200, 'the sales manager approves');
  mock.remove(sixth.id);
  res = await post('sm', {action: 'withdraw', id: sixth.id});
  body = await res.json();
  check([res.status, body.error, body.request.remote.status, body.request.can.withdraw], [409, 'الطلب ملغى في تطبيق الإنتاج.', 'cancelled', false], 'cancelled in production: said so, not «production approved»; now shown cancelled');
  // ---- a request production does not know (404): said plainly, nothing saved
  const seventh = (await (await create('rep', 'east1', {description: 'seventh mold'})).json()).request;
  mock.forget(seventh.id);
  const audited = async id => (await app.db.prepare("SELECT COUNT(*) AS n FROM crm_audit WHERE record_id=? AND action='mold-request:approve'").bind(id).first()).n;
  res = await post('sm', {action: 'approve', id: seventh.id});
  check([res.status, (await res.json()).error, await audited(seventh.id)], [409, 'الطلب غير موجود لدى الإنتاج', 0], 'unknown to production: said so, no approval recorded');
  mock.approve(fourth.id, 'admin');
  await age(fourth.id);
  const approved = (await list('rep')).requests.find(item => item.id === fourth.id);
  check([approved.remote.status, approved.remote.waitingStep, approved.editable, approved.can.edit], ['confirmed', 'manufacturing', false, false], 'all three approvals: confirmed, in manufacturing, no more changes');
  ok(/^\d{4}-\d{2}-\d{2}T/.test(approved.remote.waitingSince), 'since when it waits');

  // ---- «طلبات بانتظار اعتمادي»: every request production holds for the sales manager, those registered in production too
  const manual = mock.registerManual({customerNo: await number('east2'), customerName: 'مصنع مسجّل في الإنتاج', salesmanName: 'مندوب الإنتاج', createdBy: 'prod@yourrest.org'});
  const fifth = (await (await create('rep', 'east1', {description: 'fifth mold'}, 'deferred')).json()).request;
  // The production manager edits the CRM's request there: the list shows its customer, salesman and specifications as production holds
  // them now, while the CRM's own copy stays as it was sent.
  mock.edit(fifth.id, {customerName: 'مصنع east1 (عدّله الإنتاج)', salesmanName: 'مندوب عدّله الإنتاج', quantity: 6, description: 'fifth mold, edited in production'});
  let waitingList = (await list('sm')).pending;
  const fifthListed = waitingList.items.find(item => item.orderNo === fifth.remote.orderNo);
  check([fifthListed.inCrm, fifthListed.crmRequestId, fifthListed.customer.name, fifthListed.salesman.name, fifthListed.specs.quantity, fifthListed.specs.description, fifthListed.customer.crmNumber],
    [true, fifth.id, 'مصنع east1 (عدّله الإنتاج)', 'مندوب عدّله الإنتاج', 6, 'fifth mold, edited in production', await number('east1')], 'the sales manager\'s list: the CRM\'s request as the production manager edited it');
  const fifthOwn = (await list('sm')).requests.find(item => item.id === fifth.id);
  check([fifthOwn.customerName, fifthOwn.specs.quantity, fifthOwn.specs.description], ['مصنع east1', 1, 'fifth mold'], 'the CRM\'s own copy stays as the CRM sent it');
  // How the customer pays, shown to the sales manager with each request waiting (2026-11-03): null for one registered without it.
  check([fifthListed.payment, fifthOwn.payment, waitingList.items.find(item => item.orderNo === manual.orderNo).payment], ['deferred', 'deferred', null], 'the sales manager\'s list carries each request\'s payment (null when production has none)');
  check(waitingList.items.map(item => [item.orderNo, item.source, item.inCrm]).filter(([orderNo]) => [manual.orderNo, fifth.remote.orderNo].includes(orderNo)), [[manual.orderNo, 'manual', false], [fifth.remote.orderNo, 'crm', true]], 'the sales manager sees both, the longest waiting first');
  check([waitingList.items.find(item => item.orderNo === manual.orderNo).enteredBy, waitingList.error], ['prod@yourrest.org', null], 'who entered it in production');
  check([(await list('rep')).pending, (await list('sup')).pending, (await list('cs')).pending], [null, null, null], 'nobody else gets the list');
  const ownerWaiting = (await list('owner')).pending;
  check([ownerWaiting !== null, [manual.orderNo, fifth.remote.orderNo].every(orderNo => ownerWaiting.items.some(item => item.orderNo === orderNo))], [true, true], 'the administrator gets the list too, with what waits for the sales manager');
  check((await post('rep', {action: 'approve-order', orderNo: manual.orderNo})).status, 403, 'a representative cannot approve by order number');
  const byOrder = {action: 'approve-order', orderNo: manual.orderNo, termsAccepted: true, requestId: crypto.randomUUID()}, approvalCalls = calls('approval');
  res = await as('sm')('/api/mold-requests', {method: 'POST', body: byOrder});
  body = await res.json();
  check([res.status, body.status.waitingStep, body.status.crmRequestId, body.pending.items.some(item => item.orderNo === manual.orderNo)], [200, 'production', null, false], 'approved by its order number: it waits for production and leaves the list');
  check(JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body), {orderNo: manual.orderNo, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}, 'production asked by orderNo only');
  check([(await as('sm')('/api/mold-requests', {method: 'POST', body: byOrder})).status, calls('approval') - approvalCalls], [200, 1], 'the same tap twice: production asked once');
  check((await app.db.prepare("SELECT COUNT(*) AS n FROM crm_audit WHERE record_id=? AND action='mold-request:approve'").bind('mold-order:' + manual.orderNo).first()).n, 1, 'audited under its order number');
  check((await post('sm', {action: 'approve-order', orderNo: manual.orderNo})).status, 409, 'no longer waiting: refused');
  body = await (await post('sm', {action: 'withdraw-order', orderNo: manual.orderNo})).json();
  check([body.status.waitingStep, body.pending.items.some(item => item.orderNo === manual.orderNo)], ['sales', true], 'withdrawn: back on the list');
  // production refuses by order number: the real reason, with the request as production holds it
  check((await post('sm', {action: 'approve-order', orderNo: manual.orderNo, note: ' من قائمة الاعتماد '})).status, 200, 'approved again');
  check(JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body).note, 'من قائمة الاعتماد', 'from the waiting list: its note sent too');
  mock.removeOrder(manual.orderNo);
  res = await post('sm', {action: 'withdraw-order', orderNo: manual.orderNo});
  body = await res.json();
  check([res.status, body.error, body.status?.status, body.status?.crmRequestId], [409, 'الطلب ملغى في تطبيق الإنتاج.', 'cancelled', null], 'deleted in production after the approval: the withdrawal is refused as cancelled, with production\'s status');
  mock.seedLegacy(1);
  res = await post('sm', {action: 'withdraw-order', orderNo: 1});
  body = await res.json();
  check([res.status, body.error, body.status?.approvals?.required], [409, 'طلب قديم من الشيت ومعتمد أصلًا؛ لا يحتاج اعتمادًا.', false], 'a historical order from the sheet: refused as needing no approval');
  body = await (await post('sm', {action: 'approve-order', orderNo: fifth.remote.orderNo})).json();
  check([JSON.parse(mock.state.calls.findLast(call => call.route === 'approval').body).crmRequestId, body.request.remote.waitingStep, body.request.can.withdraw], [fifth.id, 'production', true], 'the CRM\'s own request goes by its crmRequestId, and the CRM keeps its new status');

  // ---- everyone asks: customer service from its branch's customers, a supervisor, the administrator
  await app.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('other1','customer',NULL,'rep2','فرع آخر',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع other1', region: 'الشرقية', city: 'الخبر', code: 'O-1'}), now, now).run();
  res = await create('cs', 'west1', {halfBlock: 'three'});
  body = await res.json();
  check([res.status, body.request.memberId, body.request.can.edit, body.request.can.cancel], [200, 'cs', false, true], 'customer service asks for a customer of its branch (sent: no edit, cancel as before)');
  const fromService = JSON.parse(mock.state.calls.findLast(call => call.route === 'requests').body);
  check([fromService.salesman, fromService.specs.halfBlock], [{crmMemberId: 'cs', name: 'cs', email: 'cs@yourrest.org'}, 'three'], 'under its own name; three half blocks');
  check((await create('cs', 'other1')).status, 404, 'not for another branch\'s customer');
  check([(await create('sup', 'east1')).status, (await create('owner', 'other1', {city: 'Damam - الدمام'})).status], [200, 200], 'a supervisor and the administrator ask too (other1\'s city, «الخبر», is not the sheet\'s: chosen)');
  check([(await ids('csm')).length, (await ids('cs')).length, (await ids('rep2')).length], [1, 1, 0], 'the customer-service manager sees their team\'s, customer service their own, another representative none');
  // Who sees which (the owner, 2026-11-03): the sales manager's list is his own and his team's (the supervisor's request is in it); and
  // since 2026-11-19 every request he approves too (customer service's and the administrator's in his regions, which also wait in
  // «طلبات بانتظار اعتمادي»: the last section of this file), so the filters of «كل الطلبات» count them.
  const smIds = await ids('sm');
  check([smIds.includes(body.request.id), (await list('owner')).requests.filter(item => ['sup', 'owner'].includes(item.memberId)).every(item => smIds.includes(item.id))], [true, true], 'the sales manager\'s list: his team\'s (the supervisor\'s), and customer service\'s and the administrator\'s, which he approves (2026-11-19)');
  check((await post('cs', {action: 'approve', id: body.request.id})).status, 403, 'customer service does not approve');

  // ---- production unreachable: saved, waiting, tried again on the timetable, resent by hand
  mock.state.down = true;
  res = await create('rep', 'east1', {description: 'while down'});
  body = await res.json();
  const waiting = body.request;
  check([res.status, body.send.kind, waiting.sending.state, waiting.sending.attempts, waiting.sending.error.code], [200, 'retry', 'waiting', 1, 'network'], 'saved in the CRM, waiting to be sent');
  check([waiting.can.edit, waiting.can.cancel, waiting.can.resend], [false, true, true], 'an attempt without an answer may have arrived: no edit; cancel and resend');
  res = await post('rep', {action: 'update', payment: 'cash', id: waiting.id, version: waiting.version, specs: {...specs, description: 'while down', quantity: 2}});
  body = await res.json();
  check([res.status, body.error, body.request.can.edit, body.request.sending.state], [409, PRODUCTION_ONLY, false, 'waiting'], 'the update is refused with production_only\'s text, with the request');
  const due = Date.parse(waiting.sending.nextAttemptAt) - Date.parse(waiting.sending.lastAttemptAt);
  ok(due >= 55_000 && due <= 65_000, 'next try in one minute');
  await age(first);
  const down = await list('rep');
  check([down.statusError.code, down.requests.find(item => item.id === first).remote.status], ['network', 'in_production'], 'a failed pull: the last known status, with the reason');
  res = await post('rep', {action: 'resend', id: waiting.id});
  check([(await res.json()).request.sending.attempts], [1], 'a resend while down: still waiting');
  mock.state.down = false;
  await app.db.prepare("UPDATE crm_mold_requests SET next_attempt_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(waiting.id).run();
  await list('owner');
  let row;
  for (let n = 0; n < 50 && (row = await stored(waiting.id)).outbox; n++) await new Promise(resolve => setTimeout(resolve, 100));
  check([row.outbox, row.attempts, JSON.parse(row.remote).status], [null, 0, 'received'], 'when its time came the next page open sent it');
  mock.state.notConfigured = true;
  body = await (await create('rep', 'east1', {description: 'secret missing there'})).json();
  check([body.request.sending.state, body.request.sending.error.code, body.request.can.edit], ['waiting', 'not_configured', true], 'production without its secret (503 not_configured, refused before storing): kept waiting, still editable');
  mock.state.notConfigured = false;
  body = await (await post('rep', {action: 'resend', id: body.request.id})).json();
  check([body.request.sending.state, body.request.can.edit], ['sent', false], 'resend once it is set; sent, so no more edits');

  // ---- the secret never leaves the server
  for (const who of ['rep', 'owner']) {
    const page = await as(who)('/'), answer = await get(who);
    ok(!page.text.includes(mock.state.secret) && !answer.text.includes(mock.state.secret) && !answer.text.includes('YR_PRODUCTS'), 'not in a page or an answer: ' + who);
  }
  ok(!app.log().includes(mock.state.secret), 'not in the server log');
} finally { await app.stop(); }

// ---- a request that waited through a restart goes as soon as any page loads, the mold requests page unopened
const restarted = await bootBuiltApp({members}, {env: settings});
try {
  const now = new Date().toISOString(), id = 'mr-' + crypto.randomUUID(), sentRequests = () => mock.state.calls.filter(call => call.route === 'requests').length;
  await restarted.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('r1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع r1', region: 'الشرقية', city: 'الدمام', code: 'ERP-r1'}), now, now).run();
  const crmNumber = (await restarted.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='r1'").first()).number;
  const data = {requestedAt: '2026-11-01T10:00:00+03:00', customer: {crmNumber, name: 'مصنع r1', address: '', city: 'Damam - الدمام'}, salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs};
  await restarted.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,attempts,first_failed_at,next_attempt_at,last_error,created_by,created_at,updated_at,version) VALUES(?,'rep','r1',?,'send',1,?,?,?,'rep',?,?,1)")
    .bind(id, JSON.stringify(data), now, now, JSON.stringify({code: 'network', http: 0, at: now}), now, now).run();
  const before = sentRequests();
  check((await restarted.as(await restarted.login('owner'))('/api/crm')).status, 200, 'after a restart someone opens the CRM, not the mold requests page');
  let waited;
  for (let n = 0; n < 100 && (waited = await restarted.db.prepare('SELECT outbox,accepted FROM crm_mold_requests WHERE id=?').bind(id).first()).outbox; n++) await new Promise(resolve => setTimeout(resolve, 100));
  check([waited.outbox, !!waited.accepted, sentRequests() - before], [null, true, 1], 'the request that waited went at once, once');
} finally { await restarted.stop(); }

// ---- a release without the link settings: sending is off, the CRM works
const plain = await bootBuiltApp({members}, {env: {NODE_EXTRA_CA_CERTS: mock.ca}});
try {
  const session = await plain.login('rep'), as = plain.as(session), now = new Date().toISOString();
  await plain.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('e1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع e1', region: 'الشرقية', city: 'الدمام', code: 'ERP-e1'}), now, now).run();
  const calls = mock.state.calls.length;
  const listed = (await as('/api/mold-requests')).json();
  check([listed.linkReady, listed.linkProblem], [false, 'not_configured'], 'the screen says the link is off');
  const created = await (await as('/api/mold-requests', {method: 'POST', body: withSignature('rep', {action: 'create', requestId: crypto.randomUUID(), customerId: 'e1', specs, payment: 'deferred'})})).json();
  check([created.request.sending.state, created.send.kind, created.request.can.edit, created.request.sending.held], ['off', 'off', true, 'design_file'], 'a request is still saved, waiting while the link is off (never attempted: still editable), kept for its design file');
  const keptOff = await as('/api/mold-requests', {method: 'POST', body: {action: 'resend', requestId: crypto.randomUUID(), id: created.request.id}});
  check([keptOff.status, keptOff.json().error], [409, 'الطلب بانتظار ملف التصميم؛ أرفق ملف تصميم ليُرسل الطلب تلقائيًا.'], 'its resend says to attach the design file first');
  await plain.db.prepare("UPDATE crm_mold_requests SET data=json_remove(data,'$.designRequired') WHERE id=?").bind(created.request.id).run();
  check((await as('/api/mold-requests', {method: 'POST', body: {action: 'resend', requestId: crypto.randomUUID(), id: created.request.id}})).status, 503, 'one asked for before: resend says the link is off');
  check([(await as('/api/crm')).status, mock.state.calls.length - calls], [200, 0], 'the rest of the CRM works; nothing was sent');
} finally { await plain.stop(); await mock.stop(); }

// ---- 2026-11-03 (production's second update) as it stands since production's update of 2026-11-05: the quotation's or PO's FILE is
// required, the numbers are gone. While the products application is the older one nothing of it is asked or sent; the CRM learns the
// update from the first answer carrying quoteOrPoMissing; from then on a new request, from any role, carries no number (one a page loaded
// before sends is refused) and is kept in the CRM, not sent, until its first quotation or PO file is attached, which sends the request
// and then its files; a request first sent before is resent byte for byte; quoteOrPoMissing (no quotation or PO file, finance not
// approved) is shown as «ناقص» and a file attached to such a request (one sent with a number only) fixes it without undoing the
// approvals, while a design file still undoes them; a never-sent request stored with a number keeps it through an edit and sends it;
// production_only no longer says to ask for a number. Since 2026-11-08 the design file is required the same way, of every role: a new
// request with its quotation's file but no design file of its own stays kept (sending.held design_file), nothing sends it, and its first
// design file releases it (the request, then its files in order, the customer's signature first); a request asked for before goes as
// it always did.
{
  const quoteMock = await startProductsMock();
  const quoteApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: quoteMock.url, YR_PRODUCTS_SECRET: quoteMock.state.secret, NODE_EXTRA_CA_CERTS: quoteMock.ca}});
  try {
    const sessions = {rep: await quoteApp.login('rep'), sm: await quoteApp.login('sm'), cs: await quoteApp.login('cs'), owner: await quoteApp.login('owner')}, as = id => quoteApp.as(sessions[id]), now = new Date().toISOString();
    await quoteApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('q1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع q1', region: 'الشرقية', city: 'الدمام', address: 'حي الصناعية', code: 'ERP-q1'}), now, now).run();
    const list = async (who = 'rep') => (await as(who)('/api/mold-requests')).json();
    const post = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(roleOf(who), {requestId: crypto.randomUUID(), ...body})});
    const create = (extra = {}, specsChange = {}, who = 'rep') => post(who, {action: 'create', customerId: 'q1', specs: {...specs, ...specsChange}, payment: 'cash', ...extra});
    const sentBodies = id => quoteMock.state.calls.filter(call => call.route === 'requests' && call.signed && call.body.includes('"' + id + '"')).map(call => call.body);
    const fileCalls = id => quoteMock.state.calls.filter(call => call.route === 'design-files' && call.signed && call.body.includes('"' + id + '"'));
    const learned = async () => (await quoteApp.db.prepare("SELECT owner_id AS at FROM crm_settings WHERE id='mold-quote-po'").first())?.at || null;
    const age = id => quoteApp.db.prepare("UPDATE crm_mold_requests SET remote_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(id).run();
    const viewOf = async (id, who = 'rep') => (await list(who)).requests.find(item => item.id === id);
    const dataOf = async id => JSON.parse((await quoteApp.db.prepare('SELECT data FROM crm_mold_requests WHERE id=?').bind(id).first()).data);
    const multipart = async fields => {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) if (value && typeof value === 'object' && 'bytes' in value) form.set(key, new Blob([value.bytes]), value.name); else form.set(key, value);
      const encoded = new Response(form);
      return {body: Buffer.from(await encoded.arrayBuffer()), headers: {'Content-Type': encoded.headers.get('content-type')}};
    };
    const upload = async (id, name, bytes, category, who = 'rep') => { const encoded = await multipart({requestId: crypto.randomUUID(), id, ...(category ? {category} : {}), file: {name, bytes}}); return as(who)('/api/mold-requests/design-files', {method: 'POST', body: encoded.body, headers: encoded.headers}); };
    const remove = (id, fileId, who = 'rep') => as(who)('/api/mold-requests/design-files/delete', {method: 'POST', body: {requestId: crypto.randomUUID(), id, fileId}});
    const GONE = 'حُذف رقم عرض السعر ورقم الـ PO من الطلب؛ حدّث الصفحة وأرفق ملف عرض السعر أو الـ PO بدلًا منهما.';
    const pdf = text => Buffer.from('%PDF-1.7 synthetic ' + text);

    // (1) the older products application: the form asks nothing new, a request goes exactly as before, a number is refused unsent
    let answer = await list();
    check([answer.quotePo, await learned()], [false, null], 'the older application: the screen asks for nothing new (quotePo false), nothing learned');
    let res = await create(), body = await res.json();
    const before = body.request.id;
    check([res.status, body.send, body.request.sending.held, body.quotePo, Object.hasOwn(await dataOf(before), 'fileRequired'), (await dataOf(before)).designRequired], [200, {kind: 'none', code: 'design_file', fields: []}, 'design_file', false, false, true], 'a request: saved, no quotation\'s file asked for; kept for its design file (2026-11-08, whatever is known of production)');
    body = await (await upload(before, 'رسم.pdf', pdf('before the update'))).json();
    check([body.request.sending.state, Object.keys(JSON.parse(sentBodies(before)[0])), body.request.quotePo], ['sent', ['crmRequestId', 'requestedAt', 'customer', 'salesman', 'specs', 'payment'], null], 'its design file sends it exactly as before (the marker never travels)');
    res = await create({quoteNo: 'Q-1'});
    check([res.status, (await res.json()).fields, (await quoteApp.db.prepare("SELECT COUNT(*) AS n FROM crm_mold_requests WHERE json_extract(data,'$.quoteNo') IS NOT NULL").first()).n], [400, {quoteNo: GONE}, 0], 'a number sent anyway (a page loaded before): refused by its field, nothing saved');
    // A request whose first send arrived but whose answer was lost: it waits to be sent again, as first sent.
    body = await (await create({}, {description: 'lost answer before the update'})).json();
    const lost = body.request.id;
    quoteMock.loseNext('requests');
    body = await (await upload(lost, 'رسم.pdf', pdf('lost answer'))).json();
    check([body.request.sending.state, sentBodies(lost).length, !!quoteMock.row(lost)], ['waiting', 1, true], 'its answer lost: production holds it, the CRM waits to send it again');
    await quoteApp.db.prepare('UPDATE crm_mold_requests SET next_attempt_at=? WHERE id=?').bind(new Date(Date.now() + 3600_000).toISOString(), lost).run();
    // Yesterday's request (2026-11-04, the CRM asked for a number then): stored with its quotation number, never sent yet (the link was busy).
    const yesterday = 'mr-' + crypto.randomUUID(), yesterdayAt = new Date().toISOString();
    const yesterdayData = {...(await dataOf(before)), requestedAt: '2026-11-04T16:00:00+03:00', quoteNo: 'Q-2026-0153'};
    delete yesterdayData.signature;delete yesterdayData.designRequired;
    await quoteApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','q1',?,'send',?,'rep',?,?,1)").bind(yesterday, JSON.stringify(yesterdayData), new Date(Date.now() + 3600_000).toISOString(), yesterdayAt, yesterdayAt).run();

    // (2) production's update goes live; the CRM learns it from the first answer carrying quoteOrPoMissing: here a status pull
    quoteMock.setQuotePo(true);
    await age(before);
    answer = await list();
    check([answer.quotePo, typeof await learned(), answer.requests.find(item => item.id === before).quotePo], [true, 'string', {missing: true}], 'a pull teaches the CRM (kept in crm_settings); the request sent before has no quotation or PO file: «missing»');

    // (3) a new request carries no number and is kept until its first quotation or PO file; a number is refused
    res = await create({quoteNo: 'Q-NEW'});
    check([res.status, (await res.json()).fields], [400, {quoteNo: GONE}], 'a number from a page loaded before: refused (nothing typed is dropped silently)');
    res = await create({}, {description: 'kept for its quotation file'});
    body = await res.json();
    const kept = body.request.id, keptData = await dataOf(kept);
    check([res.status, body.send, [body.request.sending.state, body.request.sending.held], keptData.fileRequired, Object.hasOwn(keptData, 'quoteNo'), sentBodies(kept).length, fileCalls(kept).length, body.request.can.resend, body.request.can.attach],
      [200, {kind: 'none', code: 'quote_file', fields: []}, ['waiting', 'quote_file'], true, false, 0, 0, false, true], 'saved with the customer\'s signature, kept in the CRM: nothing sent, the signature neither; no resend, the attach action');
    res = await post('rep', {action: 'resend', id: kept});
    check([res.status, (await res.json()).error, sentBodies(kept).length], [409, 'الطلب بانتظار ملف عرض السعر / الـ PO؛ أرفق الملف ليُرسل الطلب تلقائيًا.', 0], 'a resend: refused with what to do');
    // Due on the timetable (as a request that waited through a restart is: the first page any member loads runs the check, see above):
    // the check does not send it either.
    await quoteApp.db.prepare("UPDATE crm_mold_requests SET next_attempt_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(kept).run();
    check((await as('rep')('/api/crm')).status, 200, 'a page of the CRM loaded');
    await list();
    await new Promise(resolve => setTimeout(resolve, 1500));
    check([sentBodies(kept).length, (await viewOf(kept)).sending.held], [0, 'quote_file'], 'due, and checked by the timetable and by the page: still kept, never sent');
    // A design file does not release it; the first quotation file does: the request first, then its files in the order attached.
    body = await (await upload(kept, 'رسم.pdf', pdf('design'))).json();
    check([body.file.state, body.request.sending.held, sentBodies(kept).length], ['held', 'quote_file', 0], 'a design file: kept with it');
    const order = quoteMock.state.calls.length;
    body = await (await upload(kept, 'عرض سعر.pdf', pdf('quotation'), 'quote')).json();
    const released = quoteMock.state.calls.slice(order).filter(call => call.signed && ['requests', 'design-files'].includes(call.route)).map(call => call.route === 'requests' ? 'request' : JSON.parse(call.body).crmFileId);
    const keptFiles = (await quoteApp.db.prepare('SELECT id FROM crm_mold_design_files WHERE request_id=? ORDER BY created_at,id').bind(kept).all()).results.map(row => row.id);
    check([body.file.state, body.request.sending.state, released, quoteMock.row(kept).designFiles.map(file => file.category || 'design'), body.request.quotePo],
      ['sent', 'sent', ['request', ...keptFiles], ['design', 'design', 'quote'], {missing: false}], 'the quotation file releases it: the request, then the signature, the design file and the quotation file; production holds its quotation file');
    check([Object.keys(JSON.parse(sentBodies(kept)[0])).join(','), JSON.parse(sentBodies(kept)[0]).crmRequestId], ['crmRequestId,requestedAt,customer,salesman,specs,payment', kept], 'sent without a number; the marker never travels');
    // The signature is still required of a sales role at create; customer service needs the file too (the owner: every role).
    res = await post('rep', {action: 'create', customerId: 'q1', specs, payment: 'cash', signature: null});
    check([res.status, Object.keys((await res.json()).fields)], [400, ['signature']], 'a representative without the customer\'s signature: refused as before');
    await quoteApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('q2','customer',NULL,'rep2','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع q2', region: 'الشرقية', city: 'الرياض', code: 'ERP-q2'}), now, now).run();
    body = await (await post('cs', {action: 'create', customerId: 'q2', specs: {...specs, description: 'customer service, kept'}, payment: 'deferred'})).json();
    const service = body.request.id;
    check([body.request.sending.held, sentBodies(service).length], ['quote_file', 0], 'customer service\'s new request is kept for its file too');
    body = await (await upload(service, 'PO.pdf', pdf('service po'), 'po', 'cs')).json();
    check([body.file.state, body.request.sending.held, sentBodies(service).length], ['held', 'design_file', 0], 'its PO file: kept still, now for its design file (2026-11-08)');
    body = await (await upload(service, 'رسم.pdf', pdf('service design'), undefined, 'cs')).json();
    check([body.file.state, body.request.sending.state, sentBodies(service).length, quoteMock.row(service).designFiles.map(file => file.category || 'design')], ['sent', 'sent', 1, ['po', 'design']], 'its design file releases it: the request, then the PO file and the design file');
    // (3b) 2026-11-08: the quotation's file first, no design file: kept for it, sent by nothing; the first design file of its own (the
    // customer's signature is none) releases it; the administrator alike.
    const DESIGN_FIRST = 'الطلب بانتظار ملف التصميم؛ أرفق ملف تصميم ليُرسل الطلب تلقائيًا.';
    body = await (await create({}, {description: 'kept for its design file'})).json();
    const designKept = body.request.id;
    check([body.request.sending.held, (await dataOf(designKept)).designRequired, !!(await dataOf(designKept)).signature], ['quote_file', true, true], 'both missing: the quotation\'s file is said first');
    body = await (await upload(designKept, 'عرض سعر.pdf', pdf('design kept quotation'), 'quote')).json();
    check([body.file.state, body.request.sending.state, body.request.sending.held, sentBodies(designKept).length, fileCalls(designKept).length, body.request.can.resend, body.request.can.attach],
      ['held', 'waiting', 'design_file', 0, 0, false, true], 'its quotation file: kept still, for its design file (the customer\'s signature does not count); nothing sent; no resend, the attach action');
    res = await post('rep', {action: 'resend', id: designKept});
    check([res.status, (await res.json()).error, sentBodies(designKept).length], [409, DESIGN_FIRST, 0], 'a resend: refused with what to do');
    await quoteApp.db.prepare("UPDATE crm_mold_requests SET next_attempt_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(designKept).run();
    await list();
    await new Promise(resolve => setTimeout(resolve, 1500));
    check([sentBodies(designKept).length, fileCalls(designKept).length, (await viewOf(designKept)).sending.held, (await viewOf(designKept, 'sm')).sending.held, (await viewOf(designKept, 'sm')).can.attach], [0, 0, 'design_file', 'design_file', false], 'due, and checked by the timetable and by the page: still kept, never sent; the sales manager reads why, and does not attach');
    const designOrder = quoteMock.state.calls.length;
    body = await (await upload(designKept, 'رسم القالب.dwg', Buffer.from('AC1027 design kept'))).json();
    const designReleased = quoteMock.state.calls.slice(designOrder).filter(call => call.signed && ['requests', 'design-files'].includes(call.route)).map(call => call.route === 'requests' ? 'request' : JSON.parse(call.body).crmFileId);
    const designKeptFiles = (await quoteApp.db.prepare('SELECT id,category FROM crm_mold_design_files WHERE request_id=? ORDER BY created_at,id').bind(designKept).all()).results;
    check([body.file.state, body.request.sending.state, designReleased, designKeptFiles.map(row => row.category), designKeptFiles[0].id === (await dataOf(designKept)).signature.fileId, Object.keys(JSON.parse(sentBodies(designKept)[0])).join(',')],
      ['sent', 'sent', ['request', ...designKeptFiles.map(row => row.id)], ['design', 'quote', 'design'], true, 'crmRequestId,requestedAt,customer,salesman,specs,payment'], 'its design file releases it: the request (no marker in it), then the signature, the quotation file and the design file, in the order attached');
    body = await (await post('owner', {action: 'create', customerId: 'q2', specs: {...specs, description: 'the administrator, kept'}, payment: 'cash'})).json();
    const adminKept = body.request.id;
    body = await (await upload(adminKept, 'PO.pdf', pdf('admin po'), 'po', 'owner')).json();
    check([body.request.sending.held, sentBodies(adminKept).length, Object.hasOwn(await dataOf(adminKept), 'signature')], ['design_file', 0, false], 'the administrator\'s request (no signature): its PO file alone keeps it for its design file');
    check([(await post('owner', {action: 'resend', id: adminKept})).status, sentBodies(adminKept).length], [409, 0], 'its resend is refused too');
    body = await (await upload(adminKept, 'رسم.png', Buffer.from(signaturePng()), undefined, 'owner')).json();
    check([body.file.state, body.request.sending.state, sentBodies(adminKept).length, quoteMock.row(adminKept).designFiles.map(file => file.category || 'design')], ['sent', 'sent', 1, ['po', 'design']], 'its design file releases it');

    // (4) the request first sent before the update is resent byte for byte: production takes it as the same request
    res = await post('rep', {action: 'resend', id: lost});
    body = await res.json();
    const lostBodies = sentBodies(lost);
    check([res.status, body.send.kind, lostBodies.length, lostBodies[1] === lostBodies[0], body.request.sending.state], [200, 'ok', 2, true, 'sent'], 'the resend is the very same bytes as the first send (200 created:false); not kept for a quotation\'s file (asked for before that rule; its design file is there)');

    // (5) yesterday's never-sent request with its number: an edit keeps the number (and sends it), an old page's same number passes, another is refused
    res = await post('rep', {action: 'update', id: yesterday, version: 1, specs: {...specs, quantity: 2}, payment: 'cash', quoteNo: 'Q-OTHER', poNo: ''});
    check([res.status, (await res.json()).fields], [400, {quoteNo: GONE}], 'another number from a page loaded before: refused, the stored one kept');
    quoteMock.state.notConfigured = true;
    body = await (await post('rep', {action: 'update', id: yesterday, version: 1, specs: {...specs, quantity: 2}, payment: 'cash'})).json();
    check([body.send.kind, (await dataOf(yesterday)).quoteNo, (await dataOf(yesterday)).specs.quantity, body.request.can.edit], ['retry', 'Q-2026-0153', 2, true], 'an edit without numbers (this release\'s form): saved, its number kept as stored; production refused it before storing (still editable)');
    body = await (await post('rep', {action: 'update', id: yesterday, version: body.request.version, specs: {...specs, quantity: 3}, payment: 'cash', quoteNo: 'Q-2026-0153', poNo: ''})).json();
    check([body.request.specs.quantity, (await dataOf(yesterday)).quoteNo], [3, 'Q-2026-0153'], 'its own number sent back by an old page: taken (nothing changes in it)');
    quoteMock.state.notConfigured = false;
    res = await post('rep', {action: 'resend', id: yesterday});
    body = await res.json();
    const yesterdaySent = JSON.parse(sentBodies(yesterday).at(-1));
    check([body.send.kind, yesterdaySent.quoteNo, Object.keys(yesterdaySent).slice(-2), body.request.quotePo, Object.hasOwn(await dataOf(yesterday), 'fileRequired')], ['ok', 'Q-2026-0153', ['payment', 'quoteNo'], {missing: true}, false], 'sent with its number, not kept for a file (asked for before this release); production counts no number: «missing»');
    // Its new signature (the edit changed what was signed) goes after it, in the background: let it arrive before the approval.
    for (let n = 0; n < 100 && (await quoteApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_design_files WHERE request_id=? AND outbox IS NOT NULL').bind(yesterday).first()).n; n++) await new Promise(resolve => setTimeout(resolve, 100));
    // ... the sales manager approves it; the representative attaches its quotation file: no longer missing, the approval stays
    answer = await list('sm');
    const pendingYesterday = answer.pending.items.find(item => item.crmRequestId === yesterday);
    check([pendingYesterday.quoteOrPoMissing, Object.hasOwn(pendingYesterday, 'quoteNo')], [true, true], 'the sales manager\'s list: «missing» (its number is still in the data production lists, not shown)');
    res = await post('sm', {action: 'approve', id: yesterday});
    check([res.status, !!(await res.json()).request.remote.approvals.sales], [200, true], 'the sales manager approves it');
    body = await (await upload(yesterday, 'عرض سعر Q-2026-0153.pdf', pdf('quotation Q-2026-0153'), 'quote')).json();
    check([body.file.state, body.request.quotePo, !!body.request.remote.approvals.sales, body.request.remote.waitingStep, JSON.parse(fileCalls(yesterday).at(-1).body).category], ['sent', {missing: false}, true, 'production', 'quote'], 'its quotation file attached: sent with its category, no longer missing, the approval stays');
    const quoteFile = body.file.crmFileId;
    body = await (await remove(yesterday, quoteFile)).json();
    check([body.request.quotePo, !!body.request.remote.approvals.sales], [{missing: true}, true], 'deleted again: missing again, the approval still stays');
    body = await (await upload(yesterday, 'رسم.pdf', pdf('a design'))).json();
    check([body.file.state, body.request.remote.approvals.sales, body.request.remote.waitingStep], ['sent', null, 'sales'], 'a design file still undoes the approvals: back with the sales manager');
    // Production's own PO file counts too (its production manager attached it); a request registered there without any is «missing».
    quoteMock.addProductionFile(yesterday, {name: 'PO الإنتاج.pdf', category: 'po'});
    const manual = quoteMock.registerManual({customerNo: (await quoteApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='q1'").first()).number, customerName: 'مصنع q1'});
    await age(yesterday);
    answer = await list('sm');
    check([answer.requests.find(item => item.id === yesterday)?.quotePo ?? (await viewOf(yesterday)).quotePo, answer.pending.items.find(item => item.orderNo === manual.orderNo).quoteOrPoMissing, answer.pending.items.find(item => item.crmRequestId === yesterday).poFiles.map(file => file.source)], [{missing: false}, true, ['production']], 'production\'s own PO file: not missing; one registered there without a file: missing');

    // (6) a production_only refusal (never caused by the CRM, which resends as first sent) no longer says to ask for a number
    quoteMock.state.notConfigured = true;
    body = await (await create({}, {description: 'production only'})).json();
    const refusedId = body.request.id;
    await upload(refusedId, 'رسم.pdf', pdf('production only design'));
    body = await (await upload(refusedId, 'عرض.pdf', pdf('production only'), 'quote')).json();
    quoteMock.state.notConfigured = false;
    quoteMock.answerNext('requests', 409, {error: {code: 'request_locked', message: 'x', details: {reason: 'production_only'}}});
    res = await post('rep', {action: 'resend', id: refusedId});
    check([res.status, (await res.json()).error], [409, 'بيانات الطلب يعدّلها مدير الإنتاج فقط؛ التعديل لم يصل للإنتاج ولن يُعاد إرساله.'], 'production_only: its own words, no number to add');
    check([(await list()).quotePo, typeof await learned()], [true, 'string'], 'still known: never unlearned');
  } finally { await quoteApp.stop(); await quoteMock.stop(); }
}

// ---- who sees which request (the owner, 2026-11-03: «يبان للمندوب طلباته بس ومدير المبيعات طلباته وطلبات فريقه»). Two sales managers
// share the eastern region, each with a supervisor and a representative under him (smE also has one representative directly); a third
// manager has the western region. A manager's list is his own and his team's. «طلبات بانتظار اعتمادي» is his own and his team's, every
// CRM request whose requester is in no sales manager's team (customer service, the administrator, an orphan representative) within his
// regions, and those registered in production by region; never another manager's team's. The approval (by id and by order number), the
// approver's sheet (?id=) and the downloads (by order number and by id) follow it exactly.
{
  const teamMembers = [
    {id: 'owner', role: 'admin'}, {id: 'smE', role: 'manager', region: 'eastern'}, {id: 'smE2', role: 'manager', region: 'eastern'}, {id: 'smW', role: 'manager', region: 'western'},
    {id: 'supE', role: 'supervisor', sup: 'smE', region: 'eastern'}, {id: 'repE', role: 'rep', sup: 'supE', region: 'eastern'}, {id: 'repD', role: 'rep', sup: 'smE', region: 'eastern'},
    {id: 'supE2', role: 'supervisor', sup: 'smE2', region: 'eastern'}, {id: 'repE2', role: 'rep', sup: 'supE2', region: 'eastern'},
    {id: 'csm', role: 'customer_service_manager', sup: 'smE', region: 'eastern'}, {id: 'cs', role: 'customer_service', sup: 'csm', region: 'eastern'}, {id: 'orphan', role: 'rep', region: 'eastern'},
  ];
  const teamMock = await startProductsMock();
  const teamApp = await bootBuiltApp({members: teamMembers}, {env: {YR_PRODUCTS_API_URL: teamMock.url, YR_PRODUCTS_SECRET: teamMock.state.secret, NODE_EXTRA_CA_CERTS: teamMock.ca}});
  try {
    const sessions = {};
    for (const member of teamMembers) sessions[member.id] = await teamApp.login(member.id);
    const as = id => teamApp.as(sessions[id]), now = new Date().toISOString();
    for (const [id, assignedTo, region] of [['e1', 'repE', 'الشرقية'], ['e2', 'repE2', 'الشرقية'], ['e3', 'repD', 'الشرقية'], ['e4', 'orphan', 'الشرقية'], ['w1', 'owner', 'الغربية']])
      await teamApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,?,'الرئيسي',?,?,?,1,'fixture')").bind(id, assignedTo, JSON.stringify({name: 'مصنع ' + id, region, city: 'الدمام', code: 'ERP-' + id}), now, now).run();
    const number = async id => (await teamApp.db.prepare('SELECT number FROM crm_customer_numbers WHERE customer_id=?').bind(id).first()).number;
    const post = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(teamMembers.find(member => member.id === who)?.role, {requestId: crypto.randomUUID(), ...body})});
    // Who sees and approves which request does not depend on its files: each is asked for as the release before saved it (asBefore).
    const ask = async (who, customerId, description) => {
      const res = await asBefore(teamApp.db, body => post(who, body), await post(who, {action: 'create', customerId, specs: {...specs, description}, payment: 'cash'})), body = await res.json();
      check([res.status, body.send.kind], [200, 'ok'], description + ': asked and sent');
      return body.request;
    };
    const rE = await ask('repE', 'e1', 'his team, under a supervisor'), rD = await ask('repD', 'e3', 'his team, directly'), rSm = await ask('smE', 'e1', 'the manager\'s own');
    const rE2 = await ask('repE2', 'e2', 'the other manager\'s team'), rCs = await ask('cs', 'e1', 'customer service'), rOwner = await ask('owner', 'e1', 'the administrator');
    const rOrphan = await ask('orphan', 'e4', 'a representative under no manager'), rWest = await ask('owner', 'w1', 'the administrator, in the west');
    const manual = teamMock.registerManual({customerNo: await number('e2'), customerName: 'مصنع مسجّل في الإنتاج (الشرقية)'});
    const csFile = teamMock.addProductionFile(rCs.id, {name: 'تصميم طلب خدمة العملاء.pdf'}), e2File = teamMock.addProductionFile(rE2.id, {name: 'تصميم الفريق الآخر.pdf'});
    // Production attached them after its last answer: their requests' status is pulled again when next opened.
    await teamApp.db.prepare("UPDATE crm_mold_requests SET remote_at='2026-01-01T00:00:00.000Z' WHERE id IN (?,?)").bind(rCs.id, rE2.id).run();
    const list = async who => (await as(who)('/api/mold-requests')).json();
    const mine = async who => (await list(who)).requests.map(item => item.id).sort();
    const pendingOf = async who => (await list(who)).pending;
    const waiting = async who => (await pendingOf(who)).items.map(item => item.crmRequestId || 'order:' + item.orderNo).sort();
    const sorted = (...ids) => ids.sort();

    check([await mine('smE'), await mine('smE2'), await mine('smW')], [sorted(rE.id, rD.id, rSm.id, rCs.id, rOwner.id, rOrphan.id), sorted(rE2.id, rCs.id, rOwner.id, rOrphan.id), [rWest.id]], 'each manager\'s list: his own and his team\'s (under a supervisor, or directly), and since 2026-11-19 every request he approves (customer service\'s, the administrator\'s, an orphan\'s in his regions); never the other manager\'s team in the same region');
    check([await mine('repE'), await mine('supE'), await mine('csm'), (await mine('owner')).length], [[rE.id], [rE.id], [rCs.id], 8], 'a representative his own only; the supervisor, the customer-service manager and the administrator as before');
    check(await waiting('smE'), sorted(rE.id, rD.id, rSm.id, rCs.id, rOwner.id, rOrphan.id, 'order:' + manual.orderNo), '«طلبات بانتظار اعتمادي» for smE: his own, his team\'s, customer service\'s, the administrator\'s and the orphan\'s in his region, and the one registered in production; not the other team\'s, nor the west\'s');
    check(await waiting('smE2'), sorted(rE2.id, rCs.id, rOwner.id, rOrphan.id, 'order:' + manual.orderNo), 'for smE2 (the same region): his team\'s and the same requests of no team; not smE\'s team\'s');
    check(await waiting('smW'), [rWest.id], 'for the western manager: the west\'s request of no team only');
    const csItem = (await pendingOf('smE')).items.find(item => item.crmRequestId === rCs.id);
    check([csItem.inCrm, (await list('smE')).requests.some(item => item.id === rCs.id)], [true, true], 'customer service\'s request: the CRM\'s own, in his waiting list and, since 2026-11-19, in his list too');

    // The approver's sheet: what his list shows, and a request his waiting list shows him now; nothing else.
    const sheet = async (who, id) => { const res = await as(who)('/api/mold-requests?id=' + id); return [res.status, res.status === 200 ? res.json().requests[0].can.approve : null]; };
    check([await sheet('smE', rCs.id), await sheet('smE', rOrphan.id), await sheet('smE2', rCs.id), await sheet('smE', rE.id)], [[200, true], [200, true], [200, true], [200, true]], 'the sheet opens on customer service\'s and the orphan\'s requests from the waiting list (both managers of the region), and on his team\'s');
    const csSheet = (await as('smE')('/api/mold-requests?id=' + rCs.id)).json().requests[0];
    check(csSheet.designFiles.map(file => [file.fileId, file.href]), [[String(csFile.fileId), '/api/mold-requests/design-file?id=' + encodeURIComponent(rCs.id) + '&file=' + csFile.fileId]], 'its sheet lists production\'s file, downloaded by id');
    check([await sheet('smE', rE2.id), await sheet('smW', rCs.id), await sheet('smE2', rE.id)], [[404, null], [404, null], [404, null]], 'never on another manager\'s team\'s, nor on a request of another region');

    // Downloads: by order number for the items his waiting list shows, by id for what his sheet opens.
    const download = async (who, query) => (await as(who)('/api/mold-requests/design-file?' + query)).status;
    const csHref = csItem.designFiles.find(file => file.fileId === csFile.fileId).href;
    const csBytes = await as('smE')(csHref);
    check([csBytes.status, csBytes.bytes.equals(Buffer.from('%PDF-1.4 production drawing')), (await as('smE2')(csHref)).status, (await as('smW')(csHref)).status], [200, true, 200, 404], 'customer service\'s design file from the waiting list: both managers of the region, not the west\'s');
    check([await download('smE', 'id=' + rCs.id + '&file=' + csFile.fileId), await download('smE', 'id=' + rE2.id + '&file=' + e2File.fileId), await download('smE', 'order=' + teamMock.row(rE2.id).orderNo + '&file=' + e2File.fileId), await download('smE2', 'order=' + teamMock.row(rE2.id).orderNo + '&file=' + e2File.fileId)],
      [200, 404, 404, 200], 'by id from the sheet he opens; never the other team\'s file, by id or by order number; its own manager downloads it');

    // Approving: exactly the items shown, by id and by order number.
    check([(await post('smE', {action: 'approve', id: rE2.id})).status, (await post('smE', {action: 'approve-order', orderNo: teamMock.row(rE2.id).orderNo})).status, (await post('smE2', {action: 'approve-order', orderNo: teamMock.row(rE.id).orderNo})).status, (await post('smW', {action: 'approve', id: rCs.id})).status],
      [404, 404, 404, 404], 'another manager\'s team\'s request, or one of another region: refused by id and by order number, production not asked');
    check([teamMock.row(rE2.id).approvals.sales, teamMock.row(rE.id).approvals.sales, teamMock.row(rCs.id).approvals.sales], [null, null, null], 'nothing approved at production');
    let res = await post('smE', {action: 'approve', id: rCs.id}), body = await res.json();
    check([res.status, body.request.remote.waitingStep, body.request.can.withdraw, !!teamMock.row(rCs.id).approvals.sales], [200, 'production', true, true], 'smE approves customer service\'s request from its sheet');
    check([await sheet('smE', rCs.id), await download('smE', 'id=' + rCs.id + '&file=' + csFile.fileId)], [[200, false], 200], 'approved, it stays in his list and opens (every request he approves, 2026-11-19), with nothing more to approve');
    res = await post('smE', {action: 'withdraw', id: rCs.id}); body = await res.json();
    check([res.status, body.request.remote.waitingStep, await sheet('smE', rCs.id)], [200, 'sales', [200, true]], 'his approval withdrawn from the sheet he approved on: waiting for the managers again, open again');
    check([(await post('smE2', {action: 'approve-order', orderNo: teamMock.row(rCs.id).orderNo})).status, (await post('smE2', {action: 'approve', id: rE2.id})).status, (await post('smE', {action: 'approve-order', orderNo: teamMock.row(rD.id).orderNo})).status, (await post('smE', {action: 'approve', id: rSm.id})).status],
      [200, 200, 200, 200], 'the other manager of the region approves it by order number; each approves his own team\'s, and his own');
    check([await waiting('smE'), await waiting('smE2')], [sorted(rE.id, rOwner.id, rOrphan.id, 'order:' + manual.orderNo), sorted(rOwner.id, rOrphan.id, 'order:' + manual.orderNo)], 'what is left waiting for each');

    // Nobody may be left to approve a team's request (production cannot give this approval): when the team's manager cannot approve it
    // now, the region's other managers do, as for a request of no team. Production's waiting list is kept a minute: an approval of an
    // order number nobody has asks for it again.
    const refresh = async () => check((await post('smE2', {action: 'approve-order', orderNo: 999999})).status, 409, 'production\'s waiting list asked for again');
    const rMoved = await ask('repD', 'e3', 'smE\'s team, before his regions changed');
    await teamApp.db.prepare("UPDATE crm_members SET region_scope='western' WHERE id='smE'").run();
    check((await as('smE')('/api/mold-requests')).status, 401, 'a change of regions ends his session');
    sessions.smE = await teamApp.login('smE');
    await refresh();
    check([(await waiting('smE2')).includes(rMoved.id), (await waiting('smE')).includes(rMoved.id), (await waiting('smW')).includes(rMoved.id)], [true, false, false], 'smE\'s regions moved to the west: his team\'s eastern request waits for the eastern manager, no longer for him');
    res = await post('smE2', {action: 'approve', id: rMoved.id}); body = await res.json();
    check([res.status, body.request.remote.waitingStep, !!teamMock.row(rMoved.id).approvals.sales], [200, 'production', true], 'and smE2 approves it');
    await teamApp.db.prepare("UPDATE crm_members SET region_scope='eastern' WHERE id='smE'").run();
    sessions.smE = await teamApp.login('smE');
    const rLeft = await ask('repE2', 'e2', 'smE2\'s team, before he left');
    await teamApp.db.prepare("UPDATE crm_members SET active=0 WHERE id='smE2'").run();
    await post('smE', {action: 'approve-order', orderNo: 999999});
    check([(await waiting('smE')).includes(rLeft.id), (await mine('smE')).includes(rLeft.id)], [true, true], 'smE2 deactivated: his team\'s request waits for smE, and is in smE\'s list too (he approves it, 2026-11-19)');
    res = await post('smE', {action: 'approve', id: rLeft.id}); body = await res.json();
    check([res.status, body.request.remote.waitingStep, !!teamMock.row(rLeft.id).approvals.sales], [200, 'production', true], 'and smE approves it');
  } finally { await teamApp.stop(); await teamMock.stop(); }
}

// ---- 2026-11-04 (the owner: «العميل بيوقع على طلب القالب ولازم علشان يعتمد»): the customer signs a sales role's request before it is sent.
// Without a signature a representative's create is refused (fields.signature), nothing saved or sent; with it the request is stored with
// its signature file in one save, sent, then the PNG reaches production as a design file WITHOUT category; the request's sheet shows it,
// labelled, downloadable, not deletable; customer service asks without it; an older request is resent byte for byte, with no signature
// asked on resend or cancel; an edit before the first send that changes what was signed needs a new signature (the old one, never at
// production, removed), one that changes nothing keeps it; the signature takes one of the 10 design files' places; the receipt holds its
// hash, never its bytes. Since 2026-11-08 the signature is no design file of the request's own: a signed new request is kept until one
// (sending.held design_file), and its first design file sends the request, then the signature, then the design file.
{
  const signMock = await startProductsMock();
  const signApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: signMock.url, YR_PRODUCTS_SECRET: signMock.state.secret, NODE_EXTRA_CA_CERTS: signMock.ca}});
  try {
    const sessions = {};
    for (const id of ['rep', 'sup', 'sm', 'cs', 'owner']) sessions[id] = await signApp.login(id);
    const as = id => signApp.as(sessions[id]), now = new Date().toISOString();
    for (const id of ['s1', 's2']) await signApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(id, JSON.stringify({name: 'مصنع ' + id, region: 'الشرقية', city: 'الدمام', code: 'ERP-' + id}), now, now).run();
    const raw = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: {requestId: crypto.randomUUID(), ...body}});
    const ask = (who, extra = {}) => raw(who, {action: 'create', customerId: 's1', specs, payment: 'cash', ...extra});
    const upload = uploader(as);
    const callsOf = route => signMock.state.calls.filter(call => call.route === route && call.signed);
    const stored = async id => signApp.db.prepare('SELECT * FROM crm_mold_requests WHERE id=?').bind(id).first();
    const fileRow = id => signApp.db.prepare('SELECT * FROM crm_mold_design_files WHERE id=?').bind(id).first();
    const rows = async () => (await signApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_requests').first()).n;
    const REQUIRED = 'توقيع العميل مطلوب قبل إرسال الطلب', REFRESH = REQUIRED + '؛ حدّث الصفحة إن لم يظهر مكان التوقيع.', SIGNER = 'اكتب اسم الموقّع عن العميل (من 2 إلى 80 حرفًا)', BAD = 'صورة التوقيع غير صالحة؛ امسح التوقيع ووقّع من جديد';

    // (a) who needs it; refused without it, nothing saved or sent
    check([(await (await as('rep')('/api/mold-requests')).json()).signatureRequired, (await (await as('sup')('/api/mold-requests')).json()).signatureRequired, (await (await as('sm')('/api/mold-requests')).json()).signatureRequired, (await (await as('cs')('/api/mold-requests')).json()).signatureRequired, (await (await as('owner')('/api/mold-requests')).json()).signatureRequired],
      [true, true, true, false, false], 'the page tells the sales roles to sign (representative, supervisor, sales manager), not customer service or the administrator');
    const sendsBefore = callsOf('requests').length;
    let res = await ask('rep'), body = await res.json();
    check([res.status, body.fields, body.error], [400, {signature: REFRESH}, REFRESH], 'a representative without the signature: 400 fields.signature (none at all, as a page loaded before sends: refresh the page)');
    res = await ask('rep', {specs: {...specs, moldWidth: 999}}); body = await res.json();
    check(Object.keys(body.fields).sort(), ['moldWidth', 'signature'], 'named with the other wrong fields at once');
    for (const [signature, fields] of [[{signer: 'م', png: signatureInput().png}, {signer: SIGNER}], [{signer: 'م. خالد', png: 'not base64!'}, {signature: BAD}], [{signer: 'م. خالد', png: signaturePng({width: 40, height: 20}).toString('base64')}, {signature: BAD}],
      [{signer: 'م. خالد', png: Buffer.from('%PDF-1.4 not an image').toString('base64')}, {signature: BAD}], [{signer: 'م. خالد'}, {signature: REQUIRED}], [{signer: '', png: ''}, {signer: SIGNER, signature: REQUIRED}], ['yes', {signer: SIGNER, signature: REQUIRED}]]) {
      res = await ask('rep', {signature}); body = await res.json();
      check([res.status, body.fields], [400, fields], 'a signature that is not one: ' + JSON.stringify(fields));
    }
    check((await as('sup')('/api/mold-requests', {method: 'POST', body: {requestId: crypto.randomUUID(), action: 'create', customerId: 's1', specs, payment: 'cash'}})).status, 400, 'the supervisor too');
    check([await rows(), callsOf('requests').length - sendsBefore], [0, 0], 'nothing saved, nothing sent');
    // the JSON route takes a signature within its cap, not a body over it
    check((await ask('rep', {signature: {signer: 'م. خالد', png: 'A'.repeat(2_330_000)}})).status, 413, 'a body over the route\'s 2 330 000 bytes (2026-11-11: the signature page too): 413');

    // (b) with it: one save (request and file), kept until its design file (2026-11-08), then the request sent, then the PNG as a design
    // file without category, then the design file
    const key = crypto.randomUUID(), signature = signatureInput('م. خالد العتيبي'), png = Buffer.from(signature.png, 'base64');
    const once = {requestId: key, action: 'create', customerId: 's1', specs, payment: 'cash', signature};
    res = await as('rep')('/api/mold-requests', {method: 'POST', body: once}); body = await res.json();
    const fileId = 'mds-' + key, keptSigned = body.request;
    check([res.status, body.send, keptSigned.sending.held, keptSigned.signature.fileId, keptSigned.signature.state, callsOf('requests').filter(call => call.body.includes(keptSigned.id)).length, callsOf('design-files').filter(call => call.body.includes(keptSigned.id)).length],
      [200, {kind: 'none', code: 'design_file', fields: []}, 'design_file', fileId, 'waiting', 0, 0], 'saved with its signature, and kept: the signature is no design file of its own (2026-11-08); nothing sent');
    body = await (await upload(keptSigned.id, 'رسم القالب.pdf', pdf('signed request design'))).json();
    const signed = body.request, designFileId = body.file.crmFileId;
    check([body.file.state, signed.sending.state, signed.signature.signer, signed.signature.fileId, signed.signature.href, signed.signature.state], ['sent', 'sent', 'م. خالد العتيبي', fileId, '/api/mold-requests/design-file?id=' + signed.id + '&file=' + fileId, 'sent'], 'its design file sends it; the request names its signature, delivered to production');
    const data = JSON.parse((await stored(signed.id)).data), file = await fileRow(fileId);
    check([data.signature.signer, data.signature.fileId, /^\d{4}-\d{2}-\d{2}T/.test(data.signature.signedAt), file.name, file.kind, file.category, file.content_type, file.size, file.member_id], ['م. خالد العتيبي', fileId, true, 'توقيع العميل - م. خالد العتيبي.png', 'image', 'design', 'image/png', png.length, 'rep'], 'stored: data.signature, and the PNG as one of its design files');
    const sentBody = callsOf('requests').findLast(call => call.body.includes(signed.id)).body;
    check([Object.keys(JSON.parse(sentBody)), sentBody.includes('mds-') || sentBody.includes('signature') || sentBody.includes('توقيع')], [['crmRequestId', 'requestedAt', 'customer', 'salesman', 'specs', 'payment'], false], 'the requests body carries nothing of it');
    const lines = callsOf('design-files').filter(call => call.body.includes(signed.id));
    check([lines.length, JSON.parse(lines[0].body), signMock.state.calls.findIndex(call => call.route === 'requests' && call.body.includes(signed.id)) < signMock.state.calls.indexOf(lines[0]), JSON.parse(lines[1].body).crmFileId], [2, {crmRequestId: signed.id, crmFileId: fileId, name: 'توقيع العميل - م. خالد العتيبي.png'}, true, designFileId], 'then the signature, with design-files, without category, after the request; then the design file');
    const atProduction = signMock.row(signed.id).designFiles;
    check([atProduction.length - 1, atProduction[0].kind, atProduction[0].category || 'design', Buffer.compare(atProduction[0].bytes, png), file.sent_at !== null || !!(await fileRow(fileId)).sent_at], [1, 'image', 'design', 0, true], 'production holds it as a design image, the same bytes');
    // the same tap again: the saved answer, one request, one file; the receipt holds the PNG's hash, never its bytes
    const filesBefore = callsOf('design-files').length;
    body = await (await as('rep')('/api/mold-requests', {method: 'POST', body: once})).json();
    check([body.request.id, await rows(), callsOf('design-files').length - filesBefore, (await signApp.db.prepare("SELECT COUNT(*) AS n FROM crm_mold_design_files WHERE id LIKE 'mds-%'").first()).n], [signed.id, 1, 0, 1], 'the same tap twice: one request, one signature');
    check((await as('rep')('/api/mold-requests', {method: 'POST', body: {...once, signature: signatureInput('م. خالد العتيبي', {seed: 2})}})).status, 409, 'the same receipt with another drawing: 409');
    const audits = (await signApp.db.prepare('SELECT detail FROM crm_audit WHERE record_id=?').bind(signed.id).all()).results.map(row => row.detail).join('\n');
    check([audits.includes(signature.png.slice(0, 40)), audits.includes('م. خالد العتيبي'), audits.includes(fileId)], [false, true, true], 'audited by who signed and the file, never the image');

    // (c) the sheet: the signature listed and labelled, downloadable, not deletable
    const sheet = (await (await as('rep')('/api/mold-requests?id=' + signed.id)).json()).requests[0];
    check([sheet.signature.signer, sheet.designFiles.map(entry => [entry.crmFileId, entry.signature, entry.canDelete, entry.state, entry.kind])], ['م. خالد العتيبي', [[fileId, true, false, 'sent', 'image'], [designFileId, undefined, true, 'sent', 'pdf']]], 'the sheet: signed by, and the file labelled as the signature, not deletable (the design file is)');
    res = await as('rep')(sheet.signature.href + '&inline=1');
    check([res.status, res.headers['content-type'], res.headers['content-disposition'].split(';')[0], Buffer.compare(res.bytes, png)], [200, 'image/png', 'inline', 0], 'its image through the CRM\'s download route');
    for (const who of ['sup', 'sm', 'owner']) check((await as(who)(sheet.signature.href + '&inline=1')).status, 200, who + ' reads the request, so the signature');
    res = await as('rep')('/api/mold-requests/design-files/delete', {method: 'POST', body: {requestId: crypto.randomUUID(), id: signed.id, fileId}}); body = await res.json();
    check([res.status, body.error, (await fileRow(fileId)).deleted_at, callsOf('design-file-delete').length], [409, 'لا يُحذف توقيع العميل من الطلب؛ إذا تغيّرت بيانات الطلب قبل إرساله يوقّع العميل من جديد.', null, 0], 'the delete route refuses it: kept here and at production');
    // the sales manager's waiting list says so, and labels the image among the design files
    const waitingItem = (await (await as('sm')('/api/mold-requests')).json()).pending.items.find(item => item.crmRequestId === signed.id);
    check([waitingItem.signature.signer, waitingItem.signatureDelivered, waitingItem.designFiles.map(entry => [entry.crmFileId, entry.signature, entry.kind])], ['م. خالد العتيبي', true, [[fileId, true, 'image'], [designFileId, undefined, 'pdf']]], '«طلبات بانتظار اعتمادي»: signed by the customer (production\'s listing holds the image), the signature labelled');
    res = await as('sm')(waitingItem.designFiles[0].href + '&inline=1');
    check([res.status, Buffer.compare(res.bytes, png)], [200, 0], 'the sales manager opens it by order number');

    // (d) customer service and the administrator ask without it (one they send is taken the same way)
    res = await raw('cs', {action: 'create', customerId: 's1', specs: {...specs, description: 'customer service'}, payment: 'cash'}); body = await res.json();
    check([res.status, body.send.kind, body.request.sending.held, body.request.signature, body.request.designFiles, Object.hasOwn(JSON.parse((await stored(body.request.id)).data), 'signature')], [200, 'none', 'design_file', null, [], false], 'customer service: no signature asked, none stored (kept for its design file, as every new request)');
    res = await raw('owner', {action: 'create', customerId: 's2', specs: {...specs, description: 'the administrator, signed'}, payment: 'cash', signature: signatureInput('عميل الإدارة')}); body = await res.json();
    check([res.status, body.request.signature.signer, body.request.designFiles.length], [200, 'عميل الإدارة', 1], 'the administrator may send one: taken the same way');

    // (e) an older request (before this release: no signature) is resent byte for byte; no signature asked on resend or cancel
    const old = 'mr-' + crypto.randomUUID(), crmNumber = (await signApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='s1'").first()).number;
    const oldData = {requestedAt: '2026-11-03T09:00:00+03:00', customer: {crmNumber, name: 'مصنع s1', address: '', city: 'Damam - الدمام'}, salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs: {...specs, designUrl: ''}, payment: 'cash'};
    await signApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,attempts,first_failed_at,next_attempt_at,last_attempt_at,last_error,created_by,created_at,updated_at,version) VALUES(?,'rep','s1',?,'send',1,?,NULL,?,?,'rep',?,?,1)")
      .bind(old, JSON.stringify(oldData), now, now, JSON.stringify({code: 'network', http: 0, at: now}), now, now).run();
    res = await raw('rep', {action: 'resend', id: old}); body = await res.json();
    const resent = callsOf('requests').findLast(call => call.body.includes(old)).body;
    check([res.status, body.send.kind, body.request.signature, resent], [200, 'ok', null, JSON.stringify({crmRequestId: old, requestedAt: oldData.requestedAt, customer: {crmNumber, name: 'مصنع s1', city: 'Damam - الدمام'}, salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs: {description: specs.description, core: 'open', vibrators: 2, model: 'old', halfBlock: 'none', moldWidth: 1380, gelbaSize: 795, moldNo: 'YR099-9', quantity: 1, notes: 'أول طلب'}, payment: 'cash'})],
      'an older request: resent without a signature asked, its body exactly as before');
    check((await raw('rep', {action: 'cancel', id: old, version: (await stored(old)).version, reason: 'تجربة'})).status, 200, 'and cancelled without one');
    check((await raw('rep', {action: 'resend', id: signed.id})).status, 409, 'a signed request with nothing waiting: resend as before (nothing to send)');

    // (f) an edit before the first send: what was signed changed -> sign again (the old signature, never at production, removed); nothing
    // changed -> kept. Production refuses at its door (503 not_configured), so the request has certainly never reached it.
    signMock.state.notConfigured = true;
    // Asked for as the release before saved it (no design file required: asBefore), so the edit's own rule is what is checked here.
    res = await asBefore(signApp.db, body => raw('rep', body), await ask('rep', {customerId: 's2', specs: {...specs, description: 'edit before sending'}, signature: signatureInput('م. سالم')})); body = await res.json();
    const draft = body.request, firstSignature = draft.signature.fileId;
    check([body.send.kind, draft.can.edit, draft.designFiles.map(entry => [entry.signature, entry.state]), draft.signature.state], ['retry', true, [[true, 'held']], 'waiting'], 'not at production yet: editable, its signature held until the request is (said as not delivered yet)');
    const edit = (change, extra = {}) => raw('rep', {action: 'update', id: draft.id, version: change.version, specs: {...specs, description: 'edit before sending', ...change.specs}, payment: change.payment || 'cash', ...extra});
    let version = (await stored(draft.id)).version;
    res = await edit({version}); body = await res.json();
    check([res.status, body.request.signature.fileId, body.request.version], [200, firstSignature, version], 'an edit that changes nothing: kept as it is, its signature too');
    res = await edit({version, specs: {quantity: 3}}); body = await res.json();
    check([res.status, body.fields], [400, {signature: REFRESH}], 'the quantity changed: the customer signs again');
    res = await edit({version, payment: 'deferred'}, {paymentTerms: 'advance_after_shipping'}); body = await res.json();
    check([res.status, body.fields], [400, {signature: REFRESH}], 'the payment changed (with its terms, 2026-11-10): the same');
    res = await edit({version, specs: {quantity: 3}}, {signature: signatureInput('م. سالم', {seed: 3})}); body = await res.json();
    const secondSignature = body.request.signature?.fileId;
    check([res.status, !!secondSignature && secondSignature !== firstSignature, body.request.specs.quantity, body.request.designFiles.map(entry => [entry.crmFileId, entry.signature])], [200, true, 3, [[secondSignature, true]]], 'signed again: the new signature replaces the old');
    const removed = await fileRow(firstSignature);
    check([removed.deleted_at !== null, removed.object_key, removed.outbox, JSON.parse((await stored(draft.id)).data).signature.fileId], [true, null, null, secondSignature], 'the old one (never at production) removed in the CRM, its bytes gone; the data names the new one');
    // The editor's role changed since (a representative made administrator): a request the customer signed still needs a new signature
    // for changed data; it is never sent changed and unsigned.
    await signApp.db.prepare("UPDATE crm_members SET role='admin' WHERE id='rep'").run(); sessions.rep = await signApp.login('rep');
    version = (await stored(draft.id)).version;
    res = await edit({version, specs: {quantity: 5}}); body = await res.json();
    check([res.status, body.fields, JSON.parse((await stored(draft.id)).data).specs.quantity], [400, {signature: REFRESH}, 3], 'another role now: still refused without a new signature, nothing changed');
    await signApp.db.prepare("UPDATE crm_members SET role='rep' WHERE id='rep'").run(); sessions.rep = await signApp.login('rep');
    // production takes it now: the request, then only the new signature
    signMock.state.notConfigured = false;
    res = await raw('rep', {action: 'resend', id: draft.id}); body = await res.json();
    for (let n = 0; n < 50 && !(await fileRow(secondSignature)).sent_at; n++) { await as('rep')('/api/mold-requests'); await new Promise(resolve => setTimeout(resolve, 100)); }
    check([body.send.kind, signMock.row(draft.id).designFiles.map(entry => entry.crmFileId), JSON.parse(callsOf('requests').findLast(call => call.body.includes(draft.id)).body).specs.quantity], ['ok', [secondSignature], 3], 'resent: production holds the request as edited and the new signature only');

    // (g) the 10 places: an older request never sent, with 10 design files, cannot take a signature without a place
    signMock.state.notConfigured = true;
    const full = 'mr-' + crypto.randomUUID();
    await signApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','s1',?,'send',NULL,'rep',?,?,1)").bind(full, JSON.stringify({...oldData, requestedAt: '2026-11-03T10:00:00+03:00'}), now, now).run();
    for (let n = 1; n <= 10; n++) await signApp.db.prepare("INSERT INTO crm_mold_design_files(id,request_id,member_id,name,kind,content_type,size,sha256,object_key,created_at,outbox,next_attempt_at,version,category) VALUES(?,?,'rep',?,'pdf','application/pdf',10,'x',NULL,?,'send',?,1,'design')").bind('mdf-full-' + n, full, 'ملف ' + n + '.pdf', now, now).run();
    res = await raw('rep', {action: 'update', id: full, version: 1, specs: {...specs, quantity: 2}, payment: 'cash', signature: signatureInput('م. سالم')}); body = await res.json();
    check([res.status, body.error, JSON.parse((await stored(full)).data).specs.quantity], [409, 'في الطلب 10 ملفات تصميم؛ احذف ملفًا ليتسع لتوقيع العميل.', 1], 'ten design files already: refused, said why, nothing changed');
    // An old signature refused for good takes none of the places, so it frees none: 10 live files and such a signature leave no room.
    const refusedOld = 'mr-' + crypto.randomUUID();
    await signApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','s1',?,'send',NULL,'rep',?,?,1)").bind(refusedOld, JSON.stringify({...oldData, requestedAt: '2026-11-03T11:00:00+03:00', signature: {signer: 'م. قديم', signedAt: now, fileId: 'mds-refused-old'}}), now, now).run();
    await signApp.db.prepare("INSERT INTO crm_mold_design_files(id,request_id,member_id,name,kind,content_type,size,sha256,object_key,created_at,outbox,next_attempt_at,last_attempt_at,last_error,attempts,version,category) VALUES('mds-refused-old',?,'rep','توقيع العميل - م. قديم.png','image','image/png',10,'x',NULL,?,'send',NULL,?,?,1,1,'design')").bind(refusedOld, now, now, JSON.stringify({code: 'invalid_payload', http: 400, at: now, final: true})).run();
    for (let n = 1; n <= 10; n++) await signApp.db.prepare("INSERT INTO crm_mold_design_files(id,request_id,member_id,name,kind,content_type,size,sha256,object_key,created_at,outbox,next_attempt_at,version,category) VALUES(?,?,'rep',?,'pdf','application/pdf',10,'x',NULL,?,'send',?,1,'design')").bind('mdf-ro-' + n, refusedOld, 'ملف ' + n + '.pdf', now, now).run();
    check((await (await as('rep')('/api/mold-requests?id=' + refusedOld)).json()).requests[0].signature.state, 'refused', 'a signature refused for good: said so on the request');
    res = await raw('rep', {action: 'update', id: refusedOld, version: 1, specs: {...specs, quantity: 2}, payment: 'cash', signature: signatureInput('م. سالم')}); body = await res.json();
    check([res.status, body.error], [409, 'في الطلب 10 ملفات تصميم؛ احذف ملفًا ليتسع لتوقيع العميل.'], 'ten live files and a refused old signature: no room (the refused one frees none)');
    await signApp.db.prepare("UPDATE crm_mold_design_files SET deleted_at=?,outbox=NULL WHERE id='mdf-ro-10'").bind(now).run();
    res = await raw('rep', {action: 'update', id: refusedOld, version: 1, specs: {...specs, quantity: 2}, payment: 'cash', signature: signatureInput('م. سالم')}); body = await res.json();
    check([res.status, body.request.designFiles.filter(entry => entry.category === 'design').length, (await fileRow('mds-refused-old')).deleted_at !== null], [200, 10, true], 'nine live files: the new signature takes the tenth place, the refused one removed');
    // «nothing changed» is decided on the validated specifications with their keys in one order: an older row stored in another order
    const reordered = 'mr-' + crypto.randomUUID(), looseSpecs = {quantity: 1, notes: 'أول طلب', moldNo: 'YR099-9', designUrl: '', gelbaSize: 795, moldWidth: 1380, halfBlock: 'none', model: 'old', vibrators: 2, core: 'open', description: specs.description};
    await signApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','s1',?,'send',NULL,'rep',?,?,1)").bind(reordered, JSON.stringify({...oldData, requestedAt: '2026-11-03T12:00:00+03:00', specs: looseSpecs}), now, now).run();
    res = await raw('rep', {action: 'update', id: reordered, version: 1, specs, payment: 'cash'}); body = await res.json();
    check([res.status, body.request.version, JSON.parse((await stored(reordered)).data).specs], [200, 1, looseSpecs], 'a no-op edit of an older row stored in another key order: nothing changed, no signature asked');
    signMock.state.notConfigured = false;
    // Production refuses the signature's image for good: the request says so; the sales manager's list does not call it signed
    body = await (await ask('rep', {customerId: 's2', specs: {...specs, description: 'signature refused there'}, signature: signatureInput('م. مرفوض')})).json();
    signMock.answerNext('design-files', 400, {error: {code: 'invalid_payload', message: 'x', fields: ['file'], details: {reason: 'bad_image'}}});
    res = await upload(body.request.id, 'رسم.pdf', pdf('signature refused there')); body = await res.json();
    check([res.status, body.request.signature.state, body.request.designFiles[0].state, body.file.state], [200, 'refused', 'rejected', 'sent'], 'the image refused by production (its design file released the request; the signature went first): the request says the signature did not arrive');
    const refusedItem = (await (await as('sm')('/api/mold-requests')).json()).pending.items.find(item => item.crmRequestId === body.request.id);
    check([refusedItem.signature.signer, refusedItem.signatureDelivered, refusedItem.designFiles.some(entry => entry.signature)], ['م. مرفوض', false, false], '«طلبات بانتظار اعتمادي»: not said signed while production\'s listing lacks the image');
    ok(signMock.state.calls.every(call => !JSON.stringify(call.headers).includes(signMock.state.secret)) && !signApp.log().includes(signMock.state.secret), 'the secret never travels or is logged');
  } finally { await signApp.stop(); await signMock.stop(); }
}

// ---- The products side's second message of 2026-11-05: the order number is given at production's approval, requestRef is the key.
// The CRM goes live first: (1) against the products application of today (numbered at creation, no requestRef) a page of this release
// and a page loaded before both work as before (the CRM's request by its crmRequestId, one registered there by its number); (2) then the
// application switches to the new numbering and renumbers 101 and up once: the stored numbers follow the next pull, a new request has
// none, the waiting list names items by requestRef (approval and downloads), a page loaded before gets only numbered items and is asked
// to reload instead of being answered on a number; production's approval numbers the request (the next pull shows it); 400 and 404 in
// words; the receipt makes a repeated tap harmless; production cancels, never deletes.
{
  const refMock = await startProductsMock();
  refMock.state.nextOrder = 101;
  const refApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: refMock.url, YR_PRODUCTS_SECRET: refMock.state.secret, NODE_EXTRA_CA_CERTS: refMock.ca}});
  try {
    const sessions = {rep: await refApp.login('rep'), sm: await refApp.login('sm')}, as = id => refApp.as(sessions[id]), now = new Date().toISOString();
    await refApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('f1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع f1', region: 'الشرقية', city: 'الدمام', address: 'حي الصناعية', code: 'ERP-f1'}), now, now).run();
    const crmNumber = (await refApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='f1'").first()).number;
    // This release's page asks with refs=1; a page loaded before without it.
    const list = async (who = 'sm', page = 'new') => (await as(who)('/api/mold-requests' + (page === 'new' ? '?refs=1' : ''))).json();
    const post = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(roleOf(who), {requestId: crypto.randomUUID(), ...body})});
    // How production names a request does not depend on its files: each asked for as the release before saved it (asBefore).
    const create = async description => asBefore(refApp.db, body => post('rep', body), await post('rep', {action: 'create', customerId: 'f1', specs: {...specs, description}, payment: 'cash'}));
    const approvals = () => refMock.state.calls.filter(call => call.route === 'approval' && call.signed);
    const lastApproval = () => JSON.parse(approvals().at(-1).body);
    const age = () => refApp.db.prepare("UPDATE crm_mold_requests SET remote_at='2026-01-01T00:00:00.000Z'").run();
    const audit = id => refApp.db.prepare("SELECT record_id AS recordId,action,detail FROM crm_audit WHERE record_id=? AND action LIKE 'mold-request:%' ORDER BY created_at").bind(id).all().then(result => result.results.map(row => [row.action, JSON.parse(row.detail)]));
    const learned = async () => !!(await refApp.db.prepare("SELECT 1 AS n FROM crm_settings WHERE id='mold-request-ref'").first());
    const viewOf = async id => (await list('rep')).requests.find(item => item.id === id);
    const download = query => as('sm')('/api/mold-requests/design-file?' + query);
    const OUTDATED = 'أصبحت الطلبات تُعرَّف بمرجعها لا برقم الأمر؛ حدّث الصفحة واعتمد من جديد.';

    // (1) the products application of today
    const a = (await (await create('ref A')).json()).request, b = (await (await create('ref B')).json()).request;
    const m = refMock.registerManual({customerNo: crmNumber, customerName: 'مصنع مسجّل اليوم'}), mFile = refMock.addProductionFile(m.orderNo, {name: 'رسم اليوم.pdf'});
    check([a.remote.orderNo, b.remote.orderNo, m.orderNo, Object.hasOwn(a.remote, 'requestRef')], [101, 102, 103, false], 'today: numbered at creation, no requestRef');
    let waiting = await list(), old = await list('sm', 'old');
    check([waiting.pending.items.map(item => [item.orderNo, item.crmRequestId, Object.hasOwn(item, 'requestRef')]), old.pending, waiting.pending.error], [[[101, a.id, false], [102, b.id, false], [103, null, false]], waiting.pending, null], 'the waiting list as before, the same for a page loaded before');
    check(waiting.pending.items[2].designFiles[0].href, '/api/mold-requests/design-file?order=103&file=' + mFile.fileId, 'one registered in production (no requestRef): its files by its number');
    let res = await post('sm', {action: 'approve-order', crmRequestId: a.id});
    check([res.status, lastApproval()], [200, {crmRequestId: a.id, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}], 'this release: the CRM\'s own by its crmRequestId');
    res = await post('sm', {action: 'approve-order', orderNo: 103});
    check([res.status, lastApproval(), (await audit('mold-order:103')).map(([action, detail]) => [action, detail.orderNo, detail.source])], [200, {orderNo: 103, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}, [['mold-request:approve', 103, 'manual']]], 'one registered in production, by its number (no requestRef), audited under it as before');
    // A page loaded before names every item by its number, its own too: today that still works, the CRM's own by its crmRequestId.
    res = await post('sm', {action: 'withdraw-order', orderNo: 101});
    check([res.status, lastApproval().crmRequestId, (await res.json()).status.waitingStep], [200, a.id, 'sales'], 'a page loaded before withdraws the CRM\'s own by its number: sent by its crmRequestId');
    check([(await post('sm', {action: 'approve-order', orderNo: 101})).status, lastApproval().crmRequestId], [200, a.id], 'and approves it again');
    check(await learned(), false, 'nothing learned from the application of today');

    // (2) the products application switches to the new numbering and renumbers 101 and up once (101 -> 100 …)
    refMock.setRequestRefs(true);
    refMock.renumber(101);
    await age();
    const renumbered = await viewOf(a.id);
    check([renumbered.remote.orderNo, (await viewOf(b.id)).remote.orderNo, typeof renumbered.remote.requestRef, await learned()], [100, 101, 'string', true], 'the next pull shows the new numbers (the same revision taken), with requestRef; the update learned');
    const c = (await (await create('ref C')).json()).request;
    check([c.remote.orderNo, c.remote.requestRef === refMock.row(c.id).requestRef], [null, true], 'a new request: no number yet (shown «لم يأخذ رقمًا بعد»), its requestRef stored');
    const n = refMock.registerManual({customerNo: crmNumber, customerName: 'مصنع مسجّل بالمرجع'}), nFile = refMock.addProductionFile(n.requestRef, {name: 'رسم المرجع.pdf'});
    waiting = await list();
    const items = Object.fromEntries(waiting.pending.items.map(item => [item.crmRequestId || item.requestRef, item]));
    check([items[b.id].orderNo, items[c.id].orderNo, items[n.requestRef].orderNo, items[n.requestRef].crmRequestId, items[c.id].requestRef === c.remote.requestRef, refMock.byRef(m.requestRef).orderNo], [101, null, null, null, true, 102], 'the waiting list: numbered and not yet numbered items, the new ones named by requestRef');
    check(items[n.requestRef].designFiles[0].href, '/api/mold-requests/design-file?ref=' + n.requestRef + '&file=' + nFile.fileId, 'a request registered in production: its files by its requestRef');
    // A page loaded before: only the numbered items, each with its whole number, and the list's error it names.
    old = await list('sm', 'old');
    check([old.pending.items.map(item => item.orderNo), old.pending.error.code, old.pending.items.every(item => Number.isInteger(item.orderNo))], [[101], 'bad_response', true], 'a page loaded before: the numbered items only (B), with bad_response');
    let calls = approvals().length;
    for (const orderNo of [null, 101, 102]) {
      res = await post('sm', {action: 'approve-order', orderNo});
      check([res.status, (await res.json()).error], [409, OUTDATED], 'a page loaded before approves by number ' + orderNo + ': asked to reload');
    }
    res = await post('sm', {action: 'withdraw-order', orderNo: 100});
    check([res.status, (await res.json()).error, approvals().length - calls], [409, OUTDATED, 0], 'or withdraws by a number (that may have moved): refused, production never asked');
    // The sales manager approves the one registered in production by its requestRef, downloads its file by it, then not once approved.
    res = await download('ref=' + n.requestRef + '&file=' + nFile.fileId);
    check([res.status, res.headers['content-type']], [200, 'application/pdf'], 'its file by its requestRef');
    const byRef = {action: 'approve-order', requestRef: n.requestRef, termsAccepted: true, requestId: crypto.randomUUID()};
    res = await as('sm')('/api/mold-requests', {method: 'POST', body: byRef});
    let body = await res.json();
    check([res.status, lastApproval(), body.status.waitingStep, body.status.orderNo, body.pending.items.some(item => item.requestRef === n.requestRef)], [200, {requestRef: n.requestRef, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}, 'production', null, false], 'approved by requestRef (no orderNo in the body): it waits for production, still no number, and leaves the list');
    calls = approvals().length;
    check([(await as('sm')('/api/mold-requests', {method: 'POST', body: byRef})).status, approvals().length - calls], [200, 0], 'the same tap again (its receipt): production not asked again');
    check((await audit('mold-ref:' + n.requestRef)).map(([action, detail]) => [action, detail.requestRef, detail.orderNo, detail.source]), [['mold-request:approve', n.requestRef, null, 'manual']], 'audited under its requestRef (mold-ref:), the number production answered (none yet)');
    check((await download('ref=' + n.requestRef + '&file=' + nFile.fileId)).status, 404, 'approved: its file no longer by its requestRef');
    res = await post('sm', {action: 'withdraw-order', requestRef: n.requestRef});
    check([res.status, lastApproval().requestRef, (await res.json()).status.waitingStep], [200, n.requestRef, 'sales'], 'withdrawn by requestRef: back with the sales manager');
    // 400 and 404, in words.
    res = await post('sm', {action: 'approve-order', requestRef: 'not-a-uuid'});
    check([res.status, (await res.json()).error], [400, 'مرجع الطلب غير صحيح؛ حدّث الصفحة.'], 'a malformed requestRef: 400 before production is asked');
    check((await post('sm', {action: 'approve-order', requestRef: n.requestRef, orderNo: 5})).status, 400, 'two names: 400');
    refMock.answerNext('approval', 400, {error: {code: 'invalid_payload', message: 'x', fields: ['requestRef']}});
    res = await post('sm', {action: 'approve-order', requestRef: n.requestRef});
    check([res.status, (await res.json()).error], [409, 'تطبيق الإنتاج لم يقبل تعريف الطلب؛ حدّث الصفحة وحاول مرة أخرى.'], 'production refuses the name (400): said, refresh');
    res = await post('sm', {action: 'withdraw-order', requestRef: crypto.randomUUID()});
    check([res.status, (await res.json()).error], [409, 'الطلب غير موجود لدى الإنتاج؛ حدّث الصفحة.'], 'production knows no such requestRef (404): said, refresh');
    check((await post('sm', {action: 'approve-order', requestRef: crypto.randomUUID()})).status, 409, 'approving one the list does not show: refused here, as before');
    // The CRM's own: by its crmRequestId; named by its requestRef it still goes as the CRM's own, with the CRM's checks.
    res = await post('sm', {action: 'approve-order', crmRequestId: c.id});
    check([res.status, lastApproval()], [200, {crmRequestId: c.id, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}], 'the CRM\'s new request by its crmRequestId');
    res = await post('sm', {action: 'withdraw-order', requestRef: c.remote.requestRef});
    check([res.status, lastApproval().crmRequestId, (await res.json()).request.remote.waitingStep], [200, c.id, 'sales'], 'named by its requestRef: sent as the CRM\'s own (crmRequestId)');
    check((await post('sm', {action: 'approve-order', crmRequestId: 'mr-not-ours'})).status, 404, 'a crmRequestId the CRM does not hold: 404');
    await post('sm', {action: 'approve-order', crmRequestId: c.id});
    // Production approves: the number comes (the last + 1) and the next pull shows it; then renumbering is not repeated.
    refMock.approve(c.id, 'production');
    await age();
    check((await viewOf(c.id)).remote.orderNo, 103, 'production\'s approval numbers it: the next pull shows 103');
    // Production no longer deletes: it cancels, and a cancelled request keeps its number.
    refMock.cancelHere(c.id);
    await age();
    const cancelled = await viewOf(c.id);
    check([cancelled.remote.status, cancelled.remote.orderNo], ['cancelled', 103], 'cancelled in production: shown cancelled with its number');
    ok(refMock.state.calls.every(call => !JSON.stringify(call.headers).includes(refMock.state.secret)) && !refApp.log().includes(refMock.state.secret), 'the secret never travels or is logged');
  } finally { await refApp.stop(); await refMock.stop(); }
}

// ---- The review of the requestRef release: a number is never resolved against an older copy of production's list (the forced pull
// failed after the renumbering: refused, nothing approved); this release's page may still name by number an item production gave no
// requestRef (the products application rolled back) once the update was learned, checked against the list as it is now, while a page
// loaded before is refused; production's 400 not about requestRef reads as before; an item production sent that cannot be read is counted.
{
  const revMock = await startProductsMock();
  revMock.state.nextOrder = 101;
  const revApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: revMock.url, YR_PRODUCTS_SECRET: revMock.state.secret, NODE_EXTRA_CA_CERTS: revMock.ca}});
  try {
    const session = await revApp.login('sm'), as = revApp.as(session), now = new Date().toISOString();
    await revApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES('g1','customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(JSON.stringify({name: 'مصنع g1', region: 'الشرقية', city: 'الدمام', address: 'حي الصناعية', code: 'ERP-g1'}), now, now).run();
    const crmNumber = (await revApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='g1'").first()).number;
    const post = body => as('/api/mold-requests', {method: 'POST', body: withSignature(null, {requestId: crypto.randomUUID(), ...body})});
    const list = async (page = 'new') => (await as('/api/mold-requests' + (page === 'new' ? '?refs=1' : ''))).json();
    const approvals = () => revMock.state.calls.filter(call => call.route === 'approval' && call.signed);
    const OUTDATED = 'أصبحت الطلبات تُعرَّف بمرجعها لا برقم الأمر؛ حدّث الصفحة واعتمد من جديد.', UNSURE = 'تعذّر التأكد من الطلب الآن؛ حدّث الصفحة وحاول مرة أخرى.';
    // (a) A page loaded before lists A as 101 and B as 102; production switches and renumbers (A 100, B 101); its list cannot be read now.
    const A = revMock.registerManual({customerNo: crmNumber, customerName: 'A'}), B = revMock.registerManual({customerNo: crmNumber, customerName: 'B'});
    check((await list('old')).pending.items.map(item => [item.orderNo, item.customer.name]), [[101, 'A'], [102, 'B']], 'the old page\'s list before the switch');
    revMock.setRequestRefs(true); revMock.renumber(101);
    revMock.answerNext('pending', 503, {error: {code: 'not_configured', message: 'x'}});
    let calls = approvals().length, res = await post({action: 'approve-order', orderNo: 101});
    check([res.status, (await res.json()).error, approvals().length - calls, !!revMock.byRef(A.requestRef).approvals.sales, !!revMock.byRef(B.requestRef).approvals.sales], [409, UNSURE, 0, false, false], 'the list could not be read just now: refused, nothing approved (B, now 101, untouched)');
    res = await post({action: 'approve-order', orderNo: 101});
    check([res.status, (await res.json()).error, approvals().length - calls], [409, OUTDATED, 0], 'read again: the update learned, the old page asked to reload');
    // (b) The products application rolls back to the old numbering: this release's page names its item by number (no requestRef).
    revMock.setRequestRefs(false);
    const M = revMock.registerManual({customerNo: crmNumber, customerName: 'M'});
    res = await post({action: 'approve-order', orderNo: M.orderNo, page: 'refs'});
    check([res.status, JSON.parse(approvals().at(-1).body)], [200, {orderNo: M.orderNo, action: 'approve', by: {name: 'sm', email: 'sm@yourrest.org'}}], 'this release\'s page, after a rollback of the products application: by number, checked against the list now');
    res = await post({action: 'withdraw-order', orderNo: M.orderNo, page: 'refs'});
    check([res.status, (await res.json()).status.waitingStep], [200, 'sales'], 'and withdrawn by number');
    calls = approvals().length;
    res = await post({action: 'approve-order', orderNo: M.orderNo});
    check([res.status, (await res.json()).error, approvals().length - calls], [409, OUTDATED, 0], 'a page loaded before: still refused once the update was learned');
    // (c) Mixed: production names the item by its requestRef again; a number for it, even from this release's page, is an older list's.
    revMock.setRequestRefs(true);
    res = await post({action: 'approve-order', orderNo: M.orderNo, page: 'refs'});
    check([res.status, (await res.json()).error, approvals().length - calls], [409, OUTDATED, 0], 'listed with a requestRef now: the number refused');
    // (d) Production's 400 not about requestRef reads as before (502, its data refused); one naming requestRef says so.
    revMock.answerNext('approval', 400, {error: {code: 'invalid_payload', message: 'x', fields: ['by.name']}});
    res = await post({action: 'approve-order', requestRef: M.requestRef});
    check([res.status, (await res.json()).error], [502, 'رفض الإنتاج بعض البيانات. حاول مرة أخرى.'], 'a 400 for another field: as before');
    revMock.answerNext('approval', 400, {error: {code: 'invalid_payload', message: 'x', fields: ['requestRef']}});
    res = await post({action: 'approve-order', requestRef: M.requestRef});
    check([res.status, (await res.json()).error], [409, 'تطبيق الإنتاج لم يقبل تعريف الطلب؛ حدّث الصفحة وحاول مرة أخرى.'], 'a 400 naming requestRef: said, refresh');
    // (e) An item production sent that cannot be read (a malformed requestRef and no number): counted and said, not hidden.
    const raw = {orderNo: null, requestRef: 'not-a-uuid', crmRequestId: null, source: 'manual', customer: {crmNumber, name: 'تالف'}, salesman: {name: 'س'}, specs: {description: 'd'}};
    revMock.answerNext('pending', 200, {requests: [raw]});
    res = await post({action: 'approve-order', requestRef: crypto.randomUUID()});
    const shown = await list(), oldShown = await list('old');
    check([shown.pending.unreadable, shown.pending.items.some(item => item.customer.name === 'تالف'), oldShown.pending.error?.code], [1, false, 'bad_response'], 'an unreadable item: counted on the list, the old page told the list failed');
    ok(revMock.state.calls.every(call => !JSON.stringify(call.headers).includes(revMock.state.secret)), 'the secret never travels');
  } finally { await revApp.stop(); await revMock.stop(); }
}

// ---- 2026-11-09 (the owner: «عنوان لكل طلب قالب»): every request carries its delivery address, filled in from the customer's registered
// address and changed for that request only. A typed address is stored as the request's (trimmed, single spaces) and reaches production
// as customer.address; the customer's record and the customers list sent to production keep the registered one. A page loaded before
// sends no address: the registered one, as before. None, blank or over 300 characters: 400 naming the field, nothing saved or sent. An
// edit before the first send that changes only the address is a change of what the customer signed (a sales role signs again; customer
// service does not sign); one that reads the same, or sends none, keeps the request and its signature exactly as they are.
{
  const addrMock = await startProductsMock();
  const addrApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: addrMock.url, YR_PRODUCTS_SECRET: addrMock.state.secret, NODE_EXTRA_CA_CERTS: addrMock.ca}});
  try {
    const sessions = {};
    for (const id of ['rep', 'cs', 'owner']) sessions[id] = await addrApp.login(id);
    const as = id => addrApp.as(sessions[id]), now = new Date().toISOString(), REGISTERED = 'حي الصناعية، شارع 12';
    for (const id of ['d1', 'd2']) await addrApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(id, JSON.stringify({name: 'مصنع ' + id, region: 'الشرقية', city: 'الدمام', address: REGISTERED, code: 'ERP-' + id}), now, now).run();
    const raw = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(roleOf(who), {requestId: crypto.randomUUID(), ...body})});
    const ask = (who, extra = {}) => raw(who, {action: 'create', customerId: 'd1', specs, payment: 'cash', ...extra});
    const edit = (who, id, version, extra = {}) => raw(who, {action: 'update', id, version, specs, payment: 'cash', ...extra});
    const upload = uploader(as);
    const callsOf = route => addrMock.state.calls.filter(call => call.route === route && call.signed);
    const sentOf = id => JSON.parse(callsOf('requests').findLast(call => call.body.includes(id)).body);
    const stored = async id => addrApp.db.prepare('SELECT data,version FROM crm_mold_requests WHERE id=?').bind(id).first();
    const customerRow = id => addrApp.db.prepare('SELECT data,version,updated_at FROM crm_records WHERE id=?').bind(id).first();
    const rows = async () => (await addrApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_requests').first()).n;
    const until = async (condition, what) => { for (let n = 0; n < 120; n++) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 250)); } throw new Error('timed out waiting for ' + what); };
    const crmNumber = (await addrApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='d1'").first()).number;
    const registered = await customerRow('d1');
    const REQUIRED = 'اكتب عنوان التسليم', LONG = 'العنوان حتى 300 حرف', REFRESH = 'توقيع العميل مطلوب قبل إرسال الطلب؛ حدّث الصفحة إن لم يظهر مكان التوقيع.';

    // (a) a delivery address of its own: stored as typed (normalized), kept for its design file, then sent as customer.address
    const DELIVERY = 'مخزن جدة، المنطقة الصناعية الثانية بوابة 3';
    let res = await ask('rep', {address: '  مخزن جدة،   المنطقة الصناعية الثانية \n بوابة 3 '}), body = await res.json();
    const custom = body.request.id;
    check([res.status, body.request.sending.held, body.request.customerAddress, JSON.parse((await stored(custom)).data).customer], [200, 'design_file', DELIVERY, {crmNumber, name: 'مصنع d1', address: DELIVERY, city: 'Damam - الدمام', erpCode: 'ERP-d1'}], 'saved with its own delivery address (trimmed, single spaces), the view says it');
    res = await upload(custom, 'رسم العنوان.pdf', pdf('address'));
    body = await res.json();
    check([res.status, body.request.sending.state, sentOf(custom).customer], [200, 'sent', {crmNumber, name: 'مصنع d1', address: DELIVERY, city: 'Damam - الدمام', erpCode: 'ERP-d1'}], 'its design file sends it: production receives the request\'s address as customer.address');
    const untouched = await customerRow('d1');
    check([JSON.parse(untouched.data).address, untouched.version, untouched.updated_at, untouched.data], [REGISTERED, registered.version, registered.updated_at, registered.data], 'the customer\'s own record is never written: its registered address, version and time as they were');
    // The customers route (production's list of the CRM's customers) still carries the registered address.
    await as('owner')('/api/crm');
    await until(() => callsOf('customers').length > 0, 'the customers list');
    const listed = JSON.parse(callsOf('customers').at(-1).body).customers.find(entry => entry.crmNumber === crmNumber);
    check([listed.address, addrMock.state.customers.get(crmNumber).address], [REGISTERED, REGISTERED], 'the customers list sent to production keeps the registered address');

    // (b) a page loaded before this release sends no address: the customer's registered one, stored and sent exactly as before
    res = await ask('rep', {specs: {...specs, description: 'old page'}}); body = await res.json();
    const oldPage = body.request.id;
    check([res.status, body.request.customerAddress, JSON.parse((await stored(oldPage)).data).customer], [200, REGISTERED, {crmNumber, name: 'مصنع d1', address: REGISTERED, city: 'Damam - الدمام', erpCode: 'ERP-d1'}], 'no address sent (an old page): the registered address, as before');
    await upload(oldPage, 'رسم قديم.pdf', pdf('old page'));
    check(sentOf(oldPage).customer, {crmNumber, name: 'مصنع d1', address: REGISTERED, city: 'Damam - الدمام', erpCode: 'ERP-d1'}, 'and production receives it');

    // (c) none, blank or too long: refused by its field, nothing saved or sent
    const saved = await rows(), sends = callsOf('requests').length;
    for (const [address, text] of [['', REQUIRED], ['  \n\t ', REQUIRED], [null, REQUIRED], [42, REQUIRED], ['ع'.repeat(301), LONG], ['😀'.repeat(301), LONG]]) {
      res = await ask('rep', {address}); body = await res.json();
      check([res.status, body.fields, body.error], [400, {address: text}, text], 'address ' + JSON.stringify(address).slice(0, 20) + ': 400 with the field\'s message');
    }
    res = await ask('cs', {address: '', payment: 'card'}); body = await res.json();
    check([res.status, Object.keys(body.fields).sort()], [400, ['address', 'payment']], 'each wrong field named at once (customer service too)');
    check([await rows(), callsOf('requests').length], [saved, sends], 'nothing saved, nothing sent');
    res = await ask('rep', {address: '😀'.repeat(300), specs: {...specs, description: 'three hundred'}}); body = await res.json();
    check([res.status, [...body.request.customerAddress].length], [200, 300], '300 characters, counted as production counts them (code points), are taken');

    // (d) an edit before the first send (kept for its design file: never sent)
    res = await ask('rep', {address: 'مخزن الخبر', specs: {...specs, description: 'edited address'}}); body = await res.json();
    const draft = body.request.id, firstSignature = body.request.signature.fileId;
    let {version} = await stored(draft);
    check([body.request.can.edit, body.request.sending.held], [true, 'design_file'], 'never sent: the requester edits it');
    for (const extra of [{address: 'مخزن الخبر'}, {address: '  مخزن   الخبر '}, {}]) {
      res = await edit('rep', draft, version, {specs: {...specs, description: 'edited address'}, signature: undefined, ...extra}); body = await res.json();
      check([res.status, body.request.version, body.request.signature.fileId, JSON.parse((await stored(draft)).data).customer.address], [200, version, firstSignature, 'مخزن الخبر'], 'an edit whose address reads the same (' + JSON.stringify(extra) + '): kept as it is, its signature too');
    }
    res = await edit('rep', draft, version, {specs: {...specs, description: 'edited address'}, address: 'مخزن الدمام، بوابة 2', signature: undefined}); body = await res.json();
    check([res.status, body.fields, JSON.parse((await stored(draft)).data).customer.address], [400, {signature: REFRESH}, 'مخزن الخبر'], 'the address changed alone: what the customer signed changed, so a representative\'s customer signs again');
    res = await edit('rep', draft, version, {specs: {...specs, description: 'edited address'}, address: ''}); body = await res.json();
    check([res.status, body.fields], [400, {address: REQUIRED}], 'emptied on edit: refused by its field');
    res = await edit('rep', draft, version, {specs: {...specs, description: 'edited address'}, address: 'مخزن الدمام، بوابة 2', signature: signatureInput('م. خالد العتيبي', {seed: 9})}); body = await res.json();
    const edited = await stored(draft), audit = await addrApp.db.prepare("SELECT detail FROM crm_audit WHERE record_id=? AND action='mold-request:update'").bind(draft).first();
    check([res.status, body.request.customerAddress, JSON.parse(edited.data).customer.address, edited.version, body.request.signature.fileId !== firstSignature, JSON.parse(audit.detail).address], [200, 'مخزن الدمام، بوابة 2', 'مخزن الدمام، بوابة 2', version + 1, true, 'مخزن الدمام، بوابة 2'], 'signed again: the request\'s address changed (audited), the new signature in place of the old');
    check([JSON.parse((await customerRow('d1')).data).address, (await customerRow('d1')).version], [REGISTERED, registered.version], 'the customer\'s registered address still unchanged');
    await upload(draft, 'رسم معدل.pdf', pdf('edited'));
    check(sentOf(draft).customer.address, 'مخزن الدمام، بوابة 2', 'production receives the edited address');
    // customer service signs nothing: its address-only edit goes as it is
    res = await ask('cs', {address: 'مستودع الشركة', specs: {...specs, description: 'service address'}}); body = await res.json();
    const service = body.request.id;
    ({version} = await stored(service));
    res = await edit('cs', service, version, {specs: {...specs, description: 'service address'}, address: 'مستودع الشركة الجديد'}); body = await res.json();
    check([res.status, body.request.customerAddress, (await stored(service)).version, body.request.signature], [200, 'مستودع الشركة الجديد', version + 1, null], 'customer service: an address-only edit saved, no signature asked');
    ok(addrMock.state.calls.every(call => !JSON.stringify(call.headers).includes(addrMock.state.secret)), 'the secret never travels');
  } finally { await addrApp.stop(); await addrMock.stop(); }
}

// ---- 2026-11-09 (the owner: «لو فيه عميل مش موجود فى النظام طلب القالب ميقفش»، «المندوب يكتب الكود والكود المطلوب كود erp»، «يتبعت بكود
// ERP بس»): the customer is typed, name and ERP code. Since 2026-11-21 (the owner: «الخانة دى للكتابة فقط وايا يكن يتكتب فيها صح او خطأ
// يروح») typed only: an ERP code that one of the CRM's customers has links nothing (until then it linked the request to that customer, and
// production received its name and Yourrest number instead of the name typed), and a customerId sent beside what is typed is not taken.
// Only a page loaded before 2026-11-09 (customerId alone, nothing typed) still names one of the CRM's customers, as before; the edit of a
// request stored linked keeps its link while it names its own customer with the name and code stored. Every typed customer is stored
// unlinked (customer_id '', crmNumber null), its name, ERP code and address
// required, each refused by its field; sent with crmNumber null and the ERP code only once production's application is known to take it
// (learned from any answer whose customer carries erpCode): today's application would drop the ERP code silently. Until then it waits,
// said so, tried again every 6 hours and on resend (the resend asks production what it runs first); production's refusal for its missing
// Yourrest number is a wait too, never final. Who sees and approves it goes by the requester's regions. An edit before the first send may
// change the customer (a change of what was signed). The customers list sent to production is unchanged.
{
  const roster = [{id: 'owner', role: 'admin'}, {id: 'sm', role: 'manager', region: 'eastern'}, {id: 'smW', role: 'manager', region: 'western'},
    {id: 'sup', role: 'supervisor', sup: 'sm', region: 'eastern'}, {id: 'rep', role: 'rep', sup: 'sup', region: 'eastern', name: 'أنور عبد الحكيم'}, {id: 'repW', role: 'rep', sup: 'smW', region: 'western'},
    {id: 'csm', role: 'customer_service_manager', sup: 'sm', region: 'eastern'}, {id: 'cs', role: 'customer_service', sup: 'csm', region: 'eastern'}];
  const freeMock = await startProductsMock({requestRefs: true});
  const freeApp = await bootBuiltApp({members: roster}, {env: {YR_PRODUCTS_API_URL: freeMock.url, YR_PRODUCTS_SECRET: freeMock.state.secret, NODE_EXTRA_CA_CERTS: freeMock.ca}});
  try {
    const sessions = {};
    for (const member of roster) sessions[member.id] = await freeApp.login(member.id);
    const as = id => freeApp.as(sessions[id]), now = new Date().toISOString();
    const fixture = (id, assignedTo, region, extra = {}) => freeApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,?,'الرئيسي',?,?,?,1,'fixture')")
      .bind(id, assignedTo, JSON.stringify({name: 'مصنع ' + id, region, city: region === 'الغربية' ? 'جدة' : 'الدمام', address: 'عنوان ' + id, ...extra}), now, now).run();
    await fixture('f1', 'rep', 'الشرقية', {code: 'ERP-146'}); await fixture('f2', 'rep', 'الشرقية', {code: 'DUP-1'}); await fixture('f3', 'rep', 'الشرقية', {code: 'DUP-1'});
    await fixture('f4', 'rep', 'الشرقية', {code: 'NEW-4'}); await fixture('w1', 'repW', 'الغربية', {code: 'ERP-W1'});
    await freeApp.db.prepare("INSERT INTO crm_customer_code_aliases(customer_id,source_code) VALUES('f4','OLD-9')").run();
    const number = async id => (await freeApp.db.prepare('SELECT number FROM crm_customer_numbers WHERE customer_id=?').bind(id).first()).number;
    const raw = (who, body) => as(who)('/api/mold-requests', {method: 'POST', body: withSignature(roleOf(who, roster), {requestId: crypto.randomUUID(), ...body})});
    // The city chosen from the sheet's (required since 2026-11-14).
    const ask = (who, extra = {}) => raw(who, {action: 'create', specs, payment: 'cash', address: 'مخزن جدة', city: 'Jeddah - جده', ...extra});
    const upload = uploader(as);
    const stored = async id => freeApp.db.prepare('SELECT * FROM crm_mold_requests WHERE id=?').bind(id).first();
    const dataOf = async id => JSON.parse((await stored(id)).data);
    const callsOf = route => freeMock.state.calls.filter(call => call.route === route && call.signed);
    const sentOf = id => callsOf('requests').filter(call => call.body.includes(id)).map(call => JSON.parse(call.body));
    const listOf = async who => (await (await as(who)('/api/mold-requests?refs=1')).json());
    const until = async (condition, what) => { for (let n = 0; n < 120; n++) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 250)); } throw new Error('timed out waiting for ' + what); };
    const known = async () => !!(await freeApp.db.prepare("SELECT 1 AS k FROM crm_settings WHERE id='mold-free-customers'").first());
    const f1 = await number('f1');

    // (a) linked by choice, from a page loaded before 2026-11-09 only (customerId alone, nothing typed), as before: its own ERP code
    let res = await ask('rep', {customerId: 'f1'}), body = await res.json();
    const chosen = body.request.id;
    check([res.status, body.request.customerId, body.request.crmNumber, body.request.customerName, body.request.customerErpCode, await dataOf(chosen).then(data => data.customer)],
      [200, 'f1', f1, 'مصنع f1', 'ERP-146', {crmNumber: f1, name: 'مصنع f1', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'ERP-146'}], 'chosen by its id (a page loaded before): linked, its registered name, its own ERP code, the city chosen');
    res = await upload(chosen, 'رسم.pdf', pdf('chosen'));
    check([(await res.json()).request.sending.state, sentOf(chosen).at(-1).customer], ['sent', {crmNumber: f1, name: 'مصنع f1', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'ERP-146'}], 'its body carries the customer\'s code with its Yourrest number (2026-11-14, confirmed by the products team)');
    res = await raw('rep', {action: 'create', customerId: 'f1', specs, payment: 'cash'}); body = await res.json();
    check([res.status, body.request.customerId, body.request.customerAddress], [200, 'f1', 'عنوان f1'], 'a page loaded before (customerId alone, no address): as before');
    check((await ask('rep', {customerId: 'w1'})).status, 404, 'a customer the reader may not ask for: 404 as before');
    // A customerId beside what is typed (a page of the release before 2026-11-21, which linked by the code on the device): not taken, what
    // is typed goes, the city and address as sent (none of f1's).
    res = await ask('rep', {customerId: 'f1', customer: {name: 'مصنع الريان للطوب', erpCode: 'ERP-146'}}); body = await res.json();
    check([res.status, body.request.customerId, body.request.crmNumber, (await stored(body.request.id)).customer_id, await dataOf(body.request.id).then(data => data.customer), (await dataOf(body.request.id)).erpWithCrm],
      [200, '', null, '', {crmNumber: null, name: 'مصنع الريان للطوب', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'ERP-146'}, undefined], 'customerId f1 beside a typed name and f1\'s own code: stored as typed, unlinked, no Yourrest number (2026-11-21)');
    check([(await ask('rep', {customerId: 'w1', customer: {name: 'مصنع w1', erpCode: 'ERP-W1'}})).status, (await ask('rep', {customerId: 'nobody', customer: {name: 'مصنع', erpCode: 'Z-1'}})).status], [200, 200], 'beside what is typed, a customerId the reader may not ask for, or none at all, is not looked at either');

    // (b) never linked by its ERP code (2026-11-21): the code of one of the reader's customers (the case the owner saw: a name typed, the
    // code another factory's), Arabic-Indic digits, any case, shared, outside the reader's customers, or one a customer had before: the
    // request is stored exactly as typed, its name and code (trimmed, digits as plain ones), no customer, no Yourrest number.
    for (const [erpCode, kept] of [['ERP-146', 'ERP-146'], [' erp-١٤٦ ', 'erp-146'], ['new-4', 'new-4'], ['DUP-1', 'DUP-1'], ['ERP-W1', 'ERP-W1'], ['OLD-9', 'OLD-9']]) {
      res = await ask('rep', {customer: {name: ' اسم   مكتوب ', erpCode}}); body = await res.json();
      check([res.status, body.request.customerId, body.request.crmNumber, body.request.customerName, body.request.customerErpCode, (await dataOf(body.request.id)).customer, (await stored(body.request.id)).customer_id],
        [200, '', null, 'اسم مكتوب', kept, {crmNumber: null, name: 'اسم مكتوب', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: kept}, ''], 'ERP code ' + erpCode.trim() + ': stored as typed, never linked');
    }
    check((await freeApp.db.prepare("SELECT COUNT(*) AS n FROM crm_audit WHERE action='mold-request:create' AND json_extract(detail,'$.notInCrm') IS NOT 1 AND created_at>=?").bind(now).first()).n, 2, 'of the requests asked so far only the two chosen by their id alone (a page loaded before) are linked');

    // (c) a customer not in the CRM: what is required, refused by its field, nothing saved
    const NAME = 'اكتب اسم العميل', ERP = 'اكتب كود العميل', ADDRESS = 'اكتب عنوان التسليم', CITY = 'اختر المدينة', NO_CUSTOMER = 'اكتب اسم العميل وكود العميل';
    const before = (await freeApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_requests').first()).n;
    for (const [extra, fields] of [[{customer: {name: '', erpCode: '771'}}, {'customer.name': NAME}], [{customer: {name: 'مصنع الأمل'}}, {'customer.erpCode': ERP}], [{customer: {name: 'مصنع الأمل', erpCode: '   '}}, {'customer.erpCode': ERP}],
      [{customer: {name: 'م'.repeat(201), erpCode: 'x'.repeat(51)}}, {'customer.name': 'اسم العميل حتى 200 حرف', 'customer.erpCode': 'كود العميل حتى 50 حرف'}], [{customer: {name: 'مصنع الأمل', erpCode: '771'}, address: undefined}, {address: ADDRESS, city: CITY}],
      [{customer: {name: 'مصنع الأمل', erpCode: '771'}, city: ''}, {city: CITY}], [{customer: {name: 'مصنع الأمل', erpCode: '771'}, city: 'الخبر'}, {city: CITY}],
      [{customer: 'مصنع'}, {customer: NO_CUSTOMER}], [{}, {customer: NO_CUSTOMER}]]) {
      const request = {...extra}; if (Object.hasOwn(extra, 'address') && extra.address === undefined) delete request.address;
      res = await (Object.hasOwn(extra, 'address') ? raw('rep', {action: 'create', specs, payment: 'cash', ...request}) : ask('rep', request)); body = await res.json();
      check([res.status, body.fields], [400, fields], 'refused by its field: ' + Object.keys(fields).join(', '));
    }
    check((await freeApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_requests').first()).n, before, 'nothing saved');

    // (d) saved unlinked; while production's update is not known it is never sent: production is asked what it runs (a status, its
    // waiting list), and the request waits, said so, for 6 hours
    res = await ask('rep', {customer: {name: '  مصنع   الأمل ', erpCode: '٧٧١'}, address: ' جدة، الصناعية '}); body = await res.json();
    const free = body.request.id;
    check([res.status, body.request.customerId, body.request.crmNumber, body.request.customerErpCode, (await stored(free)).customer_id, await dataOf(free).then(data => data.customer)],
      [200, '', null, '771', '', {crmNumber: null, name: 'مصنع الأمل', address: 'جدة، الصناعية', city: 'Jeddah - جده', erpCode: '771'}], 'stored unlinked: customer_id \'\', crmNumber null, the name, ERP code and address as typed (normalized)');
    const statusCalls = callsOf('status').length;
    res = await upload(free, 'رسم الأمل.pdf', pdf('free')); body = await res.json();
    const next = Date.parse(body.request.sending.nextAttemptAt) - Date.now();
    check([body.request.sending.state, body.request.sending.held, body.request.sending.error.code, sentOf(free).length, callsOf('status').length > statusCalls, next > 5.9 * 3600_000 && next <= 6 * 3600_000, body.request.can.resend, body.request.can.edit, await known()],
      ['waiting', 'free_customer', 'free_customer', 0, true, true, true, true, false], 'its design file releases it, but production\'s update is not known: never sent, production asked once, it waits 6 hours (resend and edit still its requester\'s)');
    check(body.request.designFiles.map(file => file.state), ['held', 'held'], 'its files (the customer\'s signature, its design file) wait for it');
    res = await raw('rep', {action: 'resend', id: free}); body = await res.json();
    check([res.status, body.send, body.request.sending.held, sentOf(free).length], [200, {kind: 'none', code: 'free_customer', fields: []}, 'free_customer', 0], 'a resend asks again: still today\'s application, still waiting');
    // A second one waits the same way; both go once the update is learned.
    res = await ask('cs', {customer: {name: 'مصنع الخدمة', erpCode: 'CS-1'}, address: 'الخبر'}); body = await res.json();
    const service = body.request.id;
    await upload(service, 'رسم الخدمة.pdf', pdf('service'), undefined, 'cs');
    check([(await listOf('cs')).requests.find(view => view.id === service).sending.held, sentOf(service).length], ['free_customer', 0], 'customer service\'s too');

    // (e) visibility and approval by the requester's regions
    const sees = async who => (await listOf(who)).requests.some(view => view.id === free);
    check(await Promise.all(['rep', 'sup', 'sm', 'owner', 'smW', 'repW', 'cs'].map(sees)), [true, true, true, true, false, false, false], 'the requester, his supervisor, his eastern manager and the administrator see it; the western manager and others do not');
    check([(await as('smW')('/api/mold-requests?id=' + free)).status, (await as('sm')('/api/mold-requests?id=' + free)).status], [404, 200], 'opened by id the same way');

    // (f) production updated: the resend learns it (production's answer echoes the customer) and sends it, crmNumber null and the
    // ERP code; the other waiting request goes at once without its 6 hours
    freeMock.setFreeCustomers(true);
    res = await raw('rep', {action: 'resend', id: free}); body = await res.json();
    check([res.status, body.send.kind, body.request.sending.state, body.request.sending.held, await known(), sentOf(free).at(-1).customer, freeMock.row(free).customerErpCode, freeMock.row(free).customerNo],
      [200, 'ok', 'sent', undefined, true, {crmNumber: null, name: 'مصنع الأمل', address: 'جدة، الصناعية', city: 'Jeddah - جده', erpCode: '771'}, '771', null], 'the update learned: sent with crmNumber null and the ERP code, stored by production');
    await until(async () => freeMock.row(free).designFiles?.length === 2, 'its signature and design file');
    await as('cs')('/api/mold-requests');
    await until(async () => !!freeMock.row(service), 'the other waiting request');
    await until(async () => freeMock.row(service).designFiles?.length === 1, 'its design file');
    // Its design file after it, by the order production received them (not by catching none at one instant: on a fast machine the file
    // arrives within the same check, 2026-11-10).
    const serviceCalls = freeMock.state.calls.filter(call => call.signed && (call.route === 'requests' || call.route === 'design-files') && call.body.includes(service)).map(call => call.route);
    check([sentOf(service).at(-1).customer.erpCode, serviceCalls.indexOf('requests') >= 0 && serviceCalls.indexOf('requests') < serviceCalls.indexOf('design-files')], ['CS-1', true], 'the other one goes as soon as the CRM learned it (its design file after it)');
    // Once known, a new request for a customer not in the CRM goes as any other.
    res = await ask('rep', {customer: {name: 'مصنع جديد', erpCode: 'N-1'}}); body = await res.json();
    res = await upload(body.request.id, 'رسم جديد.pdf', pdf('new')); const fresh = (await res.json()).request;
    check([fresh.sending.state, sentOf(fresh.id).at(-1).customer], ['sent', {crmNumber: null, name: 'مصنع جديد', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'N-1'}], 'a new one: sent at once');
    // The owner's case (2026-11-21): a name typed with the ERP code of another of the CRM's customers (f1's) reaches production as typed:
    // the body production receives and what it stores carry the name and code typed, no Yourrest number, nothing of f1.
    res = await ask('rep', {customer: {name: 'مصنع الريان للطوب', erpCode: ' ERP-١٤٦ '}, address: 'جدة، طريق الميناء', city: 'Jeddah - جده'}); body = await res.json();
    const typedOther = body.request.id;
    res = await upload(typedOther, 'رسم الريان.pdf', pdf('typed with another customer\'s code'));
    const typedSent = sentOf(typedOther).at(-1);
    check([(await res.json()).request.sending.state, typedSent.customer, Object.keys(typedSent.customer), freeMock.row(typedOther).customerName, freeMock.row(typedOther).customerErpCode, freeMock.row(typedOther).customerNo ?? null, freeMock.row(typedOther).customerAddress],
      ['sent', {crmNumber: null, name: 'مصنع الريان للطوب', address: 'جدة، طريق الميناء', city: 'Jeddah - جده', erpCode: 'ERP-146'}, ['crmNumber', 'name', 'address', 'city', 'erpCode'], 'مصنع الريان للطوب', 'ERP-146', null, 'جدة، طريق الميناء'],
      'a name typed with another customer\'s code: production receives and stores the name and code typed, crmNumber null; nothing of f1 (its name, address or city)');

    // Two requests registered in production (g2 below): one for a customer the CRM does not hold, one for f1 (an eastern customer).
    const outside = freeMock.registerManual({customerNo: null, customerName: 'مصنع خارج النظام', salesmanName: 'مندوب الإنتاج', customerErpCode: 'X-9'});
    const easternManual = freeMock.registerManual({customerNo: await number('f1'), customerName: 'مصنع f1', salesmanName: 'مندوب الإنتاج'});
    // (g) «طلبات بانتظار اعتمادي», the approvals by crmRequestId and by requestRef, the design file, status and resend: by the request
    const pendingOf = async who => (await listOf(who)).pending.items;
    const item = (await pendingOf('sm')).find(entry => entry.crmRequestId === free);
    check([item.customer, item.inCrm, (await pendingOf('smW')).some(entry => entry.crmRequestId === free), (await pendingOf('smW')).some(entry => entry.crmRequestId === service)],
      [{crmNumber: null, name: 'مصنع الأمل', address: 'جدة، الصناعية', city: 'Jeddah - جده', erpCode: '771'}, true, false, false], 'the eastern manager lists it (production\'s copy, crmNumber null); the western one does not');
    check((await as('sm')(item.designFiles[0].href)).status, 200, 'its design file downloads through the CRM for the approver');
    res = await raw('sm', {action: 'approve-order', requestRef: item.requestRef, page: 'refs'}); body = await res.json();
    check([res.status, body.status.approvals.sales !== null, body.request.id, (await pendingOf('sm')).some(entry => entry.crmRequestId === free)], [200, true, free, false], 'approved by its requestRef: the CRM\'s own request, no customer looked up');
    res = await raw('sm', {action: 'withdraw', id: free}); body = await res.json();
    check([res.status, body.request.remote.approvals.sales], [200, null], 'withdrawn by its id');
    res = await raw('sm', {action: 'approve-order', crmRequestId: service}); body = await res.json();
    check([res.status, body.status.approvals.sales !== null], [200, true], 'customer service\'s, by its crmRequestId');
    check((await raw('smW', {action: 'approve-order', crmRequestId: free})).status, 404, 'the western manager cannot approve it');
    const audit = await freeApp.db.prepare("SELECT detail FROM crm_audit WHERE record_id=? AND action='mold-request:create'").bind(free).first();
    check([JSON.parse(audit.detail).customerName, JSON.parse(audit.detail).erpCode, JSON.parse(audit.detail).notInCrm], ['مصنع الأمل', '771', true], 'audited with its name and ERP code');

    // (g2) One registered in production for a customer the CRM does not hold (crmNumber null: no region here) waits for every sales
    // manager, whatever their regions, so someone can approve it (the owner, 2026-12-09, through the products session: a request of
    // 2026-12-08 never reached the manager, whose regions are set). One registered for a CRM customer stays with that customer's region.
    const listed = async (who, ref) => (await pendingOf(who)).some(entry => entry.requestRef === ref);
    check([await listed('smW', outside.requestRef), await listed('sm', outside.requestRef)], [true, true], 'a customer outside the CRM: listed for the western manager and the eastern one');
    check([await listed('smW', easternManual.requestRef), await listed('sm', easternManual.requestRef)], [false, true], 'an eastern CRM customer\'s: still the eastern manager\'s only');
    res = await raw('smW', {action: 'approve-order', requestRef: outside.requestRef, page: 'refs'}); body = await res.json();
    check([res.status, body.status.approvals.sales !== null, await listed('smW', outside.requestRef)], [200, true, false], 'the western manager approves it by its requestRef: off the list');
    check((await raw('smW', {action: 'approve-order', requestRef: easternManual.requestRef, page: 'refs'})).status, 409, 'and cannot approve the eastern one');

    // (h) production refuses it for its missing Yourrest number (its application back as before, say): a wait, never final
    freeMock.answerNext('requests', 400, {error: {code: 'invalid_payload', message: 'Some fields are missing or invalid.', fields: ['customer.crmNumber']}});
    res = await ask('rep', {customer: {name: 'مصنع مرفوض', erpCode: 'R-1'}}); body = await res.json();
    const refused = body.request.id;
    res = await upload(refused, 'رسم مرفوض.pdf', pdf('refused')); body = await res.json();
    const wait = Date.parse(body.request.sending.nextAttemptAt) - Date.now();
    check([body.request.sending.state, body.request.sending.held, body.request.sending.error.code, body.request.sending.error.fields, wait > 5.9 * 3600_000, body.request.can.edit, body.request.can.resend],
      ['waiting', 'free_customer', 'free_customer', ['customer.crmNumber'], true, true, true], 'refused for customer.crmNumber: waiting for production\'s update (6 hours), never rejected; still editable and resent');
    res = await raw('rep', {action: 'resend', id: refused}); body = await res.json();
    check([body.send.kind, body.request.sending.state, freeMock.row(refused).customerErpCode], ['ok', 'sent', 'R-1'], 'a resend once production takes it: sent');

    // (i) the edit of one never sent changes its customer: a change of what was signed; to a CRM customer's code it is still as typed
    freeMock.setFreeCustomers(false);
    await freeApp.db.prepare("DELETE FROM crm_settings WHERE id='mold-free-customers'").run();
    res = await ask('rep', {customer: {name: 'مصنع للتعديل', erpCode: 'E-1'}}); body = await res.json();
    const draft = body.request.id;
    await upload(draft, 'رسم تعديل.pdf', pdf('draft'));
    let {version} = await stored(draft);
    const edit = extra => raw('rep', {action: 'update', id: draft, version, specs, payment: 'cash', address: 'مخزن جدة', ...extra});
    res = await edit({customer: {name: 'مصنع للتعديل', erpCode: ' E-1 '}, signature: undefined}); body = await res.json();
    check([res.status, (await stored(draft)).version], [200, version], 'the same name and code: nothing changed, no signature asked');
    res = await edit({customer: {name: 'مصنع معدّل', erpCode: 'E-1'}, signature: undefined}); body = await res.json();
    check([res.status, Object.keys(body.fields)], [400, ['signature']], 'another name: a change of what the customer signed');
    res = await edit({customer: {name: 'مصنع معدّل', erpCode: 'E-2'}}); body = await res.json();
    ({version} = await stored(draft));
    check([res.status, body.request.customerName, body.request.customerErpCode, body.request.customerId, (await dataOf(draft)).customer], [200, 'مصنع معدّل', 'E-2', '', {crmNumber: null, name: 'مصنع معدّل', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'E-2'}], 'signed again: saved with the new name and code');
    check([body.request.sending.held, sentOf(draft).length], ['free_customer', 0], 'still waiting for production\'s update');
    res = await edit({customer: {name: 'مصنع معدّل', erpCode: 'ERP-146'}}); body = await res.json();
    check([res.status, body.request.customerId, body.request.crmNumber, (await stored(draft)).customer_id, (await dataOf(draft)).customer], [200, '', null, '', {crmNumber: null, name: 'مصنع معدّل', address: 'مخزن جدة', city: 'Jeddah - جده', erpCode: 'ERP-146'}], 'an ERP code of one of the CRM\'s customers typed in the edit: still the name and code typed, never linked (2026-11-21)');
    check([body.request.sending.held, sentOf(draft).length], ['free_customer', 0], 'and it waits like any typed request while production\'s update is not known');
    ({version} = await stored(draft));
    res = await edit({customerId: 'f1', customer: {name: 'مصنع f1', erpCode: 'ERP-146'}}); body = await res.json();
    check([res.status, body.request.customerId, body.request.crmNumber, (await dataOf(draft)).customer.name], [200, '', null, 'مصنع f1'], 'nor by a customerId beside it (a page of the release before): a request never linked is not linked by its edit');

    // (i2) a request stored linked before 2026-11-21, never sent: its edit keeps the link only while it names its own customer with the
    // name and code it was stored with (the form's two fields left as they were); anything else typed is the customer typed, unlinked.
    const linkedData = {requestedAt: '2026-11-20T10:00:00+03:00', customer: {crmNumber: f1, name: 'مصنع f1', address: 'عنوان f1', city: 'Jeddah - جده', erpCode: 'ERP-146'}, erpWithCrm: true,
      salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs, payment: 'cash'};
    const storedLinked = async () => { const id = 'mr-' + crypto.randomUUID(), at = new Date().toISOString(); await freeApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','f1',?,'send','2099-01-01T00:00:00.000Z','rep',?,?,1)").bind(id, JSON.stringify(linkedData), at, at).run(); return id; };
    const editStored = (id, extra) => raw('rep', {action: 'update', id, version: 1, address: 'عنوان f1', city: 'Jeddah - جده', specs: {...specs, quantity: 2}, payment: 'cash', ...extra});
    const keptId = await storedLinked();
    res = await editStored(keptId, {customerId: 'f1', customer: {name: ' مصنع  f1 ', erpCode: 'ERP-١٤٦'}}); body = await res.json();
    check([res.status, body.request.customerId, body.request.crmNumber, (await stored(keptId)).customer_id, (await dataOf(keptId)).customer, (await dataOf(keptId)).erpWithCrm, body.request.specs.quantity],
      [200, 'f1', f1, 'f1', linkedData.customer, true, 2], 'its own customer with the name and code stored (as typed text is read): the link kept, the customer as stored, the other change saved');
    check([body.request.sending.state, sentOf(keptId).at(-1)?.customer], ['sent', linkedData.customer], 'and it goes as a linked request does, its Yourrest number and code');
    for (const [extra, what] of [[{customerId: 'f1', customer: {name: 'مصنع الريان للطوب', erpCode: 'ERP-146'}}, 'another name with its own customerId'], [{customerId: 'f1', customer: {name: 'مصنع f1', erpCode: 'ERP-147'}}, 'another code'],
      [{customerId: 'f4', customer: {name: 'مصنع f1', erpCode: 'ERP-146'}}, 'another customerId (a page of the release before, linked by the code on the device)'], [{customer: {name: 'مصنع f1', erpCode: 'ERP-146'}}, 'what was stored, without its customerId (the link let go on the device)']]) {
      const id = await storedLinked();
      res = await editStored(id, extra); body = await res.json();
      check([res.status, body.request.customerId, body.request.crmNumber, (await stored(id)).customer_id, (await dataOf(id)).customer, (await dataOf(id)).erpWithCrm, body.request.sending.held],
        [200, '', null, '', {crmNumber: null, name: extra.customer.name, address: 'عنوان f1', city: 'Jeddah - جده', erpCode: extra.customer.erpCode}, undefined, 'free_customer'], what + ': the customer typed, unlinked, kept until production takes it');
    }
    // One stored linked without a code (before 2026-11-14).
    const noCodeId = await storedLinked();
    await freeApp.db.prepare("UPDATE crm_mold_requests SET data=json_remove(data,'$.customer.erpCode','$.erpWithCrm') WHERE id=?").bind(noCodeId).run();
    res = await editStored(noCodeId, {customerId: 'f1', customer: {name: 'مصنع f1', erpCode: ''}}); body = await res.json();
    check([res.status, body.fields, (await stored(noCodeId)).version], [400, {'customer.erpCode': 'اكتب كود العميل'}, 1], 'kept with no code sent: the code asked for (never filled in from the customer once the field was sent), nothing saved');

    // (j) the customers list sent to production is unchanged: the CRM's customers only, as before
    await as('owner')('/api/crm');
    await until(() => callsOf('customers').length > 0, 'the customers list');
    const listedNames = JSON.parse(callsOf('customers').at(-1).body).customers.map(entry => entry.name).sort();
    check(listedNames, ['مصنع f1', 'مصنع f2', 'مصنع f3', 'مصنع f4', 'مصنع w1'], 'the customers list: the CRM\'s customers only, as before (no customer typed for a request)');
    check(sentOf(chosen).every(call => call.customer.erpCode === 'ERP-146'), true, 'a linked request stored since 2026-11-14 sends its customer\'s code every time');
    ok(freeMock.state.calls.every(call => !JSON.stringify(call.headers).includes(freeMock.state.secret)), 'the secret never travels');
  } finally { await freeApp.stop(); await freeMock.stop(); }
}

// ---- 2026-11-14 (the owner: «خلي المدينة ورقم القالب إجباري والطلب يتبعت بكود erp»، «سميه كود العميل بس»): a new request needs its city
// (one of the sheet's), its mold number and its customer's code, each refused by its field with nothing saved or sent; the city chosen
// and the code go in the body (a CRM customer's code with its crmNumber: the products team confirmed it, schema 20); a CRM customer's city
// that is one of the sheet's is what a page loaded before gets. A request stored before (sent or held) keeps its body byte for byte on a
// resend, an older one never sent is asked for the new fields when edited, and a sent request's view has no city or mold number.
{
  const cityMock = await startProductsMock({freeCustomers: true});
  const cityApp = await bootBuiltApp({members}, {env: {YR_PRODUCTS_API_URL: cityMock.url, YR_PRODUCTS_SECRET: cityMock.state.secret, NODE_EXTRA_CA_CERTS: cityMock.ca}});
  try {
    const session = await cityApp.login('rep'), as = cityApp.as(session), now = new Date().toISOString();
    // Production's application takes a customer typed (learned on the live site from its answers): a typed request goes at once.
    await cityApp.db.prepare("INSERT INTO crm_settings(id,owner_id) VALUES('mold-free-customers',?)").bind(now).run();
    const fixture = (id, data) => cityApp.db.prepare("INSERT INTO crm_records(id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) VALUES(?,'customer',NULL,'rep','الرئيسي',?,?,?,1,'fixture')").bind(id, JSON.stringify({name: 'مصنع ' + id, region: 'الشرقية', address: 'عنوان ' + id, ...data}), now, now).run();
    await fixture('c1', {city: 'الرياض', code: 'C-101'}); await fixture('c2', {city: 'الخبر', code: 'C-102'});
    const crmNumber = (await cityApp.db.prepare("SELECT number FROM crm_customer_numbers WHERE customer_id='c1'").first()).number;
    const raw = body => as('/api/mold-requests', {method: 'POST', body: withSignature('rep', {requestId: crypto.randomUUID(), ...body})});
    const form = (extra = {}) => ({action: 'create', customer: {name: 'مصنع c1', erpCode: 'C-101'}, address: 'مخزن الرياض', city: 'Riyadh - الرياض', specs: {...specs, moldNo: 'YR-14'}, payment: 'cash', ...extra});
    const count = async () => (await cityApp.db.prepare('SELECT COUNT(*) AS n FROM crm_mold_requests').first()).n;
    const sentCalls = () => cityMock.state.calls.filter(call => call.route === 'requests' && call.signed);
    const stored = async id => cityApp.db.prepare('SELECT * FROM crm_mold_requests WHERE id=?').bind(id).first();
    const before = await count(), calls = sentCalls().length;
    // Each of the three missing: refused by its field (one at a time, then all three), nothing saved, nothing sent.
    for (const [extra, fields, what] of [
      [{city: ''}, {city: 'اختر المدينة'}, 'no city'], [{city: 'الخبر'}, {city: 'اختر المدينة'}, 'a city not of the sheet\'s'], [{city: 'Dubai'}, {city: 'اختر المدينة'}, 'anything else'],
      [{specs: {...specs, moldNo: ''}}, {'specs.moldNo': 'اكتب رقم القالب'}, 'no mold number'], [{specs: {...specs, moldNo: '   '}}, {'specs.moldNo': 'اكتب رقم القالب'}, 'a blank mold number'],
      [{customer: {name: 'مصنع c1', erpCode: ''}, customerId: 'c1'}, {'customer.erpCode': 'اكتب كود العميل'}, 'a CRM customer\'s id beside a name typed with no code (its own code not taken: 2026-11-21)'],
      [{customer: {name: 'مصنع خارجي', erpCode: ''}}, {'customer.erpCode': 'اكتب كود العميل'}, 'a customer not in the CRM with no code'],
      [{city: '', specs: {...specs, moldNo: ''}, customer: {name: 'مصنع خارجي', erpCode: ''}}, {city: 'اختر المدينة', 'specs.moldNo': 'اكتب رقم القالب', 'customer.erpCode': 'اكتب كود العميل'}, 'all three at once']]) {
      if (what.startsWith('a CRM customer\'s id')) await cityApp.db.prepare("UPDATE crm_records SET data=json_set(data,'$.code','') WHERE id='c1'").run();
      const res = await raw(form(extra)), body = await res.json();
      const named = Object.fromEntries(Object.entries(body.fields || {}).map(([key, value]) => [key === 'moldNo' ? 'specs.moldNo' : key, value]));
      check([res.status, named], [400, fields], what + ': refused by its field');
      if (what.startsWith('a CRM customer\'s id')) await cityApp.db.prepare("UPDATE crm_records SET data=json_set(data,'$.code','C-101') WHERE id='c1'").run();
    }
    check([await count(), sentCalls().length], [before, calls], 'nothing saved and nothing sent');
    // A page loaded before (no city): a linked customer whose city is one of the sheet's gets it; one whose city is not is refused.
    let res = await raw({action: 'create', customerId: 'c1', specs: {...specs, moldNo: 'YR-15'}, payment: 'cash'}), body = await res.json();
    check([res.status, body.request.customerCity, JSON.parse((await stored(body.request.id)).data).customer.city], [200, 'Riyadh - الرياض', 'Riyadh - الرياض'], 'a page loaded before: the linked customer\'s own city as the sheet writes it');
    res = await raw({action: 'create', customerId: 'c2', specs: {...specs, moldNo: 'YR-16'}, payment: 'cash'}); body = await res.json();
    check([res.status, body.fields?.city], [400, 'اختر المدينة'], 'a page loaded before for a customer whose city is not the sheet\'s: refused, nothing guessed');
    // Saved with the three, released by its design file: the body carries the city chosen, the mold number and the code. The name and code
    // typed are those of the CRM's c1: as typed all the same (2026-11-21), no Yourrest number.
    res = await raw(form({city: 'Damam - الدمام'})); body = await res.json();
    const id = body.request.id;
    check([res.status, body.request.customerCity, body.request.customerErpCode, body.request.crmNumber, body.request.customerId, JSON.parse((await stored(id)).data).erpWithCrm], [200, 'Damam - الدمام', 'C-101', null, '', undefined], 'c1\'s code typed: as typed, never linked, the city chosen (not c1\'s)');
    res = await uploader(() => as)(id, 'رسم.pdf', pdf('city'));
    check((await res.json()).request.sending.state, 'sent', 'its design file sends it');
    const sent = sentCalls().filter(call => call.body.includes(id)).map(call => JSON.parse(call.body));
    check([sent.at(-1).customer, sent.at(-1).specs.moldNo, cityMock.row(id).customerErpCode, cityMock.row(id).customerCity, cityMock.row(id).customerNo ?? null], [{crmNumber: null, name: 'مصنع c1', address: 'مخزن الرياض', city: 'Damam - الدمام', erpCode: 'C-101'}, 'YR-14', 'C-101', 'Damam - الدمام', null], 'the body: the name and code typed, the city chosen, the mold number, no Yourrest number; production stores them');
    const firstBody = sentCalls().filter(call => call.body.includes(id)).at(-1).body;
    await cityApp.db.prepare("UPDATE crm_mold_requests SET outbox='send',next_attempt_at=? WHERE id=?").bind(new Date(Date.now() - 1000).toISOString(), id).run();
    res = await raw({action: 'resend', id}); body = await res.json();
    check([res.status, body.send.kind, sentCalls().filter(call => call.body.includes(id)).at(-1).body], [200, 'ok', firstBody], 'a resend: the very same bytes (production answers created:false)');
    // A request stored before (a linked customer's code in its data, no mark, no mold number, an older city), sent once as it was: its
    // resend is byte for byte the same, never re-checked, and its view has the older city and no mold number.
    const old = 'mr-' + crypto.randomUUID(), oldAt = new Date().toISOString();
    const oldData = {requestedAt: '2026-11-10T10:00:00+03:00', customer: {crmNumber, name: 'مصنع c1', address: 'عنوان c1', city: 'الخبر', erpCode: 'C-101'}, salesman: {crmMemberId: 'rep', name: 'أنور عبد الحكيم', email: 'rep@yourrest.org'}, specs: {...specs, moldNo: ''}, payment: 'cash'};
    await cityApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','c1',?,'send',?,'rep',?,?,1)").bind(old, JSON.stringify(oldData), oldAt, oldAt, oldAt).run();
    res = await raw({action: 'resend', id: old}); body = await res.json();
    const oldFirst = sentCalls().filter(call => call.body.includes(old)).at(-1).body;
    check([res.status, body.send.kind, JSON.parse(oldFirst).customer, Object.hasOwn(JSON.parse(oldFirst).specs, 'moldNo'), body.request.customerCity, body.request.specs.moldNo], [200, 'ok', {crmNumber, name: 'مصنع c1', address: 'عنوان c1', city: 'الخبر'}, false, 'الخبر', ''], 'a request stored before goes as it always did: no code, no mold number, its older city; its view shows what it has');
    await cityApp.db.prepare("UPDATE crm_mold_requests SET outbox='send',next_attempt_at=? WHERE id=?").bind(new Date(Date.now() - 1000).toISOString(), old).run();
    res = await raw({action: 'resend', id: old}); body = await res.json();
    check([res.status, body.send.kind, sentCalls().filter(call => call.body.includes(old)).at(-1).body], [200, 'ok', oldFirst], 'resent again: byte for byte');
    // An older request never sent: its edit asks for the new fields (each by its field); given, it is saved with them and marked.
    const unsent = 'mr-' + crypto.randomUUID();
    await cityApp.db.prepare("INSERT INTO crm_mold_requests(id,member_id,customer_id,data,outbox,next_attempt_at,created_by,created_at,updated_at,version) VALUES(?,'rep','c1',?,'send','2099-01-01T00:00:00.000Z','rep',?,?,1)").bind(unsent, JSON.stringify({...oldData, specs: {...specs, moldNo: '', description: 'older, never sent'}}), oldAt, oldAt).run();
    // Its edit names its own customer with the name and code stored (the form's two fields left as they were): the link is kept.
    const edit = extra => raw({action: 'update', id: unsent, version: 1, customerId: 'c1', customer: {name: 'مصنع c1', erpCode: 'C-101'}, address: 'عنوان c1', specs: {...specs, moldNo: '', description: 'older, never sent'}, payment: 'cash', ...extra});
    res = await edit({}); body = await res.json();
    const editFields = Object.fromEntries(Object.entries(body.fields || {}).map(([key, value]) => [key === 'moldNo' ? 'specs.moldNo' : key, value]));
    check([res.status, editFields, (await stored(unsent)).version], [400, {city: 'اختر المدينة', 'specs.moldNo': 'اكتب رقم القالب'}, 1], 'its edit: the city (its own, «الخبر», is not the sheet\'s) and the mold number asked for, nothing saved');
    res = await edit({city: 'Riyadh - الرياض', specs: {...specs, moldNo: 'YR-17', description: 'older, never sent'}}); body = await res.json();
    const edited = JSON.parse((await stored(unsent)).data);
    check([res.status, edited.customer.city, edited.specs.moldNo, edited.erpWithCrm, body.request.customerCity, (await stored(unsent)).customer_id, edited.customer.crmNumber], [200, 'Riyadh - الرياض', 'YR-17', true, 'Riyadh - الرياض', 'c1', crmNumber], 'given: saved with them, still linked to c1, its code to go with it (it never reached production)');
  } finally { await cityApp.stop(); await cityMock.stop(); }
}

console.log(JSON.stringify({ok: true, checks, builtRelease: true, realProductionTested: false}));
