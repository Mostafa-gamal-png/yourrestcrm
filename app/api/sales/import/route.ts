import {z} from 'zod';
import {context,replyError,checkOrigin,parseJsonBody,requirePages,requireCell,requireSalesWorkspace} from '@/lib/crm-server';
import {readRequestText} from '@/lib/request-body';
import {erpSalesConfiguration,importErpSales} from '@/lib/erp-sales-server';
import {nudgeMoldSalesSummary} from '@/lib/mold-customers-hook';
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'no-store'};
// «الصلاحيات»: «استيراد» on «المبيعات» (the role's own check first: lib/erp-sales-server.ts requireSalesWorkspace).
const permitted=async()=>{const c=await context();requireSalesWorkspace(c.me);requirePages(c.me,'sales');requireCell(c.me,'sales','import');return c;};
function errorResponse(error:unknown){if(error instanceof z.ZodError)return Response.json({error:error.issues.map(issue=>issue.message).join(' • ')},{status:400,headers:noStore});return replyError(error);}
export async function GET(){try{return Response.json(await erpSalesConfiguration(await permitted()),{headers:noStore});}catch(error){return errorResponse(error);}}
// A confirmed import moves crm_erp_import_state's revision: the molds it invoiced go to the products application's dashboard a few seconds
// later (lib/mold-sales-summary-server.ts), never delaying this answer.
export async function POST(request:Request){try{checkOrigin(request);const c=await permitted(),body=parseJsonBody(await readRequestText(request,7_200_000)),result=await importErpSales(c,body);if((body as {action?:unknown}|null)?.action==='commit')nudgeMoldSalesSummary({soon:true});return Response.json(result,{headers:noStore});}catch(error){return errorResponse(error);}}
