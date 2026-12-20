// The molds the ERP invoiced, sent to the products application's `sales-summary` route (agreed on 2026-12-20, yourrest-products#89;
// the owner's «موافق» in this session the same day): its production dashboard shows the quantity sold and the average price from them.
// What one day and kind holds and how it is read: portable/mold-sales-summary.mjs. When: crm_erp_import_state's revision moves in the
// same batch as every import that writes crm_erp_sales, so a check that finds it other than the one last sent recomputes from the table
// as it is then and sends. The first check after the release sends the whole history (the first to the last saved invoice day), every
// send after it the same whole period (a superset of the file's period the contract names, so a replaced invoice whose old day lies
// outside the new file's days is never left behind), widened to what the last send covered (a day whose invoices were all removed since
// goes empty). A check runs a few seconds after an import (lib/erp-sales-server.ts nudges it, never delaying the import's answer), every
// ten minutes, and the whole period goes again once a day even when nothing changed. A failed call leaves the revision unsent, so the
// next check recomputes and sends again: never an old body. What the CRM remembers is one row of crm_settings (MOLD_SALES_STATE, no
// migration); each send that went through is one crm_audit line (the period, the number of days and the receiver's counts: no amount,
// customer or invoice). The revision also moves for what changes no mold day (a manual sale, a KPI evidence, a customer's identity:
// migrations 0012 to 0014; 2477 on the live site with 110 saved documents), so a check that finds the revision moved and computes exactly
// the calls the last send made (the same SHA-256) sends nothing, writes no audit line and only remembers the revision; the daily send
// still goes. Before the products release that has the route it answers 400 invalid_payload with fields ["route"]: no error,
// the CRM asks again an hour later and says so in the log once a day at most. Nothing here throws into a caller and nothing logs the
// secret.
import {createHash} from 'node:crypto';
import {database} from './crm-server';
import {productsLink} from './mold-requests-server';
import {callProducts,moldConfig} from '@/portable/mold-client.mjs';
import {MOLD_SALES_KINDS,moldSalesCalls,moldSalesDays,moldSalesPeriod,moldSalesPlan,moldSalesRouteMissing,moldSalesSummaryAnswer,readMoldSalesState} from '@/portable/mold-sales-summary.mjs';

type Config=ReturnType<typeof moldConfig>;
type State=ReturnType<typeof readMoldSalesState>;
export const MOLD_SALES_RECORD='mold-sales-summary',MOLD_SALES_ACTION='mold-sales-summary:sync',MOLD_SALES_STATE='mold-sales-summary';
/** A check this long after a nudge (an import, or the first page after a start), one every ten minutes; the log says «not available yet»
 *  once a day at most and a failure once an hour at most. */
export const MOLD_SALES_SETTLE_MS=5_000,MOLD_SALES_CHECK_MS=10*60_000,MOLD_SALES_LOG_MS=24*3600_000,MOLD_SALES_WARN_MS=3600_000;
/** A call may take a minute: the receiver deletes and writes a period of up to 3000 days in one transaction. */
export const MOLD_SALES_TIMEOUT_MS=60_000;
const IMPORT_STATE='yourrest-industries';

export async function readMoldSalesSummaryState(db:D1Database):Promise<State>{
 const row=await db.prepare('SELECT owner_id AS state FROM crm_settings WHERE id=?').bind(MOLD_SALES_STATE).first<{state:string}>();
 return readMoldSalesState(row?.state??'');
}
const saveState=(db:D1Database,state:State)=>db.prepare('INSERT INTO crm_settings(id,owner_id) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id').bind(MOLD_SALES_STATE,JSON.stringify(state)).run();

/** The saved ERP documents that hold a mold line (their day and data), and the first and last day of every saved document. The mold
 *  products are written as they are by JSON.stringify, so instr() finds them; the rule itself is portable/mold-sales-summary.mjs. */
async function readTable(db:D1Database){
 const names=Object.keys(MOLD_SALES_KINDS);
 const rows=(await db.prepare('SELECT date,data FROM crm_erp_sales WHERE instr(data,?)>0 OR instr(data,?)>0 ORDER BY date,id').bind(names[0],names[1]).all<{date:string;data:string}>()).results;
 const span=await db.prepare("SELECT MIN(date) AS first,MAX(date) AS last FROM crm_erp_sales WHERE date BETWEEN '2000-01-01' AND '2100-12-31'").first<{first:string|null;last:string|null}>();
 return {rows,first:span?.first??null,last:span?.last??null};
}

export type SalesSummaryResult={sent:boolean;reason:string;from?:string;to?:string;calls?:number;days?:number;stored?:number;removed?:number;error?:string;fields?:string[]};
type Log={info:(line:string)=>void;warn:(line:string)=>void};
let running:Promise<SalesSummaryResult>|null=null;

/**
 * One check: sends when moldSalesPlan says so, one call after another, and records it. One at a time in a process: a check that comes
 * while one runs waits for it.
 */
export function syncMoldSalesSummary(db:D1Database,link:Config,{force=false,now=()=>new Date().toISOString(),fetch,log=console}:{force?:boolean;now?:()=>string;fetch?:typeof globalThis.fetch;log?:Log}={}):Promise<SalesSummaryResult>{
 if(running)return running;
 running=(async():Promise<SalesSummaryResult>=>{
  if(!link.ok)return {sent:false,reason:link.reason};
  // The revision is read before the table: an import that commits in between moves it past what is saved as sent below, so the next
  // check sends again (never the other way round).
  const at=now(),state=await readMoldSalesSummaryState(db);
  const revision=(await db.prepare('SELECT revision FROM crm_erp_import_state WHERE id=?').bind(IMPORT_STATE).first<{revision:number}>())?.revision??null;
  const plan=moldSalesPlan(state,revision,at,{force});
  if(plan.kind!=='send')return {sent:false,reason:plan.reason};
  const table=await readTable(db),summary=moldSalesDays(table.rows);
  const period=moldSalesPeriod(...[table.first,table.last,state.sentFrom,state.sentTo].filter((day):day is string=>!!day));
  const skipped=summary.skipped.badDate+summary.skipped.badData+summary.skipped.badLine;
  if(skipped)log.warn(JSON.stringify({event:'mold-sales-summary',status:'rows_left_out',...summary.skipped}));
  if(!period){
   // No saved invoice and nothing sent before: nothing to say yet; the next import moves the revision.
   await saveState(db,{...state,sentRevision:revision,sentAt:at,sentDigest:null,routeMissingAt:null,refusedAt:null,lastError:null});
   return {sent:false,reason:'empty'};
  }
  const calls=moldSalesCalls(period,summary.days),totals={received:0,removed:0,stored:0};
  const digest=createHash('sha256').update(JSON.stringify(calls)).digest('hex');
  if(plan.reason==='changed'&&state.sentDigest===digest){
   // Nothing of the molds moved since the last send that went through: the receiver already holds exactly this.
   await saveState(db,{...state,sentRevision:revision});
   return {sent:false,reason:'same_days'};
  }
  for(const call of calls){
   const answer=await callProducts(link,'sales-summary',call,fetch?{fetch,timeoutMs:MOLD_SALES_TIMEOUT_MS}:{timeoutMs:MOLD_SALES_TIMEOUT_MS});
   if(answer.kind!=='ok'){
    if(moldSalesRouteMissing(answer)){
     // The products application before its release of the route: not an error. Asked again an hour later; said once a day at most.
     const quiet=state.routeLoggedAt&&Date.parse(at)-Date.parse(state.routeLoggedAt)<MOLD_SALES_LOG_MS;
     if(!quiet)log.info(JSON.stringify({event:'mold-sales-summary',status:'route_not_available_yet',retryInMinutes:60}));
     await saveState(db,{...state,routeMissingAt:at,routeLoggedAt:quiet?state.routeLoggedAt:at});
     return {sent:false,reason:'route_not_available'};
    }
    // A refusal (400, 413) is this side's fault: asked again an hour later, not at every check. Anything else (no answer, a server error,
    // an answer that is not the contract's) waits for the next check. The digest is forgotten: a call before this one may have gone
    // through, so the receiver may hold neither the last send nor this one, and the next check must send whatever it computes.
    const fields=answer.fields.slice(0,10),refused=answer.kind==='rejected',error={at,code:answer.code,http:answer.http,fields};
    const quiet=state.warnedAt&&Date.parse(at)-Date.parse(state.warnedAt)<MOLD_SALES_WARN_MS;
    if(!quiet)log.warn(JSON.stringify({event:'mold-sales-summary',status:'failed',kind:answer.kind,code:answer.code,http:answer.http,fields}));
    await saveState(db,{...state,sentDigest:null,routeMissingAt:null,refusedAt:refused?at:null,lastError:error,warnedAt:quiet?state.warnedAt:at});
    return {sent:false,reason:'failed',error:answer.code,fields};
   }
   const read=moldSalesSummaryAnswer(answer.json)!;
   totals.received+=read.received;totals.removed+=read.removed;totals.stored+=read.stored;
  }
  if(state.routeMissingAt)log.info(JSON.stringify({event:'mold-sales-summary',status:'route_available'}));
  const detail={label:'إرسال ملخص مبيعات القوالب لتطبيق الإنتاج',reason:plan.reason,revision,from:period.from,to:period.to,calls:calls.length,days:summary.days.length,...(skipped?{skipped:summary.skipped}:{}),...totals};
  await db.prepare('INSERT INTO crm_audit(id,record_id,actor,action,detail,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),MOLD_SALES_RECORD,'system',MOLD_SALES_ACTION,JSON.stringify(detail),at).run();
  await saveState(db,{...state,sentRevision:revision,sentAt:at,sentFrom:period.from,sentTo:period.to,sentDigest:digest,routeMissingAt:null,refusedAt:null,lastError:null,last:{at,reason:plan.reason,from:period.from,to:period.to,calls:calls.length,days:summary.days.length,...totals}});
  return {sent:true,reason:plan.reason,from:period.from,to:period.to,calls:calls.length,days:summary.days.length,...totals};
 })().catch(error=>({sent:false,reason:'failed',error:error instanceof Error?error.name:'Error'})).finally(()=>{running=null;});
 return running;
}

/**
 * Keeps the products application in step while the server runs: a check every ten minutes, and one a few seconds after a nudge (an
 * import, or the first time a page is loaded after a start). Started by the routes every page loads (lib/mold-customers-hook.ts).
 */
export function keepMoldSalesSummarySynced(db:D1Database,link:()=>Config,{soon=false}:{soon?:boolean}={}){
 const holder=globalThis as typeof globalThis&{__yourrestMoldSalesSummary?:{timer:ReturnType<typeof setInterval>;settle?:ReturnType<typeof setTimeout>}};
 const check=()=>{void syncMoldSalesSummary(db,link()).catch(()=>{});};
 if(!holder.__yourrestMoldSalesSummary){
  const timer=setInterval(check,MOLD_SALES_CHECK_MS);timer.unref?.();
  holder.__yourrestMoldSalesSummary={timer};
  soon=true;
 }
 if(soon){
  const state=holder.__yourrestMoldSalesSummary;
  if(state.settle)clearTimeout(state.settle);
  state.settle=setTimeout(()=>{state.settle=undefined;check();},MOLD_SALES_SETTLE_MS);state.settle.unref?.();
 }
}

/** The entry the routes use (through lib/mold-customers-hook.ts): the live database and the link as the settings say now. */
export function nudgeMoldSalesSummary({soon=false}:{soon?:boolean}={}){keepMoldSalesSummarySynced(database(),productsLink,{soon});}
