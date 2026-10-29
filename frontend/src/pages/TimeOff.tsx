import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Clock3, LoaderCircle, Plus, RotateCcw, X } from 'lucide-react';
import { PageHeader, PrimaryButton, SecondaryButton, StatusBadge } from '../components/ui';
import {
  approveLeaveRequest,
  createLeaveRequest,
  friendlyErrorMessage,
  getCurrentSchedule,
  getEmployees,
  getLeaveImpact,
  getLeaveRequests,
  rejectLeaveRequest,
  reoptimizeSchedule,
} from '../api';
import type {
  Employee,
  ImpactedShift,
  LeaveCategory,
  LeaveImpact,
  LeavePeriod,
  LeaveRequest,
  LeaveRequestCreate,
  ReoptimizationDiff,
  ScheduleResponse,
} from '../types';

const categoryLabels: Record<LeaveCategory, string> = {
  personal: 'Personal',
  sick: 'Sick / Medical',
  vacation: 'Scheduled Vacation',
  family: 'Family Emergency',
  education: 'Exam / Academic',
  other: 'Other',
};

const periodLabels: Record<LeavePeriod, string> = {
  full_day: 'Full day',
  morning: 'Morning only',
  evening: 'Evening only',
};

interface PageData {
  employees: Employee[];
  leaveRequests: LeaveRequest[];
  impacts: Record<string, LeaveImpact>;
  impactErrors: Record<string, string>;
  schedule: ScheduleResponse;
}

const emptyData: PageData = {
  employees: [], leaveRequests: [], impacts: {}, impactErrors: {},
  schedule: { has_schedule: false, schedule: null, is_stale: false },
};

export default function TimeOff() {
  const [data, setData] = useState<PageData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [diff, setDiff] = useState<ReoptimizationDiff | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<LeaveRequestCreate>({
    employee_id: '', start_date: '', end_date: '', period: 'full_day',
    category: 'personal', reason: '',
  });

  const refresh = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setError(null);
    try {
      const [leaveRequests, employees, schedule] = await Promise.all([
        getLeaveRequests(), getEmployees(), getCurrentSchedule(),
      ]);
      const pending = leaveRequests.filter((item) => item.status === 'pending');
      const impactResults = await Promise.all(pending.map(async (item) => {
        try {
          return { id: item.id, impact: await getLeaveImpact(item.id), error: null };
        } catch (requestError) {
          return { id: item.id, impact: null, error: friendlyErrorMessage(requestError) };
        }
      }));
      setData({
        employees,
        leaveRequests,
        schedule,
        impacts: Object.fromEntries(impactResults.flatMap((item) =>
          item.impact ? [[item.id, item.impact]] : [],
        )),
        impactErrors: Object.fromEntries(impactResults.flatMap((item) =>
          item.error ? [[item.id, item.error]] : [],
        )),
      });
    } catch (requestError) {
      setError(friendlyErrorMessage(requestError));
    } finally {
      if (initial) setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(true); }, [refresh]);

  const pending = useMemo(
    () => data.leaveRequests.filter((item) => item.status === 'pending'),
    [data.leaveRequests],
  );
  const approved = useMemo(
    () => data.leaveRequests.filter((item) => item.status === 'approved'),
    [data.leaveRequests],
  );
  const rejected = useMemo(
    () => data.leaveRequests.filter((item) => item.status === 'rejected'),
    [data.leaveRequests],
  );
  const employeeById = useMemo(
    () => new Map(data.employees.map((employee) => [employee.id, employee])),
    [data.employees],
  );

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!form.employee_id || !form.start_date || !form.end_date) {
      setFormError('Choose a team member and both dates.');
      return;
    }
    if (form.end_date < form.start_date) {
      setFormError('End date must be on or after start date.');
      return;
    }
    setBusy('create');
    try {
      await createLeaveRequest(form);
      setShowForm(false);
      setForm({ employee_id: '', start_date: '', end_date: '', period: 'full_day', category: 'personal', reason: '' });
      await refresh();
    } catch (requestError) {
      setFormError(friendlyErrorMessage(requestError));
    } finally {
      setBusy(null);
    }
  }

  async function decide(request: LeaveRequest, decision: 'approve' | 'reject') {
    setBusy(request.id);
    setActionError(null);
    setDiff(null);
    try {
      if (decision === 'approve') await approveLeaveRequest(request.id);
      else await rejectLeaveRequest(request.id);
      await refresh();
    } catch (requestError) {
      setActionError(friendlyErrorMessage(requestError));
    } finally {
      setBusy(null);
    }
  }

  async function updateSchedule() {
    setBusy('reoptimize');
    setActionError(null);
    setDiff(null);
    try {
      const result = await reoptimizeSchedule();
      setDiff(result);
      await refresh();
    } catch (requestError) {
      setActionError(friendlyErrorMessage(requestError));
    } finally {
      setBusy(null);
    }
  }

  const activeToday = approved.filter((item) =>
    item.start_date <= todayIso() && item.end_date >= todayIso(),
  );
  const next14Days = approved.filter((item) => {
    const end = new Date(`${todayIso()}T12:00:00`);
    end.setDate(end.getDate() + 14);
    return item.end_date >= todayIso() && item.start_date <= end.toISOString().slice(0, 10);
  });

  return (
    <div className="flex flex-col w-full pb-12">
      <div className="mb-6">
        <PageHeader title="Time Off" subtitle="Review employee absences, understand schedule impact, and make decisions with clear ownership."
          actions={<PrimaryButton onClick={() => setShowForm(true)}><Plus className="h-4 w-4" />Record Team Time Off</PrimaryButton>} />
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void refresh(true)} />}
      {actionError && <ErrorBanner message={actionError} onRetry={() => setActionError(null)} />}

      <section className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-6" aria-label="Leave summary">
        <SummaryCard label="Review Queue" value={loading || error ? '—' : pending.length} detail="Requests waiting for a decision" tone="warning" />
        <SummaryCard label="Active Today" value={loading || error ? '—' : activeToday.length} detail={activeToday.map((item) => employeeById.get(item.employee_id)?.name ?? 'Team member').join(', ') || 'No approved leave today'} />
        <SummaryCard label="Next 14 Days" value={loading || error ? '—' : next14Days.length} detail="Approved upcoming requests" />
        <SummaryCard label="Coverage Risk" value={loading || error || Object.keys(data.impactErrors).length ? '—' : pending.filter((item) => data.impacts[item.id]?.risk_level === 'high').length} detail="High-risk requests · backend analysis" tone="error" />
      </section>

      {data.schedule.has_schedule && data.schedule.is_stale && (
        <section className="mb-6 rounded-xl border border-warning/25 bg-warning-soft p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex gap-3 items-start">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
            <div><p className="font-semibold text-warning">Schedule needs updating</p><p className="text-[13px] text-warning">Approved leave or a workspace change made the saved schedule stale. Re-optimize to check coverage against current inputs.</p></div>
          </div>
          <button type="button" onClick={() => void updateSchedule()} disabled={busy !== null} className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-on-primary font-semibold disabled:opacity-60">
            {busy === 'reoptimize' ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
            {busy === 'reoptimize' ? 'Updating schedule…' : 'Update Schedule'}
          </button>
        </section>
      )}

      {diff && <DiffBanner diff={diff} employees={employeeById} schedule={data.schedule} />}

      <div className="grid items-start gap-[18px] min-[1100px]:grid-cols-[minmax(0,1.2fr)_minmax(290px,.8fr)]">
      <section className="min-w-0">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div><h2 className="text-[17px] font-bold tracking-tight text-ink">Needs Your Attention</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">The affected employee and submitter are shown separately. Impact comes from the current schedule and team records.</p></div>
          <StatusBadge tone="warning">{pending.length} waiting</StatusBadge>
        </div>
        {loading ? <LoadingState label="Loading leave requests…" /> : error && data.leaveRequests.length === 0 ? (
          <div className="rounded-xl bg-surface-container-low p-8 text-center text-on-surface-variant">
            <p className="font-semibold text-on-surface">Time-off data isn’t available yet</p>
            <p className="text-sm mt-1">Retry after the backend is reachable.</p>
          </div>
        ) : pending.length === 0 ? (
          <div className="rounded-xl bg-surface-container-low p-8 text-center text-on-surface-variant">
            <CalendarDays className="w-8 h-8 mx-auto mb-2 text-primary" />
            <p className="font-semibold text-on-surface">No pending time-off requests</p>
            <p className="text-sm mt-1">New requests will appear here for review.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {pending.map((request) => (
              <LeaveCard key={request.id} request={request} employee={employeeById.get(request.employee_id)}
                impact={data.impacts[request.id]} impactError={data.impactErrors[request.id]}
                busy={busy === request.id} onApprove={() => void decide(request, 'approve')}
                onReject={() => void decide(request, 'reject')} />
            ))}
          </div>
        )}
      </section>

      <aside className="min-w-0 space-y-[18px]">
      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-[19px] py-[18px]"><h2 className="text-[17px] font-bold tracking-tight text-ink">Upcoming Approved Time Off</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">Approved absences are included in the next optimization run.</p></div>
        {loading ? <LoadingState label="Loading approved leave…" /> : approved.length === 0 ? (
          <div className="rounded-xl bg-surface-container-low p-6 text-sm text-on-surface-variant">No approved time off yet.</div>
        ) : <LeaveTable requests={approved} employees={employeeById} />}
      </section>

      <section className="rounded-xl border border-line bg-surface-muted p-[18px]">
        <p className="text-[10px] uppercase tracking-wider text-brand font-bold mb-2">Smart Availability Sync</p>
        <p className="text-[12px] text-ink-2 leading-relaxed">Approved time off is enforced as unavailable by the scheduling solver. After approval, re-optimize to confirm coverage.</p>
      </section>
      </aside>
      </div>

      {rejected.length > 0 && <section className="mt-6 overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <h2 className="border-b border-line px-[19px] py-[18px] text-[17px] font-bold tracking-tight text-ink">Recently Rejected</h2>
        <LeaveTable requests={rejected} employees={employeeById} />
      </section>}

      {showForm && <RequestModal employees={data.employees} form={form} setForm={setForm}
        error={formError} busy={busy === 'create'} onClose={() => { setShowForm(false); setFormError(null); }}
        onSubmit={submitRequest} />}
    </div>
  );
}

function SummaryCard({ label, value, detail, tone = 'success' }: { label: string; value: number | string; detail: string; tone?: 'success' | 'warning' | 'error' }) {
  const color = tone === 'error' ? 'bg-coral-soft text-coral' : tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-brand-pale text-brand';
  return <div className="rounded-xl border border-line bg-surface px-[18px] py-[17px] shadow-soft">
    <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-bold text-muted">{label}</p><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${color}`}><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /></span></div>
    <div className="tnum mt-3 text-[27px] font-extrabold tracking-[-.05em] text-ink">{value}</div>
    <p className={`mt-2 text-[10px] font-semibold ${tone === 'success' ? 'text-brand' : tone === 'warning' ? 'text-warning' : 'text-coral'}`} title={detail}>{detail}</p>
  </div>;
}

function LeaveCard({ request, employee, impact, impactError, busy, onApprove, onReject }: {
  request: LeaveRequest; employee?: Employee; impact?: LeaveImpact; impactError?: string;
  busy: boolean; onApprove: () => void; onReject: () => void;
}) {
  const affected = impact?.impacted_shifts ?? [];
  const qualifiedCount = affected.reduce((sum, shift) => sum + shift.candidates.filter((candidate) => candidate.qualified).length, 0);
  return <article className="rounded-xl border border-line bg-surface p-[18px] shadow-soft flex flex-col justify-between">
    <div>
       <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex gap-3 items-center min-w-0">
          <div aria-hidden="true" className="w-[37px] h-[37px] rounded-lg bg-brand-soft text-on-brand-soft text-[11px] font-extrabold flex items-center justify-center shrink-0">{employee?.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('') || '?'}</div>
          <div className="min-w-0"><p className="text-[13px] font-extrabold text-ink truncate">{employee?.name ?? 'Unknown team member'}</p><p className="mt-1 text-[10px] text-muted truncate">Affected employee · {employee?.role ?? 'Employee'}</p></div>
        </div>
         <StatusBadge tone={impactError || !impact ? 'neutral' : impact.risk_level === 'high' ? 'error' : impact.risk_level === 'medium' ? 'warning' : 'success'}>{impactError ? 'Risk unavailable' : !impact ? 'Checking risk' : impact.risk_level === 'none' ? 'No coverage risk' : `${impact.risk_level} risk`}</StatusBadge>
       </div>
       <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg bg-surface-muted p-3 mb-3">
        <LeaveDetail label="Dates" value={formatRange(request.start_date, request.end_date)} />
        <LeaveDetail label="Duration" value={periodLabels[request.period]} />
        <LeaveDetail label="Category" value={categoryLabels[request.category]} />
       </div>
       {request.reason && <p className="mb-3 text-[12px] leading-relaxed text-ink-2">{request.reason}</p>}
      {impactError ? <p className="text-sm text-error mb-3">Impact unavailable: {impactError}</p> : !impact ? (
        <p className="text-sm text-on-surface-variant mb-3">Checking schedule impact…</p>
      ) : affected.length > 0 ? (
        <div className={`rounded-lg p-3 mb-3 border ${impact.risk_level === 'high' ? 'bg-coral-soft border-coral/25 text-coral' : 'bg-warning-soft border-warning/25 text-warning'}`}>
          <div className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="min-w-0"><p className="text-sm font-semibold text-on-surface">{affected.length} scheduled shift{affected.length === 1 ? '' : 's'} affected</p>
              {affected.map((shift) => <ShiftImpact key={shift.shift_id} shift={shift} />)}
              <p className="text-xs text-on-surface-variant mt-2">{qualifiedCount} eligible replacement candidate{qualifiedCount === 1 ? '' : 's'} across affected shifts.</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg p-3 mb-3 bg-secondary-container/50"><p className="text-sm font-semibold text-on-surface">No current scheduled shifts are affected</p><p className="text-xs text-on-surface-variant mt-1">Approved leave will still prevent assignments during this period.</p></div>
      )}
      {impact?.impacted_tasks.length ? <p className="text-xs text-on-surface-variant mb-3">Also affects {impact.impacted_tasks.length} assigned operational task(s).</p> : null}
      <p className="mt-3 text-[10px] leading-relaxed text-muted">Entered by <span className="font-bold text-ink">{request.submitted_by?.name ?? 'an earlier/local record'}</span>{request.submitted_by ? ` · ${roleLabel(request.submitted_by.role)}` : ''} · affects <span className="font-semibold text-ink">{employee?.name ?? 'this team member'}</span></p>
    </div>
    <div className="flex flex-wrap items-center justify-between pt-4 gap-3">
      <p className="text-xs text-on-surface-variant inline-flex items-center gap-1"><Clock3 className="w-3 h-3" />Requested {formatDate(request.created_at.slice(0, 10))}</p>
      <div className="flex gap-2 shrink-0">
        <SecondaryButton onClick={onReject} disabled={busy}><X className="h-3.5 w-3.5" />Reject</SecondaryButton>
        <PrimaryButton onClick={onApprove} disabled={busy}>{busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Approve</PrimaryButton>
      </div>
    </div>
  </article>;
}

function LeaveDetail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[9px] font-bold uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-[11px] font-bold text-ink">{value}</p></div>;
}

function ShiftImpact({ shift }: { shift: ImpactedShift }) {
  const candidates = shift.candidates.filter((item) => item.qualified).slice(0, 3);
  return <div className="mt-2 text-xs text-on-surface-variant">
    <p className="font-medium text-on-surface">{shift.shift_name} · {formatDate(shift.shift_date)} — {shift.current_staffing} currently / {shift.required_staffing} required</p>
    {candidates.length > 0 ? <p>Eligible: {candidates.map((item) => `${item.employee_name} (${item.projected_weekly_hours ?? '—'}h)`).join(', ')}</p> : <p className="text-error">No eligible replacement identified for this shift.</p>}
  </div>;
}

function LeaveTable({ requests, employees }: { requests: LeaveRequest[]; employees: Map<string, Employee> }) {
  return <div className="divide-y divide-line">{requests.map((item) => <article key={item.id} className="p-[17px]">
    <div className="flex items-start justify-between gap-3"><p className="text-[12px] font-bold text-ink">{employees.get(item.employee_id)?.name ?? 'Unknown team member'}</p><StatusBadge tone={item.status === 'approved' ? 'success' : 'error'}>{item.status}</StatusBadge></div>
    <p className="mt-2 text-[11px] text-ink-2">{formatRange(item.start_date, item.end_date)} · {periodLabels[item.period]}</p>
    <p className="mt-1 text-[10px] text-muted">{categoryLabels[item.category]} · Entered by {item.submitted_by?.name ?? 'Earlier/local record'}{item.submitted_by ? ` · ${roleLabel(item.submitted_by.role)}` : ''}</p>
  </article>)}</div>;
}

function DiffBanner({ diff, employees, schedule }: { diff: ReoptimizationDiff; employees: Map<string, Employee>; schedule: ScheduleResponse }) {
  const shifts = new Map((schedule.schedule?.shifts ?? []).map((shift) => [shift.id, shift.name]));
  if (diff.status !== 'optimal' || !diff.stored_as_current) {
    return <section role="status" className="mb-6 rounded-lg bg-error-container text-on-error-container border border-error/20 p-4">
      <p className="font-semibold">We couldn’t resolve all schedule constraints</p>
      <p className="text-sm mt-1">The previous valid schedule was kept. {diff.violations.join(' ') || diff.explanation.join(' ')}</p>
    </section>;
  }
  const added = diff.assignments_added.map((item) => `${employees.get(item.employee_id)?.name ?? item.employee_id} → ${shifts.get(item.shift_id) ?? item.shift_id} (${formatDate(item.assigned_date)})`);
  const removed = diff.assignments_removed.map((item) => `${employees.get(item.employee_id)?.name ?? item.employee_id} ← ${shifts.get(item.shift_id) ?? item.shift_id} (${formatDate(item.assigned_date)})`);
  return <section role="status" className="mb-6 rounded-lg bg-secondary-container/60 text-on-secondary-container border border-secondary/20 p-4">
    <p className="font-semibold">Schedule updated from the solver result</p>
    <p className="text-sm mt-1">{added.length} assignment(s) added · {removed.length} removed.</p>
    {(added.length > 0 || removed.length > 0) && <ul className="mt-2 text-sm space-y-1">{[...removed, ...added].map((item) => <li key={item}>{item}</li>)}</ul>}
    {diff.metrics_after && <p className="text-xs mt-2">Labor cost: {diff.metrics_before.total_labor_cost.toFixed(2)} → {diff.metrics_after.total_labor_cost.toFixed(2)} · Extra hours: {diff.metrics_before.extra_hours_total.toFixed(1)} → {diff.metrics_after.extra_hours_total.toFixed(1)}</p>}
  </section>;
}

function RequestModal({ employees, form, setForm, error, busy, onClose, onSubmit }: {
  employees: Employee[]; form: LeaveRequestCreate; setForm: (value: LeaveRequestCreate) => void;
  error: string | null; busy: boolean; onClose: () => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/60 backdrop-blur-sm p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="leave-form-title" className="max-h-[90dvh] overflow-y-auto border border-line bg-surface rounded-xl max-w-xl w-full shadow-panel p-6">
       <div className="flex justify-between items-start mb-5"><div><h2 id="leave-form-title" className="font-headline-md text-headline-md font-semibold text-on-surface">Record Team Time Off</h2><p className="text-sm text-on-surface-variant mt-1">Record an absence on behalf of an employee. The request enters the review queue as pending.</p></div><button type="button" aria-label="Close" onClick={onClose} className="p-1 text-on-surface-variant"><X /></button></div>
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block text-sm font-semibold text-on-surface">Team member<select required value={form.employee_id} onChange={(event) => setForm({ ...form, employee_id: event.target.value })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal">
          <option value="">Select a team member</option>{employees.filter((employee) => employee.status === 'active').map((employee) => <option value={employee.id} key={employee.id}>{employee.name} · {employee.role}</option>)}
        </select></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-sm font-semibold text-on-surface">Start date<input required type="date" value={form.start_date} onChange={(event) => setForm({ ...form, start_date: event.target.value })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal" /></label>
          <label className="block text-sm font-semibold text-on-surface">End date<input required type="date" min={form.start_date || undefined} value={form.end_date} onChange={(event) => setForm({ ...form, end_date: event.target.value })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal" /></label>
        </div>
        <label className="block text-sm font-semibold text-on-surface">Time of day<select value={form.period} onChange={(event) => setForm({ ...form, period: event.target.value as LeavePeriod })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal">
          {Object.entries(periodLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select><span className="block text-xs font-normal text-on-surface-variant mt-1">Morning and evening are separated at 12:00 noon.</span></label>
        <label className="block text-sm font-semibold text-on-surface">Reason category<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as LeaveCategory })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal">
          {Object.entries(categoryLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
        <label className="block text-sm font-semibold text-on-surface">Notes <span className="font-normal text-on-surface-variant">(optional)</span><textarea maxLength={1000} rows={3} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-normal" placeholder="Add context for the scheduler…" /></label>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-surface-container text-on-surface font-medium">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-primary text-on-primary font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save Time Off'}</button></div>
      </form>
    </section>
  </div>;
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div role="alert" className="mb-4 rounded-lg bg-error-container text-on-error-container p-3 flex items-center justify-between gap-3"><span className="text-sm">{message}</span><button type="button" onClick={onRetry} className="text-sm underline">Retry / dismiss</button></div>;
}

function LoadingState({ label }: { label: string }) {
  return <div className="rounded-xl bg-surface-container-low p-6 flex items-center justify-center gap-2 text-sm text-on-surface-variant"><LoaderCircle className="w-4 h-4 animate-spin" />{label}</div>;
}

function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
}

function formatRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;
}

function roleLabel(role: 'owner' | 'manager' | 'employee' | 'local-development'): string {
  if (role === 'local-development') return 'local development';
  return role;
}
