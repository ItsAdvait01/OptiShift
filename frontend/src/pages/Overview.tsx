import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, CircleAlert, Clock3, LoaderCircle, Play, RefreshCw, Users, Zap } from 'lucide-react';
import { friendlyErrorMessage, generateComparison } from '../api';
import { useComparison, useCurrentSchedule, useEmployees, useWorkspace } from '../hooks';
import { formatMoney, mondayOf, toDateStr } from '../schedule';
import { useOperations } from '../useOperations';
import type { AuditEvent, CurrentSchedule, ScheduleComparison } from '../types';

export default function Overview({ displayName }: { displayName?: string }) {
  const { employees, loading: employeesLoading, error: employeesError, reload: reloadEmployees } = useEmployees();
  const { schedule, isStale, loading: scheduleLoading, error: scheduleError, reload: reloadSchedule } = useCurrentSchedule();
  const { workspace } = useWorkspace();
  const { comparison: savedComparison, loading: comparisonLoading, error: comparisonError } = useComparison();
  const operations = useOperations();
  const [newComparison, setNewComparison] = useState<ScheduleComparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [defaultStart] = useState(() => toDateStr(mondayOf(new Date())));
  const comparison = newComparison ?? savedComparison;
  const validComparison = !isStale && schedule?.id === comparison?.optimized.id ? comparison : null;
  const activeEmployees = employees.filter((employee) => employee.status === 'active');
  const metrics = schedule?.metrics;
  const coverage = metrics && metrics.shifts_total > 0 ? Math.round(metrics.shifts_staffed / metrics.shifts_total * 100) : null;
  const pending = operations.leaves.filter((leave) => leave.status === 'pending');
  const publication = operations.publication?.publication;
  const currentPublished = publication?.schedule.id === schedule?.id && Boolean(schedule);
  const costSaved = validComparison?.improvements.cost_saved;
  const savedText = !validComparison || costSaved == null ? '—' : `${formatMoney(Math.abs(costSaved), validComparison.currency_symbol)} ${costSaved >= 0 ? 'saved' : 'higher'}`;
  const periodStart = schedule?.input_snapshot?.start_date ?? [...(schedule?.shifts ?? [])].sort((a, b) => a.shift_date.localeCompare(b.shift_date))[0]?.shift_date ?? defaultStart;
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${periodStart}T12:00:00`);
    date.setDate(date.getDate() + index);
    return toDateStr(date);
  });

  async function buildComparison() {
    setComparing(true);
    setCompareError(null);
    try {
      const result = await generateComparison();
      if (result.has_comparison && result.comparison) setNewComparison(result.comparison);
      else setCompareError('The backend did not return a comparison for this schedule.');
    } catch (error) { setCompareError(friendlyErrorMessage(error)); }
    finally { setComparing(false); }
  }

  return <div className="op-page" id="dashboard-content">
    <header className="op-heading">
      <div><h1>{displayName ? `Good morning, ${displayName.split(' ')[0]}` : 'Workspace overview'}</h1><p className="op-description">Your operations snapshot. Review coverage and the items that need attention before the next shift starts.</p></div>
      <p className="whitespace-nowrap text-xs font-bold text-muted">{formatDate(days[0])} – {formatDate(days[6])}</p>
    </header>
    {(employeesError || scheduleError) && <div role="alert" className="flex justify-between gap-3 rounded-lg bg-coral-soft p-3 text-sm text-on-coral-soft"><span>{employeesError || scheduleError}</span><button type="button" className="font-bold underline" onClick={() => { reloadEmployees(); void reloadSchedule(); operations.reload(); }}>Retry</button></div>}
    {isStale && <div role="status" className="flex justify-between gap-3 rounded-lg bg-warning-soft p-3 text-sm text-warning"><span>This is the last valid schedule. Schedule inputs changed, so build a new schedule before treating it as current.</span><Link to="/schedule" className="shrink-0 font-bold underline">Build again</Link></div>}

    <div className="op-hero-grid">
      <section className="op-hero">
        <p className="op-eyebrow">Schedule health · {scheduleLoading ? 'Loading' : isStale ? 'Needs rebuilding' : currentPublished ? `Published v${publication?.version.version}` : schedule ? 'Generated draft' : 'Not built'}</p>
        <h2><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#c6efd0] text-[#082717]">{isStale || scheduleError ? <CircleAlert className="h-4 w-4" /> : <Check className="h-4 w-4" />}</span>{scheduleError ? 'Schedule status unavailable' : isStale ? 'Your schedule needs review' : currentPublished ? 'Current schedule is published' : schedule ? 'Your schedule is ready for review' : 'Let’s build your first schedule'}</h2>
        <p className="op-hero-copy">{isStale ? 'Inputs have changed since this build. The employee-facing publication remains unchanged until you rebuild and publish.' : currentPublished ? 'This version is visible to employees. Review time-off requests before publishing any new changes.' : schedule ? 'A valid schedule has been generated. Publish it explicitly when it is ready for employees.' : 'Add your team, dated shifts, and staffing requirements. OptiShift will build a schedule using your saved rules.'}</p>
        <div className="op-hero-actions"><Link className="op-light-button" to="/schedule">View Schedule →</Link><Link className="op-light-button" to="/demo"><Play className="mr-1 inline h-3 w-3" />Open Demo Mode</Link></div>
      </section>
      <section className="op-panel p-[22px]">
        <p className="op-eyebrow">Optimization run</p><h2 className="mt-2 text-[17px] font-bold tracking-tight">Latest build</h2>
        <p className="mt-2 text-xs leading-relaxed text-muted">{schedule ? `${schedule.solver.solver} · ${schedule.solver.status}. Metrics come from the saved backend result.` : 'Generate a schedule to see the solver outcome, measured coverage, and generation time.'}</p>
        <div className="op-bar-track mb-3 mt-5"><div className="op-bar-fill" style={{ width: `${coverage ?? 0}%` }} /></div>
        <div className="flex justify-between gap-2 text-[11px] font-bold text-muted"><span>{coverage == null ? 'No coverage data' : `${metrics?.shifts_staffed} / ${metrics?.shifts_total} shifts covered`}</span><span>{schedule ? new Date(schedule.generated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: workspace?.timezone }) : '—'}</span></div>
      </section>
    </div>

    <section aria-label="Workspace metrics" className="op-metrics">
      <Metric label="Staffing covered" value={coverage == null ? '—' : `${coverage}%`} detail={metrics ? `${metrics.shifts_staffed} of ${metrics.shifts_total} shifts` : 'No current schedule'} icon={<Check />} />
      <Metric label="Staff cost" value={metrics ? formatCurrency(metrics.total_labor_cost, workspace?.currency ?? validComparison?.currency ?? 'INR') : '—'} detail={isStale ? 'last valid schedule' : 'current schedule'} icon={<Zap />} />
      <Metric label="Scheduled hours" value={metrics ? String(metrics.total_hours) : '—'} detail={metrics ? `${metrics.extra_hours_total} extra hours · ${activeEmployees.length} active employees` : employeesLoading ? 'Loading team…' : `${activeEmployees.length} active employees`} icon={<Clock3 />} />
      <Metric label="Needs attention" value={operations.loading || operations.errors.leaves ? '—' : String(pending.length + Number(isStale))} detail="Pending requests and stale schedule" icon={<CircleAlert />} warning />
    </section>
    <div className="op-workspace-grid">
      <section className="op-panel"><div className="op-panel-header"><div><h2>Weekly coverage pulse</h2><p>Assignments across the active team. Empty cells are intentional rest days.</p></div><Link className="op-link" to="/schedule">View full schedule →</Link></div>
        {scheduleLoading ? <Loading label="Loading current schedule…" /> : scheduleError ? <p className="op-panel-body text-sm text-coral">Couldn't load the current schedule.</p> : !schedule ? <div className="op-panel-body text-center"><CalendarDays className="mx-auto mb-3 h-7 w-7 text-brand" /><p className="text-sm font-bold">Your schedule hasn't been built yet.</p><p className="mt-2 text-xs text-muted">Create a schedule to see coverage and compare it with a manual baseline.</p><Link to="/schedule" className="op-primary mt-4">Go to Schedule</Link></div> : <CoveragePulse schedule={schedule} days={days} />}
        {schedule && metrics && metrics.shifts_total > 0 && <p className="border-t border-line px-[19px] py-3 text-[11px] text-muted">{metrics.shifts_staffed >= metrics.shifts_total ? 'All required shifts covered.' : `${metrics.shifts_total - metrics.shifts_staffed} shift(s) remain unfilled.`}{isStale ? ' Based on the last valid build.' : ''}</p>}
      </section>
      <section className="op-panel"><div className="op-panel-header"><div><h2>Needs attention</h2><p>Live workspace actions, not sample alerts.</p></div></div><div className="grid gap-2.5 p-[17px]">
        {operations.errors.leaves ? <p role="alert" className="text-xs text-coral">Time-off count unavailable. <button onClick={operations.reload} className="underline">Retry</button></p> : <Link to="/time-off" className="op-attention"><span className="op-metric-icon bg-warning-soft text-warning"><Clock3 /></span><div><h3>{pending.length} time-off request{pending.length === 1 ? '' : 's'}</h3><p>{pending.length ? 'Review employee absences and their schedule impact.' : 'No requests are waiting for a decision.'}</p></div></Link>}
        <Link to="/schedule" className="op-attention"><span className="op-metric-icon"><CalendarDays /></span><div><h3>{isStale ? 'Schedule inputs changed' : schedule ? 'Review publication' : 'Set up your schedule'}</h3><p>{currentPublished ? 'The saved schedule is employee-facing.' : 'Drafts stay private until explicitly published.'}</p></div></Link>
        <Link to="/team" className="op-attention"><span className="op-metric-icon"><Users /></span><div><h3>{activeEmployees.length} active team member{activeEmployees.length === 1 ? '' : 's'}</h3><p>Manage skills, availability, and weekly work limits.</p></div></Link>
      </div></section>
    </div>
    <div className="op-bottom-grid">
      <section className="op-panel"><div className="op-panel-header"><div><h2>Coverage by day</h2><p>Assigned headcount against saved staffing requirements.</p></div></div><div className="op-panel-body grid gap-[13px]">
        {days.map((day) => {
          const shifts = schedule?.shifts.filter((shift) => shift.shift_date === day) ?? [];
          const ids = new Set(shifts.map((shift) => shift.id));
          const required = schedule?.requirements.filter((item) => ids.has(item.shift_id)).reduce((sum, item) => sum + item.min_employees, 0) ?? 0;
          const assigned = schedule?.assignments.filter((item) => ids.has(item.shift_id) && item.assigned_date === day).length ?? 0;
          return <div key={day}><div className="mb-1.5 flex justify-between text-[11px] font-bold text-ink-2"><span>{formatDate(day)}</span><span>{required ? `${assigned} / ${required}` : 'No demand'}</span></div><div className="op-bar-track"><div className={`op-bar-fill ${assigned < required ? 'bg-warning' : ''}`} style={{ width: `${required ? Math.min(100, assigned / required * 100) : 0}%` }} /></div></div>;
        })}
      </div></section>
      <section className="op-panel"><div className="op-panel-header"><div><h2>Recent activity</h2><p>Backend-owned actions in this workspace.</p></div><button type="button" className="op-link" onClick={operations.reload}>Refresh</button></div><div className="px-[19px] pb-3 pt-1">
        {operations.loading ? <Loading label="Loading activity…" /> : operations.errors.activity ? <p role="alert" className="py-4 text-xs text-coral">Activity unavailable. <button onClick={operations.reload} className="underline">Retry</button></p> : !operations.activity.length ? <p className="py-4 text-xs text-muted">No recent activity yet.</p> : operations.activity.map((event) => <div className="op-activity" key={event.id}><span className="mt-1 h-2 w-2 rounded-full bg-brand" /><div><p className="text-[11px] font-bold">{activityLabel(event)}</p><p className="mt-1 text-[10px] text-muted">{event.actor_type === 'local-development' ? 'Local development' : 'Workspace action'} · {event.resource_type.replaceAll('_', ' ')}</p></div><time className="text-[10px] text-muted" dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>)}
      </div></section>
    </div>
    <section className="op-panel"><div className="op-panel-header"><div><h2>Manual baseline comparison</h2><p>Computed from the same saved inputs. Your workspace schedule stays unchanged.</p></div><div className="text-right"><p className="op-eyebrow">Money saved</p><p className="mt-1 text-lg font-bold">{savedText}</p></div></div><div className="op-panel-body">
      {isStale ? <p className="rounded-lg bg-warning-soft p-4 text-sm text-warning">Comparison is unavailable while the saved schedule is stale. Build a new schedule first.</p> : comparison && schedule?.id !== comparison.optimized.id ? <p className="text-sm text-warning">This comparison belongs to a different schedule. Build a fresh comparison after generating the current schedule.</p> : validComparison ? <ComparisonSummary comparison={validComparison} /> : comparisonLoading ? <Loading label="Checking for a saved comparison…" /> : <div><p className="text-xs text-muted">{!schedule ? 'Generate a schedule before running a baseline comparison.' : 'No comparison is saved for this schedule yet. The baseline is computed by the backend; it does not change your schedule.'}</p><p className="mt-1 text-xs text-muted">Run a baseline comparison to see savings</p>{(comparisonError || compareError) && <p role="alert" className="mt-2 text-xs text-coral">{compareError || comparisonError}</p>}{schedule && <button className="op-primary mt-4" disabled={comparing} onClick={() => void buildComparison()}>{comparing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{comparing ? 'Building comparison…' : 'Run baseline comparison'}</button>}</div>}
    </div></section>
    <p className="text-[11px] text-muted">Demo Mode uses a separate sample business and never changes your workspace team or schedule.</p>
  </div>;
}

function CoveragePulse({ schedule, days }: { schedule: CurrentSchedule; days: string[] }) {
  const shiftById = new Map(schedule.shifts.map((shift) => [shift.id, shift]));
  return <div className="op-timeline"><div className="op-timeline-grid">
    <div className="op-timeline-head"><span>Team member</span>{days.map((day) => <span key={day}>{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}</span>)}</div>
    {schedule.employees.slice(0, 6).map((person) => <div className="op-timeline-row" key={person.id}>
      <div className="op-timeline-label"><span className="op-avatar">{person.name.split(/\s+/).slice(0, 2).map((name) => name[0]).join('')}</span><span className="truncate">{person.name}</span></div>
      {days.map((day) => {
        const shifts = schedule.assignments.filter((assignment) => assignment.employee_id === person.id && assignment.assigned_date === day).map((assignment) => shiftById.get(assignment.shift_id)).filter((shift) => shift != null);
        return <span key={day} className={`op-slot ${shifts.length ? 'op-slot-active' : ''}`} title={shifts.length ? shifts.map((shift) => `${shift.name}: ${shift.start_time.slice(0, 5)}–${shift.end_time.slice(0, 5)}`).join(', ') : 'No assignment'}>{shifts.map((shift) => Number(shift.start_time.slice(0, 2)) < 12 ? 'AM' : 'PM').join(' / ')}</span>;
      })}
    </div>)}
  </div></div>;
}

function Metric({ label, value, detail, icon, warning }: { label: string; value: string; detail: string; icon: React.ReactNode; warning?: boolean }) {
  return <article className="op-metric min-w-0"><div className="op-metric-label"><span>{label}</span><span className={`op-metric-icon ${warning ? 'bg-warning-soft text-warning' : ''}`}>{icon}</span></div><p className="op-metric-value truncate" title={value}>{value}</p><p className={`op-metric-detail ${warning ? 'text-warning' : ''}`}>{detail}</p></article>;
}

function ComparisonSummary({ comparison }: { comparison: ScheduleComparison }) {
  const baseline = comparison.baseline.metrics;
  const optimized = comparison.optimized.metrics;
  const rows = [
    ['Staff cost', formatMoney(baseline.total_labor_cost, comparison.currency_symbol), formatMoney(optimized.total_labor_cost, comparison.currency_symbol)],
    ['Shift coverage', `${baseline.shifts_staffed} / ${baseline.shifts_total}`, `${optimized.shifts_staffed} / ${optimized.shifts_total}`],
    ['Total hours', `${baseline.total_hours} hrs`, `${optimized.total_hours} hrs`],
    ['Extra hours', `${baseline.extra_hours_total} hrs`, `${optimized.extra_hours_total} hrs`],
  ];
  return <><p className="mb-4 rounded-lg bg-brand-pale p-3 text-xs text-on-brand-soft">{comparison.summary}</p><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-line text-[10px] uppercase text-muted"><th className="py-2">Metric</th><th>Manual</th><th>Optimized</th></tr></thead><tbody>{rows.map(([label, manual, optimizedValue]) => <tr key={label} className="border-b border-line"><th scope="row" className="py-3 font-medium text-muted">{label}</th><td>{manual}</td><td className="font-bold">{optimizedValue}</td></tr>)}</tbody></table></div><p className="mt-3 text-[11px] text-muted">Computed {formatTimestamp(comparison.generated_at)} · Based on the same schedule inputs.</p></>;
}

function Loading({ label }: { label: string }) {
  return <div role="status" className="flex items-center gap-2 p-4 text-xs text-muted"><LoaderCircle className="h-4 w-4 animate-spin" />{label}</div>;
}

function activityLabel(event: AuditEvent): string {
  const labels: Record<string, string> = { 'schedule.generated': 'Schedule built', 'schedule.published': 'Schedule published', 'schedule.reoptimized': 'Schedule re-optimized', 'leave.created': 'Time-off request submitted', 'leave.approved': 'Time off approved', 'leave.rejected': 'Time off rejected', 'rules.updated': 'Scheduling rules updated', 'employee.created': 'Team member added', 'workspace.created': 'Workspace created' };
  return labels[event.action] ?? event.action.replaceAll(/[._]/g, ' ');
}

function formatDate(value: string): string {
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value);
}
