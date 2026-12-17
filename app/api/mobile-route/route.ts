import {z} from 'zod';
import {context,checkOrigin,replyError,readJsonBody,CRMError,accessGuard,requireSalesRole} from '@/lib/crm-server';
import {isRegionScope,regionScope} from '@/lib/regions';
import {journeyDate,applyJourneyPoint,journeyGap,closeJourney,closeJourneyAtWindowEnd,type JourneyStop} from '@/lib/journeys';
import {activeJourney,ownJourney,canReadJourney,journeyGuard,journeyLinkedTimingStatement,journeyColumns,decodeJourney,type JourneyRow} from '@/lib/journeys-server';
import {mobileDayExpiry,mobileDayStart,mobileReplayableStop,replayMobileInterruptedStop,mobilePublicDay,mobileApplyPoint,mobileGap,mobileDayHeardAt,type MobileRoutePoint,type MobileRouteStoredDay} from '@/lib/mobile-route';
import {mobileContext,mobileColumns,decodeMobileDay,mobileData,ownMobileDay,ownHeldMobileDay,mobileGuard,mobileDayQuiet,type MobileDayRow} from '@/lib/mobile-route-server';
import {trackingWindowOpen,trackingWindowEnd,trackingWindowStatus,trackingWorkingDay} from '@/lib/tracking-window';
import {isFieldRole,trackingRole} from '@/lib/roles';
export const dynamic='force-dynamic';
const identifier=z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/),iso=z.string().datetime({offset:true});
const pointSchema=z.object({id:identifier,capturedAt:iso,latitude:z.number().finite().min(-90).max(90),longitude:z.number().finite().min(-180).max(180),accuracy:z.number().finite().min(0).max(10000),stopId:identifier.nullable()}).strict().refine(p=>p.latitude!==0||p.longitude!==0,'إحداثيات غير صالحة');
async function response(c:Awaited<ReturnType<typeof context>>,day:MobileRouteStoredDay|null,now:string,extra:Record<string,unknown>={}){const active=await activeJourney(c,now);return Response.json({memberId:c.me.id,memberRole:trackingRole(c.me.role),regionScope:regionScope(c.me),day:day?mobilePublicDay(day,now):null,activeStop:active&&!active.closedAt?active:null,serverTime:now,trackingWindow:trackingWindowStatus(now),...extra},{headers:{'Cache-Control':'no-store'}});}
/** App 1.0.16: evidence the phone held when this account's region scope or role changed (ContinuousRouteStore.holdForChangedAccount).
 * It goes to a closed day of the scope it was captured with, never relabeled to the current scope (which the ordinary begin refuses
 * below), and only for a scope this account already has a route day of: a held day cannot invent a territory. It opens no day, closes
 * none and touches no other day; its points are stored without a customer binding (route evidence only). */
async function heldBegin(c:Awaited<ReturnType<typeof context>>,body:Record<string,unknown>,requestedDate:string,today:string,deviceId:string,now:string){
 const scope=z.string().max(200).parse(body.regionScope);
 if(!isRegionScope(scope))throw new CRMError('منطقة النقاط المحفوظة على الجهاز غير صحيحة',400);
 if(body.continuous!==true)throw new CRMError('النقاط المحفوظة من منطقة سابقة تُرفع من تسجيل خط السير المستمر فقط',400);
 if(requestedDate>today)throw new CRMError('وقت بدء التتبع خارج يوم التتبع',400);
 const key=z.string().uuid().parse(body.createKey),id='mobile-'+c.me.id+'-'+key;
 const prior=await c.db.prepare('SELECT '+mobileColumns+' FROM crm_mobile_route_days WHERE id=?').bind(id).first<MobileDayRow>();
 if(prior){const saved=await ownHeldMobileDay(c,id,deviceId);if(saved.regionScope!==scope||saved.date!==requestedDate)throw new CRMError('يوم النقاط المحفوظة على الخادم لا يطابق منطقتها أو تاريخها',409);return response(c,saved,now);}
 if(!trackingWorkingDay(requestedDate))return response(c,null,now);
 // A new held day is made for a past date only: today's evidence of an earlier scope waits for tomorrow, so no held day can sit beside
 // today's day of the current scope (a day the phone already had today is found above by its create key).
 if(requestedDate>=today)throw new CRMError('تُرفع نقاط اليوم من منطقة سابقة غدًا؛ تبقى محفوظة على الجهاز',425);
 if(!await c.db.prepare('SELECT 1 AS found FROM crm_mobile_route_days WHERE member_id=? AND region_scope=? LIMIT 1').bind(c.me.id,scope).first())throw new CRMError('لا يوجد خط سير سابق لهذه المنطقة على حسابك؛ تبقى النقاط محفوظة على الجهاز',403);
 const account=await c.db.prepare('SELECT created_at AS createdAt FROM crm_members WHERE id=?').bind(c.me.id).first<{createdAt:string}>();
 if(!account||!Number.isFinite(Date.parse(account.createdAt)))throw new CRMError('تعذر التحقق من تاريخ إنشاء الحساب',403);
 const accountCreatedAt=new Date(account.createdAt).toISOString();
 if(requestedDate<journeyDate(accountCreatedAt))throw new CRMError('يوم التتبع سابق لإنشاء الحساب',400);
 const captured=body.startedAt===undefined?mobileDayStart(requestedDate):new Date(iso.parse(body.startedAt)).toISOString();
 if(journeyDate(captured)!==requestedDate)throw new CRMError('وقت بدء التتبع خارج يوم التتبع',400);
 // The day spans only the held evidence (the phone sends its first and last capture), inside the day's 06:00 to 18:00.
 const until=body.endedAt===undefined?undefined:new Date(iso.parse(body.endedAt)).toISOString(),expiry=mobileDayExpiry(requestedDate),end=until&&until<expiry?until:expiry;
 const start=[captured,mobileDayStart(requestedDate),accountCreatedAt].sort().at(-1)!;
 if(start>=end)return response(c,null,now);
 const overlap='EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE member_id=? AND date=? AND region_scope=? AND started_at<? AND (ended_at IS NULL OR ended_at>?))';
 if(await c.db.prepare('SELECT '+overlap+' AS clash').bind(c.me.id,requestedDate,scope,end,start).first<{clash:number}>().then(row=>row?.clash))throw new CRMError('توجد فترة تتبع محفوظة لهذه المنطقة في هذا اليوم.',409);
 const day:MobileRouteStoredDay={id,memberId:c.me.id,deviceId,date:requestedDate,regionScope:scope,startedAt:start,endedAt:end,expiresAt:expiry,lastPointAt:null,version:1,gaps:[],trackingWindow:'06-18'},permission=accessGuard(c);
 const saved=await c.db.prepare(`INSERT OR IGNORE INTO crm_mobile_route_days(id,member_id,device_id,date,region_scope,started_at,ended_at,last_point_at,data,version,mutation_id) SELECT ?,?,?,?,?,?,?,NULL,?,1,? WHERE EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE member_id=? AND region_scope=?) AND EXISTS (SELECT 1 FROM crm_members WHERE id=? AND created_at=?) AND NOT ${overlap} AND (SELECT COUNT(*) FROM crm_mobile_route_days WHERE member_id=? AND date=?)<20 AND ${permission.sql}`).bind(id,c.me.id,deviceId,requestedDate,scope,start,end,mobileData(day),crypto.randomUUID(),c.me.id,scope,c.me.id,account.createdAt,c.me.id,requestedDate,scope,end,start,c.me.id,requestedDate,...permission.args).run();
 if(saved.meta.changes!==1)throw new CRMError('تغير يوم التتبع أو صلاحياتك، أو وصلت للحد اليومي. أعد المحاولة.',409);
 return response(c,day,now);
}
// A representative's app refuses to enroll while this answers with another device's day. An open day whose collector has
// gone quiet is therefore not reported to a representative, so a new or reinstalled app can take the day over. Other roles
// (the manual tracker of supervisors and managers) are answered exactly as before.
// Today's open day comes first, whatever the starting times: a phone that takes over a day nobody ever heard starts at the very
// moment that day started and ended (both at 06:00 when both devices enrolled earlier), and by id the other device's ended day
// could come back to the phone for the rest of the day (2026-12-17). Only one day of a member is open at a time.
export async function GET(){try{const c=await mobileContext();requireSalesRole(c.me);const now=new Date().toISOString(),row=await c.db.prepare('SELECT '+mobileColumns+' FROM crm_mobile_route_days WHERE member_id=? AND date=? AND region_scope=? ORDER BY ended_at IS NULL DESC,started_at DESC,id DESC LIMIT 1').bind(c.me.id,journeyDate(now),regionScope(c.me)).first<MobileDayRow>(),day=row?decodeMobileDay(row):null;return response(c,day&&isFieldRole(c.me.role)&&!day.endedAt&&await mobileDayQuiet(c.db,day,now)?null:day,now);}catch(e){return replyError(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);const body=await readJsonBody(req);if(JSON.stringify(body).length>40000)throw new CRMError('حجم بيانات الموقع كبير');const c=await mobileContext(body);requireSalesRole(c.me);const now=new Date().toISOString(),date=journeyDate(now),deviceId=z.string().uuid().parse(body.deviceId),action=z.enum(['begin','samples','end','gap']).parse(body.action),mutation=crypto.randomUUID();
 if(action==='begin'){
  if(body.continuous===true&&!isFieldRole(c.me.role))throw new CRMError('التسجيل المستمر مخصص للمندوبين.',403);
  const requestedDate=body.date===undefined?date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v).parse(body.date),historical=requestedDate<date;
  const capturedStart=body.startedAt===undefined?(body.date===undefined?now:mobileDayStart(requestedDate)):new Date(iso.parse(body.startedAt)).toISOString(),expiry=mobileDayExpiry(requestedDate);
  // Legacy continuous collectors anchor at midnight; retain their eligible daytime
  // queue without creating a collection interval before company hours.
  let start=capturedStart<mobileDayStart(requestedDate)?mobileDayStart(requestedDate):capturedStart;
  if(requestedDate>date||journeyDate(capturedStart)!==requestedDate||Date.parse(capturedStart)>Date.parse(now)+5000&&body.startedAt!==undefined)throw new CRMError('وقت بدء التتبع خارج يوم التتبع',400);
  if(body.held===true)return await heldBegin(c,body,requestedDate,date,deviceId,now);
  // Offline data retains its captured permission scope, rather than being relabeled
  // after an account's territory changes. Legacy current-day clients need no new field.
  if((historical||body.regionScope!==undefined)&&body.regionScope!==regionScope(c.me))throw new CRMError('تغيرت منطقة الحساب. لا يمكن نقل المسار المحفوظ إلى منطقة أخرى.',403);
  const key=z.string().uuid().parse(body.createKey),id='mobile-'+c.me.id+'-'+key,elapsed=now>=expiry;
  // Apply the schedule to the captured day, not the upload day: a Thursday
  // offline queue remains valid on Friday, while explicit Friday begins pause.
  if(!trackingWorkingDay(requestedDate)||start>=expiry||start>now||(!historical&&!trackingWindowOpen(now)&&body.date===undefined))return response(c,null,now);
  const prior=await c.db.prepare('SELECT '+mobileColumns+' FROM crm_mobile_route_days WHERE id=?').bind(id).first<MobileDayRow>();
  if(prior){const saved=await ownMobileDay(c,id,deviceId);if(body.date!==undefined&&saved.date!==requestedDate)throw new CRMError('عملية بدء التتبع محفوظة ليوم مختلف',409);return response(c,saved,now);}
  // Upload delay does not expire captured evidence. A new historical collector
  // can only start during this account's lifetime, never before enrollment.
  // Existing idempotent keys above retain the already-authorized saved interval.
  const account=await c.db.prepare('SELECT created_at AS createdAt FROM crm_members WHERE id=?').bind(c.me.id).first<{createdAt:string}>();
  if(!account||!Number.isFinite(Date.parse(account.createdAt)))throw new CRMError('تعذر التحقق من تاريخ إنشاء الحساب',403);
  const accountCreatedAt=new Date(account.createdAt).toISOString();
  if(requestedDate<journeyDate(accountCreatedAt))throw new CRMError('يوم التتبع سابق لإنشاء الحساب',400);
  if(start<accountCreatedAt)start=accountCreatedAt;
  if(start>=expiry||start>now)return response(c,null,now);
  const currentRaw=await c.db.prepare('SELECT '+mobileColumns+' FROM crm_mobile_route_days WHERE member_id=? AND ended_at IS NULL').bind(c.me.id).first<MobileDayRow>(),current=currentRaw?decodeMobileDay(currentRaw):null;
  // One phone records a representative's day. Another phone takes the day over only once the first has gone quiet (an
  // uninstalled app, a phone left off): the quiet day closes where it was last heard and the new one starts from there.
  let takeover:MobileRouteStoredDay|null=null,takeoverEnd='';
  if(current&&current.date===requestedDate&&current.regionScope===regionScope(c.me)){
   if(current.deviceId===deviceId)return response(c,current,now);
   if(historical||body.continuous!==true||!await mobileDayQuiet(c.db,current,now))throw new CRMError('خط السير يُسجَّل الآن من جهاز آخر على حسابك. يمكن نقله إلى هذا الجهاز بعد أن يتوقف الجهاز الآخر عن الإرسال نصف ساعة.',409);
   takeover=current;takeoverEnd=mobileDayHeardAt(current);if(start<takeoverEnd)start=takeoverEnd;if(start>=expiry||start>now)return response(c,null,now);
  }
  // A late offline day must not close or replace today's already-running collector.
  const sameDate=(await c.db.prepare('SELECT '+mobileColumns+' FROM crm_mobile_route_days WHERE member_id=? AND date=? AND region_scope=? ORDER BY started_at,id').bind(c.me.id,requestedDate,regionScope(c.me)).all<MobileDayRow>()).results.map(decodeMobileDay);
  const covering=sameDate.find(day=>day.deviceId===deviceId&&day.startedAt<=start&&(!day.endedAt||day.endedAt>start));
  if(covering)return response(c,covering,now);
  if(sameDate.some(day=>day.id!==takeover?.id&&(!day.endedAt||day.endedAt>start)))throw new CRMError('توجد فترة تتبع محفوظة لهذا اليوم أو لجهاز آخر.',409);
  const day:MobileRouteStoredDay={id,memberId:c.me.id,deviceId,date:requestedDate,regionScope:regionScope(c.me),startedAt:start,endedAt:elapsed?expiry:null,expiresAt:expiry,lastPointAt:null,version:1,gaps:[],trackingWindow:'06-18'},permission=accessGuard(c),statements=[];
  permission.sql+=' AND EXISTS (SELECT 1 FROM crm_members WHERE id=? AND created_at=?)';permission.args.push(c.me.id,account.createdAt);
  permission.sql+=' AND (SELECT COUNT(*) FROM crm_mobile_route_days WHERE member_id=? AND date=?)<20 AND NOT EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE member_id=? AND date=? AND region_scope=? AND (ended_at IS NULL OR ended_at>?) AND id<>?)';permission.args.push(c.me.id,requestedDate,c.me.id,requestedDate,day.regionScope,start,current&&!historical?current.id:'');
  let rolloverStop:JourneyStop|null=null;
  if(current&&!historical&&current.date<requestedDate){const raw=await c.db.prepare('SELECT '+journeyColumns+' FROM crm_journey_stops WHERE member_id=? AND date=? AND closed_at IS NULL').bind(c.me.id,current.date).first<JourneyRow>();if(raw){const stop=decodeJourney(raw);if(canReadJourney(stop,c)){rolloverStop=stop;const guard=journeyGuard(c,stop);permission.sql+=' AND '+guard.sql+' AND EXISTS (SELECT 1 FROM crm_journey_stops WHERE id=? AND version=?)';permission.args.push(...guard.args,stop.id,stop.version);}}}
  if(current&&!historical)statements.push(c.db.prepare(`UPDATE crm_mobile_route_days SET ended_at=?,version=version+1,mutation_id=? WHERE id=? AND version=? AND ended_at IS NULL AND ${permission.sql}`).bind(takeover?takeoverEnd:current.date<requestedDate?trackingWindowEnd(current.date):now,mutation,current.id,current.version,...permission.args));
  // Dependency snapshots and an overlap predicate guard the entire new interval.
  if(current&&!historical){permission.sql+=' AND EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE id=? AND mutation_id=?)';permission.args.push(current.id,mutation);}
  statements.push(c.db.prepare(`INSERT OR IGNORE INTO crm_mobile_route_days(id,member_id,device_id,date,region_scope,started_at,ended_at,last_point_at,data,version,mutation_id) SELECT ?,?,?,?,?,?,?,NULL,?,1,? WHERE (?=1 OR NOT EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE member_id=? AND ended_at IS NULL)) AND NOT EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE member_id=? AND date=? AND region_scope=? AND (ended_at IS NULL OR ended_at>?)) AND (SELECT COUNT(*) FROM crm_mobile_route_days WHERE member_id=? AND date=?)<20 AND ${permission.sql}`).bind(id,c.me.id,deviceId,requestedDate,day.regionScope,start,day.endedAt,mobileData(day),mutation,Number(historical),c.me.id,c.me.id,requestedDate,day.regionScope,start,c.me.id,requestedDate,...permission.args));
  const insertIndex=statements.length-1;
  if(rolloverStop){const closed=closeJourneyAtWindowEnd(rolloverStop),gate='EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE id=? AND mutation_id=?)',args=[id,mutation];statements.push(c.db.prepare(`UPDATE crm_journey_stops SET state=?,closed_at=?,data=?,version=version+1,mutation_id=? WHERE id=? AND version=? AND ${gate}`).bind(closed.state,closed.closedAt,JSON.stringify(closed.data),mutation,rolloverStop.id,rolloverStop.version,...args),journeyLinkedTimingStatement(c,closed,gate,args,now));}
  const saved=await c.db.batch(statements);if(saved[insertIndex]?.meta.changes!==1)throw new CRMError('تغير يوم التتبع أو صلاحياتك، أو وصلت للحد اليومي. أعد المحاولة.',409);return response(c,day,now);
 }
 // A held request (app 1.0.16) writes to a day of the scope its evidence was captured with; its points and gaps carry no customer binding.
 const held=body.held===true,day=held?await ownHeldMobileDay(c,identifier.parse(body.dayId),deviceId):await ownMobileDay(c,identifier.parse(body.dayId),deviceId),permission=held?accessGuard(c):mobileGuard(c,day);
 if(held&&action==='end')throw new CRMError('يوم النقاط المحفوظة من منطقة سابقة مغلق.',400);
 // Today's day of a former scope is written to only once it is closed (the phone's first day of the new scope closes it): held evidence can
 // never keep a day of a scope the account no longer has running beside today's.
 if(held&&day.regionScope!==regionScope(c.me)&&!day.endedAt&&day.date>=date)throw new CRMError('تُرفع نقاط اليوم من منطقة سابقة بعد بدء اليوم على المنطقة الجديدة أو غدًا؛ تبقى محفوظة على الجهاز',425);
 if(action==='end'&&isFieldRole(c.me.role))throw new CRMError('تسجيل خط السير يعمل تلقائيًا للمندوب ولا يمكن إيقافه يدويًا.',403);
 if(action==='samples'){
  const incoming=z.array(pointSchema).min(1).max(50).parse(body.points).map(point=>held?{...point,stopId:null}:point);if(new Set(incoming.map(p=>p.id)).size!==incoming.length)throw new CRMError('تكرار رقم عينة الموقع');const times=incoming.map(p=>new Date(p.capturedAt).toISOString());if(new Set(times).size!==times.length)throw new CRMError('تكرار وقت عينة الموقع');
  const ignoredIds:string[]=[],placeholders=incoming.map(()=>'?').join(','),existing=(await c.db.prepare(`SELECT point_id AS id,captured_at AS capturedAt,latitude,longitude,accuracy,stop_id AS stopId FROM crm_mobile_route_points WHERE day_id=? AND (point_id IN (${placeholders}) OR captured_at IN (${placeholders}))`).bind(day.id,...incoming.map(p=>p.id),...times).all<MobileRoutePoint>()).results,points:MobileRoutePoint[]=[];
  for(const input of incoming){const point={...input,capturedAt:new Date(input.capturedAt).toISOString(),receivedAt:now},prior=existing.find(p=>p.id===point.id||p.capturedAt===point.capturedAt);if(prior){if(prior.id!==point.id||prior.capturedAt!==point.capturedAt||prior.latitude!==point.latitude||prior.longitude!==point.longitude||prior.accuracy!==point.accuracy||!held&&prior.stopId!==point.stopId)throw new CRMError('عينة الموقع محفوظة ببيانات مختلفة',409);continue;}
   const at=Date.parse(point.capturedAt);if(at>Date.parse(now)+5000||journeyDate(point.capturedAt)!==day.date)throw new CRMError('وقت عينة الموقع خارج يوم التتبع',400);
   if(!trackingWindowOpen(point.capturedAt)){if(point.stopId)await ownJourney(c,point.stopId);ignoredIds.push(point.id);continue;}points.push(point);
  }
  if(!points.length)return response(c,day,now,{acknowledgedIds:incoming.map(p=>p.id),ignoredIds});
  if(day.endedAt&&points.some(p=>p.capturedAt>day.endedAt!)&&await c.db.prepare('SELECT 1 AS moved FROM crm_mobile_route_days WHERE member_id=? AND date=? AND device_id<>? AND started_at>=? LIMIT 1').bind(c.me.id,day.date,deviceId,day.endedAt).first())throw new CRMError('انتقل تسجيل خط السير إلى جهاز آخر على حسابك.',409);
  let next:MobileRouteStoredDay={...day,trackingWindow:'06-18',expiresAt:mobileDayExpiry(day.date)};const originals=new Map<string,JourneyStop>(),updated=new Map<string,JourneyStop>(),stopPoints=new Map<string,MobileRoutePoint[]>();
  for(const point of points){const at=Date.parse(point.capturedAt);if(at>Date.parse(now)+5000||at<Date.parse(day.startedAt)||at>=Date.parse(day.expiresAt)||day.endedAt&&at>Date.parse(day.endedAt)||journeyDate(point.capturedAt)!==day.date)throw new CRMError('وقت عينة الموقع خارج يوم التتبع',400);if(next.lastPointAt&&at<=Date.parse(next.lastPointAt))throw new CRMError('عينات الموقع غير مرتبة. أعد إرسال العينات بالترتيب.',409);
   if(point.stopId){let stop=updated.get(point.stopId);if(!stop){stop=await ownJourney(c,point.stopId);if(stop.date!==day.date||at<Date.parse(stop.selectedAt))throw new CRMError('عينة الموقع لا تتبع وقت اختيار العميل',400);originals.set(stop.id,stop);updated.set(stop.id,stop);}if(!stop.closedAt||mobileReplayableStop(stop)&&point.capturedAt<=stop.closedAt){if(stop.data.lastPoint&&at<=Date.parse(stop.data.lastPoint.capturedAt))throw new CRMError('توجد عينات أحدث لهذا العميل. أوقف جامع الموقع المكرر.',409);if(!stop.closedAt)stop=applyJourneyPoint(stop,point);updated.set(stop.id,stop);const list=stopPoints.get(stop.id)||[];list.push(point);stopPoints.set(stop.id,list);}}
   next=mobileApplyPoint(next,point);
  }
  for(const [stopId,accepted] of stopPoints){const original=originals.get(stopId)!;if(mobileReplayableStop(original)){const previous=(await c.db.prepare('SELECT point_id AS id,captured_at AS capturedAt,received_at AS receivedAt,latitude,longitude,accuracy FROM crm_journey_points WHERE stop_id=? ORDER BY captured_at,point_id').bind(stopId).all<MobileRoutePoint>()).results;const replayed=replayMobileInterruptedStop(original,[...previous,...accepted]);updated.set(stopId,replayed);stopPoints.set(stopId,accepted.filter(point=>!replayed.data.lastPoint||point.capturedAt<=replayed.data.lastPoint.capturedAt));}}
  for(const [stopId,accepted] of stopPoints){const slots=accepted.map(()=>'?').join(',');const clash=await c.db.prepare(`SELECT point_id FROM crm_journey_points WHERE stop_id=? AND (point_id IN (${slots}) OR captured_at IN (${slots})) LIMIT 1`).bind(stopId,...accepted.map(p=>p.id),...accepted.map(p=>p.capturedAt)).first();if(clash)throw new CRMError('توجد عينة متعارضة محفوظة لهذا العميل',409);}
  for(const stop of originals.values()){const g=journeyGuard(c,stop);permission.sql+=' AND '+g.sql+' AND EXISTS (SELECT 1 FROM crm_journey_stops WHERE id=? AND version=?)';permission.args.push(...g.args,stop.id,stop.version);}
  const gate='EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE id=? AND version=? AND mutation_id=?)',args=[day.id,day.version+1,mutation],statements=[c.db.prepare(`UPDATE crm_mobile_route_days SET last_point_at=?,data=?,version=version+1,mutation_id=? WHERE id=? AND member_id=? AND device_id=? AND version=? AND (SELECT COUNT(*) FROM crm_mobile_route_points p JOIN crm_mobile_route_days d ON d.id=p.day_id WHERE d.member_id=? AND d.date=?)+?<=20000 AND ${permission.sql}`).bind(next.lastPointAt,mobileData(next),mutation,day.id,c.me.id,deviceId,day.version,c.me.id,day.date,points.length,...permission.args),...points.map(p=>c.db.prepare(`INSERT INTO crm_mobile_route_points(day_id,point_id,captured_at,received_at,latitude,longitude,accuracy,stop_id) SELECT ?,?,?,?,?,?,?,? WHERE ${gate}`).bind(day.id,p.id,p.capturedAt,now,p.latitude,p.longitude,p.accuracy,p.stopId,...args))];
  for(const [id,accepted] of stopPoints){const original=originals.get(id)!,stop=updated.get(id)!;statements.push(c.db.prepare(`UPDATE crm_journey_stops SET state=?,closed_at=?,data=?,version=version+1,mutation_id=? WHERE id=? AND version=? AND ${gate}`).bind(stop.state,stop.closedAt,JSON.stringify(stop.data),mutation,id,original.version,...args),...accepted.map(p=>c.db.prepare(`INSERT INTO crm_journey_points(stop_id,point_id,captured_at,received_at,latitude,longitude,accuracy) SELECT ?,?,?,?,?,?,? WHERE ${gate}`).bind(id,p.id,p.capturedAt,now,p.latitude,p.longitude,p.accuracy,...args)),journeyLinkedTimingStatement(c,stop,gate,args,now));}
  const saved=await c.db.batch(statements);if(saved[0].meta.changes!==1)throw new CRMError('تغير خط السير أو صلاحياتك، أو وصلت لسعة اليوم. أعد المحاولة.',409);return response(c,{...next,version:day.version+1},now,{acknowledgedIds:incoming.map(p=>p.id),ignoredIds});
 }
 const reason=action==='gap'?z.enum(['permission_denied','gps_unavailable','tracking_paused','buffer_expired','buffer_full','service_stopped']).parse(body.reason):'day_end',at=new Date(iso.parse((action==='end'?body.endedAt:body.at)||now)).toISOString();
 // Updated collectors preserve the destination at capture time. Null explicitly
 // means an unbound route gap; only older callers omit the binding field.
 const capturedStopId=action==='gap'&&held?null:action==='gap'&&body.stopId!==undefined?identifier.nullable().parse(body.stopId):undefined;
 const capturedStop=typeof capturedStopId==='string'?await ownJourney(c,capturedStopId):null;
 if(capturedStop&&(capturedStop.date!==day.date||at<capturedStop.selectedAt))throw new CRMError('انقطاع التتبع لا يتبع وقت اختيار العميل',400);
 if(action==='gap'&&!trackingWindowOpen(at)){if(Date.parse(at)>Date.parse(now)+5000||journeyDate(at)!==day.date)throw new CRMError('وقت إغلاق أو انقطاع التتبع غير صحيح');return response(c,day,now);}
 if(Date.parse(at)>Date.parse(now)+5000||at<day.startedAt||at>day.expiresAt||action==='end'&&day.lastPointAt&&at<day.lastPointAt||action==='gap'&&capturedStopId===undefined&&day.lastPointAt&&at<day.lastPointAt)throw new CRMError('وقت إغلاق أو انقطاع التتبع غير صحيح');
 if(action==='end'&&day.endedAt){if(body.endedAt&&day.endedAt!==at)throw new CRMError('يوم التتبع أُغلق بوقت مختلف',409);return response(c,day,now);}
 if(day.endedAt&&(action!=='gap'||at>day.endedAt))throw new CRMError('انتهى يوم التتبع',409);
 let gapSource=day;
 if(action==='gap'&&day.lastPointAt&&at<day.lastPointAt){
  const prior=await c.db.prepare('SELECT captured_at AS capturedAt FROM crm_mobile_route_points WHERE day_id=? AND captured_at<=? ORDER BY captured_at DESC LIMIT 1').bind(day.id,at).first<{capturedAt:string}>();
  gapSource={...day,lastPointAt:prior?.capturedAt||null};
 }
 const next=action==='gap'?{...mobileGap(gapSource,at,reason),lastPointAt:day.lastPointAt}:{...day,endedAt:at};
 if(action==='gap'&&mobileData(next)===mobileData(day))return response(c,day,now);
 const gate='EXISTS (SELECT 1 FROM crm_mobile_route_days WHERE id=? AND version=? AND mutation_id=?)',args=[day.id,day.version+1,mutation],statements=[];
 let active:JourneyStop|null=capturedStop;
 if(capturedStopId===undefined){const activeRaw=await c.db.prepare('SELECT '+journeyColumns+' FROM crm_journey_stops WHERE member_id=? AND date=? AND (closed_at IS NULL OR closed_at=?) ORDER BY selected_at DESC LIMIT 1').bind(c.me.id,day.date,day.expiresAt).first<JourneyRow>();active=activeRaw?decodeJourney(activeRaw):null;}
 if(active){
  const g=journeyGuard(c,active);permission.sql+=' AND '+g.sql+' AND EXISTS (SELECT 1 FROM crm_journey_stops WHERE id=? AND version=?)';permission.args.push(...g.args,active.id,active.version);
  const replayable=action==='gap'&&mobileReplayableStop(active)&&at<=active.closedAt!;
  if((!active.closedAt||replayable)&&at>=active.selectedAt&&(!active.data.lastPoint||at>=active.data.lastPoint.capturedAt||replayable)){
   let stopped:JourneyStop;
   if(replayable){
    const prior=(await c.db.prepare('SELECT point_id AS id,captured_at AS capturedAt,received_at AS receivedAt,latitude,longitude,accuracy FROM crm_journey_points WHERE stop_id=? ORDER BY captured_at,point_id').bind(active.id).all<MobileRoutePoint>()).results;
    // Place the captured interruption among existing evidence, never on the new
    // selected destination or at the time this network request arrived.
    const preceding=prior.filter(point=>point.capturedAt<=at).at(-1);
    const withGap={...active,data:{...active.data,gaps:[...active.data.gaps,{from:preceding?.capturedAt||active.selectedAt,to:at,reason}]}};
    stopped=replayMobileInterruptedStop(withGap,prior);
   }else stopped=action==='end'?closeJourney(active,at,'day_end'):journeyGap(active,at,reason);
   statements.push(c.db.prepare(`UPDATE crm_journey_stops SET state=?,closed_at=?,data=?,version=version+1,mutation_id=? WHERE id=? AND version=? AND ${gate}`).bind(stopped.state,stopped.closedAt,JSON.stringify(stopped.data),mutation,active.id,active.version,...args),journeyLinkedTimingStatement(c,stopped,gate,args,now));
  }
 }
 statements.unshift(c.db.prepare(`UPDATE crm_mobile_route_days SET ended_at=?,data=?,version=version+1,mutation_id=? WHERE id=? AND member_id=? AND device_id=? AND version=? AND ${permission.sql}`).bind(next.endedAt,mobileData(next),mutation,day.id,c.me.id,deviceId,day.version,...permission.args));const saved=await c.db.batch(statements);if(saved[0].meta.changes!==1)throw new CRMError('تغيّر يوم التتبع أو صلاحياتك. أعد المحاولة.',409);return response(c,{...next,version:day.version+1},now);
 }catch(e){if(e instanceof z.ZodError)return Response.json({error:'بيانات تتبع الموبايل غير صحيحة'},{status:400});return replyError(e);}}
