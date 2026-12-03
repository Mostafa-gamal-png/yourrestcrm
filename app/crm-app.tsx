'use client';
import {lineCents} from '@/lib/decimal-money';
import {RoleTasksPanel,ServiceLeadsPanel,ServicePerformancePanel} from './service-sales';
import {START_OPPORTUNITY_EVENT,type LeadStart} from '@/lib/service-sales';
import {submitJson,SubmitError} from '@/lib/client-submit';
import {saveOfflineSnapshot,loadOfflineSnapshot,augmentOfflineSnapshot,subscribeOffline,lockOfflineSession,offlineSessionGeneration,offlineOwner,repairOfflineSessionEpoch,type OfflineSnapshot} from '@/lib/offline-store';
import {offlineSubmit,flushOutbox} from '@/lib/offline-submit';
import {sameSnapshot} from '@/lib/same-snapshot';
import {isOfflineLogoutPending,finishPendingOfflineLogout} from '@/lib/offline-auth';
import OfflineStatus from './offline-status';
import {OPEN_CUSTOMER_EVENT} from '@/lib/offline-review';
import {t,useLanguage,direction,getLanguage} from "@/lib/i18n";
import React, { useEffect, useMemo, useState, useCallback, useRef, useDeferredValue } from 'react';
import {CalendarCheck, ListChecks, MessageSquareWarning, Gauge, MapPinned, LayoutDashboard, Factory, Users, Shapes, ClipboardList, FileText, ShieldCheck, Plus, Search, ChevronLeft, CalendarDays, Clock, RefreshCw, Download, Printer, Pencil, Trash2, CheckCircle2, Target, BriefcaseBusiness, Loader2, Layers, Building2, X, SlidersHorizontal, Wrench, Upload, ArchiveRestore} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SidebarProvider, Sidebar, SidebarContent, SidebarHeader, SidebarFooter, SidebarMenu, SidebarMenuItem, SidebarMenuButton, useSidebar } from '@/components/ui/sidebar';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { Empty as EmptySurface, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Toaster, toast } from 'sonner';
import ServiceWorkflow from './customer-service';
import {ServiceQueuePanel,ServiceQueueBanner,QueueBadge,RoleWarning} from './service-queue';
import {SupportPanel,SupportRequestDialog,SupportSheet,useSupport,type SupportBinding} from './support-panel';
import {ComplaintsList,ComplaintRegisterDialog,ComplaintSheet,CustomerComplaints,useComplaints} from './complaints-panel';
import {ServiceTrackingBoard,useServiceTracking} from './service-tracking';
import {ServiceReportSection} from './service-report';
import {ComplaintReportSection} from './complaint-report';
import {MoldRequestsPage} from './mold-requests';
import TrashPage from './trash-page';
import {MyServiceScore,ServiceKpiPage} from './service-kpi';
import type {ServiceQueueEntry} from '@/lib/service-queue';
import {EmailLogout} from './email-login';
import {canViewPage,canUseSalesWorkspace,resolveCRMPage,recordAuthorId,pageRetired} from '@/lib/access';
import {can,pageAllowed,recordCell} from '@/lib/permissions';
import {MemberPermissionsEditor} from './member-permissions';
import {ExportExcelButton,ListExportProvider} from './export-excel-button';
import {LIST_EXPORTS,columnsTable,type ExportLanguage,type ExportTable,type ListColumn,type ListExportPage} from '@/lib/list-export';
import InstallApp from './install-app';
import AppUpdate from './app-update';
import BuildNotice from './build-notice';
import StuckPhonesAlert from './stuck-phones-alert';
import AppReleasePilot from './app-release-pilot';
import MobileNavigation from './mobile-navigation';
import JourneyReport from './journey-report';
import DailyPlansPage,{PlanInboxCard} from './daily-plans';
import MyPlanPage,{TodayPlanCard} from './my-plan';
import {CustomerReviewNotes,ReviewInboxCard} from './supervisor-reviews';
import {FollowupDatePicker} from './followup-date-picker';
import {CustomerEditChanges,CustomerEditHistory,announceCustomerEdits} from './customer-edit-requests';
import CustomerMoldPhotos from './customer-mold-photos';
import {customerEditProposal,proposesCustomerEdit,sentText} from '@/lib/customer-edit-requests';
import TeamHome from './team-home';
import {InactiveCustomersBadge} from './inactive-customers';
import {inactiveAlertMode,ownInactiveCount} from '@/lib/inactive-customers';
import {TeamTodayLink} from './team-today';
import {JourneyTrackerProvider,JourneyTrackingBanner} from './journey-tracker';
import TrackingGate from './tracking-gate';
import DeviceStatusReporter from './device-status-reporter';
import {TeamTrackingCell,TeamTrackingData,canSeeTeamTracking} from './team-tracking';
import {isServiceRole} from '@/lib/customer-service';
import { schemas, stages, stageLabels, roles, today, money, isOpen, isSalesRequest, followupTitle, quoteTotals, type Row, type Member } from '@/lib/crm';
import { customerLocationProblem } from '@/lib/customer-fields';
import { tidyLocationText } from '@/lib/customer-location';
import {regionScope,regionLabels,regionValue,memberCanAccessRegion,scopeRegions} from '@/lib/regions';
import {MemberRegionField,CustomerRegionField} from './region-picker';
import CustomerLocationFields,{CustomerClassificationFields} from './customer-entry-fields';
import {CustomerClassificationEditor,CustomerClassificationSummary} from './customer-classification-fields';
import {CustomerCapacity,CustomerCapacityFields} from './customer-capacity';
import {CUSTOMER_FORM_SECTIONS,CustomerContactsEditor,CustomerFormSection} from './customer-form';
import {CustomerContactsList} from './customer-contacts-list';
import {contactTitleLabel,contactsText,extraContacts,otherContactsSearch} from '@/lib/customer-contacts';
import {MOLD_NEED_TEXT,capacityEditIsDirect,capacityExportColumns,customerCapacity,moldNeedDay,type CustomerCapacity as CapacitySummary} from '@/lib/customer-capacity';
import {CLASSIFICATION_ALL_TEXT,CLASSIFICATION_CHOICES,CLASSIFICATION_FILTER_FIELDS,CLASSIFICATION_TEXT,COMPUTED_SIZE_TEXT,NO_CLASSIFICATION_FILTER,NO_MACHINES,classificationFiltersSet,classificationHidden,classificationLabel,classificationValue,computedFactorySize,customerMachineCount,customerMachineCounts,matchesClassification,type ClassificationFilter} from '@/lib/customer-classification';
import {marketingCorrectionWaits,type CustomerEditChange} from '@/lib/customer-edit-requests';
import LanguageSwitch from './language-switch';
import VoiceField from './voice-field';
import {serviceText} from '@/lib/service-wording';
import ThemeToggle from './theme-toggle';
import {filterVisitRows,lostQuoteVisitIds} from '@/lib/visit-list';
import CustomerMap from './customer-journey-map';
import {normalizeMapSearch,searchMapCustomers} from '@/lib/customer-map-search';
import './map-workspace.css';
import './rep-mobile-shell.css';
import './touch-comfort.css';
import CustomerMachines from './customer-machines';
import {inactiveCustomer,INACTIVE_CUSTOMER_DAYS} from '@/lib/customer-last-purchase';
import ErpCustomersImport from './erp-customers-import';
import ErpCodeReadOnly from './erp-code-readonly';
import SalesWorkspace from './sales-workspace';
import MyTargets from './my-targets';
import CompetitorsWorkspace from './competitors-workspace';
import VisitFields, { type VisitValue } from './visit-fields';
import {isFieldRole,isMarketingRole} from '@/lib/roles';
import { VisitsPage, CustomerVisitDialog, CustomerVisitHistory } from './customer-visits';
import { visitCustomer, visitRequest, customerVisitDue, customerPlanSources, strengthLabels } from '@/lib/customer-visits';
import { recordIndex, type RecordIndex } from '@/lib/record-index';
import VisitsTable from './visits-table';
import {CustomerFollowupsPage,CustomerFollowupDialog} from './customer-followups';
import {isCustomerFollowup,latestCustomerContact,canExecuteCustomerFollowup} from '@/lib/customer-followups';
import { contactTypes, visitPurposes, visitResults, visitOutcomes, visitResult, formatVisitTime, durationLabel, durationNeedsReview, riyadhDate } from '@/lib/visits';
import { machineTypeLabels, machineConditionLabels, machineModelText, completeMachineSpecs } from '@/lib/machines';
import { customerCoordinates } from '@/lib/customer-location';
import { normalizeMemberEmail } from '@/lib/member-email';
import { Pagination, PaginationContent, PaginationItem } from '@/components/ui/pagination';
const nav = [['dashboard', 'لوحة المتابعة', LayoutDashboard], ['customer', 'العملاء', Factory], ['map', 'خريطة المصانع', MapPinned], ['activity', 'الزيارات', ClipboardList], ['complaints', 'الشكاوى', MessageSquareWarning], ['service-kpi', 'تقييم خدمة العملاء', Gauge], ['followup', 'المتابعات', CalendarDays], ['mold-requests', 'طلبات تصنيع القوالب', Wrench], ['journeys', 'تقرير يوم المندوب', MapPinned], ['my-plan', 'خطتي', ListChecks], ['plans', 'خطط المناديب', CalendarCheck], ['quote', 'عروض الأسعار', FileText], ['sales', 'المبيعات', BriefcaseBusiness], ['competitors', 'المنافسين', Users], ['targets', 'المستهدفات وتقييم الأداء', Target], ['team', 'الفريق والصلاحيات', ShieldCheck], ['trash', 'المحذوفات', ArchiveRestore]] as const;
const kindNames: Record<string, string> = { customer: 'مصنع', factory: 'ماكينة / خط إنتاج', opportunity: 'طلب قالب', activity: 'زيارة', quote: 'عرض سعر', team: 'مستخدم' };
const activityTypes = contactTypes;
const outcomes = visitOutcomes;
const quoteStatus: Record<string, string> = { draft: 'مسودة', sent: 'مرسل', accepted: 'مقبول', rejected: 'مرفوض' };
type Audit = { id: string; recordId: string; actor: string; action: string; detail: string; createdAt: string; changes?: CustomerEditChange[] };
type QuoteLine = { description: string; quantity: number; price: number; code?: string; category?: string; unit?: string };
type FormValue = VisitValue | QuoteLine[];
type FormValues = { [field: string]: unknown; items?: QuoteLine[]; id?: string; name?: string; stage?: string; result?: string; outcome?: string; region?: string; regionScope?: string; branch?: string; email?: string; technicalBy?: string; machineCount?: number | null; machineTypes?: string };
type SaveResult = { queued?: boolean; alreadySaved?: boolean; pendingApproval?: boolean; approvalStage?: 'supervisor'|'sales_manager'; requestStatus?: string };
type RequestFailure = { message?: string; status?: number; code?: string; existingId?: string; moveRequest?: boolean };
const crmFailure = (e: unknown): RequestFailure => typeof e === 'object' && e !== null ? e : {};
/** The refusal of a save whose record changed after the form opened (app/api/crm/route.ts), and what the form says once it took the newest copy. */
const RECORD_CHANGED = 'تغيّر السجل بواسطة مستخدم آخر. حدّث الصفحة ثم أعد التعديل.';
const RECORD_REBASED = 'وصلت نسخة أحدث من هذا السجل، وأُبقيت تعديلاتك عليها. راجعها ثم اضغط حفظ مرة أخرى.';
const fieldValue = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? value : '';
type ModelContext = { registerTool?: (tool: object, options: { signal: AbortSignal }) => unknown };
function Pick({ value, onChange, options, placeholder = 'اختر', disabled = false, label }: {
    value: string;
    onChange: (s: string) => void;
    options: [
        string,
        string
    ][];
    placeholder?: string;
    disabled?: boolean;
    label?: string;
}) { useLanguage(); return <Select dir={direction()} value={value || undefined} onValueChange={onChange} disabled={disabled}><SelectTrigger className="pick" aria-label={t(label) || t(placeholder)}><SelectValue placeholder={t(placeholder)}/></SelectTrigger><SelectContent>{t(options.filter(x => x[0]).map(([v, l]) => <SelectItem key={v} value={v}>{t(l)}</SelectItem>))}</SelectContent></Select>; }
function Empty({ title, text, action, label = 'إضافة', Icon = Layers }: {
    title: string;
    text?: string;
    action?: () => void;
    label?: string;
    Icon?: LucideIcon;
}) { useLanguage(); return <EmptySurface className="empty"><EmptyHeader><EmptyMedia className="empty-icon"><Icon size={27}/></EmptyMedia><EmptyTitle>{t(title)}</EmptyTitle>{text && <EmptyDescription>{t(text)}</EmptyDescription>}</EmptyHeader>{action && <button className="btn primary" onClick={action}><Plus size={17}/>{t(label)}</button>}</EmptySurface>; }
function Badge({ stage }: {
    stage: string;
}) { useLanguage(); return <span className={'badge ' + stage}>{t(stageLabels[stage]) || t(quoteStatus[stage]) || t(outcomes[stage]) || t(stage)}</span>; }
function NavMenu({ view, go, role, who, queue, extra=0, complaints=0, customers=0 }: {
    view: string;
    go: (s: string) => void;
    role?:string;
    /** The signed-in member: a screen the administrator hid is not listed («الصلاحيات», lib/permissions.ts). */
    who?:Member|null;
    queue?:ServiceQueueEntry[];
    extra?:number;
    /** What waits for the reader on the complaints page, when they have one. */
    complaints?:number;
    /** «عملاء واقفين»: a representative's own customers with no purchase in 60 days (app/inactive-customers.tsx). */
    customers?:number;
}) { useLanguage(); const { setOpenMobile } = useSidebar(); return <SidebarMenu>{t(nav.filter(n=>!!role&&!pageRetired(n[0])&&(who?pageAllowed(who,n[0]):canViewPage(role,n[0]))).map(([id, label, Icon]) => <SidebarMenuItem key={id}><SidebarMenuButton className="nav-item" isActive={view === id} onClick={() => { go(id); setOpenMobile(false); }}><Icon size={20}/><span>{id==='targets'&&isFieldRole(role)?(getLanguage()==='ar'?'مستهدفي':'My targets'):id==='plans'&&isFieldRole(role)?(getLanguage()==='ar'?'خطة الغد':'Tomorrow\'s plan'):id==='journeys'&&getLanguage()==='en'?'Daily route':t(serviceText(role,label))}</span>{id==='activity'&&(queue||extra>0)&&<QueueBadge entries={queue||[]} extra={extra}/>}{id==='complaints'&&complaints>0&&<QueueBadge entries={[]} extra={complaints}/>}{id==='customer'&&<InactiveCustomersBadge count={customers}/>}{view === id && <span className="nav-active"/>}</SidebarMenuButton></SidebarMenuItem>))}</SidebarMenu>; }
async function request<T = OfflineSnapshot>(body?: Record<string, unknown>) { try{return await submitJson<T>('/api/crm',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'},{language:getLanguage()});}catch(error){if(error instanceof SubmitError)throw Object.assign(error,error.body||{},{status:error.status});throw error;} }
function downloadCsv(name: string, headers: string[], rows: unknown[][]) { const esc = (x: unknown) => { let s = String(x ?? ''); if (/^[=+\-@\t\r]/.test(s))
    s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; }; const a = document.createElement('a'); const url = URL.createObjectURL(new Blob(['\ufeff' + [headers.map(t), ...rows].map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' })); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }
function normalizeSearch(value:string){return value.normalize('NFKD').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).toLowerCase().trim();}
const recordTitle = (r: Row | undefined): string => !r ? '—' : r.kind === 'opportunity' ? followupTitle(r) : r.kind === 'activity' ? r.data.summary : r.kind === 'quote' ? r.data.number : r.data.name;
/** What the list search matches a record against: its title, its customer's name, its own fields and, for a customer, its machines. */
function recordSearchText(r: Row, index: RecordIndex): string { return normalizeSearch([recordTitle(r), index.ancestor(r, 'customer', 5)?.data.name, r.data.city, r.data.code, machineModelText(r.data), r.data.phone, r.data.phone2, r.data.contact, r.data.contact2, ...(r.kind === 'customer' ? otherContactsSearch(r.data) : []), r.data.product, r.data.region, r.data.address, r.data.machineTypes, r.data.visitNumber, r.data.result, r.data.recordedByEmail, ...(r.kind === 'customer' ? index.children(r.id, 'factory').flatMap(x => [x.data.name, x.data.machineBrand, x.data.machineModel]) : [])].join(' ')); }
/** The holder's first opening of an assigned request is recorded once. Resolves true when something was sent. */
function recordSeen(entry: ServiceQueueEntry): Promise<boolean> {
    if (!entry.permissions.seen || entry.seenAt) return Promise.resolve(false);
    return submitJson('/api/customer-service', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'seen', id: entry.id, version: entry.version, requestId: crypto.randomUUID() }) }, { language: getLanguage() }).then(() => true);
}
export default function CRM() {
    const {language}=useLanguage();const say=(ar:string,en:string)=>language==='ar'?ar:en;
    const [view, setView] = useState('dashboard'), [records, setRecords] = useState<Row[]>([]), [members, setMembers] = useState<Member[]>([]), [me, setMe] = useState<Member | null>(null), [audits, setAudits] = useState<Audit[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [auth, setAuth] = useState(false), [busy, setBusy] = useState(false);
    const [q, setQ] = useState(''), [staffFilter, setStaffFilter] = useState('all'), [stageFilter, setStageFilter] = useState('all'), [strengthFilter, setStrengthFilter] = useState('all'), [month, setMonth] = useState(today().slice(0, 7)), [regionFilter, setRegionFilter] = useState('all'), [inactiveOnly, setInactiveOnly] = useState(false), [pageIndex, setPageIndex] = useState(1), [mapFocusId, setMapFocusId] = useState<string | null>(null);
    const [form, setForm] = useState<{
        kind: string;
        row?: Row;
        data: FormValues;
        parentId: string;
        createKey?: string;
        /** «طلبات تعديل بيانات العميل»: the key of this opening of an existing customer's form, so a repeated send is the same request. */
        editKey?: string;
        memberSnapshot?: string;
        memberConflict?: boolean;
        trackingPending?: boolean;
        confirmTrackingPending?: boolean;
        /** The server refused a change of region the customer's representative does not cover, saying a move request to the sales manager may be sent (2026-12-02). */
        moveOffered?: boolean;
    } | null>(null), [formError, setFormError] = useState(''), [detailId, setRawDetailId] = useState<string | null>(null), [detailTab, setDetailTab] = useState('info'), [deleting, setDeleting] = useState<Row | null>(null), [printQuote, setPrintQuote] = useState<Row | null>(null);
    const [compactNavigation,setCompactNavigation]=useState(false),[mobileAccountOpen,setMobileAccountOpen]=useState(false);
    const [filtersOpen,setFiltersOpen]=useState(false),[offline,setOffline]=useState(false),[formDirty,setFormDirty]=useState(false),[discardForm,setDiscardForm]=useState(false);
    const [customerLocationPending,setCustomerLocationPending]=useState(false);
    // «فريقي اليوم» opens «تقرير يوم المندوب» on one member; leaving the page forgets it.
    // The one-shot handoff to «تقرير يوم المندوب»: the member and the day «فريقي اليوم» or the red card opened it on (go() clears both).
    const [journeyMember,setJourneyMember]=useState(''),[journeyDay,setJourneyDay]=useState('');
    // «خطط المناديب» (app/daily-plans.tsx): the day and the member the reminder card opened the page on (go() clears both).
    const [planDay,setPlanDay]=useState(''),[planMember,setPlanMember]=useState('');
    // «عملاؤك اللي ما اشتروش»: a representative's customers page narrowed to the customers assigned to them (never through the staff filter).
    const [ownOnly,setOwnOnly]=useState(false);
    // The customers page's filters by «حجم المصنع» (computed) and «اهتمام العميل» (lib/customer-classification.ts, 2026-11-18); the
    // opportunity grade is each visit's «قوة الفرصة», filtered on the visits list (strengthFilter).
    const [classFilter,setClassFilter]=useState<ClassificationFilter>(NO_CLASSIFICATION_FILTER);
    // React state updates are asynchronous: lock before the first await so a
    // second submit from the same rendered form cannot issue another write.
    const masterSaveLock=useRef(false);
    // The refresh that follows a saved customer or machine, while it runs: an edit opened meanwhile waits for it (start below).
    const afterSaveRefresh=useRef<Promise<unknown>|null>(null),startRef=useRef<typeof start|null>(null);
    // «استيراد من ERP»: the administrator and the sales manager update their customers' ERP codes from the ERP customer export.
    const [erpCustomersOpen,setErpCustomersOpen]=useState(false);
    const canImportErpCustomers=(me?.role==='admin'||me?.role==='manager')&&can(me,'customer','import');
    const erpCustomersVisible=erpCustomersOpen&&canImportErpCustomers;
    useEffect(()=>{if(!canImportErpCustomers)setErpCustomersOpen(false);},[canImportErpCustomers]);
    const [offlineStorageError,setOfflineStorageError]=useState(''),[refreshing,setRefreshing]=useState(false);
    const snapshotRef=useRef<OfflineSnapshot|null>(null),loadGeneration=useRef(0),snapshotGeneration=useRef(0);
    const [serviceDetailId,setServiceDetailId]=useState(''),[serviceFilter,setServiceFilter]=useState('all'),[serviceQueue,setServiceQueue]=useState<ServiceQueueEntry[]>([]);
    // Customer-service assistance: its data, and the request form or the request being read.
    const support=useSupport({me,records,members}),[supportDialog,setSupportDialog]=useState<{kind:'request';customerId:string}|{kind:'detail';id:string}|null>(null);
    const tracking=useServiceTracking({me,records}),complaints=useComplaints({me,records}),[complaintDialog,setComplaintDialog]=useState<{kind:'register'}|{kind:'detail';id:string}|null>(null);
    // A request named by a notification or a link, opened once the account's data is in hand.
    const pendingServiceCase=useRef('');
    // A customer named by the Android app's «تنبيه المصانع القريبة» notification (lib/nearby-customers.ts), opened once the data is in hand.
    const pendingNearby=useRef('');
    // «شكوى تنتظرك» (lib/complaint-alerts.ts, Android 1.0.14): a complaint a tapped notification names, held until the page has its data.
    const pendingComplaint=useRef('');
    const [followupEditor,setFollowupEditor]=useState<{initial?:Row;customerId?:string;key:string}|null>(null);
    const [visitEditor, setVisitEditor] = useState<{
        initial?: Row;
        competitorName?: string;
        showCompetitor?: boolean;
        customerId?: string;
        requestId?: string;
        machineId?: string;
        /** A new opportunity started from a record: «مصدر الفرصة» filled in and locked (app/service-sales.tsx). */
        lead?: LeadStart;
        editorKey: string;
    } | null>(null);
    // «المحذوفات» follows the member's «حذف» cells (lib/permissions.ts trashScopeOf), not the role alone.
    const trashOpen=!!me&&pageAllowed(me,'trash');
    const go = useCallback((v: string) => { v=resolveCRMPage(me?.role||'',v,me?.access?.hidden,trashOpen);setView(v); setFiltersOpen(false); setServiceFilter('all'); setQ(''); setStageFilter('all'); setRegionFilter('all'); setInactiveOnly(false); setOwnOnly(false); setJourneyMember(''); setJourneyDay(''); setPlanDay(''); setPlanMember(''); setPageIndex(1); window.history.replaceState(null, '', '#' + v); }, [me?.role,me?.access?.hidden,trashOpen]);
    const applySnapshot=useCallback((d:OfflineSnapshot)=>{
        if(isOfflineLogoutPending())return;
        const previous=snapshotRef.current?.me;
        if(previous&&offlineOwner(previous).stamp!==offlineOwner(d.me).stamp){
            setVisitEditor(null);setFollowupEditor(null);setForm(null);setRawDetailId(null);setMobileAccountOpen(false);setErpCustomersOpen(false);setDeleting(null);setPrintQuote(null);setServiceDetailId('');setSupportDialog(null);setDiscardForm(false);setFormDirty(false);
        }
        // The same data again (the server confirming the device's copy, or that copy announced once more after saving) leaves the screen as it is.
        if(!snapshotRef.current||!sameSnapshot(snapshotRef.current,d)){snapshotRef.current=d;setRecords(d.records);setMembers(d.members);setMe(d.me);setAudits(d.audits);setServiceQueue(Array.isArray(d.serviceQueue)?d.serviceQueue as ServiceQueueEntry[]:[]);}
        if(pendingServiceCase.current){const id=pendingServiceCase.current;pendingServiceCase.current='';const entry=(d.serviceQueue as ServiceQueueEntry[]|undefined)?.find(item=>item.id===id);if(entry)void recordSeen(entry).catch(()=>{});setVisitEditor(null);setServiceDetailId(id);}
        setView(current=>resolveCRMPage(d.me.role,current,d.me.access?.hidden,pageAllowed(d.me,'trash')));setAuth(false);setError('');
    },[]);
    const clearSession=useCallback(()=>{
        ++snapshotGeneration.current;
        snapshotRef.current=null;setRecords([]);setMembers([]);setMe(null);setAudits([]);setServiceQueue([]);setVisitEditor(null);setFollowupEditor(null);setForm(null);setRawDetailId(null);setDeleting(null);setPrintQuote(null);setServiceDetailId('');setSupportDialog(null);setDiscardForm(false);setFormDirty(false);setMobileAccountOpen(false);setErpCustomersOpen(false);setAuth(true);
    },[]);
    const refreshLocal=useCallback(async()=>{
        const generation=++snapshotGeneration.current;
        if(isOfflineLogoutPending()){clearSession();setError(getLanguage()==='ar'?'سجّل الدخول لفتح بياناتك.':'Sign in to open your data.');return null;}
        const cached=await loadOfflineSnapshot();
        if(cached){const d=await augmentOfflineSnapshot(cached);if(generation!==snapshotGeneration.current||isOfflineLogoutPending())return null;applySnapshot(d);return d;}
        return null;
    },[applySnapshot,clearSession]);
    /** True only when this call put the server's answer on screen (not the device copy, not a failure, not a later call's answer). */
    const loadFromServer = useCallback(async ():Promise<boolean> => {
        const generation=++loadGeneration.current;
        // A lock whose localStorage write failed is mended before the generation is read, so this load's save is kept (lib/offline-store.ts).
        await repairOfflineSessionEpoch().catch(()=>false);if(generation!==loadGeneration.current)return false;
        const sessionGeneration=offlineSessionGeneration();setError('');
        try{
            if(isOfflineLogoutPending()){await finishPendingOfflineLogout().catch(()=>{});clearSession();setError(getLanguage()==='ar'?'سجّل الدخول لفتح بياناتك.':'Sign in to open your data.');return false;}
            if(navigator.onLine===false){const cached=await refreshLocal();if(!cached)throw new Error(getLanguage()==='ar'?'افتح التطبيق وسجّل الدخول مرة بالإنترنت أولًا لتجهيز بياناتك للعمل بدون شبكة.':'Open the app and sign in online once to prepare offline data.');return false;}
            const stale=()=>generation!==loadGeneration.current||sessionGeneration!==offlineSessionGeneration()||isOfflineLogoutPending();
            // Opening the app: this account's copy on the device is on screen at once, and the server's answer replaces it when it comes.
            const first=!snapshotRef.current;
            if(first){const cached=await refreshLocal().catch(()=>null);if(generation!==loadGeneration.current)return false;if(cached){setLoading(false);setRefreshing(true);}}
            const d=await request();
            if(stale())return false;
            const augmented=await augmentOfflineSnapshot(d);if(stale())return false;applySnapshot(augmented);setLoading(false);setRefreshing(false);
            // Saved for working offline after it is on screen, not before.
            try{await saveOfflineSnapshot(d,sessionGeneration);setOfflineStorageError('');}catch{setOfflineStorageError(getLanguage()==='ar'?'تعذر تجهيز الحفظ على الجهاز. تحقق من مساحة التخزين قبل العمل بدون شبكة.':'Device storage is unavailable. Check storage before working offline.');}
            // The first save of a session unlocks the device's queue: what waited in it is sent now, not at the next half-minute.
            if(first&&!stale())void flushOutbox(d.me).catch(()=>{});
            return true;
        }catch(e){
            if(generation!==loadGeneration.current)return false;
            const failure=crmFailure(e);
            if(failure.status===401||failure.status===403){await lockOfflineSession();clearSession();setError(failure.message||'');return false;}
            const cached=await refreshLocal().catch(()=>null);
            if(!cached){setError(failure.message||'');setAuth(failure.status===401);}
            return false;
        }finally{if(generation===loadGeneration.current){setLoading(false);setRefreshing(false);}}
    },[applySnapshot,clearSession,refreshLocal]);
    const load = useCallback(async () => {await loadFromServer();},[loadFromServer]);
    useEffect(()=>subscribeOffline(()=>{const generation=++snapshotGeneration.current;void (async()=>{
        const cached=await loadOfflineSnapshot().catch(()=>null);
        if(generation!==snapshotGeneration.current)return;
        if(isOfflineLogoutPending()||!cached&&snapshotRef.current){++loadGeneration.current;clearSession();setError(getLanguage()==='ar'?'سجّل الدخول مجددًا؛ الإدخالات المنتظرة محفوظة على الجهاز.':'Sign in again; pending entries remain on this device.');return;}
        if(cached){const d=await augmentOfflineSnapshot(cached);if(generation!==snapshotGeneration.current||isOfflineLogoutPending())return;applySnapshot(d);setLoading(false);}
    })().catch(()=>{});}),[applySnapshot,clearSession]);
    useEffect(()=>{
        if(!me)return;let disposed=false;
        const sync=()=>{if(!disposed&&navigator.onLine!==false&&!isOfflineLogoutPending())void flushOutbox(me).catch(()=>{});};
        const resume=()=>{if(!disposed&&navigator.onLine!==false)void load().then(sync).catch(()=>{});};
        const visible=()=>{if(document.visibilityState==='visible')resume();};
        sync();window.addEventListener('online',resume);window.addEventListener('focus',resume);document.addEventListener('visibilitychange',visible);
        const timer=window.setInterval(sync,30000);
        return()=>{disposed=true;window.clearInterval(timer);window.removeEventListener('online',resume);window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',visible);};
    },[me?.id,me?.authVersion,me?.role,me?.regionScope,load]);
    // A new customer-service request reaches a signed-in, connected, idle user within ten minutes; any open editor is left alone.
    const editorOpenRef=useRef(false),signedIn=!!me;
    useEffect(()=>{editorOpenRef.current=!!(form||visitEditor||followupEditor||serviceDetailId||supportDialog||complaintDialog?.kind==='register'||complaintEntry||detailId||deleting||printQuote||erpCustomersOpen);});
    useEffect(()=>{
        if(!signedIn)return;
        const timer=window.setInterval(()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false&&!editorOpenRef.current)void load().catch(()=>{});},600000);
        return()=>window.clearInterval(timer);
    },[signedIn,load]);
    // The Android app announces a tapped notification; a screen with unsaved work is never replaced underneath the person.
    useEffect(()=>{
        const open=(event:Event)=>{
            const id=(event as CustomEvent<{id?:unknown}>).detail?.id;
            if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(id))return;
            if(!snapshotRef.current){pendingServiceCase.current=id;return;}
            if(editorOpenRef.current){toast.info(getLanguage()==='ar'?'وصلك طلب من خدمة العملاء. أنهِ ما بين يديك ثم افتحه من الزيارات.':'A customer-service request arrived. Finish what you are doing, then open it from Visits.');return;}
            const entry=(snapshotRef.current.serviceQueue as ServiceQueueEntry[]|undefined)?.find(item=>item.id===id);
            if(entry)void recordSeen(entry).catch(()=>{});
            go('activity');setServiceDetailId(id);
        };
        window.addEventListener('yourrest:open-service-case',open);
        return()=>window.removeEventListener('yourrest:open-service-case',open);
    },[go]);
    // «تنبيه المصانع القريبة» (lib/nearby-customers.ts): a tapped notification opens «خريطة المصانع» on the nearest customer it names (the
    // customer's card when the map is hidden from the member). The id is only a hint: the customer opens only if this member's data has it,
    // and a screen with unsaved work is never replaced underneath the person.
    const openNearby=useCallback((id:string)=>{
        const d=snapshotRef.current;if(!d)return;
        if(editorOpenRef.current){toast.info(getLanguage()==='ar'?'اقتربت من مصنع بحاجة إلى زيارة. أنهِ ما بين يديك ثم افتحه من «خريطة المصانع».':'You are near a factory that needs a visit. Finish what you are doing, then open it from the factory map.');return;}
        if(pageAllowed(d.me,'map')){go('map');setMapFocusId(id);return;}
        if(d.records.some(r=>r.id===id&&r.kind==='customer')){setFollowupEditor(null);setVisitEditor(null);setDetailTab('info');setRawDetailId(id);}
    },[go]);
    useEffect(()=>{
        const open=(event:Event)=>{
            const id=(event as CustomEvent<{id?:unknown}>).detail?.id;
            if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(id))return;
            if(!snapshotRef.current||!me){pendingNearby.current=id;return;}
            openNearby(id);
        };
        window.addEventListener('yourrest:open-nearby-customer',open);
        return()=>window.removeEventListener('yourrest:open-nearby-customer',open);
    },[openNearby,me]);
    useEffect(()=>{if(!me||!snapshotRef.current||!pendingNearby.current)return;const id=pendingNearby.current;pendingNearby.current='';openNearby(id);},[me,openNearby]);
    // «فتح العميل الموجود» of a new customer kept on the device (app/offline-status.tsx): the customer's sheet, only if this member's data holds it;
    // a screen with unsaved work is never replaced underneath the person.
    useEffect(()=>{
        const open=(event:Event)=>{
            const id=(event as CustomEvent<{id?:unknown}>).detail?.id,d=snapshotRef.current;
            if(typeof id!=='string'||!d||!d.records.some(r=>r.id===id&&r.kind==='customer'))return;
            if(editorOpenRef.current){toast.info(getLanguage()==='ar'?'أنهِ ما بين يديك ثم افتح العميل من قائمة العملاء.':'Finish what you are doing, then open the customer from the customers list.');return;}
            setFollowupEditor(null);setVisitEditor(null);setDetailTab('info');setRawDetailId(id);
        };
        window.addEventListener(OPEN_CUSTOMER_EVENT,open);
        return()=>window.removeEventListener(OPEN_CUSTOMER_EVENT,open);
    },[]);
    // «شكوى تنتظرك» (the owner, 2026-11-16, GSCO list item 3; Android 1.0.14): a tapped notification opens the complaint where this member
    // meets complaints («الشكاوى», or «الزيارات» for the sales team). The id is only a hint: the sheet opens only if this member's complaints
    // hold it (lib/complaints.ts decides), and a screen with unsaved work is never replaced underneath the person.
    const refreshComplaints=complaints.refresh;
    const openComplaint=useCallback((id:string)=>{
        const d=snapshotRef.current;if(!d)return;
        if(editorOpenRef.current){toast.info(getLanguage()==='ar'?'وصلتك شكوى تنتظر إجراءك. أنهِ ما بين يديك ثم افتحها من الشكاوى.':'A complaint is waiting for you. Finish what you are doing, then open it from Complaints.');return;}
        go(canViewPage(d.me.role,'complaints')?'complaints':'activity');setVisitEditor(null);setComplaintDialog({kind:'detail',id});void refreshComplaints();
    },[go,refreshComplaints]);
    useEffect(()=>{
        const open=(event:Event)=>{
            const id=(event as CustomEvent<{id?:unknown}>).detail?.id;
            if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(id))return;
            if(!snapshotRef.current||!me){pendingComplaint.current=id;return;}
            openComplaint(id);
        };
        window.addEventListener('yourrest:open-complaint',open);
        return()=>window.removeEventListener('yourrest:open-complaint',open);
    },[openComplaint,me]);
    // «بدء فرصة جديدة من …» (app/service-sales.tsx StartOpportunityButton): the new-opportunity form on the record's customer, its source locked.
    useEffect(()=>{
        const start=(event:Event)=>{
            const detail=(event as CustomEvent<LeadStart>).detail;
            if(!me||!detail||typeof detail.customerId!=='string'||typeof detail.id!=='string')return;
            if(!can(me,'activity','add')){toast.error(getLanguage()==='ar'?'غير مسموح لك بالإضافة في الزيارات. راجع مدير النظام.':'You are not allowed to add in Visits. Ask the administrator.');return;}
            setComplaintDialog(null);setSupportDialog(null);setServiceDetailId('');setFollowupEditor(null);setRawDetailId(null);setForm(null);
            setVisitEditor({customerId:detail.customerId,lead:detail,editorKey:crypto.randomUUID()});
        };
        window.addEventListener(START_OPPORTUNITY_EVENT,start);
        return()=>window.removeEventListener(START_OPPORTUNITY_EVENT,start);
    },[me]);
    useEffect(()=>{if(!me||!snapshotRef.current||!pendingComplaint.current)return;const id=pendingComplaint.current;pendingComplaint.current='';openComplaint(id);},[me,openComplaint]);
    const createdCustomer=useCallback(async(id:string)=>{
        let d=await refreshLocal();let customer=d?.records.find(r=>r.id===id&&r.kind==='customer');
        if(!customer){await load();d=snapshotRef.current;customer=d?.records.find(r=>r.id===id&&r.kind==='customer');}
        if(!customer)throw new Error(getLanguage()==='ar'?'تعذر تحميل العميل المحفوظ.':'Could not load the saved customer.');
        return customer;
    },[refreshLocal,load]);
    useEffect(()=>{const query=window.matchMedia('(max-width: 1023px)');const update=()=>{setCompactNavigation(query.matches);if(!query.matches)setMobileAccountOpen(false);};update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update);},[]);
    useEffect(()=>{const update=()=>setOffline(navigator.onLine===false);update();window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
    useEffect(() => { const after = () => setPrintQuote(null); window.addEventListener('afterprint', after); return () => window.removeEventListener('afterprint', after); }, []);
    useEffect(() => { load(); const hash = window.location.hash.slice(1), link = /^service-case=([A-Za-z0-9_-]{1,200})$/.exec(hash), nearby = /^nearby=([A-Za-z0-9_-]{1,200})$/.exec(hash), complaint = /^complaint=([A-Za-z0-9_-]{1,200})$/.exec(hash); if (link) { pendingServiceCase.current = link[1]; window.history.replaceState(null, '', '#activity'); } if (nearby) { pendingNearby.current = nearby[1]; window.history.replaceState(null, '', '#map'); } if (complaint) { pendingComplaint.current = complaint[1]; window.history.replaceState(null, '', window.location.pathname + window.location.search); } const v = link ? 'activity' : nearby ? 'map' : complaint ? '' : hash === 'factory' ? 'customer' : (hash === 'opportunity'||hash === 'service') ? 'activity' : hash; if (v==='reports'||nav.some(n => n[0] === v))
        setView(v); }, [load]);
    useEffect(() => { const context = (document as Document & { modelContext?: ModelContext }).modelContext; if (!context?.registerTool)
        return; const lifecycle = new AbortController(); for (const tool of [{ name: 'read_crm_summary', title: 'قراءة ملخص يورست', description: 'Read the currently authorized CRM totals without modifying data.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true }, execute: async (input: Record<string, unknown>) => { if (!input || Object.keys(input).length)
                throw new Error('No parameters accepted'); const d = await request(); const opp = d.records.filter((r: Row) => isSalesRequest(r)); const threads = customerVisitDue(d.records); return { customers: d.records.filter((r: Row) => r.kind === 'customer').length, openOpportunities: opp.filter(isOpen).length, openFollowups: threads.length, overdue: threads.filter((r: Row) => !!r.data.nextDate && r.data.nextDate && r.data.nextDate < today()).length }; } }, { name: 'navigate_crm', title: 'فتح قسم في يورست', description: 'Navigate to a CRM section. Does not create or modify any record.', inputSchema: { type: 'object', properties: { section: { type: 'string', enum: nav.filter(n=>!!me&&pageAllowed(me,n[0])).map(n => n[0]) } }, required: ['section'], additionalProperties: false }, annotations: { readOnlyHint: false }, execute: async (input: { section: string }) => { if (!input || Object.keys(input).some(k => k !== 'section') || !me||!nav.some(n => n[0] === input.section&&pageAllowed(me,n[0])))
                throw new Error('Invalid section'); go(input.section); await new Promise(r => requestAnimationFrame(r)); return { section: input.section }; } }]) {
        try {
            Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => { });
        }
        catch { }
    } return () => lifecycle.abort(); }, [go,me?.role]);
    useEffect(()=>{if(!me)return;const next=resolveCRMPage(me.role,view,me.access?.hidden,pageAllowed(me,'trash'));if(next!==view)go(view);else if(window.location.hash==='#reports')window.history.replaceState(null,'','#'+next);},[me,view,go]);
    // Lookups over the snapshot, built once per snapshot: a row, a list or a search no longer scans every record for each row it draws.
    const index = useMemo(() => recordIndex(records), [records]);
    const all = (kind: string) => index.ofKind(kind);
    const row = index.get;
    const member = (id: string) => members.find(m => m.id === id)?.name || '—';
    const title = recordTitle;
    const customerFor = (r: Row | undefined): Row | undefined => index.ancestor(r, 'customer', 5);
    const machineFor = (r: Row | undefined): Row | undefined => index.ancestor(r, 'factory', 4);
    const manage = !!me && ['admin', 'manager'].includes(me.role);
    const salesWorkspace=!!me&&canUseSalesWorkspace(me.role),permittedView=!!me&&pageAllowed(me,view);
    // «الصلاحيات» (lib/permissions.ts): what the administrator switched off for this member hides its buttons; the server refuses it too.
    const allowedCell=(record:Row,action:'edit'|'delete')=>{const cell=recordCell(record.kind,action,record);return !cell||can(me,cell[0],cell[1]);};
    // Adding a machine to a customer: the sales roles for their team's customers, a representative for their own.
    const canAddMachineTo=(customer:Row)=>customer.kind==='customer'&&!!me&&can(me,'customer','edit')&&!customer.data._readOnly&&!customer.data._masterReadOnly&&(isFieldRole(me.role)?customer.assignedTo===me.id:salesWorkspace&&!customer.data._masterRoutingReadOnly);
    const regionalDirectory=isFieldRole(me?.role)&&['customer','map'].includes(view);
    const effectiveStaffFilter=isFieldRole(me?.role)?'all':staffFilter;
    // A representative searches Clients, and since 2026-11-18 their own visits and follow-ups too (the owner: «عايز المناديب يقدروا يعملوا بحث على العملاء فى الزيارات والمتابعات»).
    const canSearch=!isFieldRole(me?.role)||['customer','activity','followup'].includes(view);
    const searchQuery=canSearch?q:'';
    // Customer service corrects a customer's details like a representative (the owner, 2026-11-07): the customers of its branch in its regions, as the
    // server allows (their rows arrive read only for everything else); never routing, delete, machines or commercial records.
    const serviceDetailsEdit=(record:Row)=>!!me&&isServiceRole(me.role)&&record.kind==='customer'&&record.branch===me.branch&&memberCanAccessRegion(me,record.data.region);
    const canEditRecord=(record:Row)=>!record.data._offlineState&&!record.data._offlineAcknowledged&&!record.data._teamReadOnly&&allowedCell(record,'edit')&&!!me&&(isServiceRole(me.role)?serviceDetailsEdit(record):!record.data._readOnly&&!record.data._masterReadOnly&&(isFieldRole(me.role)?record.kind==='customer'||record.kind==='factory'&&record.assignedTo===me.id:record.kind==='activity'||salesWorkspace));
    const canManageRecordRouting=(record:Row)=>canEditRecord(record)&&!record.data._masterRoutingReadOnly&&!!me&&!isServiceRole(me.role);
    // «حذف» (lib/permissions.ts): whoever has the cell on, for a record they may delete; the same scope as the server's recordDeleteGuard,
    // best effort (the server decides): the administrator any; a sales manager or supervisor what they may edit and route (their team); a
    // representative a customer of their regions, or a visit or follow-up they recorded; customer service none (service requests stay).
    const deleteScope=(record:Row)=>!!me&&(me.role==='admin'||(isFieldRole(me.role)?!record.data._readOnly&&(record.kind==='customer'?!isMarketingRole(me.role)&&!record.data._masterReadOnly&&record.assignedTo===me.id:record.kind==='activity'&&recordAuthorId(record,members)===me.id):!isServiceRole(me.role)&&canManageRecordRouting(record)));
    const canDeleteRecord=(record:Row)=>!record.data._offlineState&&!record.data._offlineAcknowledged&&!record.data._teamReadOnly&&allowedCell(record,'delete')&&record.data.visitWorkflow!=='service-intake-v1'&&deleteScope(record);
    const salesRecords=useMemo(()=>records.filter(r=>(!r.data._readOnly||r.data._offlineState||r.data._offlineAcknowledged)&&r.data.visitWorkflow!=='service-intake-v1'),[records]);
    // «عملاء واقفين» (lib/inactive-customers.ts): a representative's own count, on «العملاء» and their first screen.
    const ownInactive=useMemo(()=>me&&inactiveAlertMode(me)==='own'?ownInactiveCount(me,salesRecords,today()):0,[me,salesRecords]);
    const homeView=me?resolveCRMPage(me.role,'dashboard',me.access?.hidden):'dashboard';
    const openInactiveCustomers=(memberId:string)=>{go('customer');setInactiveOnly(true);if(me&&isFieldRole(me.role))setOwnOnly(memberId===me.id);else setStaffFilter(memberId);};
    const openDayReport=(memberId:string,date='')=>{go('journeys');setJourneyMember(memberId);setJourneyDay(date);};
    const openPlan=(date:string,memberId='')=>{go('plans');setPlanDay(date);setPlanMember(memberId);};
    // The list follows the typed text a moment later, so each letter appears at once and the list never holds the keyboard up.
    const listQuery=useDeferredValue(searchQuery);
    const customerSearchIds=useMemo(()=>view==='customer'&&normalizeMapSearch(listQuery)
        ? new Set(searchMapCustomers(salesRecords,listQuery,salesRecords.length).map(r=>r.id)) : null,[view,listQuery,salesRecords]);
    // Each record's searchable text is normalized once per snapshot, not once per record on every letter typed.
    const searchTextOf = useMemo(() => { const cache = new WeakMap<Row, string>(); return (r: Row) => { let text = cache.get(r); if (text === undefined) { text = recordSearchText(r, index); cache.set(r, text); } return text; }; }, [index]);
    const filtered = useMemo(() => { const needle = normalizeSearch(listQuery); return (view==='activity'?records:salesRecords).filter(r => (effectiveStaffFilter === 'all' || (r.kind === 'activity' ? (r.data.performedBy || r.data.responsibleId) : r.kind === 'opportunity' ? (r.data.responsibleId || r.assignedTo) : r.assignedTo) === effectiveStaffFilter) && (!['customer', 'map'].includes(view) || regionFilter === 'all' || (index.ancestor(r, 'customer', 5)?.data.region || 'unknown') === regionFilter) && (view==='map' || !listQuery || (view==='customer'&&r.kind==='customer' ? !customerSearchIds||customerSearchIds.has(r.id) : searchTextOf(r).includes(needle)))); }, [view, records, salesRecords, effectiveStaffFilter, regionFilter, listQuery, customerSearchIds, searchTextOf, index]);
    const opps = useMemo(() => filtered.filter(isSalesRequest), [filtered]);
    const open = opps.filter(isOpen);
    // Every customer's latest plan in one pass (it was one pass over every record for each customer, on every screen update).
    const plans = useMemo(() => customerPlanSources(salesRecords), [salesRecords]);
    const due = useMemo(() => { const shown = new Set(filtered.map(f => f.id)); return customerVisitDue(salesRecords, plans).filter(r => shown.has(r.id) && (!r.data.nextDate || !r.data.nextAction || r.data.nextDate <= today())).sort((a, b) => (a.data.nextDate||'').localeCompare(b.data.nextDate||'')); }, [salesRecords, plans, filtered]);
    const won = opps.filter(r => r.data.stage === 'won');
    const list = useMemo(() => filtered.filter(r => r.kind === view && (view !== 'activity' || stageFilter === 'all' || r.data.salesStage === stageFilter)), [filtered, view, stageFilter]);
    const customers = useMemo(() => filtered.filter(r => r.kind === 'customer'), [filtered]);
    // «لم يشترِ منذ 60 يومًا» narrows the customers page only (the map keeps its own filters): active customers whose last purchase
    // (data._lastPurchase from the server) is older than the window, or who have none.
    // A representative's «عملائي بس» (from «عملاؤك اللي ما اشتروش») keeps the customers assigned to them.
    const ownCustomers = useMemo(() => view === 'customer' && ownOnly && !!me && isFieldRole(me.role) ? customers.filter(r => r.assignedTo === me.id) : customers, [view, ownOnly, me, customers]);
    // Each customer's machines (registered one by one, else the sheet's count), for the suggested «حجم المصنع».
    const machineCounts = useMemo(() => customerMachineCounts(records), [records]);
    const classificationFiltered = view === 'customer' && classificationFiltersSet(classFilter) > 0;
    const customerRows = useMemo(() => { const rows = view === 'customer' && inactiveOnly ? ownCustomers.filter(r => inactiveCustomer(r, today())) : ownCustomers; return classificationFiltered ? rows.filter(r => matchesClassification(r.data, machineCounts.get(r.id) || NO_MACHINES, classFilter)) : rows; }, [view, inactiveOnly, ownCustomers, classificationFiltered, classFilter, machineCounts]);
    const regions = useMemo(() => Array.from(new Set(index.ofKind('customer').map(r => r.data.region || 'unknown'))).sort(), [index]);
    const codeCounts = useMemo(() => { const m = new Map<string, number>(); for (const r of records)
        if (r.kind === 'customer' && r.data.code)
            m.set(r.data.code, (m.get(r.data.code) || 0) + 1); return m; }, [records]);
    useEffect(() => setPageIndex(1), [q, effectiveStaffFilter, stageFilter, strengthFilter, regionFilter, inactiveOnly, classFilter, view]);
    const detail = row(detailId);
    // «الطاقة الإنتاجية والاحتياج» of the customer whose sheet is open: its sheet's count and types are said once (in the block while no
    // machine is registered one by one, else in the grid beside the registered ones).
    const detailCapacity:CapacitySummary|null = detail?.kind === 'customer' ? customerCapacity(detail.id, index.children(detail.id, 'factory'), detail.data) : null;
    // The help button is offered to sales members (and the administrator) and needs a connection; the rest of the page works offline.
    const supportBinding:SupportBinding|undefined=me&&(isFieldRole(me.role)||['supervisor','manager','admin'].includes(me.role))?{
        byCustomer:support.byCustomer,canRequest:support.canRequest,
        onRequest:customerId=>{if(navigator.onLine===false){toast.info(say('طلب المساندة يحتاج اتصالًا بالإنترنت.','Asking for help needs an internet connection.'));return;}setSupportDialog({kind:'request',customerId});},
        onOpen:entry=>setSupportDialog({kind:'detail',id:entry.id})
    }:undefined;
    const supportCustomer=supportDialog?.kind==='request'?records.find(r=>r.id===supportDialog.customerId&&r.kind==='customer'):undefined;
    const supportEntry=supportDialog?.kind==='detail'?support.data?.requests.find(r=>r.id===supportDialog.id):undefined;
    // Customer service and administrators have a complaints page; sales members meet their complaints on the Visits page, so the count sits there.
    const complaintsPage=!!me&&canViewPage(me.role,'complaints'),complaintEntry=complaintDialog?.kind==='detail'?complaints.data?.complaints.find(item=>item.id===complaintDialog.id):undefined;
    const currentTitle = serviceText(me?.role, view==='competitors'?say('المنافسين','Competitors'):view==='targets'&&isFieldRole(me?.role)?(getLanguage()==='ar'?'مستهدفي':'My targets'):view==='plans'&&isFieldRole(me?.role)?(getLanguage()==='ar'?'خطة الغد':'Tomorrow\'s plan'):view==='journeys'&&getLanguage()==='en'?'Daily route':nav.find(n => n[0] === view)?.[1] || '');
    function openFollowup(customerId?:string,initial?:Row,sourceId?:string){if(!initial&&!can(me,'followup','add')){toast.error(say('غير مسموح لك بالإضافة في المتابعات. راجع مدير النظام.','You are not allowed to add in Follow-ups. Ask the administrator.'));return;}if(initial?.data._offlineState){toast.info(say('المتابعة محفوظة على الجهاز. راجع حالة المزامنة.','This follow-up is saved on the device. Check sync status.'));return;}if(!initial){const source=latestCustomerContact(customerId||'',salesRecords);if(source?.data._offlineState||source?.data._offlineAcknowledged){toast.info(say('انتظر تأكيد رفع الزيارة السابقة قبل تنفيذ متابعتها.','Wait for the previous visit to sync before recording its follow-up.'));return;}if(!source||sourceId&&source.id!==sourceId||!canExecuteCustomerFollowup(source)){toast.error(t('افتح الزيارة السابقة وحدد الإجراء القادم وموعد المتابعة أولًا.'));return;}}setRawDetailId(null);setForm(null);setVisitEditor(null);setFollowupEditor({customerId,initial,key:crypto.randomUUID()});}
    // The holder's first opening of an assigned case is recorded once; a failure never blocks opening it.
    function markSeen(entry: ServiceQueueEntry) {
        void recordSeen(entry).then(sent => { if (sent) return load(); }).catch(() => {});
    }
    function openServiceCase(entry: ServiceQueueEntry) { markSeen(entry); setVisitEditor(null); setServiceDetailId(entry.id); }
    function visitFromQueue(entry: ServiceQueueEntry) { markSeen(entry); openVisit(undefined, entry.customerId); }
    function openVisit(initial?: Row, customerId?: string, requestId?: string, machineId?: string) { if(!initial&&!can(me,'activity','add')){toast.error(say('غير مسموح لك بالإضافة في الزيارات. راجع مدير النظام.','You are not allowed to add in Visits. Ask the administrator.'));return;} if(initial?.data._offlineState){toast.info(say('الزيارة محفوظة على الجهاز. راجع حالة المزامنة.','This visit is saved on the device. Check sync status.'));return;} if(isCustomerFollowup(initial)){openFollowup(undefined,initial);return;}setFollowupEditor(null); setRawDetailId(null); setForm(null); setVisitEditor({ initial, customerId, requestId, machineId, editorKey: crypto.randomUUID() }); }
    function openCompetitorVisit(competitorName?:string,customerId?:string) { setFollowupEditor(null); setRawDetailId(null); setForm(null); setVisitEditor({customerId,competitorName,showCompetitor:true,editorKey:crypto.randomUUID()}); }
    function setDetailId(id: string | null) { setFollowupEditor(null);const r = row(id);if(r?.kind==='quote'&&!salesWorkspace)return; if (r?.kind === 'activity')
        openVisit(r);
    else if (r?.kind === 'opportunity')
        openVisit(undefined, visitCustomer(r, records)?.id, isSalesRequest(r) ? r.id : undefined);
    else {
        setVisitEditor(null);
        setDetailTab('info');
        setRawDetailId(id);
    } }
    function start(kind: string, r?: Row, parent?: string, specifications = false, afterRefresh = false) {
        // A customer or a machine saved a moment ago is edited from the copy the refresh brings: on a phone's slow network the refresh took
        // seconds, and an edit opened meanwhile from the still-open sheet carried the old version and was refused as changed by another user
        // (the owner, 2026-12-03: «المسوق كل م أعدل بيانات العميل يظهر كدة»).
        if(r&&!afterRefresh&&afterSaveRefresh.current&&(kind==='customer'||kind==='factory')){const id=r.id;void afterSaveRefresh.current.catch(()=>{}).then(()=>{const fresh=snapshotRef.current?.records.find(x=>x.id===id) as Row|undefined;startRef.current?.(kind,fresh||r,parent,specifications,true);});return;}
        setFormDirty(false); setDiscardForm(false); setCustomerLocationPending(false);
        const repCustomerCreate=isFieldRole(me?.role)&&kind==='customer'&&!parent,serviceCustomerEdit=!!me&&isServiceRole(me.role)&&kind==='customer'&&!!r&&!parent;
        const repMachine=!!me&&isFieldRole(me.role)&&kind==='factory'&&(r?r.assignedTo===me.id:!!parent&&row(parent)?.assignedTo===me.id);
        if(!me||(r&&!canEditRecord(r))||(kind==='team'&&!canViewPage(me.role,'team'))||(!['activity','followup','opportunity'].includes(kind)&&!salesWorkspace&&!repCustomerCreate&&!repMachine&&!serviceCustomerEdit)||(kind==='opportunity'&&specifications&&!salesWorkspace))return;
        if(kind==='factory'&&!r&&parent&&row(parent)?.data._masterRoutingReadOnly)return;
        if(kind==='followup'){openFollowup(parent,r);return;}setFollowupEditor(null);
        if (kind === 'opportunity'&&!specifications || kind === 'activity') {
            const target = r || row(parent), request = target?.kind === 'opportunity' && isSalesRequest(target) ? target : visitRequest(target, records);
            openVisit(kind === 'activity' && r?.kind === 'activity' ? r : undefined, visitCustomer(target, records)?.id, request?.id, target?.kind === 'factory' ? target.id : undefined);
            return;
        }
        setFormError('');
        let data: FormValues = r ? {...structuredClone(r.data),...(kind==='customer'?{assignedTo:r.assignedTo,branch:r.branch}:{})} : { notes: '' };
        const parentId = r?.parentId || parent || '';
        if (!r) {
            if (kind === 'customer')
                data = { ...data, name: '', code: '', region: me?regionValue(me):'', customerType: '', customerKind: '', customerStatus: 'نشط', category: '', location: '', shortAddress: '', address: '', city: '', contact: '', phone: '', email: '', branch: me?.branch || 'الرئيسي', assignedTo: me?.id || '' };
            if (kind === 'factory')
                data = { ...data, name: '', recordType: 'machine', quantity: 1, machineBrand: '', machineModel: '', machineType: 'unknown', modelCondition: '', bushingCondition: '', boardDimensions: '' };
            if (kind === 'opportunity')
                data = { ...data, moldType: '', product: '', dimensions: '', cavities: 0, quantity: 1, requiredAt: '', value: null, stage: 'new', nextAction: '', nextDate: today(), technicalStatus: 'pending', technicalNotes: '', lossReason: '', orderRef: '', closedAt: '' };
            if (kind === 'activity')
                data = { ...data, type: 'visit', date: today(), summary: '', result: '', outcome: 'pending', nextAction: '', nextDate: '', location: '', startedAt: '', endedAt: '', syncFollowup: true };
            if (kind === 'quote') {
                const p = row(parentId);
                data = { date: today(), validUntil: today(), status: 'draft', items: [{ description: p ? `${p.data.moldType} — ${p.data.dimensions}` : '', quantity: p?.data.quantity || 1, price: 0 }], discount: 0, taxRate: 15, terms: '' };
            }
            if (kind === 'team')
                data = { name: '', email: '', role: 'rep', branch: 'الرئيسي', regionScope: '', supervisorId: 'none', active: 1, target: 0 };
        }
        if (r && kind === 'activity')
            data = { ...data, result: visitResult(data), syncFollowup: !!data.startedAt && !data.endedAt && !!row(r.parentId) && isOpen(row(r.parentId)!) };
        setForm({ kind, row: r, data, parentId, createKey: r ? undefined : crypto.randomUUID(), editKey: r && kind === 'customer' ? crypto.randomUUID() : undefined });
    }
    startRef.current=start;
    async function save(e: React.FormEvent) { e.preventDefault(); if (!form || masterSaveLock.current || busy || form.memberConflict || (form.kind==='customer'&&customerLocationPending))
        return; masterSaveLock.current=true; setBusy(true); setFormError(''); const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null; const clockAction = submitter?.name === 'clockAction' ? submitter.value : undefined; const moving = form.kind === 'customer' && !!form.row && !!form.moveOffered && submitter?.name === 'moveRequest'; try {
        // Enter in the location field submits without leaving it: a pasted maps link is tidied here too, before the 250-character limit judges it.
        const d = form.kind === 'team' ? { ...form.data, email: normalizeMemberEmail(form.data.email || ''), supervisorId: form.data.supervisorId === 'none' ? '' : form.data.supervisorId || '' } : form.kind === 'customer' && !form.row ? { ...form.data, location: tidyLocationText(String(form.data.location || '')) } : form.data;
        const payload={ action: form.kind === 'team' ? 'member' : 'save', kind: form.kind, id: form.row?.id, version: form.row?.version, parentId: form.parentId, data: d, createKey: form.createKey, memberSnapshot: form.kind==='team'?form.memberSnapshot:undefined, confirmTrackingPending: form.kind==='team'&&form.confirmTrackingPending?true:undefined, clockAction, syncFollowup: form.data.syncFollowup, editKey: form.editKey };
        if(form.kind==='customer'&&!form.row){const parsed=schemas.customer.safeParse(d);if(!parsed.success)throw new Error(parsed.error.issues.map(issue=>t(issue.message)).join(' • '));
        // A typed or chosen location is checked here too: a customer queued without a network is checked by the server only at sync, too late to correct.
        const locationError=customerLocationProblem(parsed.data);if(locationError)throw new Error(t(locationError));payload.data=parsed.data;}
        const result:SaveResult = form.kind==='customer'&&!form.row&&me ? await offlineSubmit('/api/crm',JSON.stringify(payload),{me,language,label:d.name||say('عميل جديد','New customer'),kind:'customer'}) : await request<SaveResult>(moving ? { ...payload, moveRequest: true } : payload);
        setForm(null);
        const refresh=load();afterSaveRefresh.current=refresh;
        try{await refresh;}finally{if(afterSaveRefresh.current===refresh)afterSaveRefresh.current=null;}
        if (result.pendingApproval || result.requestStatus) announceCustomerEdits();
        toast.success(result.pendingApproval ? say(...sentText(result.approvalStage === 'supervisor' ? 'supervisor' : 'sales_manager')) : result.requestStatus ? say('أُرسل هذا التعديل من قبل، وتم البت فيه.','This edit was sent before and has been decided.') : result.queued ? say('محفوظ على الجهاز — بانتظار المزامنة','Saved on this device — waiting to sync') : result.alreadySaved ? t('السجل محفوظ بالفعل') : clockAction === 'start' ? t('تم بدء الزيارة وحفظ وقت البداية') : clockAction === 'finish' ? t('تم إنهاء الزيارة وحساب مدتها') : t('تم الحفظ بنجاح'));
    }
    catch (e) {
        const failure = crmFailure(e);
        if (form.kind === 'team' && failure.code === 'MEMBER_CONFLICT') setForm(current=>current ? {...current,memberConflict:true} : null);
        if (form.kind === 'team' && failure.code === 'MEMBER_TRACKING_PENDING') setForm(current=>current ? {...current,trackingPending:true,confirmTrackingPending:false} : null);
        if (form.kind === 'customer') setForm(current=>current ? {...current,moveOffered:failure.moveRequest===true} : null);
        // Changed meanwhile (app/api/crm/route.ts): the newest copy is fetched and the fields this form changed are put on it, so the person
        // reviews and saves again instead of closing the form and typing everything once more. A field both changed takes this form's value.
        if ((form.kind === 'customer' || form.kind === 'factory') && form.row && failure.status === 409 && failure.message === RECORD_CHANGED) {
            const old = form.row, base: FormValues = { ...old.data, ...(form.kind === 'customer' ? { assignedTo: old.assignedTo, branch: old.branch } : {}) };
            const changed = Object.keys(form.data).filter(key => JSON.stringify(form.data[key]) !== JSON.stringify(base[key]));
            try {
                await load();
                const fresh = snapshotRef.current?.records.find(x => x.id === old.id) as Row | undefined;
                if (fresh && fresh.version !== old.version) {
                    const data: FormValues = { ...structuredClone(fresh.data), ...(form.kind === 'customer' ? { assignedTo: fresh.assignedTo, branch: fresh.branch } : {}) };
                    for (const key of changed) data[key] = form.data[key];
                    setForm(current => current && current.row?.id === old.id ? { ...current, row: fresh, data, moveOffered: false } : current);
                    setFormError(RECORD_REBASED);
                    return;
                }
            } catch { /* the refusal is shown as it came */ }
        }
        if (form.kind === 'activity' && failure.existingId) {
            try {
                const fresh = await request();
                setRecords(fresh.records);
                const saved = fresh.records.find((r: Row) => r.id === crmFailure(e).existingId);
                if (saved)
                    setForm(f => f ? { ...f, row: saved, createKey: undefined, parentId: saved.parentId!, data: { ...f.data, ...(clockAction ? { startedAt: saved.data.startedAt, endedAt: saved.data.endedAt, date: saved.data.date } : {}), visitNumber: saved.data.visitNumber, performedBy: saved.data.performedBy, recordedByEmail: saved.data.recordedByEmail, syncFollowup: false } } : null);
            }
            catch { }
        }
        setFormError(failure.message || '');
    }
    finally {
        masterSaveLock.current=false;
        setBusy(false);
    } }
    async function reloadMemberForm(){
        if(busy||form?.kind!=='team'||!form.data.id)return;
        const opened=form;setBusy(true);
        try{
            const fresh=await request();setRecords(fresh.records);setMembers(fresh.members);setMe(fresh.me);setAudits(fresh.audits);setView(current=>resolveCRMPage(fresh.me.role,current,fresh.me.access?.hidden,pageAllowed(fresh.me,'trash')));
            const member=fresh.members.find((value:Member)=>value.id===opened.data.id);
            if(fresh.me.role!=='admin'||regionScope(fresh.me)!=='all'||!member?.editToken){setForm(null);toast.error(say('لم يعد تعديل هذا المستخدم متاحًا لحسابك.','You can no longer edit this member.'));return;}
            setForm(current=>current===opened?{kind:'team',data:{...member,regionScope:regionScope(member),supervisorId:member.supervisorId||'none'},parentId:'',memberSnapshot:member.editToken}:current);
            setFormDirty(false);setFormError('');
        }catch(e){
            const failure=crmFailure(e);
            if(failure.status===401||failure.status===403){setForm(null);setMe(null);setAuth(failure.status===401);setError(failure.message||'');}else setFormError(failure.message||'');
        }finally{setBusy(false);}
    }
    function closeMasterForm(){if(masterSaveLock.current||busy)return;if(form?.kind==='customer'&&formDirty)setDiscardForm(true);else setForm(null);}
    async function remove() { if (!deleting)
        return; if(!canDeleteRecord(deleting))return;setBusy(true); try {
        await request({ action: 'delete', kind: deleting.kind, id: deleting.id, version: deleting.version });
        setDeleting(null);
        if (detailId === deleting.id)
            setDetailId(null);
        await load();
        toast.success(t('تم حذف السجل'));
    }
    catch (e) {
        toast.error(t(crmFailure(e).message));
    }
    finally {
        setBusy(false);
    } }
    function print(r?: Row) { if(!salesWorkspace)return;setPrintQuote(r || null); setTimeout(() => window.print(), 100); }
    // The list this page exports: its columns (the header, the cell and, for Excel, what the cell is: a day, a moment, a number or text)
    // and every row the page shows after its filters and search. The CSV writes it as before, «تصدير Excel» (2026-11-19, GSCO 2.13.80:
    // app/export-excel-button.tsx, lib/list-export.ts) as a workbook from the same columns, so the two files never differ.
    function currentList(): {page: ListExportPage; csv: string; columns: ListColumn<Row>[]; rows: Row[]} | null { if (view === 'activity') {
        const lostQuotes=stageFilter==='quoted'?lostQuoteVisitIds(records):undefined;
        const columns: ListColumn<Row>[] = [['رقم الزيارة', r => r.data.visitNumber || '', 'number'], ['اسم العميل', r => customerFor(r)?.data.name], ['نوع التواصل', r => t(activityTypes[r.data.type])], ['الهدف من الزيارة', r => visitPurposes.includes(r.data.summary)?t(r.data.summary):r.data.summary], ['نتيجة الزيارة', r => visitResults.includes(visitResult(r.data))?t(visitResult(r.data)):visitResult(r.data)], ['الملاحظات', r => r.data.notes], ['لوكيشن الزيارة', r => r.data.location], ['موعد المتابعة', r => r.data.nextDate, 'day'], ['بداية الزيارة', r => r.data.startedAt, 'moment'], ['نهاية الزيارة', r => r.data.endedAt, 'moment'], ['مدة الزيارة', r => t(durationLabel(r.data))], ['Email', r => r.data.recordedByEmail || ''], ['مرحلة البيع', r => t(stageLabels[r.data.salesStage] || '')+(lostQuotes?.has(r.id)?' — '+t('مفقودة'):'')], ['قوة الفرصة', r => t(strengthLabels[r.data.strength] || '')], ['الأصناف', r => (r.data.requestedProducts || []).map((product:string)=>t(product)).join(getLanguage()==='ar'?'، ':', ')], ['الإجراء القادم', r => r.data.nextAction], ['احتياج العميل', r => r.data.customerNeeds], ['موعد احتياج القوالب المتوقع', r => moldNeedDay(r.data), 'day'], ['المنافس', r => r.data.hasCompetitor ? r.data.competitorName : ''], ['ملاحظات المنافس', r => r.data.competitorNotes]];
        return {page: 'visits', csv: 'YourRest-' + (me && isServiceRole(me.role) ? 'opportunities' : 'visits') + '-' + today() + '.csv', columns: columns.map(([header, value, kind]) => [serviceText(me?.role, header), value, kind] as ListColumn<Row>), rows: filterVisitRows(records,{query:q,staff:effectiveStaffFilter,stage:stageFilter,strength:strengthFilter,workflow:serviceFilter,lostQuotes})};
    } if (view === 'customer' || view === 'map') {
        const fields = ['internalCode', 'code', 'name', 'contact', 'phone', 'email', 'contact2', 'phone2', 'email2', 'customerType', 'customerKind', 'customerStatus', 'machineCount', 'machineTypes', 'supplier', 'category', 'region', 'city', 'address', 'shortAddress', 'location', 'notes'];
        const headers = [say('كود يورست','Yourrest code'), say('كود ERP','ERP code'), 'المصنع (العميل)', 'المسؤول الأول', 'هاتف المسؤول الأول', 'بريد المسؤول الأول', 'المسؤول الثاني', 'هاتف المسؤول الثاني', 'بريد المسؤول الثاني', say('تصنيف العميل','Customer classification'), say('نوع العميل','Customer type'), 'حالة العميل', 'عدد الماكينات حسب المصدر', 'أنواع الماكينات حسب المصدر', 'المورد', 'التصنيف', 'المنطقة', 'المدينة', 'العنوان', 'العنوان الوطني المختصر', 'الإحداثيات', 'الملاحظات'];
        // «الطاقة الإنتاجية والاحتياج» (lib/customer-capacity.ts): worked out once for each customer, read by its six columns.
        const capacities = new Map<string, CapacitySummary>(), capacityOf = (r: Row) => { let found = capacities.get(r.id); if (!found) capacities.set(r.id, found = customerCapacity(r.id, index.children(r.id, 'factory'), r.data)); return found; };
        const columns: ListColumn<Row>[] = [...fields.map((f, i) => [headers[i], (r: Row) => r.data[f] ?? '', f === 'machineCount' ? 'number' : undefined] as ListColumn<Row>), [say('صفة المسؤول الأول','First contact role'), r => contactTitleLabel(r.data.contactTitle, language)], [say('صفة المسؤول الثاني','Second contact role'), r => contactTitleLabel(r.data.contactTitle2, language)], [say('مسؤولون إضافيون','Additional contacts'), r => contactsText(extraContacts(r.data), language)], [say(...COMPUTED_SIZE_TEXT), r => { const size = computedFactorySize(r.data, machineCounts.get(r.id) || NO_MACHINES); return size.value ? classificationLabel('factorySize', size.value, language) : ''; }], [say(...CLASSIFICATION_TEXT.customerInterest), r => classificationHidden(r.data) ? '' : classificationLabel('customerInterest', classificationValue(r.data, 'customerInterest'), language)], ...capacityExportColumns<Row>(capacityOf, say, t), ['مسؤول المبيعات', r => member(r.assignedTo)], ['فرع يورست المسؤول', r => r.branch], ['سجلات الماكينات الحالية', r => index.children(r.id, 'factory').map(m => [m.data.name, 'العدد: ' + (m.data.quantity ?? 'غير مسجل'), m.data.machineBrand, machineModelText(m.data), machineTypeLabels[m.data.machineType]].filter(Boolean).join(' / ')).join(' | ')]];
        return {page: 'customers', csv: 'YourRest-customers-' + today() + '.csv', columns, rows: view === 'customer' ? customerRows : customers};
    } return null; }
    /** «تصدير Excel» of this page's list: the same columns and rows as its CSV (currentList), the team's members on «الفريق والصلاحيات». */
    function currentTables(language: ExportLanguage): ExportTable[] { const current = currentList(), name = (page: ListExportPage) => [LIST_EXPORTS[page].ar, LIST_EXPORTS[page].en] as const;
        if (current) return [columnsTable(name(current.page), current.columns.map(([header, value, kind]) => [t(header), value, kind] as ListColumn<Row>), current.rows)];
        if (view === 'team') return [columnsTable(name('team'), [[t('المستخدم'), (m: Member) => m.name], ['Email', (m: Member) => m.email], [t('الدور'), (m: Member) => t(roles[m.role])], [t('منطقة البيانات المسموح بها'), (m: Member) => regionLabels(regionScope(m)).map(label=>t(label)).join(language === 'ar' ? '، ' : ', ')], [t('الفرع'), (m: Member) => t(m.branch)], [t('المشرف'), (m: Member) => m.supervisorId ? member(m.supervisorId) : ''], [t('الحالة'), (m: Member) => m.active ? t('نشط') : t('معطل')]], members)];
        return []; }
    function exportCurrent(mode?: string) { if(!me||isFieldRole(me.role)||!can(me,mode==='activity'||view==='activity'?'activity':view==='quote'?'quote':'customer','export'))return; const current = currentList(); if (current) {
        downloadCsv(current.csv, current.columns.map(([header]) => header), current.rows.map(r => current.columns.map(([, value, kind]) => { const v = value(r); return kind === 'moment' ? (v ? formatVisitTime(String(v)) : '') : v; })));
        return;
    } const out = (view === 'dashboard' || view === 'reports') ? opps : list; downloadCsv('YourRest-' + view + '-' + today() + '.csv', ['النوع', 'السجل', 'المصنع (العميل)', 'المسؤول', 'فرع يورست المسؤول', 'المرحلة / الحالة', 'القيمة', 'الإجراء القادم', 'موعد المتابعة', 'تاريخ الإنشاء'], out.map(r => [t(kindNames[r.kind]), title(r), customerFor(r)?.data.name, member(r.data.responsibleId || r.assignedTo), r.branch, t(stageLabels[r.data.stage] || quoteStatus[r.data.status] || ''), r.data.value ?? r.data.total ?? '', r.data.nextAction, r.data.nextDate, r.createdAt.slice(0, 10)])); }
    /** Several fields at once (the contacts' editor writes the whole list: app/customer-form.tsx). */
    function setFields(patch: Record<string, unknown>) { if(masterSaveLock.current)return; setFormDirty(true); setForm(f => f ? { ...f, data: { ...f.data, ...patch } } : null); }
    function setField(k: string, v: FormValue) { if(masterSaveLock.current)return; setFormDirty(true); if (form?.kind === 'team' && k === 'email') { v = typeof v === 'string' ? normalizeMemberEmail(v) : v; setFormError(''); } setForm(f => f ? { ...f, data: { ...f.data, [k]: v, ...(f.kind === 'activity' && k === 'startedAt' && typeof v === 'string' && v ? { date: riyadhDate(v) } : {}) } } : null); }
    const field = (k: string, label: string, type = 'text', required = false, full = false) => !form ? null : type === 'text' || type === 'textarea' ? <VoiceField label={label} value={String(fieldValue(form.data[k]))} onChange={value => setField(k, value)} required={type === 'text' && required} marked={type === 'textarea' && required} multiline={type === 'textarea'} full={full} contextKey={form.kind + ':' + (form.row?.id || 'new')}/> : <label className={full ? 'field full' : 'field'}><span>{t(label)}{required && <b> *</b>}</span><input type={type === 'plain' ? 'text' : type} required={required} dir={type === 'email' ? 'ltr' : undefined} autoCapitalize={type === 'email' ? 'none' : undefined} spellCheck={type === 'email' ? false : undefined} value={fieldValue(form.data[k])} onChange={e => setField(k, type === 'number' ? (e.target.value === '' ? ((k === 'value' || k === 'machineCount' || (k === 'quantity' && form.kind === 'factory')) ? null : '') : Number(e.target.value)) : e.target.value)} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined}/></label>;
    const pickField = (k: string, label: string, options: [
        string,
        string
    ][], disabled = false, required = false) => <label className="field"><span>{t(label)}{required && <b> *</b>}</span><Pick value={String(form?.data[k] ?? '')} onChange={v => setField(k, v)} options={options} label={t(label)} disabled={disabled}/></label>;
    const customerRoutingLocked=!!form?.row&&(!manage||!!form.row.data._masterRoutingReadOnly);
    // «طلبات تعديل بيانات العميل» (lib/customer-edit-requests.ts): a representative's, a supervisor's or customer service's correction is sent for approval.
    // A marketing officer's correction waits as a representative's when the customer is another branch's (lib/customer-edit-requests.ts
    // marketingCorrectionWaits, the server's same rule); otherwise it is saved directly, a change of region included (2026-11-28).
    const customerEditRequest=!!form?.row&&form.kind==='customer'&&!!me&&(proposesCustomerEdit(me.role)||marketingCorrectionWaits(me,form.row));
    // «الطاقة الإنتاجية والاحتياج» (lib/customer-capacity.ts capacityEditIsDirect, the server's same rule): a representative's or a marketing
    // officer's change of those three fields alone, on a customer assigned to them, is saved directly; the section says so.
    const formCapacityDirect=customerEditRequest&&!!me&&isFieldRole(me.role)&&form?.row?.assignedTo===me.id;
    // What the save button says: «حفظ العميل» while the change so far is those three fields alone (the server decides it again).
    const formCapacityOnly=formCapacityDirect&&!!me&&!!form?.row&&capacityEditIsDirect(me,form.row,customerEditProposal(form.row.data,form.data).fields);
    // The region is chosen in «التصنيف والمسؤولية» by a member of several regions (app/region-picker.tsx, the same rule); anyone else reads it
    // in the form's heading, «حسب صلاحيتك».
    const formRegionChoosable=!!me&&(regionScope(me)==='all'||scopeRegions(regionScope(me)).length>1)&&!form?.row?.data._masterRoutingReadOnly;
    // «تصنيفات التسويق» in the customer's form (lib/customer-classification.ts): the size computed from the machines and the status, and
    // «اهتمام العميل», set by the marketing officer, the supervisor, the sales manager and the administrator where the server allows it
    // (data._classificationReadOnly marks the customers it does not); shown read only to anyone else (the interest only where the server
    // sends it: a representative reads it on their own customers only).
    const classifyRole=!!me&&(['admin','manager','supervisor'].includes(me.role)||isMarketingRole(me.role));
    const formClassifiable=form?.kind==='customer'&&classifyRole&&!form.row?.data._classificationReadOnly;
    const formClassificationShown=form?.kind==='customer'&&(formClassifiable||!!form.row);
    const formMachines=form?.kind==='customer'&&form.row?customerMachineCount(form.row.id,index.children(form.row.id,'factory'),form.row.data.machineCount,form.row.data.machinesEntered):NO_MACHINES;
    const customerAssignees:[string,string][]=members.filter(m=>(m.active||form?.row?.assignedTo===m.id)&&(!isServiceRole(m.role)||form?.row?.assignedTo===m.id)).map(m=>[m.id,m.name]);
    if(form?.kind==='customer'&&form.row&&!customerAssignees.some(([id])=>id===form.row!.assignedTo))customerAssignees.push([form.row.assignedTo,form.row.assignedTo?say('المسؤول الحالي','Current assignee'):say('غير محدد','Not assigned')]);
    function parentField(kind: string, label: string) { const legacyCustomer=kind==='factory'&&form?.kind==='opportunity'&&form.row&&row(form.row.parentId)?.kind==='customer'?form.row.parentId:null; return <label className="field full"><span>{t(label)} *</span><Pick disabled={!!form?.row&&!legacyCustomer} value={form?.parentId || ''} onChange={v => setForm(f => f ? { ...f, parentId: v, ...(legacyCustomer?{data:{...f.data,technicalStatus:'pending',technicalBy:'',technicalAt:''}}:{}) } : null)} options={salesRecords.filter(r=>r.kind===kind&&(!legacyCustomer||r.parentId===legacyCustomer)).filter(r => kind !== 'opportunity' || isSalesRequest(r)&&(form?.kind!=='quote'||r.data.technicalStatus==='approved')).map(r => [r.id, kind === 'customer' ? title(r) : `${customerFor(r)?.data.name || ''} / ${title(r)}${kind === 'factory' ? ' / ' + machineModelText(r.data) : ''}`])} placeholder={t(label)}/>{form?.kind==='quote'&&!salesRecords.some(r=>isSalesRequest(r)&&r.data.technicalStatus==='approved')?<small className="warn">{t('أضف مواصفات القالب واعتمدها من قسم المواصفات في صفحة عروض الأسعار.')}</small>:!all(kind).length && <small className="warn">{t("أضف ")}{t(kindNames[kind])}{t(" أولًا من القائمة الجانبية.")}</small>}</label>; }
    const quickActions = (r: Row) => <div className="row-actions">{r.kind === 'customer' && customerCoordinates(r.data) && <button title={t("عرض على الخريطة")} aria-label={t('موقع ') + t(title(r))} onClick={() => { go('map'); setMapFocusId(r.id); }}><MapPinned size={17}/></button>}<button title={t("عرض السجل")} aria-label={t('عرض ') + t(title(r))} onClick={() => setDetailId(r.id)}><ChevronLeft size={18}/></button>{canDeleteRecord(r)&&<button className="danger" title={t("حذف السجل")} aria-label={t("حذف ")+t(title(r))} onClick={()=>setDeleting(r)}><Trash2 size={16}/></button>}{canEditRecord(r)&&<button title={t("تعديل")} aria-label={t('تعديل ') + t(title(r))} onClick={() => start(r.kind, r)}><Pencil size={16}/></button>}{r.kind === 'quote' && <button title={t("طباعة")} onClick={() => print(r)}><Printer size={16}/></button>}</div>;
    function dataTable(rows: Row[], type: string) { if (!rows.length)
        return <Empty title={searchQuery ? t('لا توجد نتائج مطابقة') : t(`لا توجد ${type === 'customer' ? 'مصانع مسجلة' : type === 'factory' ? 'ماكينات أو خطوط إنتاج' : type === 'opportunity' ? 'فرص بيع' : type === 'activity' ? 'زيارات أو متابعات' : 'عروض أسعار'} حتى الآن`)} text={searchQuery ? t('جرّب كلمة بحث أخرى.') : t('ابدأ بإضافة أول سجل، وسيظهر هنا مع تفاصيله.')} action={searchQuery ? undefined : () => start(type)} label={t('إضافة ') + t(kindNames[type])}/>; if (type === 'activity')
        return <VisitsTable onDelete={can(me,'activity','delete')?setDeleting:undefined} canDelete={canDeleteRecord} canEdit={!isFieldRole(me?.role)&&can(me,'activity','edit')} showPlace={!isFieldRole(me?.role)} role={me?.role} rows={rows.slice((Math.min(pageIndex, Math.ceil(rows.length / 50)) - 1) * 50, Math.min(pageIndex, Math.ceil(rows.length / 50)) * 50)} customerFor={customerFor} onOpen={setDetailId} onEdit={r => start('activity', r)}/>; return <Table><TableHeader><TableRow>{t((type === 'customer' ? ['المصنع (العميل)', 'المدينة', 'مسؤول التواصل', 'المندوب', 'الماكينات / الخطوط', ''] : type === 'factory' ? ['الماكينة / خط الإنتاج', 'المصنع', 'الشركة / الموديل', 'نوع الماكينة', 'الفرص', ''] : type === 'opportunity' ? ['القالب المطلوب', 'المصنع / الماكينة', 'المرحلة', 'القيمة · ر.س', 'المتابعة القادمة', ''] : type === 'activity' ? ['الزيارة / المتابعة', 'المصنع', 'التاريخ', 'النتيجة', 'المندوب', ''] : ['رقم العرض', 'المصنع', 'تاريخ الإصدار', 'الإجمالي · ر.س', 'الحالة', '']).map((h, i) => <TableHead key={i}>{t(h)}</TableHead>))}</TableRow></TableHeader><TableBody>{t((type === 'opportunity' ? rows : rows.slice((Math.min(pageIndex, Math.ceil(rows.length / 50)) - 1) * 50, Math.min(pageIndex, Math.ceil(rows.length / 50)) * 50)).map(r => <TableRow key={r.id}><TableCell><button className="name-cell" onClick={() => setDetailId(r.id)}><span className="row-icon">{type === 'customer' ? <Building2 size={18}/> : type === 'factory' ? <Factory size={18}/> : type === 'opportunity' ? <Shapes size={18}/> : type === 'activity' ? <ClipboardList size={18}/> : <FileText size={18}/>}</span><span><strong>{t(title(r))}</strong><small>{type === 'customer' ? (([r.data.internalCode, r.data.code&&'ERP: '+r.data.code].filter(Boolean).join(' · ') || t('بدون رقم نظام')) + ((codeCounts.get(r.data.code) || 0) > 1 ? t(' · رقم مكرر في المصدر') : t(''))) : type === 'factory' ? t(r.data.location) : type === 'opportunity' ? r.data.dimensions : type === 'activity' ? t(activityTypes[r.data.type]) : r.data.validUntil ? t('صالح حتى ') + t(r.data.validUntil) : t('')}</small></span></button></TableCell>{type === 'customer' ? <><TableCell>{r.data.city || t(r.data.region) || t('—')}<small>{r.data.address}</small></TableCell><TableCell><strong>{r.data.contact || r.data.contact2 || t('—')}</strong><small dir="ltr">{r.data.phone || r.data.phone2}</small></TableCell><TableCell>{t(member(r.assignedTo))}</TableCell><TableCell>{t(index.children(r.id, 'factory').length)}</TableCell></> : type === 'factory' ? <><TableCell>{customerFor(r)?.data.name}</TableCell><TableCell><strong>{r.data.machineBrand}</strong><small>{machineModelText(r.data, t)}</small></TableCell><TableCell>{t(machineTypeLabels[r.data.machineType]) || t('غير محدد')}</TableCell><TableCell>{t(index.children(r.id, 'opportunity').length)}</TableCell></> : type === 'opportunity' ? <><TableCell><strong>{customerFor(r)?.data.name}</strong><small>{machineFor(r)?.data.name}</small></TableCell><TableCell><Badge stage={r.data.stage}/></TableCell><TableCell className="numeric">{r.data.value === null ? t('غير مسعّرة') : t(money(r.data.value))}</TableCell><TableCell><strong className={isOpen(r) && !!r.data.nextDate && r.data.nextDate < today() ? 'overdue' : ''}>{isOpen(r) ? t(r.data.nextDate) : t(r.data.closedAt)}</strong><small>{isOpen(r) ? r.data.nextAction : r.data.stage === 'won' ? r.data.orderRef : r.data.lossReason}</small></TableCell></> : type === 'activity' ? <><TableCell>{customerFor(r)?.data.name}</TableCell><TableCell className="numeric">{t(r.data.date)}</TableCell><TableCell><Badge stage={r.data.outcome}/></TableCell><TableCell>{t(member(r.assignedTo))}</TableCell></> : <><TableCell>{customerFor(r)?.data.name}</TableCell><TableCell className="numeric">{t(r.data.date)}</TableCell><TableCell className="numeric">{t(money(r.data.total))}</TableCell><TableCell><Badge stage={r.data.status}/></TableCell></>}<TableCell>{t(quickActions(r))}</TableCell></TableRow>))}</TableBody></Table>; }
    const mapScopeKey=[me?.id,me?.role,me?.branch,me?.regionScope,me?.supervisorId,me?.authVersion].join(':');
    // The page's export and add buttons follow the cell of what they do: customers (customers page and map), visits, quotations; a new
    // visit from the dashboard or a representative's directory, a customer from the map.
    const exportScreen=view==='activity'?'activity':view==='quote'?'quote':'customer',addScreen=regionalDirectory||['dashboard','activity'].includes(view)?'activity':view==='map'||view==='customer'?'customer':view==='quote'?'quote':'team';
    const pageActions = <div className="heading-actions no-print" hidden={!permittedView}>{view==='customer'&&canImportErpCustomers&&<button type="button" className="btn subtle" onClick={()=>setErpCustomersOpen(true)}><Upload size={17}/>{say('استيراد من ERP','Import from ERP')}</button>}{regionalDirectory&&can(me,'customer','add')&&<button className="btn subtle" onClick={()=>start('customer')}><Plus size={18}/>{t('إضافة عميل')}</button>}{view==='complaints'&&me&&['customer_service','customer_service_manager','admin'].includes(me.role)&&can(me,'complaints','add')&&<button className="btn primary" onClick={()=>setComplaintDialog({kind:'register'})}><Plus size={19}/>{say('تسجيل شكوى','Register a complaint')}</button>}{!isFieldRole(me?.role)&&!['dashboard', 'team', 'sales', 'reports', 'targets', 'followup', 'journeys', 'plans', 'competitors', 'complaints', 'service-kpi', 'mold-requests', 'trash'].includes(view) && can(me,exportScreen,'export') && <button className="btn subtle page-export-action" onClick={() => exportCurrent()} disabled={!me}><Download size={17}/>{say('تصدير CSV','Export CSV')}</button>}{['customer','activity','team'].includes(view)&&<ExportExcelButton page={view==='activity'?'visits':view==='team'?'team':'customers'} me={me} build={currentTables}/>}{!['sales', 'reports', 'targets', 'journeys', 'plans', 'followup', 'competitors', 'complaints', 'service-kpi', 'mold-requests', 'trash'].includes(view) && can(me,addScreen,'add') && <button className="btn primary" onClick={() => start(regionalDirectory || view === 'dashboard' ? 'activity' : view === 'map' ? 'customer' : view)} disabled={!me || (view === 'team' && (me.role !== 'admin'||regionScope(me)!=='all'))}><Plus size={19}/>{regionalDirectory || ['dashboard', 'activity'].includes(view) ? t(serviceText(me?.role, 'زيارة جديدة')) : t('إضافة ') + t(kindNames[view === 'map' ? 'customer' : view])}</button>}</div>;
    const appliedFilters=(regionFilter!=='all'?1:0)+(!isFieldRole(me?.role)&&staffFilter!=='all'?1:0)+(view==='customer'&&ownOnly&&isFieldRole(me?.role)?1:0)+(stageFilter!=='all'?1:0)+(view==='activity'&&strengthFilter!=='all'?1:0)+(view==='customer'&&inactiveOnly?1:0)+(view==='customer'?classificationFiltersSet(classFilter):0);
    const pageFilters = <div className="filterbar mobile-friendly-filters no-print"><div className="mobile-search-row">{canSearch&&<label className="search"><Search size={18}/><input type="search" enterKeyHint="search" autoComplete="off" aria-label={t("بحث في السجلات")} value={q} onChange={e => setQ(e.target.value)} placeholder={['customer','map'].includes(view)?say('ابحث باسم العميل أو رقمه أو الجوال أو المدينة','Search customer name, code, phone or city'):say('ابحث باسم العميل أو نتيجة التواصل','Search customer or contact result')}/>{q && <button type="button" onClick={() => setQ('')} aria-label={t("مسح البحث")}><X size={18}/></button>}</label>}<button type="button" className={'btn subtle mobile-filter-toggle'+(appliedFilters?' has-filters':'')} aria-expanded={filtersOpen} aria-controls="crm-page-filters" onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal size={18}/><span>{say('فلترة','Filters')}</span>{appliedFilters>0&&<b>{appliedFilters}</b>}</button></div><div className="filters" id="crm-page-filters" hidden={compactNavigation&&!filtersOpen}>{['customer', 'map'].includes(view) && <Pick value={regionFilter} onChange={setRegionFilter} label={t("المنطقة")} options={[["all", "كل المناطق"], ...regions.map(r => [r, r === 'unknown' ? 'المنطقة غير محددة' : r] as [string,string])]}/>}{!isFieldRole(me?.role)&&<Pick value={staffFilter} onChange={setStaffFilter} label={t("المندوب")} options={[["all", "كل المندوبين"], ...members.map(m => [m.id, m.name] as [string,string])]}/>} {view === 'customer' && CLASSIFICATION_FILTER_FIELDS.map(field => <span className="classification-filter" key={field} data-classification-filter={field}><Pick value={classFilter[field]} onChange={value => setClassFilter(current => ({...current, [field]: value}))} label={field === 'factorySize' ? say(...COMPUTED_SIZE_TEXT) : say(...CLASSIFICATION_TEXT[field])} options={[['all', say(...CLASSIFICATION_ALL_TEXT[field])], ['none', say('غير محدد', 'Not set')], ...CLASSIFICATION_CHOICES[field].map(item => [item.value, classificationLabel(field, item.value, language)] as [string, string])]}/></span>)}{view === 'customer' && <button type="button" className={'btn small inactive-customers-filter '+(inactiveOnly?'primary':'subtle')} aria-pressed={inactiveOnly} onClick={() => setInactiveOnly(v => !v)}>{say('لم يشترِ منذ '+INACTIVE_CUSTOMER_DAYS+' يومًا','No purchase in '+INACTIVE_CUSTOMER_DAYS+' days')}</button>}{view==='customer'&&isFieldRole(me?.role)&&ownOnly&&<button type="button" className="btn small primary own-customers-filter" aria-pressed="true" onClick={()=>setOwnOnly(false)}>{say('عملائي فقط','My customers only')}<X size={15} aria-hidden/></button>}{['activity','followup'].includes(view) && <Pick value={stageFilter} onChange={setStageFilter} options={[["all", "كل مراحل البيع"], ...Object.entries(stageLabels)]} label={t("مرحلة البيع")}/>}{view === 'activity' && <span className="strength-filter" data-strength-filter><Pick value={strengthFilter} onChange={setStrengthFilter} options={[["all", say('كل درجات قوة الفرصة','All opportunity strengths')], ["none", say('غير محددة','Not specified')], ...Object.entries(strengthLabels)]} label={t("قوة الفرصة")}/></span>}{view === 'reports' && <input type="month" aria-label={t("شهر التقرير")} value={month} onChange={e => setMonth(e.target.value)}/>}<button type="button" className="btn subtle small mobile-refresh" title={t("تحديث البيانات")} onClick={load}><RefreshCw size={17}/><span>{say('تحديث','Refresh')}</span></button>{appliedFilters>0&&<button type="button" className="btn subtle small" onClick={()=>{setRegionFilter('all');setStaffFilter('all');setStageFilter('all');setStrengthFilter('all');setInactiveOnly(false);setOwnOnly(false);setClassFilter(NO_CLASSIFICATION_FILTER);}}>{say('مسح الفلاتر','Clear filters')}</button>}</div></div>;
    const mapFilters=<div className="cm-scope-filters"><Pick value={regionFilter} onChange={setRegionFilter} label={t('المنطقة')} options={[["all","كل المناطق"],...regions.map(r=>[r,r==='unknown'?'المنطقة غير محددة':r] as [string,string])]}/>{!isFieldRole(me?.role)&&<Pick value={staffFilter} onChange={setStaffFilter} label={t('المندوب')} options={[["all","كل المندوبين"],...members.map(m=>[m.id,m.name] as [string,string])]}/>}<button type="button" className="btn subtle" title={t('تحديث البيانات')} onClick={load}><RefreshCw size={17}/>{say('تحديث','Refresh')}</button>{(regionFilter!=='all'||effectiveStaffFilter!=='all')&&<button type="button" className="btn subtle" onClick={()=>{setRegionFilter('all');setStaffFilter('all');}}>{say('مسح الفلاتر','Clear filters')}</button>}</div>;
    return <ListExportProvider me={me}><JourneyTrackerProvider me={me}><Toaster position="top-center" richColors dir={direction()}/><DeviceStatusReporter me={me}/><TrackingGate me={me}><SidebarProvider style={{ '--sidebar-width': '248px' } as React.CSSProperties} className={view==='map'?'app-shell app-shell--map':'app-shell'}>
 {!compactNavigation&&<div className="crm-desktop-navigation"><Sidebar side={direction()==='rtl'?'right':'left'} className="app-sidebar"><SidebarHeader className="brand"><img src="/yourrest-logo.png" alt={t("YOUR REST INDUSTRIES")}/><div className="brand-divider"/><span>{t("إدارة علاقات العملاء")}</span></SidebarHeader><SidebarContent className="nav-content"><p className="nav-label">{t("مساحة العمل")}</p><NavMenu view={view} go={go} role={me?.role} who={me} queue={serviceQueue} extra={support.badge+(complaintsPage?0:complaints.badge)} complaints={complaintsPage?complaints.badge:0} customers={ownInactive}/></SidebarContent><SidebarFooter><div className="sidebar-footnote"><ShieldCheck size={17}/><span>{t("يورست للصناعات")}</span><small>CRM</small></div><div className="profile"><span className="avatar">{t(me?.name?.slice(0, 1)) || (getLanguage()==='ar'?'ي':'Y')}</span><div><strong>{me?.name || t('يورست للصناعات')}</strong><small>{me ? t(roles[me.role]) : t('تسجيل دخول آمن')}</small></div>{me && <EmailLogout/>}</div></SidebarFooter></Sidebar></div>}
 <main className={(view==='map'?'workspace map-workspace':'workspace')+(isFieldRole(me?.role)?' representative-workspace':'')}><header className="topbar no-print"><div className="breadcrumb"><span>{t("يورست للصناعات")}</span><ChevronLeft size={15}/><strong>{t(currentTitle)}</strong></div><div className="topbar-tools"><JourneyTrackingBanner compact/><LanguageSwitch/><span className="today"><CalendarDays size={16}/>{t(today())}</span><ThemeToggle/><span className="desktop-top-avatar" hidden={compactNavigation}><span className="top-avatar">YR</span></span>{compactNavigation&&me&&<button type="button" className="top-avatar mobile-profile-trigger" aria-label={getLanguage()==='ar'?'حسابي':'My account'} aria-haspopup="dialog" aria-expanded={mobileAccountOpen} onClick={()=>setMobileAccountOpen(true)}>{me.name?.slice(0,1)||'Y'}</button>}</div></header>
 <div className={view==='map'?'page map-page':'page'}><div className="workspace-notices"><AppUpdate/><BuildNotice/><InstallApp/><JourneyTrackingBanner/>{me&&<OfflineStatus me={me} offline={offline}/>}{me&&<AppReleasePilot key={'pilot:'+me.id+':'+(me.authVersion||0)} me={me}/>}{me&&<StuckPhonesAlert key={'stuck:'+me.id+':'+(me.authVersion||0)} me={me} offline={offline}/>}{me&&<ReviewInboxCard key={me.id+':'+(me.authVersion||0)} memberId={me.id} offline={offline}/>}{me&&<PlanInboxCard key={me.id+':'+(me.authVersion||0)} me={me} offline={offline} quiet={view==='plans'} onOpen={openPlan}/>}{refreshing&&!offline&&<p className="refresh-notice" role="status"><RefreshCw size={14} aria-hidden/>{say('يتم تحديث البيانات…','Updating your data…')}</p>} {offlineStorageError&&<p className="mobile-offline-notice" role="alert">{offlineStorageError}</p>}</div>{isFieldRole(me?.role)&&<ServiceQueueBanner entries={serviceQueue} onOpen={openServiceCase} onVisit={visitFromQueue}/>}{view!=='map'&&<section className="page-heading"><div><span className="eyebrow">YOUR REST INDUSTRIES</span><h1>{t(currentTitle)}</h1></div>{pageActions}</section>}
 {error ? <div className="error-banner"><strong>{t(error)}</strong>{auth ? <a className="btn primary" href="/login" target="_top">{t("تسجيل الدخول")}</a> : <button className="btn subtle" onClick={() => { setLoading(true); load(); }}>{t("إعادة المحاولة")}</button>}</div> : loading || !permittedView ? <div className="metrics">{t([1, 2, 3, 4].map(n => <Skeleton className="h-36 rounded-xl" key={n}/>))}</div> : <>
 {me&&view===homeView&&<TeamHome planCard={pageAllowed(me,'my-plan')?<TodayPlanCard key={'today-plan:'+me.id+':'+(me.authVersion||0)} me={me} onOpen={()=>go('my-plan')}/>:null} me={me} members={members} customers={salesRecords} ownInactive={ownInactive} offline={offline} onCustomers={openInactiveCustomers} onDayReport={openDayReport} onCustomer={id=>setDetailId(id)} onChanged={load}/>}
 {!['map','team','sales','reports','targets','journeys','plans','my-plan','competitors','complaints','service-kpi','mold-requests','trash'].includes(view) && pageFilters}
 {view==='trash'&&me&&pageAllowed(me,'trash')&&<TrashPage key={[me.id,me.role,me.regionScope,me.authVersion].join(':')} me={me} onRestored={load}/>}
 {view==='mold-requests'&&me&&<MoldRequestsPage key={[me.id,me.role,me.regionScope,me.authVersion].join(':')} me={me} records={records}/>}
 {view==='competitors'&&salesWorkspace&&me&&<CompetitorsWorkspace key={[me.id,me.role,me.regionScope,me.supervisorId,me.authVersion].join(':')} records={salesRecords.filter(r=>!r.data._offlineState&&!r.data._offlineAcknowledged)} members={members} onCustomer={setDetailId} onVisit={r=>openVisit(r)} onNew={openCompetitorVisit} onRefresh={load}/>}
 {view==='plans'&&me&&<DailyPlansPage key={[me.id,me.role,me.regionScope,me.supervisorId,me.authVersion,planDay,planMember].join(':')} me={me} records={records} members={members} offline={offline} initialDate={planDay} initialMemberId={planMember} onRefresh={load} onMyPlan={()=>go('my-plan')}/>}
 {view==='my-plan'&&me&&<MyPlanPage key={[me.id,me.role,me.authVersion].join(':')} me={me} records={salesRecords} offline={offline} onFollowup={customerId=>openFollowup(customerId)} onCustomer={customerId=>setDetailId(customerId)} onTomorrow={()=>openPlan('')}/>}
 {view==='journeys'&&salesWorkspace&&me&&homeView!=='journeys'&&<TeamTodayLink onOpen={()=>go(homeView)}/>}{view==='journeys'&&salesWorkspace&&me&&<JourneyReport key={[me.id,me.role,me.regionScope,me.supervisorId,me.authVersion,journeyMember,journeyDay].join(':')} me={me} initialMemberId={journeyMember} initialDate={journeyDay} records={records} members={members}/>}
 {view === 'map' && me && <CustomerMap key={mapScopeKey} customers={customers} me={me} online={!offline} staffId={effectiveStaffFilter} focusId={mapFocusId} filters={mapFilters} scopeKey={mapScopeKey}/>}
 {view === 'dashboard' && <>
 <div className="metrics"><Metric label={t("طلبات القوالب المفتوحة")} value={String(open.length)} note={`${filtered.filter(r => r.kind === 'customer').length} مصنع مسجل`} Icon={Shapes}/><Metric label={t("قيمة الطلبات المفتوحة")} value={money(open.reduce((s, r) => s + (r.data.value || 0), 0))} unit="ر.س" note={`${open.filter(r => r.data.value === null).length} طلب لم يُسعّر بعد`} Icon={BriefcaseBusiness}/><Metric label={t("متابعات مستحقة")} value={String(due.length)} note={`${due.filter(r => r.data.nextDate && r.data.nextDate < today()).length} متأخرة عن موعدها`} Icon={Clock} accent="amber"/><Metric label={t("قيمة الصفقات الفائزة")} value={money(won.reduce((s, r) => s + r.data.value, 0))} unit="ر.س" note={`${won.length} صفقة فائزة · كل الفترات`} Icon={Target} accent="green"/></div>
 <section className="panel pipeline-summary"><div className="panel-heading"><div><h2>{t("مراحل طلبات القوالب")}</h2></div><button className="text-button" onClick={() => go('opportunity')}>{t("عرض الزيارات ")}<ChevronLeft size={16}/></button></div><div className="stage-strip">{t(stages.map((s, i) => { const a = opps.filter(r => r.data.stage === s); return <button key={s} className={'stage-block ' + s} onClick={() => { go('opportunity'); setStageFilter(s); }}><span className="stage-marker">{t(String(i + 1).padStart(2, '0'))}</span><span>{t(stageLabels[s])}</span><b>{t(a.length)}</b><small>{t(money(a.reduce((t, r) => t + (r.data.value || 0), 0)))}{t(" ر.س")}</small></button>; }))}</div></section>
 <div className="dashboard-bottom"><section className="panel followups"><div className="panel-heading"><div><h2>{t("يستحق المتابعة")}</h2></div><span className="count-badge">{t(due.length)}</span></div>{!due.length ? <Empty Icon={CheckCircle2} title={t("لا توجد متابعات مستحقة")} text={t("ستظهر هنا المتابعات التي تحتاج خطوة منك اليوم.")}/> : <div className="due-list">{t(due.slice(0, 6).map(r => <div className="due-item" key={r.id}><span className={'due-symbol ' + (r.data.nextDate < today() ? 'late' : '')}><Clock size={18}/></span><button onClick={() => setDetailId(r.id)}><strong>{customerFor(r)?.data.name}</strong><small>{r.data.nextAction} · {t(followupTitle(r))}</small></button><span className={r.data.nextDate < today() ? 'overdue' : 'muted'}>{r.data.nextDate||t('تحتاج تحديد الخطوة القادمة')}</span>{canExecuteCustomerFollowup(r)&&<button className="btn subtle small" onClick={() => openFollowup(customerFor(r)?.id,undefined,r.id)}>{t("تنفيذ المتابعة")}</button>}</div>))}</div>}</section>
 {!records.length ? <section className="start-card"><span className="start-symbol"><Factory size={32}/></span><span className="eyebrow">{t("أول متابعة تبدأ بمعرفة المصنع")}</span><h2>{t("ابدأ بناء قاعدة")}<br />{t("مصانعك.")}</h2><button className="btn white" onClick={() => start('customer')}><Plus size={18}/>{t("إضافة أول مصنع")}</button><div className="steps"><span>{t("01 المصنع")}</span><span>{t("02 الماكينة")}</span><span>{t("03 القالب")}</span></div></section> : <section className="panel recent"><div className="panel-heading"><h2>{t("آخر التحديثات")}</h2><Clock size={18}/></div>{t(audits.slice(0, 5).map(a => <div className="audit-item" key={a.id}><span className="audit-dot"/><div><strong>{t(a.action)} · {t(a.detail.split(' • ')[0])}</strong><small>{t(a.actor)} · {t(new Date(a.createdAt).toLocaleDateString('en-GB'))}</small></div></div>))}{!audits.length && <Empty title={t("لا توجد تحديثات")}/>}</section>}</div></>}
 {view === 'customer' && <CustomerMachines canEdit={!isFieldRole(me?.role)&&can(me,'customer','edit')} canEditMachine={!!me&&!isServiceRole(me.role)&&can(me,'customer','edit')} canAddMachineTo={customer=>!!me&&(!isFieldRole(me.role)||customer.assignedTo===me.id)&&can(me,'customer','edit')} customers={customerRows} showLastPurchase={inactiveOnly} records={records} members={members} page={pageIndex} onPage={setPageIndex} onOpen={setDetailId} onHistory={id => { setDetailId(id); setDetailTab('visits'); }} onEdit={r => start(r.kind, r)} onAddMachine={id => start('factory', undefined, id)} onAddOpportunity={id => start('opportunity', undefined, id)} onMap={id => { go('map'); setMapFocusId(id); }}/>}
 {view==='quote'&&<section className="panel"><details className="previous-requests"><summary>{t('مواصفات القوالب والاعتماد الفني')}</summary>{can(me,'quote','add')&&<button className="btn primary small" onClick={()=>start('opportunity',undefined,undefined,true)}><Plus size={17}/>{t('إضافة مواصفات قالب')}</button>}{salesRecords.filter(isSalesRequest).map(r=><article key={r.id}><strong>{customerFor(r)?.data.name} · {r.data.moldType}</strong><span className="badge">{t(r.data.technicalStatus==='approved'?'معتمد فنيًا':'بانتظار المراجعة')}</span><button className="btn subtle small" onClick={()=>start('opportunity',r,undefined,true)}>{t('المواصفات والاعتماد')}</button>{r.data.technicalStatus==='approved'&&<button className="btn primary small" onClick={()=>start('quote',undefined,r.id)}>{t('إضافة عرض سعر')}</button>}</article>)}</details></section>}
 {view === 'quote' && <section className="panel"><div className="panel-heading"><h2>{t(currentTitle)} <span className="inline-count">{t(list.length)}</span></h2></div>{t(dataTable(list, view))}{list.length > 50 && <Pagination className="table-paging"><PaginationContent><PaginationItem><button className="btn subtle small" disabled={pageIndex <= 1} onClick={() => setPageIndex(p => p - 1)}>{t("السابق")}</button></PaginationItem><PaginationItem><span>{t("صفحة ")}{t(Math.min(pageIndex, Math.ceil(list.length / 50)))}{t(" من ")}{t(Math.ceil(list.length / 50))} · {t(list.length)}{t(" سجل")}</span></PaginationItem><PaginationItem><button className="btn subtle small" disabled={pageIndex >= Math.ceil(list.length / 50)} onClick={() => setPageIndex(p => p + 1)}>{t("التالي")}</button></PaginationItem></PaginationContent></Pagination>}</section>}
 {supportCustomer&&me&&<SupportRequestDialog key={supportCustomer.id} customer={supportCustomer} onClose={()=>setSupportDialog(null)} onSaved={async()=>{await support.refresh();toast.success(say('وصل طلبك إلى خدمة العملاء','Your request reached customer service'));}}/>}
 {supportEntry&&me&&<SupportSheet key={supportEntry.id} entry={supportEntry} me={me} onClose={()=>setSupportDialog(null)} onChanged={support.refresh}/>}
 {complaintDialog?.kind==='register'&&me&&<ComplaintRegisterDialog me={me} records={records} complaints={complaints.data?.complaints||[]} onClose={()=>setComplaintDialog(null)} onNotified={complaints.refresh} onSaved={async()=>{await complaints.refresh();toast.success(say('سُجّلت الشكوى ووصلت إلى مدير خدمة العملاء','The complaint was registered and reached the customer-service manager'));}}/>}
 {complaintEntry&&me&&<ComplaintSheet key={complaintEntry.id+':'+complaintEntry.version} entry={complaintEntry} me={me} onClose={()=>setComplaintDialog(null)} onChanged={complaints.refresh}/>}
 {serviceDetailId&&me&&<ServiceWorkflow id={serviceDetailId} me={me} onClose={()=>setServiceDetailId('')} onRefresh={load} onEdit={()=>{const row=records.find(r=>r.id==='intake-'+serviceDetailId);setServiceDetailId('');if(row)openVisit(row);}} onVisit={id=>{setServiceDetailId('');openVisit(undefined,id);}} onSupportSent={()=>support.refresh()} onOpenSupport={id=>{void support.refresh().then(()=>{setServiceDetailId('');setSupportDialog({kind:'detail',id});});}}/>}
 {view === 'followup' && <CustomerFollowupsPage support={supportBinding} onDelete={can(me,'followup','delete')?setDeleting:undefined} canDelete={canDeleteRecord} records={salesRecords} members={members} query={listQuery} staff={effectiveStaffFilter} stage={stageFilter} onNew={(id,sourceId)=>openFollowup(id,undefined,sourceId)} onOpen={r=>openFollowup(undefined,r)} onCustomer={setDetailId} onImported={me&&!isServiceRole(me.role)&&can(me,'followup','add')?load:undefined}/>}
 {view==='complaints'&&me&&<MyServiceScore me={me}/>}{view==='complaints'&&me&&<ComplaintReportSection me={me}/>}{view==='complaints'&&me&&<ComplaintsList data={complaints.data} me={me} mode="page" onChanged={complaints.refresh} onOpen={entry=>setComplaintDialog({kind:'detail',id:entry.id})}/>}{view==='service-kpi'&&me&&<ServiceKpiPage me={me}/>}
 {view==='activity'&&me&&<RoleTasksPanel me={me}/>}{view==='activity'&&me&&isServiceRole(me.role)&&<ServiceTrackingBoard me={me} cases={tracking.cases} complaints={complaints.data?.complaints} support={support.data?.requests} onOpenSupport={id=>setSupportDialog({kind:'detail',id})} onOpenCase={id=>{setVisitEditor(null);setServiceDetailId(id);}} onOpenComplaint={id=>setComplaintDialog({kind:'detail',id})}/>}{view === 'activity' && me && <ServiceReportSection me={me}/>}{view==='activity'&&me&&<ServicePerformancePanel me={me}/>}{view==='activity'&&me&&<ServiceLeadsPanel me={me}/>}{view === 'activity' && me && !complaintsPage && <ComplaintReportSection me={me}/>}{view === 'activity' && me && <ServiceQueuePanel entries={serviceQueue} me={me} onOpen={openServiceCase} onVisit={visitFromQueue}/>}{view === 'activity' && me && <SupportPanel data={support.data} me={me} onOpen={entry=>setSupportDialog({kind:'detail',id:entry.id})} onChanged={support.refresh}/>}{view==='activity'&&me&&!complaintsPage&&<ComplaintsList data={complaints.data} me={me} mode="panel" onOpen={entry=>setComplaintDialog({kind:'detail',id:entry.id})}/>}{view === 'activity' && <VisitsPage role={me?.role} support={supportBinding} onDelete={can(me,'activity','delete')?setDeleting:undefined} canDelete={canDeleteRecord} canEdit={!isFieldRole(me?.role)&&can(me,'activity','edit')} workflow={serviceFilter} onWorkflowFilter={setServiceFilter} records={records} members={members} query={listQuery} staff={effectiveStaffFilter} stage={stageFilter} strength={strengthFilter} onOpen={r => openVisit(r)} onNew={() => start('activity')} onCustomer={setDetailId} onWorkflow={id=>{setVisitEditor(null);setServiceDetailId(id);}}/>}
 {isFieldRole(me?.role)&&view==='targets'&&<MyTargets me={me} month={month} onMonthChange={setMonth}/>}
 {salesWorkspace&&['sales','targets'].includes(view) && me && <SalesWorkspace key={view+':'+me.id+':'+me.role+':'+regionScope(me)} mode={view === 'sales' ? 'sales' : 'targets-performance'} month={month} onMonthChange={setMonth} records={salesRecords} me={me} onRefresh={load} onCustomer={setDetailId} onCustomerCreated={createdCustomer}/>}
 {view === 'team' && <><div className="info-line"><ShieldCheck size={19}/>{t("المنطقة تحدد نطاق البيانات أولًا، ثم يُطبق الدور والإسناد: المندوب يرى عملاءه داخلها، والمشرف فريقه، والمدير بيانات المنطقة المسموح بها.")}</div><section className="panel"><TeamTrackingData enabled={canSeeTeamTracking(me)}><Table><TableHeader><TableRow>{t(['المستخدم', 'الدور', 'منطقة البيانات المسموح بها', 'الفرع', 'المشرف', 'الحالة'].map((s, i) => <TableHead key={i}>{t(s)}</TableHead>))}{canSeeTeamTracking(me)&&<TableHead>{say('التتبع','Tracking')}</TableHead>}<TableHead/></TableRow></TableHeader><TableBody>{t(members.map(m => <TableRow key={m.id}><TableCell><strong>{m.name}</strong><small dir="ltr">{m.email}</small></TableCell><TableCell>{t(roles[m.role])}<RoleWarning member={m} members={members}/></TableCell><TableCell>{regionLabels(regionScope(m)).map(label=>t(label)).join('، ')}</TableCell><TableCell>{t(m.branch)}</TableCell><TableCell>{t(member(m.supervisorId || ''))}</TableCell><TableCell><span className={'badge ' + (m.active ? 'accepted' : 'lost')}>{m.active ? t('نشط') : t('معطل')}</span></TableCell>{canSeeTeamTracking(me)&&<TableCell><TeamTrackingCell member={m}/></TableCell>}<TableCell>{me?.role === 'admin' && regionScope(me)==='all' && <button className="icon-button" title={t("تعديل المستخدم")} onClick={() => { setFormError(''); setFormDirty(false); setForm({ kind: 'team', data: { ...m, regionScope: regionScope(m), supervisorId: m.supervisorId || 'none' }, parentId: '', memberSnapshot: m.editToken }); }}><Pencil size={16}/></button>}</TableCell></TableRow>))}</TableBody></Table></TeamTrackingData></section></>}
 </>}
 {view!=='map'&&<footer className="page-footer"><span>YOUR REST <b>INDUSTRIES</b></span><span>{t("علاقات أقوى. متابعة أدق.")}</span></footer>}</div></main>{compactNavigation&&me&&<MobileNavigation me={me} view={view} queue={serviceQueue} extra={support.badge+(complaintsPage?0:complaints.badge)} complaints={complaintsPage?complaints.badge:0} customers={ownInactive} onNavigate={go} accountOpen={mobileAccountOpen} onAccountOpenChange={setMobileAccountOpen} blocked={!!(erpCustomersVisible||form||visitEditor||followupEditor||detailId||deleting||printQuote||serviceDetailId)}/>}</SidebarProvider>
 {erpCustomersVisible&&me&&<ErpCustomersImport key={[me.id,me.role,me.regionScope,me.authVersion].join(':')} onClose={()=>setErpCustomersOpen(false)} onImported={async()=>{if(!await loadFromServer())throw new Error('The customers were not reloaded from the server');}}/>}
 <Dialog open={!!form} onOpenChange={o => { if (!o) closeMasterForm(); }}><DialogContent className={'crm-dialog crm-master-dialog'+(form?.kind==='customer'?' customer-form-dialog':'')} dir={direction()}><DialogTitle>{form?.kind==='customer' ? (form.row ? say('تعديل بيانات العميل','Edit customer details') : say('عميل جديد','New customer')) : <>{form?.row || form?.kind==='team'&&form.data.id ? t('تعديل') : t('إضافة')} {t(kindNames[form?.kind || ''])}</>}</DialogTitle><DialogDescription>{form?.kind === 'opportunity' ? t('حدد القالب المطلوب وخطوتك القادمة مع المصنع.') : form?.kind === 'quote' ? t('راجع البنود والضريبة والشروط قبل إرسال العرض.') : form?.kind === 'customer' ? say('الخانة المعلّمة بـ * فقط مطلوبة، والباقي اختياري.','Only the field marked * is required; the rest is optional.') : t('الحقول المميزة بـ * مطلوبة.')}</DialogDescription>{form && <form onSubmit={save} aria-busy={busy} onInvalidCapture={e=>{let parent=(e.target as HTMLElement).parentElement;while(parent){if(parent instanceof HTMLDetailsElement)parent.open=true;parent=parent.parentElement;}}}><fieldset disabled={busy} className="form-grid" style={{border:0,margin:0,padding:0,minWidth:0}}>
 {/* The customer form as the owner approved it on 2026-11-21 (app/customer-form.tsx): every field of the earlier form, in six numbered sections;
    the permissions, validations and read-only rules are the page's own, as before. */}
 {form.kind === 'customer' && <div className="customer-form full" data-customer-form={form.row ? 'edit' : 'new'}>
 <div className="customer-form-heading">
  <p data-customer-form-region>{say('المنطقة: ','Region: ')}<strong>{t(form.data.region || 'المنطقة غير محددة')}</strong>{!formRegionChoosable && <span className="badge">{say('حسب صلاحيتك','By your access')}</span>}</p>
  {form.row ? <div className="customer-form-codes" data-customer-form-codes><span>{say('كود يورست: ','Yourrest code: ')}<bdi dir="ltr">{form.row.data.internalCode || '—'}</bdi></span><ErpCodeReadOnly code={form.row.data.code} say={say}/></div> : <p>{say('كود يورست يُنشأ تلقائيًا بعد الحفظ، وكود ERP يظهر عند التعديل','The Yourrest code is assigned automatically after saving; the ERP code shows when editing')}</p>}
 </div>
 {customerEditRequest&&<p className="form-note full customer-edit-note" role="note" data-customer-edit-note>{isFieldRole(me?.role)?say('لا يظهر تعديلك على العميل قبل الموافقة عليه: يصل الطلب إلى مشرفك أولًا ثم إلى مدير المبيعات، أو إلى مدير المبيعات مباشرةً إن لم يكن لك مشرف.','Your edit does not show on the customer until it is approved: the request goes to your supervisor first and then to the sales manager, or straight to the sales manager if you have no supervisor.'):say('لا يظهر تعديلك على العميل قبل موافقة مدير المبيعات عليه.','Your edit does not show on the customer until the sales manager approves it.')}</p>}
 <div className="customer-form-sections">
 <CustomerFormSection step={1} title={CUSTOMER_FORM_SECTIONS[0]}>
  {t(field('name', 'اسم المصنع', 'text', true, true))}
  <CustomerClassificationFields data={form.data} disabled={busy} onChange={setField} only={['customerKind', 'category']}/>
 </CustomerFormSection>
 <CustomerFormSection step={2} title={CUSTOMER_FORM_SECTIONS[1]}>
  <CustomerContactsEditor key={form.row?.id || form.createKey || 'new'} data={form.data} disabled={busy} contextKey={'customer:' + (form.row?.id || form.createKey || 'new')} onChange={setFields}/>
 </CustomerFormSection>
 <CustomerFormSection step={3} title={CUSTOMER_FORM_SECTIONS[2]}>
  {t(field('city', 'المدينة'))}{t(field('address', 'العنوان'))}
  <CustomerLocationFields compact key={form.row?.id||form.createKey} data={form.data} editing={!!form.row} disabled={busy}
   onUpdate={update=>{if(masterSaveLock.current)return;setFormDirty(true);const key=form.row?.id||form.createKey;setForm(current=>current?.kind==='customer'&&(current.row?.id||current.createKey)===key?{...current,data:update(current.data)}:current);}}
   onPendingChange={setCustomerLocationPending}/>
 </CustomerFormSection>
 <CustomerFormSection step={4} title={CUSTOMER_FORM_SECTIONS[3]}>
  <CustomerClassificationFields data={form.data} disabled={busy} onChange={setField} only={['customerType', 'customerStatus']}/>
  {me&&formRegionChoosable&&<CustomerRegionField value={form.data.region||''} me={me} disabled={busy||!!form.row?.data._masterRoutingReadOnly} onChange={v=>setField('region',v)}/>}
  {formClassificationShown&&<CustomerClassificationEditor data={form.data} machines={formMachines} editable={formClassifiable} disabled={busy} onChange={setField}/>}
  {!isFieldRole(me?.role)&&!isServiceRole(me?.role||'')&&(customerRoutingLocked?<><label className="field"><span>{t('المندوب المسؤول')}</span><input readOnly value={customerAssignees.find(([id])=>id===form.data.assignedTo)?.[1]||say('غير محدد','Not assigned')}/></label><label className="field"><span>{t('فرع يورست المسؤول')}</span><input readOnly value={form.data.branch||''}/></label></>:<>{t(pickField('assignedTo', 'المندوب المسؤول', customerAssignees, !manage))}{t(field('branch', 'فرع يورست المسؤول', 'plain', true))}</>)}
  <small className="customer-form-hint full">{say('المندوب يسجّل العميل باسمه تلقائيًا، والمدير يختار المندوب.','A representative registers the customer in their own name; a manager chooses the representative.')}</small>
 </CustomerFormSection>
 <CustomerFormSection step={5} title={CUSTOMER_FORM_SECTIONS[4]} note={['اختياري · يظهر على كارت العميل','Optional · shown on the customer’s card']} wide>
  <CustomerCapacityFields key={'capacity:'+(form.row?.id||form.createKey||'new')} customerId={form.row?.id} data={form.data} stored={form.row?.data} machines={form.row?index.children(form.row.id,'factory'):[]} disabled={busy} contextKey={'customer:'+(form.row?.id||form.createKey||'new')} directNote={formCapacityDirect} onChange={setField}>
   {t(field('supplier', 'مورد القوالب والقطع'))}
  </CustomerCapacityFields>
 </CustomerFormSection>
 <CustomerFormSection step={6} title={CUSTOMER_FORM_SECTIONS[5]} note={['اختياري','Optional']} wide>
  {t(field('notes', 'ملاحظات المصنع', 'textarea', false, true))}
 </CustomerFormSection>
 </div></div>}
 {form.kind === 'factory' && <>{t(parentField('customer', 'المصنع (العميل)'))}{t(field('name', 'اسم / رقم الماكينة أو خط الإنتاج', 'text', true))}{form.data.recordType === 'group' && <>{t(field('quantity', 'إجمالي عدد الماكينات بالمجموعة', 'number'))}<p className="form-note">{t("بيانات مجموعة من الشيت. العدد إجمالي، ولا يحدد كمية كل نوع عند وجود أكثر من نوع.")}</p></>}{t(field('machineBrand', 'الشركة المصنعة للماكينة', 'text', form.data.recordType !== 'group'))}{t(pickField('modelCondition', 'الموديل', [['new', 'جديد'], ['old', 'قديم']], false, form.data.recordType !== 'group'))}{t(pickField('machineType', 'نوع الماكينة', [['unknown', 'غير محدد'], ['stationary', 'ثابتة'], ['mobile', 'متحركة']]))}{t(pickField('bushingCondition', 'نوع الجلب', [['new', 'جديد'], ['old', 'قديم']]))}{t(field('boardDimensions', 'مقاس الباليت / اللوح (مم)', 'text', false, true))}{t(field('notes', 'ملاحظات التشغيل والمواصفات', 'textarea', false, true))}<p className="form-note full">{say('تسجيل الماكينة لا يعني اعتماد توافق القالب.','Recording a machine does not approve mold compatibility.')}</p></>}
 {form.kind === 'opportunity' && <>{t(parentField('factory', 'الماكينة / خط الإنتاج'))}{form.parentId && !completeMachineSpecs(row(form.parentId)?.data) && <p className="form-note full">{t("مواصفات الماكينة غير مكتملة. يمكنك تسجيل الفرصة ومتابعتها، واستكمال الشركة والموديل ونوع التشغيل قبل الاعتماد الفني.")}</p>}{t(field('moldType', 'نوع / اسم القالب', 'text', true))}{t(field('product', 'المنتج المراد تصنيعه', 'text', true))}{t(field('dimensions', 'أبعاد المنتج (طول × عرض × ارتفاع) مم', 'text', true))}{t(field('cavities', 'عدد التجاويف (0 إذا غير معلوم)', 'number'))}{t(field('quantity', 'عدد القوالب المطلوبة', 'number', true))}{t(field('requiredAt', 'تاريخ الاحتياج', 'date'))}{t(field('value', form.data.stage === 'won' ? 'القيمة النهائية للصفقة · ر.س' : 'القيمة التقديرية · ر.س', 'number'))}{t(pickField('stage', 'مرحلة البيع', Object.entries(stageLabels)))}<div className="form-section full"><ShieldCheck size={18}/>{t("المراجعة الفنية")}</div>{t(pickField('technicalStatus', 'حالة الاعتماد الفني', [['pending', 'بانتظار المراجعة'], ['approved', 'معتمد فنيًا']], !manage))}{t(field('technicalNotes', 'ملاحظات المراجعة الفنية', 'textarea', form.data.technicalStatus === 'approved'))}{form.data.technicalBy && <p className="form-note full">{t("اعتمد بواسطة ")}{t(form.data.technicalBy)}</p>}{['won', 'lost'].includes(form.data.stage ?? '') ? <>{t(field('closedAt', 'تاريخ الإغلاق', 'date', true))}{form.data.stage === 'won' ? t(field('orderRef', 'مرجع طلب الشراء / التعاقد', 'text', true)) : t(field('lossReason', 'سبب فقد الفرصة', 'text', true))}</> : <><div className="form-section full"><CalendarDays size={18}/>{t("المتابعة القادمة")}</div>{t(field('nextAction', 'الإجراء القادم', 'text', true))}{me && <FollowupDatePicker id="opportunity-next-date" label="موعد المتابعة" value={String(form.data.nextDate || '')} onChange={value => setField('nextDate', value)} records={records} customerId={visitCustomer(form.row || row(form.parentId), records)?.id} me={me} members={members}/>}</>}{t(field('notes', 'تفاصيل إضافية', 'textarea', false, true))}</>}
 {form.kind === 'activity' && <VisitFields data={form.data} parentId={form.parentId} records={records} editing={!!form.row} busy={busy} email={me?.email || ''} onChange={setField} onParent={id => setForm(f => f ? { ...f, parentId: id } : null)}/>}
 {form.kind === 'quote' && <>{form.row?.data._erp ? <div className="field full erp-quote-source"><span>{say('العميل','Customer')}</span><strong>{customerFor(form.row)?.data.name || '—'}</strong><small>{say('عرض مستورد من ERP · رقمه ','Imported from ERP · number ')}<bdi>{form.row.data.number}</bdi>{say('. التعديل هنا يبقى كما هو ولا يستبدله استيراد لاحق.','. An edit here stays and a later import does not replace it.')}</small></div> : t(parentField('opportunity', 'طلب القالب المعتمد فنيًا'))}{t(field('date', 'تاريخ الإصدار', 'date', true))}{t(field('validUntil', 'صالح حتى', 'date', true))}{t(pickField('status', 'حالة العرض', Object.entries(quoteStatus)))}<div className="full quote-items"><div className="form-section">{t("بنود عرض السعر")}</div>{t(form.data.items!.map((it: QuoteLine, i: number) => <div className="quote-item" key={i}><VoiceField label={t("البند ") + (i + 1)} value={it.description} required contextKey={'quote:' + (form.row?.id || 'new') + ':' + i} onChange={value => setField('items', form.data.items!.map((a: QuoteLine, j: number) => j === i ? { ...a, description: value } : a))}/><label><span>{t("الكمية")}</span><input type="number" required min="0.001" step="any" value={it.quantity} onChange={e => setField('items', form.data.items!.map((a: QuoteLine, j: number) => j === i ? { ...a, quantity: Number(e.target.value) } : a))}/></label><label><span>{t("سعر الوحدة")}</span><input type="number" required min="0" step="0.01" value={it.price} onChange={e => setField('items', form.data.items!.map((a: QuoteLine, j: number) => j === i ? { ...a, price: Number(e.target.value) } : a))}/></label><button type="button" className="icon-button danger" aria-label={t("حذف البند")} disabled={form.data.items!.length === 1} onClick={() => setField('items', form.data.items!.filter((_: QuoteLine, j: number) => j !== i))}><Trash2 size={17}/></button></div>))}<button type="button" className="text-button" onClick={() => setField('items', [...form.data.items!, { description: '', quantity: 1, price: 0 }])}><Plus size={16}/>{t("إضافة بند")}</button></div>{t(field('discount', 'الخصم · ر.س', 'number'))}{t(field('taxRate', 'نسبة الضريبة %', 'number', true))}<div className="quote-total full"><span>{t("الإجمالي شامل الضريبة")}</span><strong>{t(money(quoteTotals(form.data.items!, Number(form.data.discount), Number(form.data.taxRate)).total))}{t(" ر.س")}</strong></div>{t(field('terms', 'شروط الدفع والتوريد', 'textarea', false, true))}<p className="form-note full">{say("قبول العرض لا يغلق البيع. عند الفوز، سجّل مرجع الطلب والقيمة النهائية في الزيارة.","Accepting the quote does not close the sale. When won, record the order reference and final value in the visit.")}</p></>}
 {form.kind === 'team' && <>{t(field('name', 'اسم المستخدم', 'text', true))}{t(field('email', 'البريد المستخدم للدخول', 'email', true))}{t(pickField('role', 'الدور', Object.entries(roles)))}<MemberRegionField value={form.data.regionScope??'all'} onChange={v=>setField('regionScope',v)} disabled={form.data.id==='owner'}/><p className="form-note full">{say("الصلاحية تتيح عرض البيانات والعمل داخل المنطقة المحددة فقط.","Access is limited to viewing and working within the selected region.")}</p>{t(field('branch', 'الفرع', 'plain', true))}{t(pickField('supervisorId', form.data.role==='customer_service'?'مدير خدمة العملاء المسؤول':form.data.role==='customer_service_manager'?'مدير المبيعات المستلم':'المشرف', [['none', 'بدون مشرف'], ...members.filter(m => m.id !== form.data.id && (form.data.role==='customer_service'?['customer_service_manager']:form.data.role==='customer_service_manager'?['manager']:['admin','manager','supervisor']).includes(m.role)).map(m => [m.id, m.name] as [
                string,
                string
            ])]))}{t(pickField('active', 'الحالة', [['1', 'نشط'], ['0', 'معطل']]))}</>}
 </fieldset>{form.kind==='team'&&form.data.id&&me?.role==='admin'&&regionScope(me)==='all'&&(()=>{const saved=members.find(m=>m.id===form.data.id);return saved?<MemberPermissionsEditor key={saved.id+':'+(saved.permissions?.version||0)+':'+saved.role} member={saved} members={members} roleChanged={form.data.role!==saved.role} onSaved={load}/>:null;})()}{formError && <div className="form-error" role="alert">{t(formError)}</div>}{form.kind==='customer'&&form.moveOffered&&<div className="form-note full move-request-offer" data-move-request><p>{say('يمكنك إرسال طلب لمدير المبيعات لينقل العميل إلى المنطقة الجديدة ويختار له مندوبًا يغطيها.','You can send a request to the sales manager to move the customer to the new region and choose a representative who covers it.')}</p><button type="submit" name="moveRequest" value="1" className="btn primary" disabled={busy}>{say('إرسال طلب لمدير المبيعات','Send a request to the sales manager')}</button></div>}{form.kind==='team'&&form.trackingPending&&<label className="form-note" data-tracking-pending><input type="checkbox" checked={!!form.confirmTrackingPending} onChange={event=>{const checked=event.target.checked;setForm(current=>current?{...current,confirmTrackingPending:checked}:null);}}/> {say('الحفظ رغم ذلك: تُحفظ النقاط على هاتفه وتُرفع على المنطقة السابقة','Save anyway: the points stay on the phone and upload to the earlier region')}</label>}{form.kind==='team'&&form.memberConflict&&<p className="form-note" role="status">{say('تعديلاتك ما زالت ظاهرة ولم تُحفظ. تحميل أحدث البيانات سيستبدلها بآخر نسخة محفوظة لتراجعها قبل إعادة التعديل.','Your unsaved edits are still shown. Loading the latest data will replace them with the saved version for review before editing again.')}</p>}<div className="form-footer"><button type="button" className="btn subtle" disabled={busy} onClick={closeMasterForm}>{t("إلغاء")}</button>{form.kind==='team'&&form.memberConflict&&<button type="button" className="btn subtle" disabled={busy} onClick={reloadMemberForm}>{say('تحميل أحدث بيانات المستخدم','Load latest member data')}</button>}<button type="submit" className="btn primary" aria-busy={busy} disabled={busy||!!form.memberConflict||(form.kind==='customer'&&customerLocationPending)}>{busy ? <Loader2 className="spin" size={18}/> : <CheckCircle2 size={18}/>}{customerEditRequest&&!formCapacityOnly?say('إرسال التعديل للموافقة','Send the edit for approval'):form.kind==='customer'?say('حفظ العميل','Save customer'):<>{t("حفظ ")}{t(kindNames[form.kind])}</>}</button></div></form>}</DialogContent></Dialog>
 <AlertDialog open={discardForm} onOpenChange={setDiscardForm}><AlertDialogContent className="discard-customer-dialog" dir={direction()}><AlertDialogTitle>{say('الخروج بدون حفظ؟','Leave without saving?')}</AlertDialogTitle><AlertDialogDescription>{say('بيانات العميل التي كتبتها لم تُحفظ بعد.','The customer details you entered have not been saved yet.')}</AlertDialogDescription><AlertDialogFooter><AlertDialogCancel>{say('استكمال التسجيل','Keep editing')}</AlertDialogCancel><AlertDialogAction onClick={()=>{setDiscardForm(false);setFormDirty(false);setForm(null);}}>{say('تجاهل التعديلات','Discard changes')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 <Sheet open={!!detail} onOpenChange={o => { if (!o)
        setDetailId(null); }}><SheetContent side={direction()==='rtl'?'left':'right'} className="crm-sheet" dir={direction()}><SheetTitle>{t(title(detail))}</SheetTitle><SheetDescription>{detail ? t(kindNames[detail.kind]) + t(' · ') + customerFor(detail)?.data.name : t('')}</SheetDescription>{detail && <><div className="detail-actions">{canEditRecord(detail)&&<button className="btn primary small" onClick={() => start(detail.kind, detail)}><Pencil size={15}/>{t("تعديل")}</button>}{me&&pageAllowed(me,'map')&&!detail.data._readOnly && detail.kind === 'customer' && customerCoordinates(detail.data) && <button className="btn subtle small" onClick={() => { const id = detail.id; setDetailId(null); go('map'); setMapFocusId(id); }}><MapPinned size={16}/>{t("الخريطة")}</button>}{canAddMachineTo(detail) && <button className="btn subtle small" onClick={() => start('factory', undefined, detail.id)}><Plus size={15}/>{t("إضافة ماكينة / خط إنتاج")}</button>}{(!detail.data._readOnly||me&&isServiceRole(me.role)) && detail.kind === 'customer' && <button className="btn subtle small" onClick={() => start('activity', undefined, detail.id)}><Plus size={15}/>{t(serviceText(me?.role, "تسجيل زيارة"))}</button>}{detail.kind === 'factory' && <button className="btn subtle small" onClick={() => start('opportunity', undefined, detail.id)}><Plus size={15}/>{t("زيارة جديدة")}</button>}{detail.kind === 'opportunity' && <><button className="btn subtle small" onClick={() => start('activity', undefined, detail.id)}>{t("تسجيل زيارة")}</button>{salesWorkspace&&<button className="btn subtle small" onClick={() => start('quote', undefined, detail.id)}>{t("عرض سعر")}</button>}</>}{detail.kind === 'quote' && <button className="btn subtle small" onClick={() => print(detail)}><Printer size={15}/>{t("طباعة")}</button>}{canDeleteRecord(detail)&&<button className="icon-button danger" title={t("حذف السجل")} onClick={() => setDeleting(detail)}><Trash2 size={17}/></button>}</div>
 <Tabs value={detailTab} onValueChange={setDetailTab} key={detail.id} dir={direction()}><TabsList className="detail-tabs"><TabsTrigger value="info">{t("البيانات")}</TabsTrigger><TabsTrigger value="related">{detail.kind === 'customer' ? t('الماكينات') : t('السجلات المرتبطة')}</TabsTrigger>{detail.kind === 'customer' && <TabsTrigger value="visits">{t(serviceText(me?.role, "سجل الزيارات"))}</TabsTrigger>}{detail.kind==='customer'&&complaints.forCustomer(detail.id).length>0&&<TabsTrigger value="complaints">{say('الشكاوى','Complaints')}</TabsTrigger>}<TabsTrigger value="history">{t("سجل التغييرات")}</TabsTrigger></TabsList><TabsContent value="info"><div className="detail-grid">
 {t(Object.entries(detail.kind === 'customer' ? { [say('كود يورست','Yourrest code')]: detail.data.internalCode, [say('كود العميل في ERP','Customer ERP code')]: detail.data.code, المنطقة: detail.data.region, المدينة: detail.data.city, العنوان: detail.data.address, 'العنوان الوطني المختصر': detail.data.shortAddress, اللوكيشن: detail.data.location, ...(detail.data._locationFromVisit ? { [say('مصدر اللوكيشن','Location source')]: say('من زيارة ' + detail.data._locationFromVisit.byName + ' بتاريخ ' + new Date(detail.data._locationFromVisit.at).toLocaleDateString('en-GB', { timeZone: 'Asia/Riyadh' }), 'From a visit by ' + detail.data._locationFromVisit.byName + ' on ' + new Date(detail.data._locationFromVisit.at).toLocaleDateString('en-GB', { timeZone: 'Asia/Riyadh' })) } : {}), 'تصنيف العميل': detail.data.customerType, 'نوع العميل': detail.data.customerKind, 'حالة التعامل / السحب': detail.data.customerStatus, ...(detailCapacity?.registered ? { 'عدد الماكينات حسب الشيت': detail.data.machineCount ?? '', 'أنواع الماكينات حسب الشيت': detail.data.machineTypes } : {}), 'مورد القوالب والقطع': detail.data.supplier, 'فئة المصنع': detail.data.category } : detail.kind === 'factory' ? { المصنع: customerFor(detail)?.data.name, 'الماكينة / خط الإنتاج': detail.data.name, 'نوع السجل': detail.data.recordType === 'group' ? 'مجموعة ماكينات' : 'ماكينة', 'إجمالي العدد': detail.data.quantity ?? (detail.data.recordType === 'group' ? 'غير مسجل' : 1), 'الأنواع الأصلية في الشيت': detail.data.sourceMachineTypes, 'شركة الماكينة': detail.data.machineBrand, الموديل: machineModelText(detail.data), 'نوع الماكينة': machineTypeLabels[detail.data.machineType] || 'غير محدد', 'نوع الجلب': machineConditionLabels[detail.data.bushingCondition || ''], 'مقاس اللوح': detail.data.boardDimensions } : detail.kind === 'opportunity' ? { المصنع: customerFor(detail)?.data.name, 'الماكينة / الخط': machineFor(detail)?.data.name, 'موديل الماكينة': machineModelText(machineFor(detail)?.data), القالب: detail.data.moldType, المنتج: detail.data.product, الأبعاد: detail.data.dimensions, 'عدد التجاويف': detail.data.cavities || 'غير محدد', الكمية: detail.data.quantity, المرحلة: stageLabels[detail.data.stage], القيمة: detail.data.value === null ? 'غير مسعّرة' : money(detail.data.value) + ' ر.س', 'تاريخ الاحتياج': detail.data.requiredAt, 'الإجراء القادم': detail.data.nextAction, 'موعد المتابعة': detail.data.nextDate, 'الاعتماد الفني': detail.data.technicalStatus === 'approved' ? 'معتمد بواسطة ' + detail.data.technicalBy : 'بانتظار المراجعة', 'ملاحظات فنية': detail.data.technicalNotes, 'مرجع الطلب': detail.data.orderRef, 'سبب الفقد': detail.data.lossReason, 'تاريخ الإغلاق': detail.data.closedAt } : detail.kind === 'activity' ? { 'رقم الزيارة': detail.data.visitNumber, 'اسم العميل': customerFor(detail)?.data.name, 'نوع التواصل': activityTypes[detail.data.type], التاريخ: detail.data.date, 'الهدف من الزيارة': detail.data.summary, 'نتيجة الزيارة': visitResult(detail.data), 'تصنيف النتيجة': outcomes[detail.data.outcome], 'لوكيشن الزيارة': detail.data.location, 'موعد المتابعة': detail.data.nextDate, 'الإجراء القادم': detail.data.nextAction, ...(moldNeedDay(detail.data) ? { [say(...MOLD_NEED_TEXT)]: moldNeedDay(detail.data) } : {}), 'بداية الزيارة': formatVisitTime(detail.data.startedAt), 'نهاية الزيارة': formatVisitTime(detail.data.endedAt), 'مدة الزيارة': durationLabel(detail.data) + (durationNeedsReview(detail.data) ? ' · تحتاج مراجعة' : ''), Email: detail.data.recordedByEmail } : { 'رقم العرض': detail.data.number, الحالة: quoteStatus[detail.data.status], الإصدار: detail.data.date, 'صالح حتى': detail.data.validUntil, 'الإجمالي': money(detail.data.total) + ' ر.س', 'الضريبة': money(detail.data.tax) + ' ر.س', 'الخصم': detail.data.discount ? money(detail.data.discount) + ' ر.س' : '', الشروط: detail.data.terms, ...(detail.data._erp ? { [say('المصدر','Source')]: say('مستورد من ERP في ','Imported from ERP on ') + new Date(detail.data._erp.importedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Riyadh' }) + say(' بواسطة ',' by ') + (detail.data._erp.importedByName || '—'), [say('كود العميل في ERP','Customer ERP code')]: detail.data._erp.customerCode, [say('موظف ERP','ERP employee')]: [detail.data._erp.employeeName, detail.data._erp.employeeCode].filter(Boolean).join(' · '), ...(detail.data._erp.totalsDiffer ? { [say('الإجماليات','Totals')]: say('كما في ERP؛ يختلف حسابها في الـCRM','As in ERP; the CRM computes them differently') } : {}) } : {}) }).map(([k, v]) => <div key={k}><span>{t(k)}</span><strong>{t(String(v === null || v === undefined || v === '' ? '—' : v))}</strong></div>))}<div><span>{t("المسؤول")}</span><strong>{t(member(detail.assignedTo))}</strong></div><div><span>{t("فرع يورست المسؤول")}</span><strong>{t(detail.branch)}</strong></div></div>{detail.kind === 'customer' && <CustomerContactsList data={detail.data}/>}{detail.kind === 'customer' && <CustomerClassificationSummary data={detail.data} machines={customerMachineCount(detail.id, index.children(detail.id, 'factory'), detail.data.machineCount)}/>}{detail.kind === 'customer' && <CustomerCapacity customerId={detail.id} data={detail.data} machines={index.children(detail.id, 'factory')} variant="sheet"/>}{detail.kind === 'customer' && me && <CustomerMoldPhotos key={detail.id} customerId={detail.id} offline={offline} onChanged={load}/>}{detail.kind === 'customer' && detail.data.code && (codeCounts.get(detail.data.code) || 0) > 1 && <p className="form-note">{t("رقم العميل ")}{detail.data.code}{t(" مكرر في ملف المصدر لأسماء ومواقع مختلفة. لكل مصنع سجل مستقل.")}</p>}{detail.data.notes && <p className="detail-note">{detail.data.notes}</p>}{detail.kind==='customer'&&me&&<CustomerEditHistory key={detail.id} customerId={detail.id} offline={offline} onChanged={load}/>}{detail.kind === 'customer' && salesWorkspace && (() => { const quotes = salesRecords.filter(r => r.kind === 'quote' && customerFor(r)?.id === detail.id).sort((a, b) => String(b.data.date).localeCompare(String(a.data.date))); return quotes.length ? <section className="related-list customer-quotes" aria-label={say('عروض أسعار العميل','The customer\'s quotations')}><h3>{say('عروض الأسعار','Quotations')} <span className="inline-count">{quotes.length}</span></h3>{quotes.map(r => <button key={r.id} onClick={() => setDetailId(r.id)}><span><small>{t(quoteStatus[r.data.status])} · <bdi>{r.data.date}</bdi>{r.data._erp ? ' · ERP' : ''}</small><strong><bdi>{r.data.number}</bdi> · {t(money(r.data.total))}{t(' ر.س')}</strong></span><ChevronLeft size={17}/></button>)}</section> : null; })()}{detail.kind === 'quote' && <div className="panel">{t(detail.data.items.map((it: QuoteLine, i: number) => <div className="detail-quote-item" key={i}><strong>{it.description}{(it.code || it.unit) && <small dir="auto">{[it.code, it.unit].filter(Boolean).join(' · ')}</small>}</strong><span>{t(it.quantity)} × {t(money(it.price))}{t(" ر.س")}</span></div>))}</div>}</TabsContent><TabsContent value="related"><div className="related-list">{t(index.children(detail.id).filter(r => detail.kind !== 'customer' || r.kind === 'factory').map(r => <button key={r.id} onClick={() => setDetailId(r.id)}><span><small>{t(kindNames[r.kind])}</small><strong>{t(title(r))}</strong></span><ChevronLeft size={17}/></button>))}{detail.kind === 'customer' && canAddMachineTo(detail) && records.some(r => r.parentId === detail.id && r.kind === 'factory') && <button type="button" className="btn primary related-add" onClick={() => start('factory', undefined, detail.id)}><Plus size={17}/>{t("إضافة ماكينة / خط إنتاج")}</button>}{!records.some(r => r.parentId === detail.id && (detail.kind !== 'customer' || r.kind === 'factory')) && (detail.kind === 'customer' && canAddMachineTo(detail) ? <Empty title={t("لا توجد ماكينات لهذا العميل")} text={t("سجّل ماكينات العميل لتظهر هنا وعند طلب القالب.")} action={() => start('factory', undefined, detail.id)} label="إضافة ماكينة / خط إنتاج"/> : detail.kind === 'customer' ? <Empty title={t("لا توجد ماكينات لهذا العميل")} text={t("تُضاف ماكينات العميل من مندوبه المسؤول عنه.")}/> : <Empty title={t("لا توجد سجلات مرتبطة")} text={t("أضف السجل التالي من الأزرار بالأعلى.")}/>)}</div></TabsContent>{detail.kind === 'customer' && <TabsContent value="visits">{me&&<CustomerReviewNotes key={detail.id} customerId={detail.id} me={me} offline={offline}/>}<CustomerVisitHistory support={supportBinding} onDelete={setDeleting} canDelete={canDeleteRecord} canEdit={!isFieldRole(me?.role)} key={detail.id} customer={detail} records={records} onVisit={r => openVisit(r)} onNew={detail.data._readOnly&&!(me&&isServiceRole(me.role))?undefined:request => openVisit(undefined, detail.id, request?.id)} onQuote={salesWorkspace?setDetailId:undefined}/></TabsContent>}{detail.kind==='customer'&&<TabsContent value="complaints"><CustomerComplaints entries={complaints.forCustomer(detail.id)} onChanged={complaints.refresh} onOpen={entry=>{setDetailId(null);setComplaintDialog({kind:'detail',id:entry.id});}}/></TabsContent>}<TabsContent value="history">{t(audits.filter(a => a.recordId === detail.id).map(a => <div className="audit-item" key={a.id} data-audit-action={a.changes ? 'direct' : undefined}><span className="audit-dot"/><div><strong>{t(a.action)} · {t(a.detail)}</strong><small>{t(a.actor)} · {t(new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }))}</small>{a.changes && <CustomerEditChanges changes={a.changes} before={['قبل', 'Before']} after={['بعد', 'After']}/>}</div></div>))}</TabsContent></Tabs></>}</SheetContent></Sheet>
 {followupEditor&&me&&<CustomerFollowupDialog key={followupEditor.key} initial={followupEditor.initial} customerId={followupEditor.customerId} records={followupEditor.initial?records:salesRecords} me={me} members={members} onClose={()=>setFollowupEditor(null)} onSaved={async queued=>{if(queued)await refreshLocal();else await load();toast.success(queued?say('محفوظ على الجهاز — بانتظار المزامنة','Saved on this device — waiting to sync'):t('تم حفظ المتابعة'));}}/>}
 {visitEditor && me && <CustomerVisitDialog key={visitEditor.editorKey} {...visitEditor} canDelete={!!visitEditor.initial&&canDeleteRecord(visitEditor.initial)} records={records} members={members} me={me} onClose={() => setVisitEditor(null)} onSaved={async queued => { if(queued)await refreshLocal();else await load(); toast.success(queued?say('محفوظ على الجهاز — بانتظار المزامنة','Saved on this device — waiting to sync'):t(serviceText(me?.role, "تم حفظ الزيارة"))); }} onCustomerCreated={createdCustomer} onOpenVisit={r => openVisit(r)} onNewVisit={(customerId, request) => openVisit(undefined, customerId, request?.id)} onOpenCustomer={setDetailId} onOpenQuote={salesWorkspace?setDetailId:()=>{}} onWorkflow={id=>{setVisitEditor(null);setServiceDetailId(id);}} onDelete={r => { setVisitEditor(null); setDeleting(r); }}/>}
 <AlertDialog open={!!deleting} onOpenChange={o => { if (!o && !busy)
        setDeleting(null); }}><AlertDialogContent dir={direction()}><AlertDialogTitle>{t("حذف ")}{deleting ? t(title(deleting)) : t('السجل')}{t("؟")}</AlertDialogTitle><AlertDialogDescription>{t(trashOpen?"يمكن استرجاعه لاحقًا من «المحذوفات». لن يُحذف سجل له سجلات مرتبطة.":"يمكن لمدير النظام استرجاعه لاحقًا من «المحذوفات». لن يُحذف سجل له سجلات مرتبطة.")}</AlertDialogDescription><AlertDialogFooter><AlertDialogCancel disabled={busy}>{t("إلغاء")}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); remove(); }}>{t("حذف السجل")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 {printQuote && <article className="print-document" dir={direction()}><div className="print-head"><img src="/yourrest-logo.png" alt={t("يورست للصناعات")}/><div><h1>{t("عرض سعر")}</h1><p dir="ltr">{printQuote.data.number}</p><p>{t(quoteStatus[printQuote.data.status])}</p></div></div><div className="print-meta"><div><b>{t("السادة / ")}{customerFor(printQuote)?.data.name}</b><p>{customerFor(printQuote)?.data.contact}</p>{machineFor(printQuote) && <p>{t("الماكينة / خط الإنتاج: ")}{machineFor(printQuote)?.data.name}</p>}</div><div><p>{t("التاريخ: ")}{t(printQuote.data.date)}</p><p>{t("صالح حتى: ")}{t(printQuote.data.validUntil)}</p><p>{t("المسؤول: ")}{t(member(printQuote.assignedTo))}</p></div></div><table><thead><tr>{t(['#', ...(printQuote.data.items.some((it: QuoteLine) => it.code) ? [say('كود الصنف', 'Item code')] : []), 'البيان', 'الكمية', ...(printQuote.data.items.some((it: QuoteLine) => it.unit) ? [say('الوحدة', 'Unit')] : []), 'سعر الوحدة', 'الإجمالي'].map(h => <th key={h}>{t(h)}</th>))}</tr></thead><tbody>{t(printQuote.data.items.map((it: QuoteLine, i: number) => <tr key={i}><td>{t(i) + 1}</td>{printQuote.data.items.some((line: QuoteLine) => line.code) && <td dir="ltr">{it.code || ''}</td>}<td>{it.description}</td><td>{t(it.quantity)}</td>{printQuote.data.items.some((line: QuoteLine) => line.unit) && <td>{it.unit || ''}</td>}<td>{t(money(it.price))}</td><td>{t(money(lineCents(it.quantity,it.price)/100))}</td></tr>))}</tbody></table><div className="print-totals"><p><span>{t("الإجمالي قبل الخصم")}</span><b>{t(money(printQuote.data.subtotal))}</b></p><p><span>{t("الخصم")}</span><b>{t(money(printQuote.data.discount))}</b></p><p><span>{t("الضريبة (")}{t(printQuote.data.taxRate)}%)</span><b>{t(money(printQuote.data.tax))}</b></p><p className="grand"><span>{t("الإجمالي · ر.س")}</span><b>{t(money(printQuote.data.total))}</b></p></div>{printQuote.data.terms && <section><h3>{t("شروط الدفع والتوريد")}</h3><p className="print-terms">{printQuote.data.terms}</p></section>}<footer>{t("يورست للصناعات · YOUR REST INDUSTRIES")}<br />{t("عرض سعر — لا يُعد فاتورة ضريبية")}</footer></article>}
 </TrackingGate></JourneyTrackerProvider></ListExportProvider>;
}
function Metric({ label, value, note, unit, Icon, accent = 'blue' }: {
    label: string;
    value: string;
    note: string;
    unit?: string;
    Icon: LucideIcon;
    accent?: string;
}) { useLanguage(); return <article className={'metric ' + accent}><div className="metric-top"><span>{t(label)}</span><span className="metric-icon"><Icon size={21}/></span></div><div className="metric-number"><b>{t(value)}</b>{unit && <span>{t(unit)}</span>}</div><p>{t(note)}</p></article>; }
