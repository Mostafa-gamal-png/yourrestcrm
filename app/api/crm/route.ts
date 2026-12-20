import {readJsonBody,isRecord} from '@/lib/crm-server';
import {BULK_AUDIT_ACTION} from '@/lib/daily-plan-followups';
import {canUseSalesWorkspace,salesScopeMemberIds,recordAuthorId,canClassifyCustomer} from '@/lib/access';
import {activeServiceCase,serviceHistoryLocked,isServiceRole,serviceVisitRecords,canReadService,serviceCustomerAddRefused} from '@/lib/customer-service';
import {serviceQueue} from '@/lib/service-queue';
import {requireSalesRole} from '@/lib/crm-server';
import {z} from 'zod';
import {canonicalRegionScope,regionScope,memberCanAccessRegion} from '@/lib/regions';
import {validateFollowup,prepareContactEvidence,requireLegacyVisit,preserveRequestResponsible} from '@/lib/followups-server';
import {prepareCustomerLocation} from '@/lib/customer-fields';
import {context,CRMError,replyError,checkOrigin,accessGuard,masterMutationGuard,customerDetailMutationGuard,recordEditGuard,recordDeleteGuard,requireRecordEdit,requireCell} from '@/lib/crm-server';
import {crmCell,readMemberPermissions,savePermissions,PERMISSIONS_AUDIT_ACTION} from '@/lib/permissions-server';
import {schemas,quoteTotals,isOpen,today,type AuditEntry,type Kind} from '@/lib/crm';
import {normalizeMemberEmail,memberEmailError} from '@/lib/member-email';
import {memberEditToken} from '@/lib/member-edit';
import {offlineCapture,offlineEvidence} from '@/lib/offline-server';
import {enforceVisitPlace} from '@/lib/visit-place-server';
import {nudgeMoldCustomers,nudgeMoldSalesSummary,wakeMoldRetries} from '@/lib/mold-customers-hook';
import {readLastPurchases,withLastPurchase} from '@/lib/customer-last-purchase-server';
import {deleteCapture,rootCustomer} from '@/lib/trash-server';
import {customerCodeKey,erpCodeTaken,ERP_CODE_LOCKED} from '@/lib/customer-identity';
import {proposeCustomerEdit,decideCustomerEdit,customerEditHistoryEntry,type CustomerEditApproval} from '@/lib/customer-edit-requests-server';
import {proposesCustomerEdit,marketingCorrectionWaits,customerEditProposal,DIRECT_EDIT,CAPACITY_EDIT,type CustomerEditDirect} from '@/lib/customer-edit-requests';
import {capacityEditIsDirect,keepAbsentCapacity,markEnteredMachines,withCapacityOnly} from '@/lib/customer-capacity';
import {CUSTOMER_DECORATIONS} from '@/lib/crm-context-records';
import {keepAbsentContacts} from '@/lib/customer-contacts';
import {carryRetiredClassification,changedClassification,keepAbsentClassification,CLASSIFICATION_REFUSED} from '@/lib/customer-classification';
import {isFieldRole,isMarketingRole,trackingRole} from '@/lib/roles';
export const dynamic='force-dynamic';
export async function GET(){try{
 const c=await context({load:'directory'}),scope=salesScopeMemberIds(c.members,c.me),ids=new Set(c.visible.map(r=>r.id));
 // The products application's customer list follows the CRM's (lib/mold-customers-server.ts), and mold requests waiting to be sent
 // are retried (lib/mold-requests-server.ts), and the molds the ERP invoiced go to its dashboard (lib/mold-sales-summary-server.ts):
 // all started by the page everyone loads.
 nudgeMoldCustomers();wakeMoldRetries();nudgeMoldSalesSummary();
 // «عرض بيانات الفريق بالكامل» (lib/permissions.ts) widens what is read: the recent changes' authors and the names of the records' authors.
 const readScope=salesScopeMemberIds(c.members,c.me,{read:true});
 const names=new Set(c.members.filter(m=>readScope.has(m.id)&&c.members.every(other=>other.name!==m.name||readScope.has(other.id))).map(m=>m.name));
 const masterIds=new Set(c.visible.filter(r=>['customer','factory'].includes(r.kind)).map(r=>r.id)),activityIds=new Set(c.visible.filter(r=>r.kind==='activity').map(r=>r.id));
 // «ترحيل موعد المتابعة» (lib/followup-next-dates-server.ts, 2026-11-22): up to 200 lines a request would push the rest out of these 500; they
 // stay in crm_audit, the supervisor reads them as «ترحيل جماعي» in the plan, and their receipts name no record.
 const audits=(await c.db.prepare("SELECT id,record_id AS recordId,actor,action,detail,created_at AS createdAt FROM crm_audit WHERE action NOT IN ('حذف','استرجاع سجل','"+PERMISSIONS_AUDIT_ACTION+"','مراجعة المشرف لزيارة أو متابعة','مراجعة المشرف لتقرير اليوم','قراءة مراجعة المشرف','حفظ متابعة','visit-receipt','service-receipt','support-receipt','complaint-receipt','service-kpi-receipt','crm-create-receipt','mold-request-receipt') AND action NOT LIKE 'mold-request:%' AND action NOT LIKE 'service:%' AND action NOT LIKE 'support:%' AND action NOT LIKE 'complaint:%' AND action NOT LIKE 'service-kpi:%' AND action NOT LIKE 'daily-plan:%' AND action NOT LIKE 'work-area:%' AND action<>'"+BULK_AUDIT_ACTION+"' AND action NOT LIKE 'followup-next-dates:%' ORDER BY created_at DESC LIMIT 500").all<AuditEntry>()).results.filter(a=>ids.has(a.recordId)&&(isFieldRole(c.me.role)?activityIds.has(a.recordId):c.me.role==='admin'||!masterIds.has(a.recordId)||names.has(a.actor))).map(customerEditHistoryEntry);
 // The administrator's team page edits each member's permissions and copies them («انسخ الصلاحيات من»): what is saved for every member.
 const saved=c.me.role==='admin'&&regionScope(c.me)==='all'?await readMemberPermissions(c.db,c.members):null;
 const projectMember=(member:typeof c.me)=>({...member,userId:undefined,target:canUseSalesWorkspace(c.me.role)?member.target:undefined,...(c.me.role==='admin'&&regionScope(c.me)==='all'?{editToken:memberEditToken(member),permissions:saved?.get(member.id)}:{})});
 const members=c.regionalMembers.filter(m=>isServiceRole(c.me.role)?m.id===c.me.id||m.supervisorId===c.me.id:scope.has(m.id)).map(projectMember),memberIds=new Set(members.map(m=>m.id));
 const authors=new Set(c.visible.filter(r=>['activity','opportunity','quote'].includes(r.kind)).map(r=>recordAuthorId(r,c.members)));
 for(const member of c.members)if(readScope.has(member.id)&&authors.has(member.id)&&!memberIds.has(member.id))members.push({...projectMember(member),userId:undefined,authVersion:undefined,target:undefined,readOnly:true});
 // «لم يشترِ منذ 60 يومًا»: each customer row carries its last purchase (lib/customer-last-purchase.ts), read in one grouped statement.
 const lastPurchases=await readLastPurchases(c.db,c.all);
 return Response.json({records:withLastPurchase(serviceVisitRecords(c),lastPurchases).map(r=>{const intake=r.kind==='customer'?activeServiceCase(r.id,c):undefined;return intake?.status==='assigned'&&canReadService(intake,c)?{...r,data:{...r.data,_serviceIntake:{id:intake.id,createdAt:intake.createdAt,products:intake.data.products,strength:intake.data.strength,needs:intake.data.needs,nextAction:intake.data.nextAction,nextDate:intake.data.nextDate}}}:r;}),me:projectMember(c.me),members,audits,serviceQueue:serviceQueue(c)},{headers:{'Cache-Control':'no-store'}});
}catch(e){return replyError(e);}}
/** A write that went through may have added, edited or deleted a customer: the products application's list is checked shortly after. */
export async function POST(req:Request){const response=await savePost(req);if(response.ok)nudgeMoldCustomers({soon:true});return response;}
async function savePost(req:Request){try{
 checkOrigin(req);const body=await readJsonBody(req);if(JSON.stringify(body).length>150000)throw new CRMError('حجم الطلب كبير');const c=await context();
 // «طلبات تعديل بيانات العميل» (lib/customer-edit-requests*.ts): a decision on a request; its approval is the ordinary customer save below,
 // made as the approver with the request's fields, in one transaction with the request's end.
 if(body.action==='customer-edit')return await decideCustomerEdit(c,body,(saveBody,approval)=>saveRecord(c,saveBody,approval));
 return await saveRecord(c,body);
 }catch(e){if(e instanceof z.ZodError)return Response.json({error:e.issues.map(x=>x.message).join(' • ')},{status:400});return replyError(e);}}
/** One save or delete of /api/crm, decided as the signed-in member. approval: the sales manager's (or the administrator's) approval of a
 *  customer edit request (lib/customer-edit-requests-server.ts decideCustomerEdit), which adds its own gate and end to the same write. */
async function saveRecord(c:Awaited<ReturnType<typeof context>>,body:Record<string,unknown>,approval?:CustomerEditApproval):Promise<Response>{
 const serviceCustomerCreate=isServiceRole(c.me.role)&&body.action==='save'&&body.kind==='customer'&&!body.id&&!body.parentId;
 // Customer service corrects a customer's details like a representative (the owner, 2026-11-07): the customers of their branch in their regions,
 // never its responsible member or branch, never a delete, a machine or a commercial record.
 const serviceCustomerEdit=isServiceRole(c.me.role)&&body.action==='save'&&body.kind==='customer'&&!!body.id&&!body.parentId;
 if(!serviceCustomerCreate&&!serviceCustomerEdit)requireSalesRole(c.me);
 // Customer service no longer adds customers (the owner, 2026-11-07). Only the replay of a create committed before that release passes, so a
 // device's outbox retry gets its receipt instead of a refusal; nothing new is written for them.
 if(serviceCustomerCreate&&!(typeof body.createKey==='string'&&z.string().uuid().safeParse(body.createKey).success))throw new CRMError(serviceCustomerAddRefused,403);
 const now=new Date().toISOString();const mutation=crypto.randomUUID();const canManage=['admin','manager'].includes(c.me.role);
 const offline=offlineCapture(body,c.me.id,now);if(offline&&(body.action!=='save'||body.kind!=='customer'||body.id||body.parentId||!body.createKey))throw new CRMError('هذا الإجراء يتطلب اتصالًا مباشرًا.');
 const bodyData=isRecord(body.data)?body.data:undefined;
 if(body.action==='permissions')return await savePermissions(c,body,now);
 if(body.action==='member'){
  if(c.me.role!=='admin'||regionScope(c.me)!=='all')throw new CRMError('إدارة المستخدمين متاحة لمدير النظام فقط',403);
  requireCell(c.me,'team',isRecord(body.data)&&body.data.id?'edit':'add');
  const m=z.object({id:z.string().optional(),name:z.string().trim().min(1).max(100),email:z.string({required_error:memberEmailError,invalid_type_error:memberEmailError}).transform(normalizeMemberEmail).pipe(z.string().email(memberEmailError).max(200,memberEmailError)),role:z.enum(['admin','manager','supervisor','rep','marketing','customer_service_manager','customer_service']),branch:z.string().trim().min(1).max(100),supervisorId:z.string().default(''),regionScope:z.union([z.string(),z.array(z.string().max(40)).max(10)]).default('all').transform(canonicalRegionScope).refine(v=>v.length>0,'اختر منطقة البيانات المسموح بها'),active:z.coerce.number().int().min(0).max(1),target:z.coerce.number().finite().min(0).max(1000000000)}).parse(body.data);
  if(!m.email.endsWith('@yourrest.org'))throw new CRMError('استخدم بريد الشركة @yourrest.org');
  if(m.id==='owner'&&(m.role!=='admin'||!m.active||m.regionScope!=='all'))throw new CRMError('لا يمكن تعطيل مدير النظام الأساسي أو تغيير دوره');
  if(m.supervisorId&&(m.supervisorId===m.id||!c.members.find(x=>x.id===m.supervisorId&&(m.role==='customer_service'?['customer_service_manager']:m.role==='customer_service_manager'?['manager']:['supervisor','manager','admin']).includes(x.role))))throw new CRMError('اختر مشرفًا صحيحًا');
  const supervisorChain:typeof c.members=[];
  if(m.supervisorId){const seen=new Set([m.id]);let current=m.supervisorId;while(current){if(seen.has(current))throw new CRMError('لا يمكن إنشاء حلقة في التسلسل الإداري');seen.add(current);const ancestor=c.members.find(x=>x.id===current);if(ancestor)supervisorChain.push(ancestor);current=ancestor?.supervisorId||'';}}
  if(c.members.some(x=>x.email===m.email.toLowerCase()&&x.id!==m.id))throw new CRMError('البريد مسجل بالفعل');
  const memberGuard=accessGuard(c);
  // Freeze the validated chain too: concurrent edits to separate rows must not
  // create a cycle or assign to a supervisor whose role changed before commit.
  for(const ancestor of supervisorChain){memberGuard.sql+=" AND EXISTS (SELECT 1 FROM crm_members WHERE id=? AND role=? AND COALESCE(supervisor_id,'')=? AND auth_version=?)";memberGuard.args.push(ancestor.id,ancestor.role,ancestor.supervisorId||'',ancestor.authVersion||0);}
  if(m.id){
   const old=c.members.find(x=>x.id===m.id);if(!old)throw new CRMError('المستخدم غير موجود');
   const conflict=()=>Response.json({error:'تغيّرت بيانات المستخدم أو صلاحياتك. حمّل أحدث البيانات وراجعها قبل الحفظ.',code:'MEMBER_CONFLICT'},{status:409});
   if(typeof body.memberSnapshot!=='string'||body.memberSnapshot!==memberEditToken(old))return conflict();
   // A representative's phone compares its enrolled region scope and role with the account's. From app 1.0.16 a change holds what the phone
   // had not uploaded and uploads it to the earlier scope while recording goes on; the administrator is told first all the same (an older
   // app stops until it updates, and the points reach the earlier scope only), and saves with «الحفظ رغم ذلك».
   if(isFieldRole(old.role)&&(regionScope(old)!==m.regionScope||trackingRole(old.role)!==trackingRole(m.role))&&body.confirmTrackingPending!==true){
    const device=await c.db.prepare("SELECT data FROM crm_member_devices WHERE member_id=? AND platform='android-app'").bind(old.id).first<{data:string}>();
    let points=0,gaps=0;try{const report=JSON.parse(device?.data||'{}');points=Math.max(0,Math.floor(Number(report.pendingCount)||0));gaps=Math.max(0,Math.floor(Number(report.pendingGapCount)||0));}catch{points=0;gaps=0;}
    if(points+gaps>0)return Response.json({error:`حسب آخر تقرير من هاتف هذا المستخدم، عليه ${points} نقطة و${gaps} انقطاع من خط السير لم تُرفع بعد. إذا غيّرت المنطقة أو الدور الآن تُحفظ على الهاتف وتُرفع على المنطقة السابقة، ويستمر التسجيل على الجديدة (من إصدار التطبيق 1.0.16)؛ وإذا لم يعد مندوبًا تبقى على الهاتف حتى يعود. الأفضل الانتظار حتى تُرفع، أو اختر «الحفظ رغم ذلك».`,code:'MEMBER_TRACKING_PENDING',pendingCount:points,pendingGapCount:gaps},{status:409});
   }
   if(old.userId&&old.email!==m.email.toLowerCase())throw new CRMError('لا يمكن تغيير بريد حساب مرتبط بتسجيل الدخول');
   // Guard the row again inside the write: another admin may save after context().
   const targetGuard="name=? AND email=? AND role=? AND branch=? AND COALESCE(supervisor_id,'')=? AND region_scope=? AND active=? AND target=? AND auth_version=?";
   const saved=await c.db.prepare('UPDATE crm_members SET name=?,email=?,role=?,branch=?,supervisor_id=?,region_scope=?,active=?,target=? WHERE id=? AND '+targetGuard+' AND '+memberGuard.sql).bind(m.name,m.email.toLowerCase(),m.role,m.branch,m.supervisorId||null,m.regionScope,m.active,m.target,m.id,old.name,old.email,old.role,old.branch,old.supervisorId||'',regionScope(old),old.active,old.target,old.authVersion||0,...memberGuard.args).run();
   if(saved.meta.changes!==1)return conflict();
  }
  else {const saved=await c.db.prepare('INSERT INTO crm_members (id,email,name,role,branch,supervisor_id,region_scope,active,target,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE '+memberGuard.sql).bind(crypto.randomUUID(),m.email.toLowerCase(),m.name,m.role,m.branch,m.supervisorId||null,m.regionScope,m.active,m.target,now,...memberGuard.args).run();if(saved.meta.changes!==1)throw new CRMError('تغيّرت صلاحياتك. حدّث الصفحة.',409);}
  return Response.json({ok:true});
 }
 const kind=body.kind as Kind;if(!schemas[kind])throw new CRMError('نوع سجل غير صحيح');
 // Customer detail edits are regional; reps cannot reassign or edit commercial records. Deleting is «حذف» (lib/permissions.ts): off by
 // default for everyone but the administrator and grantable to any member; a representative it was granted to deletes a customer of their
 // regions, or a visit or follow-up they recorded (recordDeleteGuard), never a machine, a quotation or an old follow-up thread.
 // A marketing officer (lib/roles.ts) passes here as a representative does; their corrections are written directly (not proposeCustomerEdit),
 // and a customer's deletion is refused by its cell (none for the role) and by recordDeleteGuard.
 const field=isFieldRole(c.me.role);
 const repCustomerDelete=field&&kind==='customer'&&body.action==='delete'&&!!body.id;
 const repCustomerCreate=field&&kind==='customer'&&body.action==='save'&&!body.id&&!body.parentId;
 const repCustomerEdit=field&&kind==='customer'&&body.action==='save'&&!!body.id&&!body.parentId;
 // A representative also adds and corrects the machines of their own customers (never deletes them); the ownership is checked below and again at commit.
 const repMachineSave=field&&kind==='factory'&&body.action==='save';
 if(field&&['customer','factory','opportunity','quote'].includes(kind)&&!repCustomerCreate&&!repCustomerEdit&&!repMachineSave&&!repCustomerDelete)throw new CRMError('يمكنك إضافة عميل جديد وتسجيل الزيارات والمتابعات؛ تعديل بيانات العملاء متاح للإدارة فقط',403);
 if(repCustomerCreate&&!body.createKey)throw new CRMError('تعذر تحديد عملية إضافة العميل. أعد فتح النموذج ثم حاول مرة أخرى.');
 const genericCreateKey=kind!=='activity'&&body.action==='save'&&!body.id&&body.createKey?z.string().uuid().parse(body.createKey):null;
 const genericId=genericCreateKey?'crm-'+c.me.id+'-'+genericCreateKey:'';
 const genericReceiptId='crm-create:'+c.me.id+':'+genericCreateKey;
 const genericFingerprint=genericCreateKey?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body))))).map(n=>n.toString(16).padStart(2,'0')).join(''):'';
 const replayCreate=async()=>{if(!genericCreateKey)return null;const receipt=await c.db.prepare('SELECT detail FROM crm_audit WHERE id=? AND record_id=?').bind(genericReceiptId,genericId).first<{detail:string}>();if(!receipt)return null;const fresh=await context(),record=fresh.all.find(r=>r.id===genericId);if(!record||!fresh.visible.some(r=>r.id===record.id)&&!(isServiceRole(fresh.me.role)&&record.kind==='customer'&&record.data._createdBy===fresh.me.id&&record.branch===fresh.me.branch&&memberCanAccessRegion(fresh.me,record.data.region)))throw new CRMError('السجل غير متاح',404);if(receipt.detail!==genericFingerprint)throw new CRMError('تم حفظ هذه العملية بالفعل. أعد فتح السجل لحفظ تعديلات إضافية.',409);return Response.json({ok:true,id:genericId,alreadySaved:true});};
 const createdReplay=await replayCreate();if(createdReplay)return createdReplay;
 if(serviceCustomerCreate)throw new CRMError(serviceCustomerAddRefused,403);
 const clockAction=body.clockAction===undefined?undefined:z.enum(['start','finish']).parse(body.clockAction);if(clockAction&&(kind!=='activity'||body.action!=='save'))throw new CRMError('عملية توقيت غير صالحة');
 let requestFingerprint='';
 if(kind==='activity'&&body.action==='save'){
  const fields=['type','summary','result','outcome','notes','location','nextAction','nextDate',...(clockAction?[]:['date','startedAt','endedAt'])];
  const input=JSON.stringify([body.parentId||'',clockAction||'',body.syncFollowup??null,...fields.map(key=>[key,bodyData?.[key]??''])]);
  requestFingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input)))).map(n=>n.toString(16).padStart(2,'0')).join('');
 }
 const replayReply=(record:{id:string;version:number;data:Record<string,unknown>},field:string)=>record.data[field]===requestFingerprint?Response.json({ok:true,id:record.id,alreadySaved:true}):Response.json({error:'الزيارة محفوظة بالفعل، لكن توجد تعديلات جديدة لم تُحفظ. راجعها واضغط حفظ مرة أخرى.',existingId:record.id,existingVersion:record.version},{status:409});
 const createKey=kind==='activity'&&!body.id&&body.createKey?z.string().uuid().parse(body.createKey):null;
 if(createKey){const existing=c.all.find(r=>r.id==='visit-'+createKey);if(existing){if(!c.visible.some(r=>r.id===existing.id))throw new CRMError('السجل غير متاح',404);return replayReply(existing,'_creationRequest');}}
 const projectedOld=body.id?(serviceCustomerEdit?c.regionalRecords.find(r=>r.id===body.id&&r.kind==='customer'&&r.branch===c.me.branch):c.visible.find(r=>r.id===body.id&&r.kind===kind)):undefined;
 const old=projectedOld?c.all.find(r=>r.id===projectedOld.id):null;
 if(body.id&&!old)throw new CRMError('السجل غير موجود أو ليس لديك صلاحية',404);
 // A delete is decided by its «حذف» cell below and its scope by recordDeleteGuard (never wider than editing the record).
 if(old&&!repCustomerEdit&&!repMachineSave&&body.action!=='delete')requireRecordEdit(c.me);
 if(old&&clockAction&&((clockAction==='start'&&old.data.startedAt)||(clockAction==='finish'&&old.data.endedAt)))return replayReply(old,clockAction==='start'?'_startRequest':'_finishRequest');
 if(old&&serviceHistoryLocked(old,c)&&!(c.me.role==='admin'&&body.action==='delete'))throw new CRMError('سجل هذا الطلب محفوظ بعد فتح طلب أحدث للعميل. سجّل المتابعة في الطلب الحالي.',409);
 if(old&&body.version!==old.version)throw new CRMError('تغيّر السجل بواسطة مستخدم آخر. حدّث الصفحة ثم أعد التعديل.',409);
 // «الصلاحيات» (lib/permissions.ts): the cell of this save or delete, after a replay has answered (a retry of what was saved before the
 // switch went off gets its receipt) and after the role's own checks above.
 const cell=crmCell(kind,body.action==='delete'?'delete':old?'edit':'add',old||{kind,data:bodyData});if(cell)requireCell(c.me,cell[0],cell[1]);
 if(body.action==='delete'){
  if(!old)throw new CRMError('حدد سجلًا');
  // An ERP code mapping to a deleted customer gives nobody anything; it goes with the customer, in the same transaction and in its audit
  // entry (the ERP import writes mappings and no screen removes one). The gate below refuses the delete if another appears meanwhile.
  const codeMappings=old.kind==='customer'?(await c.db.prepare('SELECT code_key FROM crm_customer_code_mappings WHERE customer_id=? ORDER BY code_key').bind(old.id).all<{code_key:string}>()).results.map(row=>row.code_key):[];
  if(old.kind==='customer'&&c.serviceCases.some(s=>s.customerId===old.id))throw new CRMError('لا يمكن حذف عميل له سجل خدمة عملاء');
  if(old.kind==='customer'&&await c.db.prepare('SELECT id FROM crm_sales WHERE customer_id=? LIMIT 1').bind(old.id).first())throw new CRMError('لا يمكن حذف عميل له مبيعات مسجلة');
  if(old.kind==='customer'&&await c.db.prepare('SELECT id FROM crm_journey_stops WHERE customer_id=? LIMIT 1').bind(old.id).first())throw new CRMError('لا يمكن حذف عميل له سجل خط سير محفوظ',409);
  if(c.all.some(r=>r.parentId===old.id||r.data.requestId===old.id||r.data.sourceId===old.id))throw new CRMError('يوجد سجلات مرتبطة. احذفها قبل حذف هذا السجل.');
  const permission=recordDeleteGuard(c,old);
  // The receipt gates every statement in the same transaction. Capture evidence before
  // deleting, and block source-followup races instead of leaving orphaned follow-ups.
  const receipt=crypto.randomUUID(),gate="EXISTS (SELECT 1 FROM crm_audit WHERE id=?)";
  // «المحذوفات» (lib/trash-server.ts): the entry also keeps what a restoration needs and the rows below lose (journey links, visit-plan
  // pointers, a customer's Yourrest number and ERP aliases), read in this same statement; and the customer it belonged to, for the list.
  const capture=deleteCapture(old),root=rootCustomer(c.all,old);
  const result=await c.db.batch([
   c.db.prepare(`INSERT INTO crm_audit (id,record_id,actor,action,detail,created_at) SELECT ?,?,?,?,${capture.sql},? WHERE EXISTS (SELECT 1 FROM crm_records WHERE id=? AND version=? AND NOT EXISTS (SELECT 1 FROM crm_records child WHERE child.parent_id=crm_records.id OR json_extract(child.data,'$.requestId')=crm_records.id OR json_extract(child.data,'$.sourceId')=crm_records.id) AND NOT EXISTS (SELECT 1 FROM crm_journey_stops journey WHERE journey.customer_id=crm_records.id) AND NOT EXISTS (SELECT 1 FROM crm_customer_code_mappings identity WHERE identity.customer_id=crm_records.id AND identity.code_key NOT IN (SELECT value FROM json_each(?)))) AND ${permission.sql}`).bind(receipt,old.id,c.me.name,'حذف',JSON.stringify({kind,deletedBy:c.me.id,record:old,...(codeMappings.length?{codeMappings}:{}),...(root?{customer:{id:root.id,name:String(root.data.name||''),region:String(root.data.region||'')}}:{})}),...capture.args,now,old.id,old.version,JSON.stringify(codeMappings),...permission.args),
   c.db.prepare(`UPDATE crm_records SET data=json_remove(data,'$._visitPlan'),version=version+1,updated_at=? WHERE json_extract(data,'$._visitPlan.visitId')=? AND ${gate}`).bind(now,old.id,receipt),
   c.db.prepare(`UPDATE crm_records SET data=json_remove(data,'$._stageVisitId'),version=version+1,updated_at=? WHERE json_extract(data,'$._stageVisitId')=? AND ${gate}`).bind(now,old.id,receipt),
   ...(old.data.serviceCaseId?[c.db.prepare(`UPDATE crm_records SET version=version+1,updated_at=? WHERE id=(SELECT customer_id FROM crm_service_cases WHERE id=?) AND ${gate}`).bind(now,old.data.serviceCaseId,receipt)]:[]),
   ...(codeMappings.length?[c.db.prepare(`DELETE FROM crm_customer_code_mappings WHERE customer_id=? AND ${gate}`).bind(old.id,receipt)]:[]),
   // The products application's customer list (lib/mold-customers-server.ts, MOLD_CUSTOMERS_REMOVED): the deleted customer's Yourrest
   // number, name, address and city, read before the delete, so the next send carries it as active:false (the products contract).
   ...(old.kind==='customer'?[c.db.prepare(`INSERT INTO crm_audit (id,record_id,actor,action,detail,created_at) SELECT ?,'mold-customers','system','mold-customers:removed',json_object('crmNumber',n.number,'name',json_extract(r.data,'$.name'),'address',json_extract(r.data,'$.address'),'city',json_extract(r.data,'$.city')),? FROM crm_records r JOIN crm_customer_numbers n ON n.customer_id=r.id WHERE r.id=? AND ${gate}`).bind(crypto.randomUUID(),now,old.id,receipt)]:[]),
   c.db.prepare(`DELETE FROM crm_records WHERE id=? AND version=? AND ${gate}`).bind(old.id,old.version,receipt)
  ]);if(result[0].meta.changes!==1)throw new CRMError('تغيّر السجل أو تمت إضافة سجلات مرتبطة. حدّث البيانات وراجعها قبل الحذف.',409);return Response.json({ok:true});
 }
 if(body.action!=='save')throw new CRMError('عملية غير صحيحة');
 if(kind==='activity')requireLegacyVisit(body.data,old||undefined);
 if((repCustomerEdit||serviceCustomerEdit)&&old&&(bodyData?.assignedTo!==undefined&&bodyData.assignedTo!==old.assignedTo||bodyData?.branch!==undefined&&bodyData.branch!==old.branch))throw new CRMError('لا يمكنك تغيير مسؤول العميل أو فرعه',403);
 if(repMachineSave){const owner=old?old.assignedTo:c.all.find(r=>r.id===body.parentId&&r.kind==='customer')?.assignedTo;if(owner!==c.me.id)throw new CRMError('ماكينات العميل يسجّلها مسؤوله فقط',403);}
 const input=repCustomerCreate&&bodyData?{...bodyData,assignedTo:c.me.id,branch:c.me.branch}:body.data,inputData=isRecord(input)?input:undefined;
 // Existing routing is canonical on the record, including legacy blank assignees.
 // Do not force a detail correction to choose a new owner or silently repair one.
 const retainCustomerRouting=kind==='customer'&&!!old&&(inputData?.assignedTo===undefined||inputData.assignedTo===old.assignedTo)&&(inputData?.branch===undefined||inputData.branch===old.branch);
 const schema=retainCustomerRouting?schemas.customer.omit({assignedTo:true,branch:true}):schemas[kind];
 const parsed=schema.safeParse(input);if(!parsed.success)throw new CRMError(parsed.error.issues.map(x=>x.message).join(' • '));const data:any=parsed.data;
 if(retainCustomerRouting){data.assignedTo=old!.assignedTo;data.branch=old!.branch;}
 Object.assign(data,offlineEvidence(offline,old?.data));
 const requestedParent=body.parentId?c.visible.find(r=>r.id===body.parentId):undefined;
 const attachLegacyMachine=!!old&&kind==='opportunity'&&c.visible.some(r=>r.id===old.parentId&&r.kind==='customer')&&requestedParent?.kind==='factory'&&requestedParent.parentId===old.parentId;
 const parentId=attachLegacyMachine?requestedParent!.id:old?.parentId||body.parentId||null;
 if(old&&body.parentId&&body.parentId!==old.parentId&&!attachLegacyMachine&&body.parentId!==projectedOld?.parentId)throw new CRMError('لا يمكن تغيير ارتباط السجل بعد إنشائه');
 const parentVisible=!!parentId&&c.visible.some(r=>r.id===parentId);
 // Own historical entries retain their original link even when its author's scope has changed.
 const parent=parentId&&(parentVisible||old&&old.parentId===parentId)?c.all.find(r=>r.id===parentId):null;
 const expected={factory:'customer',opportunity:'factory',activity:'opportunity',quote:'opportunity'};
 // A quotation imported from ERP (lib/erp-quotes-server.ts, data._erp) sits directly under its customer: edited here like any quote,
 // it keeps its customer, its representative and branch, its ERP marker and number; it is never created here.
 const erpQuote=kind==='quote'&&!!old?.data?._erp&&parent?.kind==='customer';
 if(kind!=='customer'&&!erpQuote&&(!parent||(kind==='activity'?!['customer','opportunity'].includes(parent.kind):kind==='opportunity'?!['customer','factory'].includes(parent.kind):parent.kind!==expected[kind])))throw new CRMError('حدد السجل المرتبط أولًا');
 let assignedTo=erpQuote?old!.assignedTo:parent?.assignedTo||c.me.id,branch=erpQuote?old!.branch:parent?.branch||c.me.branch,customerRoutingChanged=false,moveRequest=false;
 let takenCodeKey='';
 if(kind==='customer'){
  if(old&&activeServiceCase(old.id,c)&&(data.assignedTo!==old.assignedTo||data.branch!==old.branch||data.region!==(old.data.region||'')))throw new CRMError('تغيير مسؤول العميل يتم من تكليف خدمة العملاء أثناء وجود طلب مفتوح',403);
  if(!memberCanAccessRegion(c.me,data.region))throw new CRMError('لا يمكنك إنشاء أو نقل عميل خارج منطقتك المسموح بها',403);
  // The ERP code is read-only here for everyone, the administrator too (the owner, 2026-11-12: «الغى امكانية تعديل كود erp لاى حد حتى مدير
  // النظام»): only the ERP customers import (lib/erp-customers-server.ts) writes it. A new customer has none; an edit keeps the stored one
  // exactly (a code sent in another spelling of the same key, Arabic digits or spaces, is the same code; a page that sends none keeps it);
  // any other value, an emptied code included, is refused. Trash restores (lib/trash-server.ts) put the code back as history, apart.
  const sentCode=inputData?.code;
  if(old){if(sentCode!==undefined&&sentCode!==null&&customerCodeKey(sentCode)!==customerCodeKey(old.data.code))throw new CRMError(ERP_CODE_LOCKED,403);if(old.data.code===undefined)delete data.code;else data.code=old.data.code;}
  else{if(customerCodeKey(sentCode))throw new CRMError(ERP_CODE_LOCKED,403);data.code='';}
  // A customer's ERP code is its own (the owner, 2026-11-12): a code typed or changed here that another customer carries NOW is refused,
  // naming the code (never the other customer, who may be outside the reader's regions). Every customer counts (c.all holds them all).
  // A code another customer only had before is free: it matches nothing. A save that keeps the code is never refused, so an older
  // duplicate can still be edited (the ERP quotations import asks the administrator to choose for it). The commit re-checks it below.
  takenCodeKey=customerCodeKey(data.code);
  if(!takenCodeKey||takenCodeKey===customerCodeKey(old?.data.code))takenCodeKey='';
  else if(c.all.some(row=>row.kind==='customer'&&row.id!==old?.id&&row.id!==genericId&&customerCodeKey(row.data.code)===takenCodeKey))throw new CRMError(erpCodeTaken(String(data.code).trim()));
  const locationError=prepareCustomerLocation(data,old?.data);if(locationError)throw new CRMError(locationError);
  if(old&&bodyData?.shortAddress===undefined)data.shortAddress=old.data.shortAddress||'';
  // «نوع العميل» (2026-11-11): a page opened before the field existed sends no customerKind; the stored one stays as it was.
  if(old&&inputData?.customerKind===undefined){if(typeof old.data.customerKind==='string')data.customerKind=old.data.customerKind;else delete data.customerKind;}
  // erpCreatedAt and erpRep come from the ERP customers file only (lib/erp-customer-extras.ts): the form keeps them as they are.
  if(old){for(const key of ['sourceFile','sourceRow','sourceKey','sourceHash','_visitPlan','_stageVisitId','_createdBy','_locationFromVisit','erpCreatedAt','erpRep'])data[key]=old.data[key];}
  else {for(const key of ['sourceFile','sourceRow','sourceKey','sourceHash','_visitPlan','_stageVisitId'])delete data[key];data._createdBy=c.me.id;}
  // The note that the place came from a visit belongs to that point: a point someone else sets drops it.
  if(old?.data._locationFromVisit&&(Math.abs((data.latitude??NaN)-(old.data.latitude??NaN))>0.000001||Math.abs((data.longitude??NaN)-(old.data.longitude??NaN))>0.000001))delete data._locationFromVisit;
  if(!canManage){data.assignedTo=old?old.assignedTo:c.me.id;data.branch=old?old.branch:c.me.branch;}
  customerRoutingChanged=!old||data.assignedTo!==old.assignedTo||data.branch!==old.branch||data.region!==(old.data.region||'');
  if(customerRoutingChanged){
   const routing=schemas.customer.pick({assignedTo:true,branch:true}).safeParse(data);if(!routing.success)throw new CRMError(routing.error.issues.map(x=>x.message).join(' • '));
   if(!c.members.find(m=>m.id===data.assignedTo&&m.active&&(['admin','manager','supervisor'].includes(m.role)||isFieldRole(m.role)||old?.assignedTo===m.id||serviceCustomerCreate&&m.id===c.me.id)))throw new CRMError('حدد المندوب المسؤول');
   const member=c.members.find(m=>m.id===data.assignedTo)!;
   // A marketing officer's change of region that the customer's representative does not cover (the owner, 2026-12-02): refused as before,
   // saying a move request may be sent (extra.moveRequest); sent with `moveRequest`, it goes to the sales manager, whose approval chooses a
   // representative who covers it (lib/customer-edit-requests-server.ts). Never for anyone else, never inside an approval.
   if(!memberCanAccessRegion(member,data.region)){
    const mayMove=!!old&&body.action==='save'&&!approval&&isMarketingRole(c.me.role)&&data.assignedTo===old.assignedTo&&data.branch===old.branch&&data.region!==(old.data.region||'');
    if(!mayMove||body.moveRequest!==true)throw new CRMError('منطقة العميل لا تطابق صلاحية المندوب المسؤول',400,mayMove?{moveRequest:true}:undefined);
    moveRequest=true;
   }if(regionScope(c.me)!=='all'&&!c.regionalMembers.some(m=>m.id===member.id))throw new CRMError('المندوب خارج نطاق منطقتك',403);if(!['admin','manager'].includes(member.role)&&member.branch!==data.branch)throw new CRMError('فرع يورست المسؤول عن المصنع يجب أن يطابق فرع المندوب');
  }
  assignedTo=data.assignedTo;branch=data.branch;
  // The classifications (lib/customer-classification.ts, the owner, 2026-11-18, as he corrected them the same day). The retired three
  // (opportunityGrade, gradeNotes, factorySize: the grade is the opportunity's «قوة الفرصة» now and the size is computed) are carried
  // exactly as stored, whatever the save sends (nothing shows or edits them). «اهتمام العميل»: a save that does not carry it keeps the
  // stored one; a change is refused unless the member may classify this customer (lib/access.ts canClassifyCustomer: the marketing officer
  // for their branch, the supervisor for their team, the sales manager and the administrator), within their regions (checked above). A
  // representative's or customer service's save never changes it, so their requests never carry it; a supervisor's change waits in their
  // request as the rest.
  carryRetiredClassification(data,old?.data);
  keepAbsentClassification(data,inputData,old?.data);
  // «الطاقة الإنتاجية والاحتياج» (lib/customer-capacity.ts, 2026-11-21): a save that does not carry one of the three entered fields (a page or a
  // device queue of the release before) keeps the stored value; an empty one removes it.
  keepAbsentCapacity(data,inputData,old?.data);
  // «المسؤولون» (lib/customer-contacts.ts, 2026-11-21): the roles and the contacts beyond the second, kept when a save does not carry them;
  // a second left empty with others after it takes the first of them.
  keepAbsentContacts(data,inputData,old?.data);
  // «عدد الماكينات» and «أنواع الماكينات» typed in the form (2026-11-26): a save that changes them marks them as what the card shows; one that
  // does not keeps the stored mark (lib/customer-capacity.ts markEnteredMachines). A page never sets the mark itself.
  markEnteredMachines(data,old?.data,now);
  if(changedClassification(old?.data,data).length&&!canClassifyCustomer({kind:'customer',assignedTo:data.assignedTo,branch:data.branch},c.members,c.me))throw new CRMError(CLASSIFICATION_REFUSED,403);
 }
 if(kind==='factory'){
  // The machine's place in the factory and its number are no longer asked for: what an earlier save recorded stays as it was, and a new machine has neither.
  for(const key of ['sourceMachineTypes','sourceMachineCount','sourceFile','sourceRow','sourceKey','sourceHash','machineSerial','location']){if(old&&old.data[key]!==undefined)data[key]=old.data[key];else delete data[key];}
 }
 if(kind==='opportunity'){preserveRequestResponsible(data,old||undefined);validateFollowup(data,old||undefined,parent!,c,now);}
 if(kind==='opportunity'||kind==='quote'){data.performedBy=old?recordAuthorId(old,c.members)||'':c.me.id;data.recordedByEmail=old?old.data.recordedByEmail||'':c.user.email.toLowerCase();}

 const syncFollowup=kind==='activity'&&parentVisible&&!!parent&&isOpen(parent)&&clockAction!=='start'&&(body.syncFollowup===true||(!old&&body.syncFollowup!==false));
 if(kind==='activity'){
  const serviceCustomer=parent?.kind==='customer'?parent:c.all.find(r=>r.id===parent?.parentId&&r.kind==='customer');const service=serviceCustomer&&activeServiceCase(serviceCustomer.id,c);if(old?.data.serviceCaseId)data.serviceCaseId=old.data.serviceCaseId;else if(!old&&service?.status==='assigned')data.serviceCaseId=service.id;
  for(const field of ['_creationRequest','_startRequest','_finishRequest'])if(old?.data[field])data[field]=old.data[field];
  if(!old)data._creationRequest=requestFingerprint;
  if(clockAction)data[clockAction==='start'?'_startRequest':'_finishRequest']=requestFingerprint;
  prepareContactEvidence(data,c,now,clockAction,old||undefined);
  // The older entry point holds to the same place rule as the visits page: no route around it for a representative.
  if(!old&&serviceCustomer){const place=await enforceVisitPlace(c,serviceCustomer,data,{stop:null,now,memberId:c.me.id});if(place.distance!==null)data.placeDistance=Math.round(place.distance);if(place.outside)data.placeOutside=true;}
  if(old)for(const key of ['placeDistance','placeOutside'])if(old.data[key]!==undefined)data[key]=old.data[key];
  if(syncFollowup&&(!data.nextAction||!data.nextDate))throw new CRMError('حدد الإجراء القادم وموعد متابعة العميل');
 }

 if(kind==='quote'){
  if(erpQuote)data._erp=old!.data._erp;
  else if(parent?.data.technicalStatus!=='approved')throw new CRMError('يجب اعتماد مواصفات القالب فنيًا قبل إنشاء عرض السعر');
  data.number=old?.data.number||`YR-${today().slice(0,4)}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;Object.assign(data,quoteTotals(data.items,data.discount,data.taxRate));
 }
 // A marketing officer's correction of another branch's customer (in their regions) waits as a representative's (lib/customer-edit-requests.ts
 // marketingCorrectionWaits), gated as a representative's is: the member as they are and the customer at the version they read (accessGuard).
 // Their own branch's corrections are written directly (marketingCustomerGuard), a change of region included since 2026-11-28: the new region
 // was checked above against their own regions and against the customer's representative, whom they never change.
 const marketingWaits=kind==='customer'&&!!old&&body.action==='save'&&!approval&&marketingCorrectionWaits(c.me,old);
 // «الطاقة الإنتاجية والاحتياج» (lib/customer-capacity.ts, the owner, 2026-11-21): a representative's or a marketing officer's correction that
 // would wait, but changes only the three entered fields (what a request would hold: customerEditProposal) of a customer assigned to them, is
 // written directly: the stored customer with those three fields over it and nothing else of the save, gated as their correction is (the
 // member as they are, the customer at the version read: accessGuard) and on the customer being still theirs at the commit.
 const capacityDirect=kind==='customer'&&!!old&&body.action==='save'&&!approval&&(proposesCustomerEdit(c.me.role)||marketingWaits)&&capacityEditIsDirect(c.me,old,customerEditProposal(old.data,data).fields);
 if(capacityDirect){const stored={...old!.data};for(const key of CUSTOMER_DECORATIONS)delete stored[key];const next=withCapacityOnly(stored,data);for(const key of Object.keys(data))delete data[key];Object.assign(data,next);}
 const capacityGuard=()=>{const guard=accessGuard(c,old);guard.sql+=" AND EXISTS (SELECT 1 FROM crm_records WHERE id=? AND kind='customer' AND assigned_to=?)";guard.args.push(old!.id,c.me.id);return guard;};
 const permission=capacityDirect?capacityGuard():marketingWaits?accessGuard(c,old):kind==='customer'&&old&&(!customerRoutingChanged||serviceCustomerEdit)?customerDetailMutationGuard(c,old):['customer','factory'].includes(kind)&&(old||parent)?masterMutationGuard(c,(old||parent)!):old?recordEditGuard(c,old):accessGuard(c,parent);if(kind==='customer'&&customerRoutingChanged){const assignee=c.members.find(m=>m.id===assignedTo)!;permission.sql+=' AND EXISTS (SELECT 1 FROM crm_members WHERE id=? AND active=1 AND region_scope=? AND role=? AND branch=?)';permission.args.push(assignee.id,regionScope(assignee),assignee.role,assignee.branch);}
 // The ERP code checked above, again at the commit: no other customer took it meanwhile (the plain spelling: upper case, no spaces around).
 if(takenCodeKey){permission.sql+=" AND NOT EXISTS (SELECT 1 FROM crm_records WHERE kind='customer' AND id<>? AND upper(trim(CAST(json_extract(data,'$.code') AS TEXT)))=?)";permission.args.push(old?.id||genericId,takenCodeKey);}
 // «طلبات تعديل بيانات العميل» (the owner, 2026-11-15): a representative's, a supervisor's or customer service's correction of a customer
 // has passed every check of a direct edit as that member; only the write waits, as a request (lib/customer-edit-requests-server.ts),
 // gated by this same commit guard. The administrator and the sales manager write directly, and approve requests (approval).
 if(kind==='customer'&&old&&body.action==='save'&&!approval&&!capacityDirect&&(proposesCustomerEdit(c.me.role)||marketingWaits||moveRequest))return await proposeCustomerEdit(c,{old,data,key:body.editKey,permission,now,reassign:moveRequest});
 if(approval){if(kind!=='customer'||!old)throw new CRMError('عملية غير صحيحة');permission.sql+=' AND '+approval.guard.sql;permission.args.push(...approval.guard.args);}
 // ERP source references may belong to several factories. The immutable CRM
 // number is allocated by the database; ambiguous ERP identities require review.
 if(syncFollowup){const parentPermission=accessGuard(c,parent);permission.sql+=' AND '+parentPermission.sql;permission.args.push(...parentPermission.args);}
 const id=old?.id||genericId||(createKey?'visit-'+createKey:crypto.randomUUID());const stmts=[];
 if(old){const lockParent=syncFollowup||attachLegacyMachine||kind==='quote';const lock=lockParent?' AND EXISTS (SELECT 1 FROM crm_records parent WHERE parent.id=? AND parent.version=? AND parent.assigned_to=? AND parent.branch=?)':'';stmts.push(c.db.prepare('UPDATE crm_records SET data=?,assigned_to=?,branch=?,parent_id=?,updated_at=?,version=version+1,mutation_id=? WHERE id=? AND version=?'+lock+' AND '+permission.sql).bind(JSON.stringify(data),assignedTo,branch,parentId,now,mutation,id,old.version,...(lockParent?[parent!.id,parent!.version,parent!.assignedTo,parent!.branch]:[]),...permission.args));}
 else if(parent)stmts.push(c.db.prepare((createKey||genericCreateKey?'INSERT OR IGNORE':'INSERT')+' INTO crm_records (id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) SELECT ?,?,?,?,?,?,?,?,1,? WHERE EXISTS (SELECT 1 FROM crm_records WHERE id=? AND version=? AND assigned_to=? AND branch=?) AND '+permission.sql).bind(id,kind,parentId,assignedTo,branch,JSON.stringify(data),now,now,mutation,parent.id,parent.version,parent.assignedTo,parent.branch,...permission.args));
 else stmts.push(c.db.prepare((genericCreateKey?'INSERT OR IGNORE':'INSERT')+' INTO crm_records (id,kind,parent_id,assigned_to,branch,data,created_at,updated_at,version,mutation_id) SELECT ?,?,?,?,?,?,?,?,1,? WHERE '+permission.sql).bind(id,kind,parentId,assignedTo,branch,JSON.stringify(data),now,now,mutation,...permission.args));
 const gate='EXISTS (SELECT 1 FROM crm_records WHERE id=? AND version=? AND mutation_id=?)';const revision=old?old.version+1:1;
 if(kind==='activity'){
  stmts.push(c.db.prepare(`INSERT INTO crm_visit_numbers (record_id) SELECT ? WHERE ${gate} AND NOT EXISTS (SELECT 1 FROM crm_visit_numbers WHERE record_id=?)`).bind(id,id,revision,mutation,id));
  stmts.push(c.db.prepare(`UPDATE crm_records SET data=json_set(data,'$.visitNumber',(SELECT number FROM crm_visit_numbers WHERE record_id=?)) WHERE id=? AND ${gate}`).bind(id,id,id,revision,mutation));
 }

 if(kind==='customer'&&old&&(old.assignedTo!==assignedTo||old.branch!==branch)){
  stmts.push(c.db.prepare(`WITH RECURSIVE descendants(id) AS (SELECT id FROM crm_records WHERE parent_id=? UNION ALL SELECT r.id FROM crm_records r JOIN descendants d ON r.parent_id=d.id) UPDATE crm_records SET assigned_to=?,branch=?,updated_at=?,version=version+1 WHERE id IN (SELECT id FROM descendants) AND ${gate}`).bind(id,assignedTo,branch,now,id,revision,mutation));
 }
 if(kind==='factory'&&old&&['machineBrand','machineModel','machineType','modelCondition','bushingCondition','boardDimensions','quantity','name'].some(k=>old.data[k]!==data[k])){
  stmts.push(c.db.prepare(`UPDATE crm_records SET data=json_set(data,'$.technicalStatus','pending','$.technicalBy','','$.technicalAt','','$.stage',CASE WHEN json_extract(data,'$.stage') IN ('quoted','negotiation') THEN 'technical' ELSE json_extract(data,'$.stage') END),updated_at=?,version=version+1 WHERE parent_id=? AND kind='opportunity' AND json_extract(data,'$.stage') NOT IN ('won','lost') AND ${gate}`).bind(now,id,id,revision,mutation));
 }
 if(syncFollowup)stmts.push(c.db.prepare(`UPDATE crm_records SET data=json_set(data,'$.nextAction',?,'$.nextDate',?),updated_at=?,version=version+1 WHERE id=? AND version=? AND json_extract(data,'$.stage') NOT IN ('won','lost') AND ${gate}`).bind(data.nextAction,data.nextDate,now,parent!.id,parent!.version,id,revision,mutation));
 // A marketing officer's direct correction of a customer is recorded with what it changed, before and after (review of 2026-11-18): the
 // customer's history reads it as a request's changes (customer-edit-requests-server.ts customerEditHistoryEntry).
 // A direct update of «الطاقة الإنتاجية والاحتياج» (capacityDirect) is recorded the same way, as CAPACITY_EDIT.
 const direct=kind==='customer'&&!!old&&!approval&&(isMarketingRole(c.me.role)||capacityDirect);
 const detail=direct?JSON.stringify({v:1,by:c.me.id,customerName:String(data.name||''),...customerEditProposal(old!.data,data)} satisfies CustomerEditDirect):kind==='opportunity'?`${data.moldType} • ${data.stage}`:data.name||data.summary||data.number||kind;
 stmts.push(c.db.prepare(`INSERT INTO crm_audit (id,record_id,actor,action,detail,created_at) SELECT ?,?,?,?,?,? WHERE ${gate}`).bind(crypto.randomUUID(),id,c.me.name,capacityDirect?CAPACITY_EDIT:direct?DIRECT_EDIT:old?'تعديل':'إضافة',detail,now,id,revision,mutation));
 if(genericCreateKey)stmts.push(c.db.prepare(`INSERT INTO crm_audit (id,record_id,actor,action,detail,created_at) SELECT ?,?,?,?,?,? WHERE ${gate}`).bind(genericReceiptId,id,c.me.name,'crm-create-receipt',genericFingerprint,now,id,revision,mutation));
 if(approval)stmts.push(...approval.statements(gate,[id,revision,mutation],now));
 const result=await c.db.batch(stmts);if(result[0].meta.changes!==1&&approval)await approval.refused();if(result[0].meta.changes!==1&&genericCreateKey){const repeated=await replayCreate();if(repeated)return repeated;}if(result[0].meta.changes!==1&&createKey){const replay=await c.db.prepare("SELECT id,data,version FROM crm_records WHERE id=? AND kind='activity' AND parent_id=? AND json_extract(data,'$.performedBy')=?").bind(id,parentId,c.me.id).first<{id:string;data:string;version:number}>();if(replay)return replayReply({...replay,data:JSON.parse(String(replay.data))},'_creationRequest');}if(result[0].meta.changes!==1)throw new CRMError('تم تحديث السجل بالتزامن. أعد تحميل البيانات.',409);
 if(approval)return Response.json({ok:true,id:approval.requestId,status:'approved',customerId:id});
 return Response.json({ok:true,id});
}
