// «استيراد عروض الأسعار من ERP» as pure functions (lib/erp-quotes.ts), on synthetic reports written as the ERP writes them
// (scripts/lib/erp-quotes-fixture.mjs: the 197 columns, UTF-16LE HTML «.xls» closed by a second <TABLE>, and the same as .xlsx):
// the reader (UTF-16LE/BE/UTF-8, the ERP's ending, elements outside the allow-list, a table in a table, text outside cells), the columns
// (missing, duplicated), a file that is not quotations refused whole, grouping by Code (case and Arabic digits), the figures (line and
// document discounts become the quote's discount, the stored totals are the ERP's, the CRM's sums compared, a quotation that does not
// add up refused), dates (yyyy/mm/dd, dd/mm/yyyy, Arabic digits, a missing or earlier validity), deleted lines, header fields that differ
// between lines, more than 50 lines, the terms; and the plan: a customer not in the CRM, an ambiguous code, a customer outside the region,
// an unmapped employee, a representative outside the team, new, the same file again unchanged, a newer export updating, a quote edited
// by hand left alone (status, items, the CRM's edit route keeping the items' extra fields), the customer changed, a CRM quote with the same
// number, the record id stable; a shared code decided by a mapping to one of its customers (and not by one to another customer), the
// mapping changed later without moving the quote, and «مبيعات مكتب» excluded before anything else. Synthetic data only: no database, no
// network, never the owner's file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {quotation, erpQuotesXls, erpQuotesXlsx, ERP_QUOTE_COLUMNS, shortQuotation, erpShortQuotesXlsx, ERP_SHORT_QUOTE_COLUMNS} from '../scripts/lib/erp-quotes-fixture.mjs';

const root=process.cwd(),runtime=path.join(root,'.sites-runtime');
fs.mkdirSync(runtime,{recursive:true});
const out=fs.mkdtempSync(path.join(runtime,'erp-quotes-')),seen=new Set();
process.on('exit',()=>fs.rmSync(out,{recursive:true,force:true}));
function compile(relative){
 if(seen.has(relative))return;seen.add(relative);
 const src=path.join(root,relative),dest=path.join(out,relative.replace(/\.tsx?$/,'.mjs'));fs.mkdirSync(path.dirname(dest),{recursive:true});
 let code=ts.transpileModule(fs.readFileSync(src,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 code=code.replace(/from (['"])([^'"]+)\1/g,(match,q,imp)=>{
  if(!imp.startsWith('.')&&!imp.startsWith('@/'))return match;
  let child=imp.startsWith('@/')?imp.slice(2):path.relative(root,path.resolve(path.dirname(src),imp));
  if(!/\.tsx?$/.test(child))child+=fs.existsSync(path.join(root,child+'.ts'))?'.ts':'.tsx';
  compile(child);return 'from '+JSON.stringify(path.join(out,child.replace(/\.tsx?$/,'.mjs')));
 });
 fs.writeFileSync(dest,code);
}
compile('lib/erp-quotes.ts');
const Q=await import(path.join(out,'lib/erp-quotes.mjs')),I=await import(path.join(out,'lib/customer-identity.mjs')),C=await import(path.join(out,'lib/crm.mjs'));
let checks=0;
const eq=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const throws=(run,pattern,message)=>{assert.throws(run,error=>error instanceof Q.ErpQuotesError&&pattern.test(error.message),message);checks++;};
const read=bytes=>Q.parseErpQuotes(Q.readErpQuotesTable(new Uint8Array(bytes)));

// ---- The reader -------------------------------------------------------------------------------------------------------------------
const one=quotation({code:'Qut-501',lines:[{name:'قالب بلوك 20',qty:2,price:1500.5,code:'10010001',description:'مع جلبة'},{name:'قالب انترلوك',qty:1,price:9000,discount:500,code:'10010002-1',unit:'قطعة / PC'}]});
const parsed=read(erpQuotesXls(one));
eq(parsed.quotations.length,1,'one quotation from two lines');
eq(parsed.rowCount,2,'two line rows');
eq(parsed.columns.length,197,'the 197 columns of the ERP export');
const q=parsed.quotations[0];
eq([q.code,q.key,q.date,q.validUntil,q.customerCode,q.employeeCode,q.vatRate,q.lines.length,q.problem],['Qut-501','QUT-501','2026-11-03','2026-11-18','101','7001',15,2,''],'header fields');
eq(q.rows,[2,3],'the table rows of its lines');
eq([q.netCents,q.taxCents,q.totalCents],[1150100,172515,1322615],'Subtotal (net), VAT_AmountM and NewSubtotal in halalas');
eq(q.lines.map(l=>[l.itemCode,l.unit,l.quantity,l.price,l.discountCents,l.totalCents]),[['10010001','حبة / PC',2,1500.5,0,300100],['10010002-1','قطعة / PC',1,9000,50000,850000]],'the lines');
eq(read(erpQuotesXlsx(one)).quotations[0].totalCents,1322615,'the same columns as .xlsx (197 columns past the sheet reader\'s usual 100)');
eq(read(erpQuotesXls(one,{ending:'</TABLE>'})).quotations.length,1,'a table closed properly reads the same');
const utf8=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(erpQuotesXls(one).subarray(2).toString('utf16le'),'utf8')]);
eq(read(utf8).quotations[0].code,'Qut-501','UTF-8 with a byte-order mark');
const be=Buffer.from(erpQuotesXls(one).subarray(2));be.swap16();
eq(read(Buffer.concat([Buffer.from([0xfe,0xff]),be])).quotations[0].code,'Qut-501','UTF-16BE');
eq(read(erpQuotesXls(one).subarray(2)).quotations[0].code,'Qut-501','UTF-16LE without a byte-order mark');
const htmlOf=text=>Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(text,'utf16le')]);
const header='<TR>'+ERP_QUOTE_COLUMNS.map(c=>'<TD>'+c+'</TD>').join('')+'</TR>';
throws(()=>read(htmlOf('<TABLE>'+header+'<TR><TD><script>x</script></TD></TR></TABLE>')),/عنصرًا غير مسموح: <script>/,'a script refuses the file');
throws(()=>read(htmlOf('<TABLE>'+header+'<TR><TD><img src=x onerror=y></TD></TR></TABLE>')),/<img>/,'an image refuses the file');
throws(()=>read(htmlOf('<TABLE>'+header+'<TR><TD><TABLE><TR><TD>x</TD></TR></TABLE></TD></TR></TABLE>')),/جدولًا داخل جدول/,'a table inside the table');
throws(()=>read(htmlOf('<TABLE>'+header+'<TR>stray<TD>x</TD></TR></TABLE>')),/نص خارج الخلايا/,'text outside the cells');
throws(()=>read(htmlOf('<p>no table</p>')),/لا يحتوي جدول/,'no table');
throws(()=>read(Buffer.from([0xff,0xfe,0x00,0xd8,0x41,0x00])),/ترميز/,'broken UTF-16');
eq(read(htmlOf('<html><head><meta charset="utf-16"><style>td{color:red}</style><title>x</title></head><body><!-- ERP --><TABLE border="1">'+header+one.map(r=>'<TR>'+r.map(c=>'<TD class="a&gt;b">'+c.replaceAll('&','&amp;')+'</TD>').join('')+'</TR>').join('')+'</TABLE></body></html>')).quotations.length,1,'a head, a style, a comment and attributes (one holding «>») are passed over');
throws(()=>Q.readErpQuotesTable(new Uint8Array(5*1024*1024+1)),/5 ميجابايت/,'over 5 MB');
throws(()=>Q.readErpQuotesTable(new Uint8Array(0)),/فارغ/,'an empty file');

// ---- The file ---------------------------------------------------------------------------------------------------------------------
const without=column=>{const index=ERP_QUOTE_COLUMNS.indexOf(column);return erpQuotesXls(one.map(r=>r.filter((_,i)=>i!==index)),{columns:ERP_QUOTE_COLUMNS.filter((_,i)=>i!==index)});};
throws(()=>read(without('NewSubtotal')),/عمود مطلوب غير موجود.*NewSubtotal/,'a required column missing');
throws(()=>read(without('Trans_Type_Code')),/لم يُعثر على عناوين تقرير عروض الأسعار/,'without Trans_Type_Code it is not the quotations report');
eq(read(without('Payment_Terms_Name')).quotations[0].problem,'','an optional column may be missing');
throws(()=>read(erpQuotesXls(one,{columns:ERP_QUOTE_COLUMNS.map(c=>c==='No'?'Code':c)})),/عمود مكرر.*Code/,'a duplicated column');
const sales=[...one,...quotation({code:'INV-9',type:'Inv',lines:[{name:'x',qty:1,price:1}]})];
throws(()=>read(erpQuotesXls(sales)),/ليس تقرير عروض أسعار.*السطر 4.*«Inv»/,'a file that is not quotations is refused whole, naming the row');
const grouped=read(erpQuotesXls([...quotation({code:'Qut-7',lines:[{name:'أ',qty:1,price:10,override:{Code:'Qut-٧'}},{name:'ب',qty:1,price:10,override:{Code:'qut-7 '}}]}),...quotation({code:'Qut-8',lines:[{name:'ج',qty:1,price:10}]})]));
eq(grouped.quotations.map(x=>[x.key,x.rows.length]),[['QUT-7',2],['QUT-8',1]],'grouped by Code: case, spaces and Arabic digits are the same number');
const mixedHeader=[...quotation({code:'Qut-9',customerCode:'101',lines:[{name:'أ',qty:1,price:10}]}),...quotation({code:'Qut-9',customerCode:'102',lines:[{name:'ب',qty:1,price:10}]})];
eq(read(erpQuotesXls(mixedHeader)).quotations[0].problem.includes('CustomerCode'),true,'lines of one quotation with different header fields: refused, naming the field');
const deleted=read(erpQuotesXls(quotation({code:'Qut-10',lines:[{name:'أ',qty:1,price:10},{name:'محذوف',qty:1,price:0,deleted:true}]})));
eq([deleted.deletedRows,deleted.quotations[0].lines.length],[1,1],'a line deleted in ERP is left out and counted');
const big=read(erpQuotesXls(quotation({code:'Qut-11',lines:Array.from({length:51},(_,i)=>({name:'بند '+i,qty:1,price:1}))})));
eq(big.quotations[0].problem,'العرض يحتوي 51 بندًا والحد 50 بندًا للعرض الواحد','more than 50 lines: refused with the reason');
eq(read(erpQuotesXls(quotation({code:'Qut-12',lines:Array.from({length:50},(_,i)=>({name:'بند '+i,qty:1,price:1}))}))).quotations[0].problem,'','50 lines are read');
const arabicDigits=read(erpQuotesXls(quotation({code:'Qut-13',date:'٢٠٢٦/١١/٠٥',expiration:'05/12/2026',lines:[{name:'أ',qty:1,price:10,override:{Qty:'٣',Price:'١٬٢٥٠٫٥',Total:'3751.5'}}]}).map(r=>r.map((v,i)=>ERP_QUOTE_COLUMNS[i]==='Subtotal'?'3751.5':ERP_QUOTE_COLUMNS[i]==='VAT_AmountM'?'562.73':ERP_QUOTE_COLUMNS[i]==='NewSubtotal'?'4314.23':v))));
const ad=arabicDigits.quotations[0];
eq([ad.problem,ad.date,ad.validUntil,ad.lines[0].quantity,ad.lines[0].price,ad.netCents],['','2026-11-05','2026-12-05',3,1250.5,375150],'Arabic digits and separators, dd/mm/yyyy');
const badDate=read(erpQuotesXls(quotation({code:'Qut-14',date:'2026/02/30',lines:[{name:'أ',qty:1,price:10}]})));
eq(badDate.quotations[0].problem,'السطر 2: تاريخ العرض (Date1) غير صالح','an impossible date refuses the quotation');
const noRate=read(erpQuotesXls(quotation({code:'Qut-15',lines:[{name:'أ',qty:0,price:10}]})));
eq(noRate.quotations[0].problem,'السطر 2: الكمية يجب أن تكون أكبر من صفر','a zero quantity');
const wrongTotal=read(erpQuotesXls(quotation({code:'Qut-16',lines:[{name:'أ',qty:2,price:10}]}).map(r=>r.map((v,i)=>ERP_QUOTE_COLUMNS[i]==='NewSubtotal'?'99':v))));
eq(wrongTotal.quotations[0].problem,'إجمالي العرض (NewSubtotal) لا يساوي الصافي + الضريبة','a quotation that does not add up is refused, nothing guessed');
const usd=read(erpQuotesXls(quotation({code:'Qut-17',lines:[{name:'أ',qty:1,price:10,override:{CurrencyCode:'USD'}}]})));
eq(usd.quotations[0].problem,'عملة العرض ليست الريال السعودي (SAR)','another currency');
const noCode=read(erpQuotesXls([...one,...quotation({code:'',lines:[{name:'أ',qty:1,price:1}]})]));
eq(noCode.problems,[{row:4,reason:'سطر بلا رقم عرض (Code)'}],'a line without a number is reported by its row');

// ---- The quote's fields -----------------------------------------------------------------------------------------------------------
const disc=read(erpQuotesXls(quotation({code:'Qut-20',documentDiscount:100,payment:'دفعة 50%',delivery:'45 يوم',note:'سعر خاص',lines:[{name:'قالب',qty:2,price:1000,discount:50,description:'وصف ERP'},{name:'جلبة',qty:3,price:200.25}]}))).quotations[0];
const made=Q.erpQuoteFields(disc);
eq(made.fields.items,[{description:'قالب — وصف ERP',quantity:2,price:1000,code:'10010001',category:'Normal Mold /قوالب',unit:'حبة / PC'},{description:'جلبة',quantity:3,price:200.25,code:'10010001',category:'Normal Mold /قوالب',unit:'حبة / PC'}],'items: the name with the ERP description, quantity, price, code, category, unit');
eq([made.fields.discount,made.fields.subtotal,made.fields.tax,made.fields.total,made.fields.taxRate,made.fields.status],[150,2600.75,367.61,2818.36,15,'sent'],'line and document discounts become the discount; subtotal is the gross; tax and total are the ERP\'s');
eq(C.quoteTotals(made.fields.items,made.fields.discount,made.fields.taxRate),{subtotal:2600.75,tax:367.61,total:2818.36},'the CRM\'s own sums agree');
eq(made.differ,false,'not marked');
eq(made.fields.terms,'شروط الدفع: دفعة 50%\nمدة التوريد: 45 يوم\nملاحظات: سعر خاص','the terms from payment terms, delivery term and note');
eq(C.schemas.quote.safeParse(made.fields).success,true,'a valid CRM quote');
const earlier=Q.erpQuoteFields(read(erpQuotesXls(quotation({code:'Qut-21',date:'2026/11/05',expiration:'2026/11/01',lines:[{name:'أ',qty:1,price:10}]}))).quotations[0]);
eq([earlier.fields.validUntil,earlier.validUntilAdjusted],['2026-11-05',true],'a validity before the date is the date');
eq(Q.erpQuoteFields(read(erpQuotesXls(quotation({code:'Qut-22',expiration:'',lines:[{name:'أ',qty:1,price:10}]}))).quotations[0]).fields.validUntil,'2026-11-03','a missing validity is the date');
// Lines whose Total the ERP rounded a halala away from Qty × Price (within the reader's tolerance): the CRM's gross differs by 3 halalas.
const rounded=quotation({code:'Qut-23',lines:[1,2,3].map(n=>({name:'بند '+n,qty:3,price:3.335}))}).map(r=>r.map((v,i)=>({Total:'10.00',Subtotal:'30.00',VAT_AmountM:'4.50',NewSubtotal:'34.50'})[ERP_QUOTE_COLUMNS[i]]??v));
const roundedMade=Q.erpQuoteFields(read(erpQuotesXls(rounded)).quotations[0]);
eq([roundedMade.differ,roundedMade.fields.subtotal,roundedMade.fields.total,roundedMade.crm.subtotal],[true,30,34.5,30.03],'the CRM\'s sums differ by more than a halala: marked, the ERP\'s figures stored');
eq(Q.erpQuoteTerms({paymentTerms:'',deliveryTerm:'',note:''}),'','no terms');
const longName=Q.erpQuoteFields(read(erpQuotesXls(quotation({code:'Qut-24',lines:[{name:'ق'.repeat(200),description:'و'.repeat(100),qty:1,price:1}]}))).quotations[0]);
eq([longName.fields.items[0].description.length,longName.fields.items[0].description.endsWith('…')],[250,true],'a description over 250 characters is cut');

// ---- The plan ---------------------------------------------------------------------------------------------------------------------
const customer=(id,code,extra={})=>({id,kind:'customer',parentId:null,assignedTo:'rep',branch:'الرئيسي',version:1,createdAt:'',updatedAt:'',data:{name:'عميل '+id,code,region:'الوسطى'},...extra});
const rep={id:'rep',name:'مندوب الوسطى',role:'rep',branch:'الرئيسي',email:'rep@yourrest.org',active:1,target:0};
const records=[customer('c1','101'),customer('c2','102'),customer('dupA','201'),customer('dupB','201'),customer('far','301',{data:{name:'بعيد',code:'301',region:'الشرقية'}})];
const fileOf=(...quotes)=>read(erpQuotesXls(quotes.flat()));
const base=fileOf(quotation({code:'Qut-1',customerCode:'101',lines:[{name:'قالب',qty:1,price:1000}]}),quotation({code:'Qut-2',customerCode:'999',lines:[{name:'قالب',qty:1,price:1000}]}),
 quotation({code:'Qut-3',customerCode:'201',lines:[{name:'قالب',qty:1,price:1000}]}),quotation({code:'Qut-4',customerCode:'301',lines:[{name:'قالب',qty:1,price:1000}]}),
 quotation({code:'Qut-5',customerCode:'102',empCode:'7999',lines:[{name:'قالب',qty:1,price:1000}]}),quotation({code:'Qut-6',customerCode:'102',empCode:'7002',lines:[{name:'قالب',qty:1,price:1000}]}));
const reps=new Map([['7001','rep'],['7002','other']]);
const plan=async(file,rows,extra={})=>Q.planErpQuotes({file,records:rows,visibleIds:new Set(rows.map(r=>r.id)),codes:I.uniqueCustomerCodes(rows),employeeReps:reps,eligible:new Map([['rep',rep]]),customerInRegion:c=>c.data.region==='الوسطى',importer:{id:'owner',name:'المدير'},now:'2026-11-11T08:00:00.000Z',importId:'erp-quotes-import-1',fileName:'quotes.xls',...extra});
const first=await plan(base,records);
eq(first.map(p=>[p.code,p.status,p.reason]),[
 ['Qut-1','new',Q.ERP_QUOTE_REASONS.new],['Qut-2','refused',Q.ERP_QUOTE_REASONS.noCustomer],['Qut-3','refused',Q.ERP_QUOTE_REASONS.ambiguousCustomer],
 ['Qut-4','refused',Q.ERP_QUOTE_REASONS.customerOutside],['Qut-5','refused',Q.ERP_QUOTE_REASONS.unmapped],['Qut-6','refused',Q.ERP_QUOTE_REASONS.repOutside]],
 'new; not in the CRM; an ambiguous code; outside the region; an unmapped employee; a rep outside the team');
const added=first[0];
eq([added.customerId,added.repId,added.branch,added.recordId,added.recordId===await Q.erpQuoteRecordId('QUT-1')],['c1','rep','الرئيسي',added.recordId,true],'under its customer, the mapped rep, the customer\'s branch, a stable id');
eq([added.data.number,added.data.status,added.data.performedBy,added.data._erp.code,added.data._erp.importedBy,added.data._erp.importId,added.data._erp.customerCode],['Qut-1','sent','rep','Qut-1','owner','erp-quotes-import-1','101'],'the record\'s data and its ERP marker');
const mapped=await plan(base,records,{employeeReps:new Map([['7001','rep'],['7999','rep'],['7002','rep']])});
eq(mapped.filter(p=>p.status==='new').map(p=>p.code),['Qut-1','Qut-5','Qut-6'],'with the employees mapped the quotations are taken');
const saved=row=>({id:row.recordId,kind:'quote',parentId:row.customerId,assignedTo:row.repId,branch:row.branch,version:1,createdAt:'',updatedAt:'',data:row.data});
const stored=[...records,saved(added)];
const again=await plan(base,stored);
eq([again[0].status,again[0].reason,again[0].recordId],['unchanged',Q.ERP_QUOTE_REASONS.unchanged,added.recordId],'the same file again: unchanged');
const newer=fileOf(quotation({code:'QUT-1',customerCode:'101',lines:[{name:'قالب',qty:2,price:1100},{name:'جلبة',qty:1,price:50}]}));
const updated=(await plan(newer,stored))[0];
eq([updated.status,updated.recordId,updated.version,updated.data.items.length,updated.data.total,updated.before.total,updated.data._erp.importedAt,updated.data._erp.importedBy],['update',added.recordId,1,2,2587.5,1150,'2026-11-11T08:00:00.000Z','owner'],'a newer export: the same record updated, its first import kept, the before recorded');
const byHand=async change=>(await plan(newer,[...records,{...saved(added),version:2,data:change(structuredClone(added.data))}]))[0];
eq([(await byHand(d=>({...d,status:'accepted'}))).status,(await byHand(d=>({...d,status:'accepted'}))).reason],['edited','عُدِّل في الـCRM، تُرك كما هو'],'edited by hand (status): left as it is');
eq((await byHand(d=>({...d,items:[{...d.items[0],price:999}]}))).status,'edited','edited by hand (a price): left as it is');
// The CRM's edit route parses the quote with schemas.quote (keeping the items' code, category and unit) and recomputes the totals: a save
// that changes nothing is no edit.
const resaved={...added.data,...C.schemas.quote.parse(structuredClone(added.data)),...C.quoteTotals(added.data.items,added.data.discount,added.data.taxRate)};
eq((await plan(base,[...records,{...saved(added),version:2,data:resaved}]))[0].status,'unchanged','saved from the form without a change: still the import\'s');
eq(C.schemas.quote.parse(added.data).items[0].code,'10010001','the quote schema keeps an item\'s ERP code');
const moved=fileOf(quotation({code:'Qut-1',customerCode:'102',lines:[{name:'قالب',qty:1,price:1000}]}));
// The quotation's customer changed in ERP (the owner, 2026-12-20, «انقلهم»): the saved quote moves to the customer its code points to,
// unless it was edited by hand.
const movedPlan=(await plan(moved,stored))[0];
eq([movedPlan.status,movedPlan.reason,movedPlan.customerId,movedPlan.movedFrom,movedPlan.before.customerId,movedPlan.recordId,movedPlan.data._erp.customerCode],['update',Q.ERP_QUOTE_REASONS.moved,'c2','c1','c1',added.recordId,'102'],'the customer changed in ERP: the saved quote moves to it');
eq(movedPlan.changed.includes('customer'),true,'its list of changes names the customer');
eq((await plan(moved,[...records,{...saved(added),version:2,data:{...added.data,status:'accepted'}}]))[0].status,'edited','edited by hand: not moved');
eq((await plan(base,[...records,{id:'crm-q',kind:'quote',parentId:'opp',assignedTo:'rep',branch:'الرئيسي',version:1,createdAt:'',updatedAt:'',data:{number:'qut-1',status:'draft'}}]))[0].reason,Q.ERP_QUOTE_REASONS.numberTaken,'a CRM quote with the same number is never replaced');
eq((await plan(base,stored,{visibleIds:new Set(records.map(r=>r.id))}))[0].reason,Q.ERP_QUOTE_REASONS.recordOutside,'an imported quote outside the importer\'s scope is not touched');
const remapped=(await plan(base,stored,{employeeReps:new Map([['7001','rep2']]),eligible:new Map([['rep',rep],['rep2',{...rep,id:'rep2',name:'مندوب آخر'}]])}))[0];
eq([remapped.status,remapped.repId],['update','rep2'],'the employee mapped to another rep: the quote follows');
eq([remapped.changed,remapped.totalBeforeCents===remapped.totalCents],[['representative'],true],'the preview says only the representative changes, and the total stays');
eq(Q.canonicalQuoteFields(added.data)===Q.canonicalQuoteFields({...added.data,_erp:{x:1},performedBy:'x'}),true,'the comparison reads the quote\'s own fields only');
const invalid=fileOf(quotation({code:'Qut-30',customerCode:'101',lines:[{name:'قالب',qty:1,price:10}],documentDiscount:20}).map(r=>r.map((v,i)=>({Subtotal:'0.00',VAT_AmountM:'0.00',NewSubtotal:'0.00'})[ERP_QUOTE_COLUMNS[i]]??v)));
eq((await plan(invalid,records))[0].status,'refused','a quotation whose discount exceeds its lines is refused');
eq(Q.employeeKey(' ٧٠٠١ '),'7001','an employee code with Arabic digits and spaces');
// A customer code two CRM customers carry: refused until a «ربط كود عميل ERP» chooses one of them (the mapping KPI invoices and the last
// purchase read too); a mapping to a customer that does not carry the code decides nothing.
const sharedFile=fileOf(quotation({code:'Qut-40',customerCode:'201',lines:[{name:'قالب',qty:1,price:1000}]}));
eq((await plan(sharedFile,records))[0].reason,Q.ERP_QUOTE_REASONS.ambiguousCustomer,'a shared code: refused');
const mappedPlan=(await plan(sharedFile,records,{codes:I.uniqueCustomerCodes(records,[{codeKey:'201',customerId:'dupB',version:1}])}))[0];
eq([mappedPlan.status,mappedPlan.customerId,mappedPlan.data?.performedBy],['new','dupB','rep'],'mapped to one of its customers: new, under that customer');
eq((await plan(sharedFile,records,{codes:I.uniqueCustomerCodes(records,[{codeKey:'201',customerId:'c1',version:1}])}))[0].reason,Q.ERP_QUOTE_REASONS.ambiguousCustomer,'a mapping to a customer that does not carry the code decides nothing');
eq([...I.customerCodeCandidates(records).get('201')].map(r=>r.id),['dupA','dupB'],'the candidates of the code: exactly the customers that carry it');
const importedShared={...saved(mappedPlan),version:1};
eq((await plan(sharedFile,[...records,importedShared],{codes:I.uniqueCustomerCodes(records,[{codeKey:'201',customerId:'dupB',version:1}])}))[0].status,'unchanged','imported, then the same file again: unchanged');
const remappedShared=(await plan(sharedFile,[...records,importedShared],{codes:I.uniqueCustomerCodes(records,[{codeKey:'201',customerId:'dupA',version:2}])}))[0];
eq([remappedShared.status,remappedShared.reason,remappedShared.customerId,remappedShared.movedFrom],['update',Q.ERP_QUOTE_REASONS.moved,'dupA','dupB'],'the mapping changed later: the imported quote moves to the customer now chosen');
// «مبيعات مكتب»: excluded before anything else (no customer, no mapping, a quotation the reader refused: still only excluded).
const officeFile=fileOf(quotation({code:'Qut-41',customerCode:'999',empCode:'7999',empName:'مبيعات مكتب',lines:[{name:'قالب',qty:1,price:1000}]}),
 quotation({code:'Qut-42',customerCode:'201',empCode:'7999',empName:' مبيعات  المكتب ',lines:[{name:'قالب',qty:1,price:1000}]}),
 quotation({code:'Qut-43',customerCode:'101',empCode:'7999',empName:'مبيعات مكتب',lines:[{name:'قالب',qty:0,price:1000}]}),
 quotation({code:'Qut-44',customerCode:'101',empCode:'7001',empName:'مبيعات مكتب الرياض',lines:[{name:'قالب',qty:1,price:1000}]}));
const officePlan=await plan(officeFile,records);
eq(officePlan.map(p=>[p.code,p.status,p.reason,p.data===undefined]),[
 ['Qut-41','excluded',Q.ERP_QUOTE_REASONS.office,true],['Qut-42','excluded',Q.ERP_QUOTE_REASONS.office,true],['Qut-43','excluded',Q.ERP_QUOTE_REASONS.office,true],
 ['Qut-44','new',Q.ERP_QUOTE_REASONS.new,false]],'«مبيعات مكتب» (and «مبيعات المكتب»): excluded with its reason, never written; another name that merely contains it is not');
eq(Q.ERP_QUOTE_REASONS.office,'مبيعات مكتب: عروض شركة أخرى مستبعدة تلقائيًا','the reason, as the ERP sales import words it');
// ---- The short report («ReportsQuoteD», 2026-12-19) ------------------------------------------------------------------------------
// 20 columns, no VAT, no document totals, no validity, no terms beyond the document's note: the VAT is 15% of the lines' net (as the CRM
// works a quote), the validity is the quotation's date, a line's discount is what its Total is below Qty × Price.
const shortOne=shortQuotation({code:'Qut-601',note:'سعر خاص',lines:[{name:'قالب بلوك 20',qty:2,price:1500.5},{name:'قالب انترلوك',qty:1,price:9000,discount:500}]});
const sp=read(erpShortQuotesXlsx(shortOne));
eq([sp.report,sp.quotations.length,sp.rowCount,sp.columns.length,sp.problems],['short',1,2,ERP_SHORT_QUOTE_COLUMNS.length,[]],'the short report is read as itself (title row, x: prefix, byte-order marks, an absolute sheet path, t="str"/"n"/"b")');
const sq=sp.quotations[0];
eq([sq.problem,sq.date,sq.validUntil,sq.vatRate,sq.customerCode,sq.employeeCode,sq.report],['','2026-12-03','',15,'101','7001','short'],'its header: no validity, VAT 15%');
eq(sq.lines.map(l=>[l.itemCode,l.unit,l.quantity,l.price,l.discountCents,l.totalCents]),[['10010001','حبة / PC',2,1500.5,0,300100],['10010001','حبة / PC',1,9000,50000,850000]],'a line\'s discount is what its Total is below Qty × Price');
eq([sq.netCents,sq.taxCents,sq.totalCents],[1150100,172515,1322615],'net = the lines\' totals, VAT 15% of it, total = net + VAT');
const sf=Q.erpQuoteFields(sq);
eq([sf.fields.validUntil,sf.fields.discount,sf.fields.subtotal,sf.fields.tax,sf.fields.total,sf.fields.taxRate,sf.fields.terms,sf.differ],['2026-12-03',500,12001,1725.15,13226.15,15,'ملاحظات: سعر خاص',false],'the quote: valid until its date, the discount, the gross, the VAT, the note as its terms; the CRM\'s own sums agree');
eq(C.schemas.quote.safeParse(sf.fields).success,true,'a valid CRM quote');
eq(read(erpShortQuotesXlsx(shortQuotation({code:'Qut-602',lines:[{name:'قالب',qty:3,price:3.335,total:10}]}))).quotations[0].lines[0].discountCents,1,'a Total the ERP rounded down a halala is a halala of discount');
const shortDeleted=read(erpShortQuotesXlsx(shortQuotation({code:'Qut-603',lines:[{name:'أ',qty:1,price:10},{name:'محذوف',qty:1,price:10,deleted:true},{name:'محذوف المستند',qty:1,price:10,deletedM:true}]})));
eq([shortDeleted.deletedRows,shortDeleted.quotations[0].lines.length,shortDeleted.quotations[0].netCents],[2,1,1000],'IsDeleted and IsDeletedM lines are left out and counted');
eq(read(erpShortQuotesXlsx(shortQuotation({code:'Qut-604',lines:[{name:'أ',qty:1,price:10,total:12}]}))).quotations[0].problem,'السطر 3: إجمالي البند (Total) أكبر من الكمية × السعر','a Total above Qty × Price is refused, nothing guessed');
eq(read(erpShortQuotesXlsx(shortQuotation({code:'Qut-605',lines:[{name:'أ',qty:1,price:10,local:11}]}))).quotations[0].problem,'السطر 3: إجمالي البند (Total) لا يساوي إجماليه بالعملة المحلية (TotalLocalCurrency)','a Total that is not its TotalLocalCurrency is refused');
throws(()=>read(erpShortQuotesXlsx(shortQuotation({code:'Qut-606',type:'Inv',lines:[{name:'أ',qty:1,price:10}]}))),/ليس تقرير عروض أسعار.*«Inv»/,'a short file that is not quotations is refused whole');
const shortWithout=column=>{const index=ERP_SHORT_QUOTE_COLUMNS.indexOf(column);return erpShortQuotesXlsx(shortOne.map(r=>r.filter((_,i)=>i!==index)),{columns:ERP_SHORT_QUOTE_COLUMNS.filter((_,i)=>i!==index)});};
throws(()=>read(shortWithout('Total')),/عمود مطلوب غير موجود.*Total/,'the short report without Total is refused');
eq(read(shortWithout('TotalLocalCurrency')).quotations[0].netCents,1150100,'TotalLocalCurrency is optional');
// The full report is still the full report: one of its document totals present makes all of them required (a damaged full report is not
// read as a short one), and its content hash is what it was (the 200 quotes saved since 2026-11-11 stay unchanged on the same file).
throws(()=>read(without('Subtotal')),/عمود مطلوب غير موجود.*Subtotal/,'a full report without Subtotal is refused, not read as the short report');
eq(read(erpQuotesXls(one)).report,'full','the full report is read as before');
const oldSourceHash=q=>Q.sha256(JSON.stringify([q.code,q.transactionId,q.no,q.date,q.validUntil,q.dueDate,q.customerCode,q.customerName,q.employeeCode,q.employeeName,q.paymentTerms,q.deliveryTerm,q.note,q.vatRate,q.netCents,q.taxCents,q.totalCents,q.documentDiscountCents,q.lines.map(l=>[l.itemCode,l.itemName,l.description,l.category,l.unit,l.quantity,l.price,l.discountCents,l.totalCents])]));
eq(await Q.erpQuoteSourceHash(q),await oldSourceHash(q),'the full report\'s content hash is unchanged');
eq(await Q.erpQuoteSourceHash(disc),await oldSourceHash(disc),'the full report\'s content hash is unchanged (discounts and terms)');
eq((await Q.erpQuoteSourceHash(sq))!==(await oldSourceHash(sq)),true,'the short report\'s hash is its own');
// The plan with the short report.
const shortFile=(...quotes)=>read(erpShortQuotesXlsx(quotes.flat()));
const asSaved=(row,extra={})=>({...saved(row),...extra});
const sNew=(await plan(shortFile(shortQuotation({code:'Qut-610',lines:[{name:'قالب',qty:2,price:1000,discount:100}]})),records))[0];
eq([sNew.status,sNew.data.taxRate,sNew.data.tax,sNew.data.total,sNew.data.validUntil,sNew.data._erp.report,sNew.data._erp.net],['new',15,285,2185,'2026-12-03','short',1900],'a new quotation of the short report: VAT 15%, valid until its date, marked as the short report\'s');
eq(C.quoteTotals(sNew.data.items,sNew.data.discount,sNew.data.taxRate),{subtotal:2000,tax:285,total:2185},'its figures are the CRM\'s own');
const sSaved=[...records,asSaved(sNew)];
eq((await plan(shortFile(shortQuotation({code:'Qut-610',lines:[{name:'قالب',qty:2,price:1000,discount:100}]})),sSaved))[0].status,'unchanged','the same short file again: unchanged');
const sChanged=(await plan(shortFile(shortQuotation({code:'Qut-610',lines:[{name:'قالب',qty:3,price:1000,discount:100}]})),sSaved))[0];
eq([sChanged.status,sChanged.data.total,sChanged.data._erp.report,sChanged.data._erp.importedAt],['update',3335,'short','2026-11-11T08:00:00.000Z'],'a newer short file: updated, still the short report\'s');
const sThenFull=(await plan(fileOf(quotation({code:'Qut-610',customerCode:'101',vat:15,lines:[{name:'قالب',qty:2,price:1000,discount:100}]})),sSaved))[0];
eq([sThenFull.status,sThenFull.data.validUntil,sThenFull.data._erp.report,sThenFull.data.terms.startsWith('شروط الدفع')],['update','2026-11-18',undefined,true],'the full report over a short one: updated with its validity and terms, no longer marked short');
// The short report over a quote the full report saved keeps what it does not carry: the VAT rate, the document's discount, the validity,
// the terms and a line's description.
const fullNew=(await plan(fileOf(quotation({code:'Qut-620',customerCode:'101',documentDiscount:100,payment:'دفعة 50%',delivery:'45 يوم',note:'سعر خاص',lines:[{name:'قالب',qty:2,price:1000,discount:50,description:'وصف ERP'},{name:'جلبة',qty:3,price:200.25}]})),records))[0];
const fSaved=[...records,asSaved(fullNew)];
const sameLines=[{name:'قالب',qty:2,price:1000,discount:50},{name:'جلبة',qty:3,price:200.25}];
const fullThenShort=(await plan(shortFile(shortQuotation({code:'Qut-620',date:'2026/11/03',lines:sameLines})),fSaved))[0];
eq([fullThenShort.status,fullThenShort.reason],['unchanged',Q.ERP_QUOTE_REASONS.unchanged],'the short report of a quote the full report saved, same lines: unchanged (its VAT, discount, validity and terms kept)');
// The document's discount (2026-12-20): the owner's short report carries it in its line totals. Saved net 2450.75 = 1950 + 600.75 - 100.
const carriedLines=[{name:'قالب',qty:2,price:1000,total:1871.6},{name:'جلبة',qty:3,price:200.25,total:579.15}];
const carriedShort=(await plan(shortFile(shortQuotation({code:'Qut-620',date:'2026/11/03',lines:carriedLines})),fSaved))[0];
eq([carriedShort.status,carriedShort.reason],['unchanged',Q.ERP_QUOTE_REASONS.unchanged],'the line totals add up to the saved net (they carry the document discount): unchanged, never discounted twice');
const carriedOff=(await plan(shortFile(shortQuotation({code:'Qut-620',date:'2026/11/03',lines:[carriedLines[0],{...carriedLines[1],total:579.14}]})),fSaved))[0];
eq([carriedOff.status,carriedOff.reason,carriedOff.data,carriedOff.totalCents],['unchanged',Q.ERP_QUOTE_REASONS.unchanged,undefined,fullNew.data.total*100],'a halala a line of rounding, the same items and quantities: the saved quote kept as it is (never the discount taken twice, never a halala rewritten)');
const changedLines=(await plan(shortFile(shortQuotation({code:'Qut-620',date:'2026/11/03',lines:[sameLines[0],{...sameLines[1],qty:4}]})),fSaved))[0];
eq([changedLines.status,changedLines.reason,changedLines.data],['refused',Q.ERP_QUOTE_REASONS.documentDiscountUnknown,undefined],'lines changed in the ERP under a document discount: the short report cannot tell whether the new totals carry it, refused and the saved quote kept');
// Without a document discount the short report updates as before, keeping what it does not carry.
const fullPlain=(await plan(fileOf(quotation({code:'Qut-625',customerCode:'101',payment:'دفعة 50%',delivery:'45 يوم',note:'سعر خاص',lines:[{name:'قالب',qty:2,price:1000,discount:50,description:'وصف ERP'},{name:'جلبة',qty:3,price:200.25}]})),records))[0];
const plainSaved=[...records,asSaved(fullPlain)];
eq((await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:sameLines})),plainSaved))[0].status,'unchanged','no document discount, same lines: unchanged');
const fullThenShortChanged=(await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:[sameLines[0],{...sameLines[1],qty:4}]})),plainSaved))[0];
const kept=fullThenShortChanged.data;
eq([fullThenShortChanged.status,kept.taxRate,kept.discount,kept.validUntil,kept.terms,kept.items[0].description,kept.items[1].quantity,kept._erp.report,kept._erp.documentDiscount,kept._erp.transactionId,kept._erp.no],
 ['update',15,50,'2026-11-18','شروط الدفع: دفعة 50%\nمدة التوريد: 45 يوم\nملاحظات: سعر خاص','قالب — وصف ERP',4,undefined,0,fullPlain.data._erp.transactionId,fullPlain.data._erp.no],'a changed line: updated, the saved VAT rate, validity, terms, description and ERP number kept');
eq(C.quoteTotals(kept.items,kept.discount,kept.taxRate),{subtotal:kept.subtotal,tax:kept.tax,total:kept.total},'its figures are the CRM\'s own');
// What an update changes, part by part (shown with the preview since 2026-12-20, counted in its summary), and the total before and after.
eq([fullThenShortChanged.changed,fullThenShortChanged.totalBeforeCents,fullThenShortChanged.totalCents],[['lines','totals'],Math.round(fullPlain.data.total*100),Math.round(kept.total*100)],'a quantity changed: its lines and figures; the total before and the total saved');
const priceOnly=(await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:[sameLines[0],{...sameLines[1],price:210}]})),plainSaved))[0];
eq([priceOnly.status,priceOnly.changed],['update',['prices','totals']],'a price changed: its prices and figures');
const textOnly=(await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:[sameLines[0],{...sameLines[1],category:'تصنيف آخر'}]})),plainSaved))[0];
eq([textOnly.status,textOnly.changed,textOnly.totalCents,textOnly.totalBeforeCents],['update',['texts'],Math.round(fullPlain.data.total*100),Math.round(fullPlain.data.total*100)],'a category changed: its texts only, the same total');
const dateOnly=(await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/04',lines:sameLines})),plainSaved))[0];
eq([dateOnly.status,dateOnly.changed],['update',['date']],'the date changed: its date only');
eq((await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:[sameLines[0],{...sameLines[1],qty:4}]})),[...records,asSaved({...fullThenShortChanged,data:kept})]))[0].status,'unchanged','the same file again: unchanged');
eq((await plan(shortFile(shortQuotation({code:'Qut-625',date:'2026/11/03',lines:sameLines})),[...records,asSaved({...fullThenShortChanged,data:kept})]))[0].status,'update','and back to the first lines: updated again');
const zeroRate=(await plan(fileOf(quotation({code:'Qut-621',customerCode:'101',vat:0,lines:[{name:'قالب',qty:1,price:1000}]})),records))[0];
const zeroThenShort=(await plan(shortFile(shortQuotation({code:'Qut-621',date:'2026/11/03',lines:[{name:'قالب',qty:2,price:1000}]})),[...records,asSaved(zeroRate)]))[0];
eq([zeroThenShort.status,zeroThenShort.data.taxRate,zeroThenShort.data.tax,zeroThenShort.data.total],['update',0,0,2000],'a quote the full report saved without VAT stays without VAT');
const bigDiscount=(await plan(fileOf(quotation({code:'Qut-622',customerCode:'101',documentDiscount:500,lines:[{name:'قالب',qty:1,price:1000}]})),records))[0];
eq((await plan(shortFile(shortQuotation({code:'Qut-622',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:100}]})),[...records,asSaved(bigDiscount)]))[0].reason,Q.ERP_QUOTE_REASONS.documentDiscountUnknown,'a saved document discount larger than the new lines\' net: refused, never a negative quote');
eq((await plan(shortFile(shortQuotation({code:'Qut-622',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:1000,total:500}]})),[...records,asSaved(bigDiscount)]))[0].status,'unchanged','its lines carrying the discount: unchanged');
eq((await plan(shortFile(shortQuotation({code:'Qut-622',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:1000}]})),[...records,asSaved(bigDiscount)]))[0].status,'unchanged','its lines without it (the saved net plus the discount): unchanged as before');
eq((await plan(shortFile(shortQuotation({code:'Qut-620',date:'2026/11/03',lines:[sameLines[0]]})),[...records,{...asSaved(fullNew),version:2,data:{...fullNew.data,status:'accepted'}}]))[0].status,'edited','a quote edited by hand is left as it is, whichever report comes');
// The owner's year file (2026-12-20, after the first fix): the short report gives the line's price after the document's discount (its
// Price is the net: Price × Qty = Total). The lines add up to the saved net, the same items and quantities: the saved quote stays as it is
// (its prices, its discount), never rewritten with the discount folded into the price; a line changed under it is refused.
const folded=(await plan(fileOf(quotation({code:'Qut-9626',customerCode:'101',documentDiscount:150,lines:[{name:'قالب',qty:1,price:3600,code:'90000001'}]})),records))[0];
const foldedSaved=[...records,asSaved(folded)];
eq([folded.data.subtotal,folded.data.discount,folded.data.total,folded.data._erp.net],[3600,150,3967.5,3450],'saved from the full report: price 3600, the document\'s discount 150, net 3450');
const foldedShort=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:3450,code:'90000001'}]})),foldedSaved))[0];
eq([foldedShort.status,foldedShort.reason,foldedShort.totalCents],['unchanged',Q.ERP_QUOTE_REASONS.unchanged,396750],'the short report with the price after the discount: unchanged, the saved price and discount kept');
const foldedTwo=(await plan(fileOf(quotation({code:'Qut-9627',customerCode:'101',documentDiscount:400,lines:[{name:'قالب',qty:1,price:9200,code:'90000002'},{name:'اكسسوارات',qty:1,price:300,code:'90000003'}]})),records))[0];
const foldedTwoShort=(await plan(shortFile(shortQuotation({code:'Qut-9627',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:8800,code:'90000002'},{name:'اكسسوارات',qty:1,price:300,code:'90000003'}]})),[...records,asSaved(foldedTwo)]))[0];
eq(foldedTwoShort.status,'unchanged','two lines, the discount folded into one price: unchanged');
const foldedMoreQty=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب',qty:2,price:1725,code:'90000001'}]})),foldedSaved))[0];
eq([foldedMoreQty.status,foldedMoreQty.reason],['refused',Q.ERP_QUOTE_REASONS.documentDiscountUnknown],'the same net with another quantity: the lines changed, refused');
const foldedOtherItem=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب آخر',qty:1,price:3450,code:'90000004'}]})),foldedSaved))[0];
eq([foldedOtherItem.status,foldedOtherItem.reason],['refused',Q.ERP_QUOTE_REASONS.documentDiscountUnknown],'the same net with another item: refused');
// What the short report does carry still comes through over a kept quote, its money staying as saved.
const foldedDated=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/05',lines:[{name:'قالب',qty:1,price:3450,code:'90000001'}]})),foldedSaved))[0];
eq([foldedDated.status,foldedDated.changed,foldedDated.data?.date,foldedDated.data?.items?.[0]?.price,foldedDated.data?.discount,foldedDated.data?.total,foldedDated.data?._erp?.documentDiscount,foldedDated.data?._erp?.net,foldedDated.totalBeforeCents,foldedDated.totalCents],
 ['update',['date'],'2026-11-05',3600,150,3967.5,150,3450,396750,396750],'another date in the ERP: only the date changes, the price, the discount and the figures stay as saved');
const foldedRenamed=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب معدّل',qty:1,price:3450,code:'90000001'}]})),foldedSaved))[0];
eq([foldedRenamed.status,foldedRenamed.changed,foldedRenamed.data?.items?.[0]?.price,foldedRenamed.data?.total],['update',['texts'],3600,3967.5],'the item renamed in the ERP: only the texts change');
// Imported again after such an update (or a move), the quote is still kept: the marker stays the full report's, its money untouched.
const datedFile=shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/05',lines:[{name:'قالب',qty:1,price:3450,code:'90000001'}]}));
const datedAgain=(await plan(datedFile,[...records,asSaved(foldedDated)]))[0];
eq([datedAgain.status,foldedDated.data._erp.report,foldedDated.data._erp.documentDiscount],['unchanged',undefined,150],'the same short file again after the update: unchanged, still marked as the full report\'s');
const movedTo=records.map(r=>r.id==='c1'?{...r,data:{...r.data,code:''}}:r.id==='c2'?{...r,data:{...r.data,code:'101'}}:r);
const foldedMoved=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:3450,code:'90000001'}]})),[...movedTo,asSaved(folded)],{codes:I.uniqueCustomerCodes(movedTo)}))[0];
eq([foldedMoved.status,foldedMoved.customerId,foldedMoved.changed,foldedMoved.data?.items?.[0]?.price,foldedMoved.data?.discount,foldedMoved.data?.total,foldedMoved.data?._erp?.report],['update','c2',['customer'],3600,150,3967.5,undefined],'its code points to another customer: moved, its money as saved');
const movedAgain=(await plan(shortFile(shortQuotation({code:'Qut-9626',date:'2026/11/03',lines:[{name:'قالب',qty:1,price:3450,code:'90000001'}]})),[...movedTo,asSaved(foldedMoved)],{codes:I.uniqueCustomerCodes(movedTo)}))[0];
eq([movedAgain.status,movedAgain.customerId],['unchanged','c2'],'the same file again after the move: unchanged');
// The ERP's two reports list a quotation's lines in opposite orders (the live site, 2026-12-20: of the full report's quotes with several
// lines 23% are in their codes' order and 61% the reverse, the short report the mirror of it): the order alone is no change.
const threeLines=[{name:'قالب أ',qty:2,price:900,code:'90000011'},{name:'قالب ب',qty:1,price:700,code:'90000012'},{name:'جلبة',qty:4,price:25,code:'90000013-2'}];
const fullThree=(await plan(fileOf(quotation({code:'Qut-9630',customerCode:'101',lines:threeLines})),records))[0];
const shortOf=(code,lines)=>shortFile(shortQuotation({code,date:'2026/11/03',lines}));
const reversed=(await plan(shortOf('Qut-9630',[...threeLines].reverse()),[...records,asSaved(fullThree)]))[0];
eq([reversed.status,reversed.reason],['unchanged',Q.ERP_QUOTE_REASONS.unchanged],'the short report with the lines in the reverse order: unchanged');
eq((await plan(shortOf('Qut-9630',[threeLines[1],threeLines[0],threeLines[2]]),[...records,asSaved(fullThree)]))[0].status,'unchanged','in another order: unchanged');
const reorderedChange=(await plan(shortOf('Qut-9630',[threeLines[2],{...threeLines[1],price:750},threeLines[0]]),[...records,asSaved(fullThree)]))[0];
eq([reorderedChange.status,reorderedChange.changed,reorderedChange.data?.items?.map(item=>item.code)],['update',['prices','totals'],['90000011','90000012','90000013-2']],'reversed with a price changed: only the price, the lines kept in the saved order');
const swapped=(await plan(shortOf('Qut-9630',[{...threeLines[0],qty:1},{...threeLines[1],qty:2},threeLines[2]]),[...records,asSaved(fullThree)]))[0];
eq([swapped.status,swapped.changed[0]],['update','lines'],'the quantities swapped between two items: a real change of the lines');
const fewer=(await plan(shortOf('Qut-9630',[threeLines[1],threeLines[0]]),[...records,asSaved(fullThree)]))[0];
eq([fewer.status,fewer.changed[0]],['update','lines'],'a line fewer: a real change');
const foldedTwoReversed=(await plan(shortFile(shortQuotation({code:'Qut-9627',date:'2026/11/03',lines:[{name:'اكسسوارات',qty:1,price:300,code:'90000003'},{name:'قالب',qty:1,price:8800,code:'90000002'}]})),[...records,asSaved(foldedTwo)]))[0];
eq(foldedTwoReversed.status,'unchanged','the whole-quotation discount folded into a price, the lines in the reverse order: unchanged');
const twice=[{name:'قالب',qty:1,price:500,code:'90000021'},{name:'قالب',qty:1,price:400,code:'90000021'}];
const fullTwice=(await plan(fileOf(quotation({code:'Qut-9631',customerCode:'101',lines:twice})),records))[0];
eq((await plan(shortOf('Qut-9631',[...twice].reverse()),[...records,asSaved(fullTwice)]))[0].status,'unchanged','one item on two lines at two prices, reversed: matched by its price, unchanged');
eq((await plan(fileOf(quotation({code:'Qut-9630',customerCode:'101',lines:[...threeLines].reverse()})),[...records,asSaved(fullThree)]))[0].status,'unchanged','the full report again with its lines reordered: unchanged');
const shortThree=(await plan(shortOf('Qut-9632',threeLines),records))[0];
eq([shortThree.status,shortThree.data._erp.report],['new','short'],'a new quote of the short report');
eq((await plan(shortOf('Qut-9632',[...threeLines].reverse()),[...records,asSaved(shortThree)]))[0].status,'unchanged','the short report again with its lines reordered: unchanged');
eq((await plan(shortOf('Qut-9630',[threeLines[2],{...threeLines[1],price:750},threeLines[0]]),[...records,asSaved(reorderedChange)]))[0].status,'unchanged','the same file again after the price update: unchanged');
eq((await plan(shortFile(shortQuotation({code:'Qut-623',customerCode:'999',lines:[{name:'قالب',qty:1,price:10}]}),shortQuotation({code:'Qut-624',empName:'مبيعات مكتب',lines:[{name:'قالب',qty:1,price:10}]})),records)).map(p=>p.status),['refused','excluded'],'a customer not in the CRM and «مبيعات مكتب»: as for the full report');
// ---- Saved quotes moved by their ERP code (the owner, 2026-12-20: «انقلهم») -------------------------------------------------------
// After an ERP customers import a code may point to another customer: a quote an earlier file saved moves there even when this file does
// not hold it, with nothing else changed; never when edited by hand, when no customer or several carry the code, outside the importer's
// reach, or for «مبيعات مكتب».
const recoded=records.map(r=>r.id==='c1'?{...r,data:{...r.data,code:''}}:r.id==='c2'?{...r,data:{...r.data,code:'101'}}:r);
const otherFile=fileOf(quotation({code:'Qut-77',customerCode:'101',lines:[{name:'قالب',qty:1,price:500}]}));
const movePlan=async(rows,extra={})=>(await plan(otherFile,rows,{codes:I.uniqueCustomerCodes(rows),...extra})).filter(p=>p.code==='Qut-1');
const savedMove=(await movePlan([...recoded,saved(added)]))[0];
eq([savedMove.status,savedMove.reason,savedMove.customerId,savedMove.movedFrom,savedMove.rows,savedMove.recordId,savedMove.version,savedMove.repId,savedMove.branch,savedMove.before.customerId],
 ['update',Q.ERP_QUOTE_REASONS.movedSaved,'c2','c1',[],added.recordId,1,'rep','الرئيسي','c1'],'a quote an earlier file saved, not in this file: moved to the customer its code points to now');
eq(Q.canonicalQuoteFields(savedMove.data),Q.canonicalQuoteFields(added.data),'its quote fields unchanged');
eq([savedMove.data._erp.appliedHash,savedMove.data._erp.sourceHash,savedMove.data._erp.movedFrom,savedMove.data._erp.movedBy,savedMove.data._erp.importedAt,savedMove.data.performedBy],[added.data._erp.appliedHash,added.data._erp.sourceHash,'c1','owner',added.data._erp.importedAt,'rep'],'its marker kept, noting the move');
eq((await plan(otherFile,[...recoded,saved(added)],{codes:I.uniqueCustomerCodes(recoded)})).map(p=>p.code),['Qut-77','Qut-1'],'listed after the file\'s quotations');
eq(await movePlan([...records,saved(added)]),[],'its code still points to its customer: nothing');
eq(await movePlan([...recoded,{...saved(added),version:2,data:{...added.data,status:'accepted'}}]),[],'edited by hand: not moved');
const twoHolders=recoded.map(r=>r.id==='dupA'?{...r,data:{...r.data,code:'101'}}:r);
eq(await movePlan([...twoHolders,saved(added)]),[],'a code two customers carry: not moved');
eq(await movePlan([...recoded.map(r=>r.id==='c2'?{...r,data:{...r.data,code:'102'}}:r),saved(added)]),[],'a code no customer carries: not moved');
eq(await movePlan([...recoded,saved(added)],{visibleIds:new Set(recoded.map(r=>r.id))}),[],'the quote outside the importer\'s reach: not moved');
eq(await movePlan([...recoded,saved(added)],{customerInRegion:c=>c.id!=='c2'}),[],'the new customer outside the importer\'s region: not moved');
eq(await movePlan([...recoded,saved(added)],{officeEmployees:new Set(['7001'])}),[],'an employee marked «مبيعات مكتب»: not moved');
eq(await movePlan([...recoded,{...saved(added),data:{...added.data,_erp:{...added.data._erp,employeeName:'مبيعات مكتب'}}}]),[],'«مبيعات مكتب» by name: not moved');
const inFileMove=(await plan(base,[...recoded,saved(added)],{codes:I.uniqueCustomerCodes(recoded)})).find(p=>p.code==='Qut-1');
eq([inFileMove.status,inFileMove.reason,inFileMove.customerId,inFileMove.movedFrom],['update',Q.ERP_QUOTE_REASONS.moved,'c2','c1'],'in the file, the same quote moves with the file\'s content');
eq([savedMove.changed,inFileMove.changed.includes('customer')],[['customer'],true],'a move lists the customer as what changes');
// Linked by hand to an opportunity (a record that is not a customer): never moved, in the file or out of it.
const opportunity={id:'opp1',kind:'opportunity',parentId:'c1',assignedTo:'rep',branch:'الرئيسي',version:1,createdAt:'',updatedAt:'',data:{title:'فرصة'}};
const underOpportunity={...saved(added),parentId:'opp1'};
eq(await movePlan([...recoded,opportunity,underOpportunity]),[],'a saved quote linked by hand to an opportunity: not moved');
const linkedInFile=(await plan(base,[...recoded,opportunity,underOpportunity],{codes:I.uniqueCustomerCodes(recoded)})).find(p=>p.code==='Qut-1');
eq([linkedInFile.status,linkedInFile.reason,linkedInFile.movedFrom],['edited',Q.ERP_QUOTE_REASONS.linked,undefined],'in the file, a quote linked by hand to an opportunity is left as it is');
eq(await movePlan([...recoded,{...saved(added),parentId:null}]),[],'a saved quote with no parent: not moved');
// Its representative stays; one the importer may no longer assign is not moved.
eq(await movePlan([...recoded,{...saved(added),assignedTo:'gone'}]),[],'a saved quote of a representative the importer may not assign: not moved');
eq(await movePlan([...recoded,saved(added)],{eligible:new Map()}),[],'no representative the importer may assign: nothing moved');
// The test workbooks are the same bytes whenever they are built (2026-12-20: erp-quotes-http built the short report twice, for the preview
// and for the commit, and zipSync stamped the current time into each entry; when a two-second step fell between them the commit carried
// another file and was refused with 409, a test failure that was not the app's). Built at two clocks an hour apart: identical.
{
  const RealDate = Date, at = shift => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } }; };
  const rows = shortQuotation({code: 'Qut-9900', customerCode: '101', empCode: '7001', empName: 'مندوب', lines: [{name: 'صنف', qty: 1, price: 10}]});
  const fullRows = quotation({code: 'Qut-9901', customerCode: '101', empCode: '7001', empName: 'مندوب', lines: [{name: 'صنف', qty: 1, price: 10}]});
  let a, b, c, d;
  try { at(0); a = erpShortQuotesXlsx(rows); c = erpQuotesXlsx(fullRows); at(3_600_000); b = erpShortQuotesXlsx(rows); d = erpQuotesXlsx(fullRows); }
  finally { globalThis.Date = RealDate; }
  eq([a.equals(b), c.equals(d)], [true, true], 'the short and the full test workbooks do not change with the clock');
  // Every test that uploads a workbook it built gives zipSync a fixed time, so a second build for the commit is the same file.
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname));
  const unfixed = fs.readdirSync(dir).filter(name => /-(http|browser)\.mjs$/.test(name)).filter(name => {
    const text = fs.readFileSync(path.join(dir, name), 'utf8'); return text.split('zipSync(').length - 1 > text.split('mtime: new Date(').length - 1;
  });
  eq(unfixed, [], 'no uploading test zips a workbook at the current time');
}
console.log(`erp-quotes: ${checks} checks passed`);
