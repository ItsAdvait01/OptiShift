import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Download, Eye, History, LoaderCircle, Sparkles } from 'lucide-react';
import { downloadPublishedSchedule, getCurrentScheduleDiff, getPublishedSchedule, getScheduleVersionDiff, getScheduleVersions, optimizeSchedule, publishSchedule } from '../api';
import { useCurrentSchedule, useEmployees, useWorkspace } from '../hooks';
import ScheduleDemandSetup from '../components/ScheduleDemandSetup';
import SchedulingCopilot from '../components/SchedulingCopilot';
import type { CSSProperties } from 'react';
import type { Assignment, CurrentSchedule, ScheduleDiff, Shift } from '../types';
import { toDateStr, mondayOf } from '../schedule';

const EMPTY_SHIFTS: Shift[] = [];

export default function Schedule() {
  const { schedule, isStale, loading: scheduleLoading, error: scheduleError, reload } = useCurrentSchedule();
  const { employees, loading: employeesLoading } = useEmployees();
  const { workspace } = useWorkspace();
  const [period, setPeriod] = useState(() => defaultWeek());
  const [generating, setGenerating] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runNotice, setRunNotice] = useState<string | null>(null);
  const [lastBuilt, setLastBuilt] = useState<string | null>(null);
  const [publication, setPublication] = useState<Awaited<ReturnType<typeof getPublishedSchedule>> | null>(null);
  const [publicationVersions, setPublicationVersions] = useState<Awaited<ReturnType<typeof getScheduleVersions>>>([]);
  const [publicationLoading, setPublicationLoading] = useState(true);
  const [publicationError, setPublicationError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'calendar' | 'coverage'>('grid');
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [diff, setDiff] = useState<ScheduleDiff | null>(null);
  const [diffTitle, setDiffTitle] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const loadPublication = useCallback(async () => {
    setPublicationLoading(true);
    setPublicationError(null);
    try {
      const [published, versions] = await Promise.all([getPublishedSchedule(), getScheduleVersions()]);
      setPublication(published);
      setPublicationVersions(versions);
    } catch (error: unknown) {
      setPublicationError(error instanceof Error ? error.message : 'Could not load publication status.');
    } finally {
      setPublicationLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPublication();
  }, [loadPublication]);

  const people = schedule?.employees ?? employees.filter((employee) => employee.status === 'active');
  const shifts = schedule?.shifts ?? EMPTY_SHIFTS;
  const requirements = schedule?.requirements ?? [];
  const requiredByShift = new Map(requirements.map((item) => [item.shift_id, item.min_employees]));
  const days = useMemo(() => {
    const scheduledDates = [...new Set(shifts.map((shift) => shift.shift_date))].sort();
    if (schedule?.input_snapshot) return datesInRange(schedule.input_snapshot.start_date, schedule.input_snapshot.end_date);
    if (scheduledDates.length > 0) return datesInRange(scheduledDates[0], scheduledDates[scheduledDates.length - 1]);
    return datesInRange(period.start_date, period.end_date);
  }, [schedule, shifts, period]);
  const shiftsByEmployee = useMemo(() => {
    const result = new Map<string, Array<{ assignment: Assignment; shift: Shift }>>();
    for (const assignment of schedule?.assignments ?? []) {
      const shift = shifts.find((item) => item.id === assignment.shift_id);
      if (!shift) continue;
      const rows = result.get(assignment.employee_id) ?? [];
      rows.push({ assignment, shift });
      result.set(assignment.employee_id, rows);
    }
    return result;
  }, [schedule, shifts]);

  async function buildSchedule() {
    if (!period.start_date || !period.end_date || period.end_date < period.start_date) {
      setRunError('Choose a valid date range. The end date must be on or after the start date.');
      return;
    }
    setGenerating(true);
    setRunError(null);
    setRunNotice(null);
    try {
      const result = await optimizeSchedule(period);
      if (result.status === 'optimal' && result.stored_as_current) {
        await reload();
        setLastBuilt(new Date().toISOString());
        setRunNotice('A new valid schedule was generated and saved.');
      } else {
        setRunError(result.violations.join(' ') || result.explanation.join(' ') || 'The optimizer could not build a schedule for this period.');
      }
    } catch (error: unknown) {
      setRunError(error instanceof Error ? error.message : 'Could not reach the scheduling service.');
    } finally {
      setGenerating(false);
    }
  }

  async function publishCurrentSchedule() {
    if (!schedule || isStale) return;
    setPublishing(true);
    setRunError(null);
    setRunNotice(null);
    try {
      const result = await publishSchedule(schedule.id);
      await loadPublication();
      setRunNotice(result.already_published ? 'This schedule is already published.' : `Schedule published as version ${result.publication.version.version}.`);
    } catch (error: unknown) {
      setRunError(error instanceof Error ? error.message : 'Could not publish this schedule.');
    } finally {
      setPublishing(false);
    }
  }

  async function loadDiff(
    loader: () => Promise<ScheduleDiff>,
    title: string,
  ) {
    setDiffLoading(true);
    setDiffError(null);
    setDiffTitle(title);
    try {
      setDiff(await loader());
    } catch (error: unknown) {
      setDiff(null);
      setDiffError(error instanceof Error ? error.message : 'Could not load schedule changes.');
    } finally {
      setDiffLoading(false);
    }
  }

  async function exportPublishedSchedule() {
    setExporting(true);
    setRunError(null);
    try {
      const blob = await downloadPublishedSchedule();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'optishift-published-schedule.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setRunNotice('Published schedule CSV downloaded.');
    } catch (error: unknown) {
      setRunError(error instanceof Error ? error.message : 'Could not export the published schedule.');
    } finally {
      setExporting(false);
    }
  }

  const loading = scheduleLoading || employeesLoading;
  const selectedShift = shifts.find((shift) => shift.id === selectedShiftId);
  const currentPublished = Boolean(schedule && publication?.publication?.schedule.id === schedule.id);

  return (
    <div className="op-page" id="workspace-loaded-view">
      <header className="op-heading">
        <div><h1>Schedule workspace</h1><p className="op-description">Scan assignments, coverage, and the employee-facing publication state in one place.</p></div>
      </header>
      <SchedulingCopilot onConfirmed={reload} />
      <section aria-label="Schedule generation" className="op-panel flex flex-wrap items-center justify-between gap-4 p-3">
        <div className="op-segmented" role="tablist" aria-label="Schedule view mode">
          {(['grid', 'calendar', 'coverage'] as const).map((mode) => <button key={mode} type="button" role="tab" aria-selected={viewMode === mode} onClick={() => setViewMode(mode)} className="op-segment capitalize">{mode[0].toUpperCase() + mode.slice(1)}</button>)}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-semibold text-on-surface-variant">Start date<input aria-label="Schedule start date" type="date" value={period.start_date} onChange={(event) => setPeriod({ ...period, start_date: event.target.value })} className="mt-1 block rounded-md border border-outline-variant bg-surface-container-lowest px-2 py-1.5 text-sm text-on-surface" /></label>
          <label className="block text-xs font-semibold text-on-surface-variant">End date<input aria-label="Schedule end date" type="date" value={period.end_date} min={period.start_date} onChange={(event) => setPeriod({ ...period, end_date: event.target.value })} className="mt-1 block rounded-md border border-outline-variant bg-surface-container-lowest px-2 py-1.5 text-sm text-on-surface" /></label>
          <button type="button" onClick={() => void buildSchedule()} disabled={generating || loading} className="op-primary">{generating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{generating ? 'Building schedule…' : schedule ? 'Build My Schedule' : 'Build My Schedule Now'}</button>
        </div>
      </section>

      {scheduleError && <div role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">Couldn't load the current schedule. <button type="button" onClick={() => void reload()} className="font-semibold underline">Retry</button></div>}
      {isStale && <div role="status" className="flex items-center justify-between gap-3 rounded-lg bg-warning-soft p-3 text-sm text-warning"><span>This is the last valid schedule. Schedule inputs changed and it should be rebuilt before publishing or relying on it.</span><button type="button" onClick={() => void buildSchedule()} disabled={generating || loading} className="shrink-0 font-semibold underline disabled:opacity-60">Build again</button></div>}
      {runError && <div role="alert" className="flex items-start gap-2 rounded-lg bg-error-container p-3 text-sm text-on-error-container"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">We couldn't build this schedule yet.</p><p className="mt-1">{runError}</p></div></div>}
      {runNotice && <div role="status" className="rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{runNotice}</div>}

      {publicationError && <div role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">Couldn’t load publication status. <button type="button" onClick={() => void loadPublication()} className="font-semibold underline">Retry</button></div>}
      {!publicationLoading && schedule && <section aria-label="Schedule publication" className="op-panel p-[18px]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className={`op-status ${isStale ? 'bg-warning-soft text-warning' : ''}`}>{isStale ? 'Needs rebuilding' : currentPublished ? `● Published · v${publication?.publication?.version.version}` : '● Current draft'}</p>
            {publication?.has_published && publication.publication ? (
              <p className="mt-1 text-sm text-on-surface">Published version <strong>v{publication.publication.version.version}</strong> by {publication.publication.version.published_by_name} · {formatTimestamp(publication.publication.version.published_at)}</p>
            ) : <p className="mt-1 text-sm text-on-surface-variant">No schedule has been published yet. Employees will not see this generated draft.</p>}
            {publication?.publication && publication.publication.schedule.id !== schedule.id && <p className="mt-1 text-xs font-semibold text-warning">A newer generated draft is ready; the published version remains employee-facing until you publish this one.</p>}
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void exportPublishedSchedule()} disabled={exporting || !publication?.has_published} className="op-secondary">{exporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{exporting ? 'Exporting…' : 'Export CSV'}</button><button type="button" onClick={() => void publishCurrentSchedule()} disabled={publishing || isStale || !schedule} className="op-primary">{publishing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}{publishing ? 'Publishing…' : 'Publish schedule'}</button></div>
        </div>
        {publicationVersions.length > 0 && <details className="mt-3 border-t border-outline-variant/30 pt-3"><summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary"><History className="h-3.5 w-3.5" />Publication history</summary><ul className="mt-2 space-y-2 text-xs text-on-surface-variant">{publicationVersions.map((version) => <li key={version.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low p-2"><span>v{version.version} · {version.published_by_name} · {formatTimestamp(version.published_at)}{version.is_current ? ' · active' : ''}</span><button type="button" className="inline-flex items-center gap-1 font-semibold text-primary underline" onClick={() => void loadDiff(() => getScheduleVersionDiff(version.version), `Changes in published version ${version.version}`)}><Eye className="h-3 w-3" />View changes</button></li>)}</ul></details>}
        {schedule && publication?.has_published && publication.publication?.schedule.id !== schedule.id && <button type="button" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-primary underline" onClick={() => void loadDiff(getCurrentScheduleDiff, 'Draft changes since the current published schedule')}><Eye className="h-3.5 w-3.5" />Preview draft changes before publishing</button>}
      </section>}

      {(diffLoading || diffError || diff) && <DiffPanel diff={diff} title={diffTitle ?? 'Schedule changes'} loading={diffLoading} error={diffError} currency={workspace?.currency} />}

      {schedule?.metrics && <section aria-label="Schedule metrics" className="op-metrics">
         <Metric label="Staff cost" value={formatCurrency(schedule.metrics.total_labor_cost, workspace?.currency)} />
        <Metric label="Shifts covered" value={`${schedule.metrics.shifts_staffed} / ${schedule.metrics.shifts_total}`} />
        <Metric label="Total hours" value={`${schedule.metrics.total_hours} hrs`} />
       <Metric label="Extra hours" value={`${schedule.metrics.extra_hours_total} hrs`} />
       </section>}

      {!loading && !schedule && <ScheduleDemandSetup onDemandChanged={reload} />}

      {loading ? <div className="rounded-xl bg-surface-container-lowest p-8 text-center text-sm text-on-surface-variant"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading current schedule…</div> : !schedule ? (
        <section className="rounded-xl bg-surface-container-lowest p-10 text-center shadow-sm"><CalendarDays className="mx-auto mb-3 h-9 w-9 text-primary" /><h2 className="font-headline-md text-headline-md font-semibold text-on-surface">Your schedule hasn't been built yet.</h2><p className="mx-auto mt-2 max-w-xl text-sm text-on-surface-variant">Choose the dates above and build a schedule. The backend will use saved workspace shifts and rules; demo data is kept separate.</p>{employees.length === 0 && !employeesLoading && <p className="mt-2 text-xs text-on-surface-variant">Add active employees, dated shifts, and staffing requirements before generating.</p>}</section>
      ) : shifts.length === 0 ? (
        <section className="rounded-xl bg-surface-container-lowest p-8 text-center text-sm text-on-surface-variant shadow-sm">The current schedule has no dated shifts to display.</section>
       ) : (
         <div className="op-schedule-layout">
           <section className="op-panel min-w-0">
             <div className="op-panel-header"><div><h2>{viewMode === 'grid' ? 'Employee assignments' : viewMode === 'calendar' ? 'Shift calendar' : 'Staffing coverage'}</h2><p>Select a shift to inspect its saved staffing and assignments.</p></div></div>
             {viewMode === 'calendar' ? <div className="p-[15px]"><CalendarView days={days} shifts={shifts} schedule={schedule} people={people} onSelect={setSelectedShiftId} /></div> : viewMode === 'coverage' ? <CoverageView schedule={schedule} onSelect={setSelectedShiftId} /> : <div className="overflow-x-auto p-[15px]">
               <div className="border-l border-t border-line" style={{ '--days': days.length, minWidth: `${145 + 80 * days.length}px` } as CSSProperties}>
                 <div className="op-grid-head"><div className="text-left">Team member</div>{days.map((day) => <div key={day}>{formatDay(day)}</div>)}</div>
                 {people.map((person) => <div className="op-grid-row" key={person.id}>
                   <div className="flex items-start gap-2 pt-4"><span className="op-avatar !h-[25px] !w-[25px] !rounded-[7px] !text-[8px]">{person.name.split(/\s+/).slice(0, 2).map((name) => name[0]).join('')}</span><div className="min-w-0"><p className="truncate text-[10px] font-extrabold">{person.name}</p><p className="truncate text-[9px] text-muted">{person.role}</p></div></div>
                   {days.map((day) => <div key={day}>{(shiftsByEmployee.get(person.id) ?? []).filter(({ assignment }) => assignment.assigned_date === day).map(({ assignment, shift }) => <button type="button" key={`${assignment.employee_id}-${shift.id}`} onClick={() => setSelectedShiftId(shift.id)} className="op-shift block w-full text-left" title={`${shift.name}: minimum ${requiredByShift.get(shift.id) ?? 'not set'} staff`}><span className="block truncate">{shift.name}</span><span className="whitespace-nowrap">{shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</span></button>)}</div>)}
                 </div>)}
               </div>
             </div>}
             <div className="border-t border-line px-4 py-3 text-[11px] text-muted">{isStale ? 'Last valid build' : 'Last built'} {formatTimestamp(lastBuilt ?? schedule.generated_at)} · {schedule.solver.solver}</div>
           </section>
           <aside aria-label="Coverage inspector" className="op-panel p-[18px]">
             <p className="op-eyebrow">Coverage inspector</p><h2 className="mt-2 text-[17px] font-bold tracking-tight">{selectedShift ? 'Selected shift' : 'Your saved schedule'}</h2>
             <p className="mt-2 text-[11px] leading-relaxed text-muted">{selectedShift ? `${selectedShift.name} · ${formatDay(selectedShift.shift_date)} · ${selectedShift.start_time.slice(0, 5)}–${selectedShift.end_time.slice(0, 5)}` : 'Select any assignment or shift to see the backend-owned staffing requirement and assigned employees.'}</p>
             <InspectorRow label="Required" value={selectedShift ? `${requiredByShift.get(selectedShift.id) ?? 'Not set'} people` : `${requirements.length} staffing requirements`} />
             <InspectorRow label="Assigned" value={selectedShift ? `${schedule.assignments.filter((item) => item.shift_id === selectedShift.id).length} people` : `${schedule.assignments.length} assignments`} />
             <InspectorRow label="Role" value={selectedShift?.required_role || 'Any role'} />
             {selectedShift && <p className="mt-4 text-[11px] leading-relaxed text-ink-2">{schedule.assignments.filter((item) => item.shift_id === selectedShift.id).map((item) => people.find((person) => person.id === item.employee_id)?.name ?? item.employee_id).join(', ') || 'No assignments'}</p>}
             <p className="mt-4 rounded-lg bg-warning-soft p-[11px] text-[10px] leading-relaxed text-warning">{isStale ? 'Inputs changed. Rebuild before publishing this schedule.' : 'Replacement eligibility is evaluated by the backend in Time Off impact analysis, not inferred from this grid.'}</p>
           </aside>
         </div>
       )}

      {schedule?.explanation?.length ? <details className="rounded-xl border border-surface-container-low bg-surface-container-lowest p-space-md shadow-sm"><summary className="cursor-pointer font-label-md font-semibold text-primary">Why this schedule</summary><ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-on-surface-variant">{schedule.explanation.map((line) => <li key={line}>{line}</li>)}</ul></details> : null}
      {!loading && schedule && <details className="op-panel"><summary className="cursor-pointer p-[18px] text-xs font-bold text-brand">Manage demand & shift templates</summary><div className="border-t border-line p-4"><ScheduleDemandSetup onDemandChanged={reload} /></div></details>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="op-metric"><p className="op-metric-label">{label}</p><p className="op-metric-value">{value}</p></div>;
}

function DiffPanel({
  diff,
  title,
  loading,
  error,
  currency,
}: {
  diff: ScheduleDiff | null;
  title: string;
  loading: boolean;
  error: string | null;
  currency?: string;
}) {
  return <section aria-label="Schedule change preview" className="op-panel p-[18px]">
    <div className="flex items-start justify-between gap-3"><div><p className="op-eyebrow">Change review</p><h2 className="mt-1 text-[17px] font-bold tracking-tight">{title}</h2><p className="mt-1 text-xs text-muted">Review the schedule and task consequences before sharing the new plan.</p></div>{diff && !diff.has_changes && <CheckCircle2 className="h-5 w-5 text-primary" aria-label="No changes" />}</div>
    {loading && <div className="mt-4 flex items-center gap-2 text-sm text-muted"><LoaderCircle className="h-4 w-4 animate-spin" />Loading verified changes…</div>}
    {error && <p role="alert" className="mt-4 rounded-lg bg-error-container p-3 text-sm text-on-error-container">{error}</p>}
    {diff && !loading && <>
      <div className="mt-4 grid gap-2 md:grid-cols-3">{diff.summary.map((item) => <p key={item} className="rounded-lg bg-surface-container-low p-3 text-xs text-on-surface">{item}</p>)}</div>
      {diff.changes.length > 0 && <div className="mt-4"><h3 className="text-xs font-bold uppercase tracking-wide text-primary">Schedule changes</h3><ul className="mt-2 space-y-2">{diff.changes.map((change, index) => <li key={`${change.shift_id}-${change.assigned_date}-${index}`} className="rounded-lg border border-outline-variant/40 p-3 text-xs"><p className="font-semibold text-on-surface">{change.shift_name} · {formatDay(change.assigned_date)}</p><p className="mt-1 text-on-surface-variant">{change.explanation}</p>{change.old_start_time !== change.new_start_time || change.old_end_time !== change.new_end_time ? <p className="mt-1 text-muted">{formatTimeRange(change.old_start_time, change.old_end_time)} → {formatTimeRange(change.new_start_time, change.new_end_time)}</p> : null}</li>)}</ul></div>}
      {diff.task_impacts.length > 0 && <div className="mt-4"><h3 className="text-xs font-bold uppercase tracking-wide text-primary">Task impact</h3><ul className="mt-2 space-y-2">{diff.task_impacts.map((task) => <li key={task.task_id} className={`rounded-lg p-3 text-xs ${task.requires_review ? 'bg-warning-soft text-warning' : 'bg-surface-container-low text-on-surface'}`}><p className="font-semibold">{task.title} · {task.criticality}</p><p className="mt-1">{task.explanation}</p><p className="mt-1 opacity-80">{task.start_time.slice(0, 5)}–{task.end_time.slice(0, 5)} · {task.employee_name ?? 'Unassigned'}{task.requires_review ? ' · Manager review required' : ''}</p></li>)}</ul></div>}
      <div className="mt-4 border-t border-line pt-3 text-xs text-muted">{formatDelta('Labor cost', diff.labor_cost_delta, currency, true)} · {formatDelta('Hours', diff.total_hours_delta, undefined, false)} · {formatDelta('Covered shifts', diff.covered_shifts_delta, undefined, false)}</div>
      {diff.explanation.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-primary">Why this changed</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-on-surface-variant">{diff.explanation.map((item) => <li key={item}>{item}</li>)}</ul></details>}
    </>}
  </section>;
}

function InspectorRow({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3 border-b border-line py-3 text-[11px]"><span className="text-muted">{label}</span><strong>{value}</strong></div>;
}

function CoverageView({ schedule, onSelect }: { schedule: CurrentSchedule; onSelect: (id: string) => void }) {
  return <section aria-label="Staffing coverage" className="grid gap-3 p-[18px]">{schedule.shifts.map((shift) => {
    const required = schedule.requirements.find((item) => item.shift_id === shift.id)?.min_employees;
    const assigned = schedule.assignments.filter((item) => item.shift_id === shift.id).length;
    return <button type="button" key={shift.id} onClick={() => onSelect(shift.id)} className="rounded-lg border border-line bg-surface-muted p-3 text-left"><div className="flex justify-between gap-3 text-xs font-bold"><span>{shift.name} · {formatDay(shift.shift_date)}</span><span>{assigned} / {required ?? '—'} assigned</span></div><div className="op-bar-track mt-3"><div className="op-bar-fill" style={{ width: `${required ? Math.min(100, assigned / required * 100) : 0}%` }} /></div></button>;
  })}</section>;
}

function CalendarView({
  days,
  shifts,
  schedule,
  people,
  onSelect,
}: {
  days: string[];
  shifts: Shift[];
  schedule: CurrentSchedule;
  people: Array<{ id: string; name: string; role: string }>;
  onSelect: (id: string) => void;
}) {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const assignmentsByShift = new Map<string, string[]>();
  for (const assignment of schedule?.assignments ?? []) {
    const names = assignmentsByShift.get(assignment.shift_id) ?? [];
    names.push(peopleById.get(assignment.employee_id)?.name ?? assignment.employee_id);
    assignmentsByShift.set(assignment.shift_id, names);
  }

  return <section aria-label="Schedule calendar" className="grid grid-cols-1 gap-3 md:grid-cols-2">
    {days.map((day) => {
      const dayShifts = shifts.filter((shift) => shift.shift_date === day).sort((left, right) => left.start_time.localeCompare(right.start_time));
      return <article key={day} className="min-h-44 rounded-lg border border-line bg-surface p-3">
        <div className="mb-3 flex items-center justify-between border-b border-outline-variant/30 pb-2"><h3 className="font-semibold text-on-surface">{formatDay(day)}</h3><span className="text-xs text-on-surface-variant">{dayShifts.length} shift{dayShifts.length === 1 ? '' : 's'}</span></div>
        {dayShifts.length === 0 ? <p className="py-6 text-center text-xs text-muted">No shifts</p> : <div className="space-y-2">{dayShifts.map((shift) => <button type="button" onClick={() => onSelect(shift.id)} key={shift.id} className="op-shift w-full p-3 text-left"><div className="flex items-start justify-between gap-2"><p className="truncate text-xs font-bold">{shift.name}</p><span className="shrink-0 text-[10px] font-bold">{shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</span></div><p className="mt-1 text-[10px]">{shift.required_role || 'Any role'}</p><p className="mt-2 text-[10px]">{assignmentsByShift.get(shift.id)?.join(', ') || 'Unassigned'}</p></button>)}</div>}
      </article>;
    })}
  </section>;
}

function defaultWeek(): { start_date: string; end_date: string } {
  const start = mondayOf(new Date());
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { start_date: toDateStr(start), end_date: toDateStr(end) };
}

function datesInRange(start: string, end: string): string[] {
  if (!start || !end || end < start) return [];
  const dates: string[] = [];
  const current = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  while (current <= last && dates.length < 31) {
    dates.push(toDateStr(current));
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

function formatDay(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' }).format(date);
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatCurrency(value: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function formatTimeRange(start: string | null, end: string | null): string {
  if (!start || !end) return 'Not scheduled';
  return `${start.slice(0, 5)}–${end.slice(0, 5)}`;
}

function formatDelta(label: string, value: number | null, currency: string | undefined, money: boolean): string {
  if (value === null) return `${label}: —`;
  const formatted = money ? formatCurrency(value, currency) : value.toFixed(2);
  return `${label}: ${value > 0 ? '+' : ''}${formatted}`;
}
