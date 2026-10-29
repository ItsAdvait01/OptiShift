import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarDays, Clock3, LogOut, Moon, Plus, RefreshCw, Sun, UserRound, X } from 'lucide-react';
import {
  createOwnLeave,
  friendlyErrorMessage,
  getOwnEmployee,
  getOwnLeave,
  getOwnSchedule,
  updateOwnAvailability,
} from '../api';
import { formatAvailability } from '../hooks';
import { ErrorState, LoadingState, NoticeState, PageHeader, PrimaryButton, SecondaryButton, StatusBadge } from '../components/ui';
import { useTheme } from '../theme';
import type { Availability, Employee, EmployeeScheduleView, LeaveRequest } from '../types';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function EmployeePortal({ onLogout }: { onLogout: () => Promise<void> }) {
  const { theme, toggleTheme } = useTheme();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [schedule, setSchedule] = useState<EmployeeScheduleView | null>(null);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ start_date: '', end_date: '', category: 'personal' as LeaveRequest['category'], reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ownEmployee, ownSchedule, ownLeave] = await Promise.all([
        getOwnEmployee(),
        getOwnSchedule(),
        getOwnLeave(),
      ]);
      setEmployee(ownEmployee);
      setSchedule(ownSchedule);
      setLeave(ownLeave);
    } catch (loadError: unknown) {
      setError(friendlyErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveAvailability(availability: Availability[]) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateOwnAvailability(availability);
      setEmployee(updated);
      setNotice('Availability updated. Your manager may need to rebuild the schedule.');
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createOwnLeave(leaveForm);
      setShowLeaveForm(false);
      setLeaveForm({ start_date: '', end_date: '', category: 'personal', reason: '' });
      setNotice('Time-off request submitted for manager review.');
      setLeave(await getOwnLeave());
    } catch (submitError: unknown) {
      setError(friendlyErrorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  const themeButton = <button type="button" className="shell-icon-button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}>{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>;
  const publicationVersion = schedule && 'publication_version' in schedule && typeof schedule.publication_version === 'number' ? schedule.publication_version : null;
  const publishedAt = schedule && 'published_at' in schedule && typeof schedule.published_at === 'string' ? schedule.published_at : null;

  if (loading) return <main className="flex min-h-screen items-center justify-center px-4"><div className="absolute right-4 top-4">{themeButton}</div><LoadingState message="Loading your workspace view…" /></main>;

  return <main className="min-h-screen px-4 py-6 text-ink sm:px-8" id="employee-portal">
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <PageHeader eyebrow="Employee self-service" title={`Welcome, ${employee?.name ?? 'team member'}`} subtitle="View your own published schedule, manage availability, and request time off."
        actions={<>{themeButton}<SecondaryButton onClick={() => void onLogout()}><LogOut className="h-4 w-4" />Sign out</SecondaryButton></>} />
      {error && <ErrorState title="Could not update your workspace view" body={error} retry={<SecondaryButton onClick={() => void load()}>Retry</SecondaryButton>} />}
      {notice && <NoticeState tone="success" title="Saved" body={notice} />}
      {employee && <section className="grid grid-cols-1 gap-3 md:grid-cols-3"><Summary icon={<UserRound />} label="Role" value={employee.role} /><Summary icon={<Clock3 />} label="Weekly limit" value={`${employee.max_weekly_hours} hours`} /><Summary icon={<CalendarDays />} label="Availability" value={formatAvailability(employee)} /></section>}

      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <div className="flex flex-col gap-3 border-b border-line px-[19px] py-[18px] sm:flex-row sm:items-start sm:justify-between"><div><h2 className="text-[17px] font-bold tracking-tight text-ink">My schedule</h2><p className="mt-1 text-[11px] text-muted">Only your assigned shifts from the published schedule are shown here.</p>
          {schedule?.has_schedule && (publicationVersion != null || publishedAt) && <div className="mt-3 flex flex-wrap items-center gap-2"><StatusBadge tone="success">Published{publicationVersion != null ? ` · v${publicationVersion}` : ''}</StatusBadge>{publishedAt && <span className="text-[11px] text-muted">Published {formatTimestamp(publishedAt)}</span>}</div>}
        </div><SecondaryButton onClick={() => void load()}><RefreshCw className="h-4 w-4" />Refresh</SecondaryButton></div>
        <div className="p-[19px]">
          {schedule?.is_stale && <p className="mb-4 rounded-lg border border-warning/25 bg-warning-soft p-3 text-[12px] text-warning">Scheduling inputs have changed. Your published shifts stay visible until your manager publishes an updated schedule.</p>}
          {!schedule?.has_schedule ? <p className="rounded-lg bg-surface-muted p-5 text-[13px] text-muted">No schedule has been published for you yet.</p> : schedule.assignments.length === 0 ? <p className="rounded-lg bg-surface-muted p-5 text-[13px] text-muted">You have no assignments in the current schedule.</p> : <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{schedule.assignments.map((assignment) => {
            const shift = schedule.shifts.find((item) => item.id === assignment.shift_id);
            return <article key={`${assignment.shift_id}-${assignment.assigned_date}`} className="rounded-lg border border-line border-l-[3px] border-l-brand bg-brand-pale p-4"><p className="text-[13px] font-bold text-on-brand-soft">{shift?.name ?? 'Scheduled shift'}</p><p className="mt-1 text-[12px] text-ink-2">{assignment.assigned_date}</p>{shift && <p className="tnum mt-1 text-[12px] text-brand">{shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</p>}</article>;
          })}</div>}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h2 className="text-[17px] font-bold tracking-tight text-ink">My availability</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">Tell your manager when you can work. Changes are not automatically approved as schedule changes.</p></div><SecondaryButton onClick={() => void saveAvailability([...(employee?.availability ?? []), { day_of_week: 0, start_time: '09:00:00', end_time: '17:00:00', preferred_shift_ids: [] }])} disabled={saving}><Plus className="h-4 w-4" />Add Monday window</SecondaryButton></div>
        {employee?.availability.length ? <div className="mt-5 space-y-2">{employee.availability.map((window, index) => <div key={`${window.day_of_week}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-muted p-3 text-[12px]"><span className="font-bold text-ink">{DAY_NAMES[window.day_of_week]}</span><span className="tnum text-ink-2">{window.start_time.slice(0, 5)}–{window.end_time.slice(0, 5)}</span><button type="button" onClick={() => void saveAvailability(employee.availability.filter((_, itemIndex) => itemIndex !== index))} className="inline-flex items-center gap-1 text-[11px] font-semibold text-coral hover:underline" disabled={saving}><X className="h-3.5 w-3.5" />Remove</button></div>)}</div> : <p className="mt-5 rounded-lg bg-surface-muted p-4 text-[13px] text-muted">No explicit windows. Your profile currently uses open availability.</p>}
      </section>

      <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h2 className="text-[17px] font-bold tracking-tight text-ink">My time off</h2><p className="mt-1 text-[11px] text-muted">Requests are sent to your manager for review.</p></div><PrimaryButton onClick={() => setShowLeaveForm(true)}><Plus className="h-4 w-4" />Request time off</PrimaryButton></div>
        {showLeaveForm && <form onSubmit={submitLeave} className="mt-5 rounded-lg border border-line bg-surface-muted p-4"><div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Start date" type="date" value={leaveForm.start_date} onChange={(value) => setLeaveForm({ ...leaveForm, start_date: value })} required />
          <Field label="End date" type="date" value={leaveForm.end_date} onChange={(value) => setLeaveForm({ ...leaveForm, end_date: value })} required />
          <label className="text-[11px] font-semibold text-ink-2">Category<select value={leaveForm.category} onChange={(event) => setLeaveForm({ ...leaveForm, category: event.target.value as LeaveRequest['category'] })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink"><option value="personal">Personal</option><option value="sick">Sick</option><option value="vacation">Vacation</option><option value="family">Family</option><option value="education">Education</option><option value="other">Other</option></select></label>
        </div><label className="mt-3 block text-[11px] font-semibold text-ink-2">Reason (optional)<textarea value={leaveForm.reason} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} className="mt-1 block min-h-20 w-full rounded-lg border border-line-strong bg-surface p-2 text-[13px] font-normal text-ink" /></label><div className="mt-4 flex justify-end gap-2"><SecondaryButton onClick={() => setShowLeaveForm(false)}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Submitting…' : 'Submit request'}</PrimaryButton></div></form>}
        {leave.length === 0 ? <p className="mt-5 rounded-lg bg-surface-muted p-4 text-[13px] text-muted">No time-off requests yet.</p> : <div className="mt-5 divide-y divide-line">{leave.map((request) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-[12px]"><div><p className="font-bold text-ink">{request.start_date} to {request.end_date}</p><p className="mt-1 text-muted">{request.category}{request.reason ? ` · ${request.reason}` : ''}</p></div><StatusBadge tone={request.status === 'approved' ? 'success' : request.status === 'rejected' ? 'error' : 'warning'}>{request.status}</StatusBadge></div>)}</div>}
      </section>
    </div>
  </main>;
}

function Summary({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <article className="rounded-xl border border-line bg-surface p-[18px] shadow-soft"><div className="flex items-center justify-between gap-2"><span className="text-[11px] font-bold text-muted">{label}</span><span className="rounded-lg bg-brand-pale p-1.5 text-brand [&>svg]:h-4 [&>svg]:w-4">{icon}</span></div><p className="mt-3 text-[13px] font-bold text-ink" title={value}>{value}</p></article>;
}

function Field({ label, value, onChange, type = 'text', required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }) {
  return <label className="text-[11px] font-semibold text-ink-2">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink" /></label>;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
