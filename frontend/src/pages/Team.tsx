import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, UserRound, UserRoundMinus, X } from 'lucide-react';
import {
  createEmployee,
  deactivateEmployee,
  friendlyErrorMessage,
  updateEmployee,
} from '../api';
import { useCurrentSchedule, useEmployees, useWorkspace, formatAvailability } from '../hooks';
import WorkspaceAccessPanel from '../components/WorkspaceAccessPanel';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  NoticeState,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from '../components/ui';
import type { Availability, CurrentSchedule, Employee, EmployeeCreate } from '../types';

type StatusFilter = 'all' | 'active' | 'inactive';
type SortOrder = 'name' | 'rate' | 'hours';

interface EmployeeFormState {
  name: string;
  role: string;
  skills: string;
  hourly_pay: string;
  max_weekly_hours: string;
  status: 'active' | 'inactive';
  availability: Availability[];
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function emptyForm(): EmployeeFormState {
  return {
    name: '',
    role: '',
    skills: '',
    hourly_pay: '',
    max_weekly_hours: '40',
    status: 'active',
    availability: [],
  };
}

function formFromEmployee(employee: Employee): EmployeeFormState {
  return {
    name: employee.name,
    role: employee.role,
    skills: employee.skills.join(', '),
    hourly_pay: String(employee.hourly_pay),
    max_weekly_hours: String(employee.max_weekly_hours),
    status: employee.status,
    availability: employee.availability.map((window) => ({ ...window })),
  };
}

function toEmployeePayload(form: EmployeeFormState): EmployeeCreate {
  return {
    name: form.name.trim(),
    role: form.role.trim(),
    skills: form.skills.split(',').map((skill) => skill.trim()).filter(Boolean),
    hourly_pay: Number(form.hourly_pay),
    max_weekly_hours: Number(form.max_weekly_hours),
    status: form.status,
    availability: form.availability.map((window) => ({
      ...window,
      start_time: normalizeTime(window.start_time),
      end_time: normalizeTime(window.end_time),
    })),
  };
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

export default function Team() {
  const { employees, loading, error, reload } = useEmployees();
  const { schedule, isStale, reload: reloadSchedule } = useCurrentSchedule();
  const { workspace } = useWorkspace();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('name');
  const [form, setForm] = useState<EmployeeFormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredEmployees = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return employees
      .filter((employee) => statusFilter === 'all' || employee.status === statusFilter)
      .filter((employee) => {
        if (!normalizedQuery) return true;
        return [employee.name, employee.role, ...employee.skills]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      })
      .sort((left, right) => {
        if (sortOrder === 'rate') return right.hourly_pay - left.hourly_pay;
        if (sortOrder === 'hours') return right.max_weekly_hours - left.max_weekly_hours;
        return left.name.localeCompare(right.name);
      });
  }, [employees, query, sortOrder, statusFilter]);

  const activeCount = employees.filter((employee) => employee.status === 'active').length;

  function openCreateForm() {
    setActionError(null);
    setNotice(null);
    setEditingId(null);
    setForm(emptyForm());
  }

  function openEditForm(employee: Employee) {
    setActionError(null);
    setNotice(null);
    setEditingId(employee.id);
    setForm(formFromEmployee(employee));
  }

  function closeForm() {
    if (saving) return;
    setForm(null);
    setEditingId(null);
  }

  async function saveEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setActionError(null);
    setNotice(null);
    try {
      const payload = toEmployeePayload(form);
      if (!payload.name || !payload.role || !Number.isFinite(payload.hourly_pay) || !Number.isFinite(payload.max_weekly_hours)) {
        setActionError('Enter a name, role, hourly pay, and weekly hour limit.');
        return;
      }
      if (editingId) {
        await updateEmployee(editingId, payload);
        setNotice('Team member updated. The saved schedule may need to be rebuilt.');
      } else {
        await createEmployee(payload);
        setNotice('Team member added. Build a schedule when the roster is ready.');
      }
      await Promise.all([reload(), reloadSchedule()]);
      closeForm();
    } catch (error: unknown) {
      setActionError(friendlyErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(employee: Employee) {
    if (!window.confirm(`Deactivate ${employee.name}? Historical schedule references will be preserved.`)) return;
    setActionError(null);
    setNotice(null);
    try {
      await deactivateEmployee(employee.id);
      await Promise.all([reload(), reloadSchedule()]);
      setNotice(`${employee.name} is now inactive.`);
      if (editingId === employee.id) closeForm();
    } catch (error: unknown) {
      setActionError(friendlyErrorMessage(error));
    }
  }

  return (
    <main className="flex flex-col gap-6" id="team-content">
      <PageHeader title="My Team" subtitle="A quick view of your roster, skill coverage, availability, and weekly capacity."
        actions={<PrimaryButton onClick={openCreateForm}><Plus className="h-4 w-4" />Add team member</PrimaryButton>} />

      {isStale && <NoticeState tone="warning" title="Schedule needs a rebuild" body="A team change made the saved schedule stale. The last valid schedule is preserved until you build again." />}
      {notice && <NoticeState tone="success" title="Saved" body={notice} />}
      {actionError && <ErrorState title="Team action failed" body={actionError} />}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Team summary">
        <Summary label="Total team" value={loading || error ? '—' : String(employees.length)} detail="workspace employees" />
        <Summary label="Active" value={loading || error ? '—' : String(activeCount)} detail="available to schedule" />
        <Summary label="Inactive" value={loading || error ? '—' : String(employees.length - activeCount)} detail="historical records retained" />
      </section>

      {form && <EmployeeForm form={form} editing={Boolean(editingId)} saving={saving} onChange={setForm} onSubmit={saveEmployee} onCancel={closeForm} />}

      <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <div className="flex flex-col gap-4 border-b border-line px-[19px] py-[18px] xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h2 className="text-[17px] font-bold tracking-tight text-ink">Workspace roster</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">Hours and availability are read from workspace records. Scheduled hours cover the saved schedule period.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="text-[10px] font-bold text-muted">Search<input aria-label="Search team" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, role, or skill" className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[12px] font-normal text-ink" /></label>
            <label className="text-[10px] font-bold text-muted">Status<select aria-label="Filter team status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[12px] font-normal text-ink"><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
            <label className="text-[10px] font-bold text-muted">Sort<select aria-label="Sort team" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as SortOrder)} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[12px] font-normal text-ink"><option value="name">Name</option><option value="rate">Hourly pay</option><option value="hours">Weekly cap</option></select></label>
          </div>
        </div>

        {loading ? <div className="p-4"><LoadingState message="Loading workspace team…" /></div> : error ? <div className="p-4"><ErrorState title="Could not load the team" body={error} retry={<SecondaryButton onClick={() => reload()}>Retry</SecondaryButton>} /></div> : employees.length === 0 ? <div className="p-4"><EmptyState icon={<UserRound className="h-7 w-7" />} title="Add your first team member" body="Add the people who work at your business so OptiShift can check skills, availability, hours, and coverage." action={<PrimaryButton onClick={openCreateForm}><Plus className="h-4 w-4" />Add team member</PrimaryButton>} /></div> : filteredEmployees.length === 0 ? <p className="m-4 rounded-lg bg-surface-muted p-5 text-sm text-muted">No team members match the current search or status filter.</p> : <TeamTable employees={filteredEmployees} schedule={schedule} currency={workspace?.currency ?? 'INR'} onEdit={openEditForm} onDeactivate={deactivate} />}
        <p className="border-t border-line px-[19px] py-3 text-[10px] text-muted">Showing {filteredEmployees.length} of {employees.length} team members · {activeCount} active</p>
      </section>

      <WorkspaceAccessPanel employees={employees} onEmployeesChanged={async () => { await Promise.all([reload(), reloadSchedule()]); }} />
    </main>
  );
}

function Summary({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="rounded-xl border border-line bg-surface px-[18px] py-[17px] shadow-soft"><p className="text-[11px] font-bold text-muted">{label}</p><p className="tnum mt-3 text-[27px] font-extrabold tracking-tight text-ink">{value}</p><p className="mt-2 text-[10px] font-semibold text-brand">{detail}</p></article>;
}

function TeamTable({ employees, schedule, currency, onEdit, onDeactivate }: { employees: Employee[]; schedule: CurrentSchedule | null; currency: string; onEdit: (employee: Employee) => void; onDeactivate: (employee: Employee) => void }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-[11px]">
    <thead><tr className="bg-surface-muted text-[10px] uppercase tracking-[.08em] text-muted"><th className="px-[18px] py-3">Employee</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Skills</th><th className="px-3 py-3">Availability</th><th className="px-3 py-3">Hourly pay</th><th className="px-3 py-3">Hours & limits</th><th className="px-3 py-3">Status</th><th className="px-[18px] py-3 text-right">Actions</th></tr></thead>
    <tbody className="divide-y divide-line">{employees.map((employee) => <tr key={employee.id} className="hover:bg-surface-muted">
      <td className="px-[18px] py-[14px]"><div className="flex items-center gap-2.5"><span aria-hidden="true" className="grid h-[37px] w-[37px] shrink-0 place-items-center rounded-lg bg-brand-soft text-[11px] font-extrabold text-on-brand-soft">{employee.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('')}</span><p className="text-[13px] font-extrabold text-ink">{employee.name}</p></div></td>
      <td className="px-3 py-[14px] text-ink-2">{employee.role}</td>
      <td className="max-w-[180px] px-3 py-[14px]"><div className="flex flex-wrap gap-1">{employee.skills.length ? employee.skills.map((skill, index) => <StatusBadge key={`${skill}-${index}`} tone={index % 2 ? 'info' : 'success'}>{skill}</StatusBadge>) : <span className="text-muted">No skills recorded</span>}</div></td>
      <td className="max-w-[180px] px-3 py-[14px] text-ink-2">{formatAvailability(employee)}</td>
      <td className="tnum whitespace-nowrap px-3 py-[14px] text-ink">{formatMoney(employee.hourly_pay, currency)}</td>
      <td className="tnum whitespace-nowrap px-3 py-[14px]"><p className="font-bold text-ink">{schedule?.metrics.employee_hours[employee.id] ?? '—'}h scheduled</p><p className="mt-1 text-[10px] text-muted"><span>{employee.max_weekly_hours} hrs</span> weekly cap</p></td>
      <td className="px-3 py-[14px]"><StatusBadge tone={employee.status === 'active' ? 'success' : 'neutral'}>{employee.status}</StatusBadge></td>
      <td className="px-[18px] py-[14px]"><div className="flex justify-end gap-2"><SecondaryButton onClick={() => onEdit(employee)}><Pencil className="h-3.5 w-3.5" />Edit</SecondaryButton>{employee.status === 'active' && <button type="button" onClick={() => onDeactivate(employee)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-coral/25 bg-surface px-3 text-[12px] font-semibold text-coral hover:bg-coral-soft"><UserRoundMinus className="h-3.5 w-3.5" />Deactivate</button>}</div></td>
    </tr>)}</tbody>
  </table></div>;
}

function EmployeeForm({ form, editing, saving, onChange, onSubmit, onCancel }: { form: EmployeeFormState; editing: boolean; saving: boolean; onChange: (form: EmployeeFormState) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  function update<K extends keyof EmployeeFormState>(key: K, value: EmployeeFormState[K]) {
    onChange({ ...form, [key]: value });
  }

  function updateAvailability(index: number, patch: Partial<Availability>) {
    onChange({ ...form, availability: form.availability.map((window, itemIndex) => itemIndex === index ? { ...window, ...patch } : window) });
  }

  return <form onSubmit={onSubmit} className="rounded-xl border border-brand/25 bg-surface p-5 shadow-soft">
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-[17px] font-bold tracking-tight text-ink">{editing ? 'Edit team member' : 'Add team member'}</h2><p className="mt-1 text-[12px] text-muted">Keep this employee’s work limits and availability up to date.</p></div><button type="button" aria-label="Close employee form" onClick={onCancel} className="rounded-lg p-1 text-muted hover:bg-surface-soft"><X className="h-5 w-5" /></button></div>
    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
      <TextField label="Name" value={form.name} onChange={(value) => update('name', value)} required />
      <TextField label="Role" value={form.role} onChange={(value) => update('role', value)} required />
      <TextField label="Skills" hint="Comma-separated" value={form.skills} onChange={(value) => update('skills', value)} />
      <TextField label="Hourly pay" type="number" min="0" step="0.01" value={form.hourly_pay} onChange={(value) => update('hourly_pay', value)} required />
      <TextField label="Maximum weekly hours" type="number" min="0.1" max="168" step="0.5" value={form.max_weekly_hours} onChange={(value) => update('max_weekly_hours', value)} required />
      <label className="text-[12px] font-semibold text-ink-2">Status<select value={form.status} onChange={(event) => update('status', event.target.value as EmployeeFormState['status'])} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 font-normal text-ink"><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
    </div>
    <div className="mt-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-[13px] font-bold text-ink">Availability windows</h3><p className="mt-1 text-[11px] text-muted">Leave this empty for open availability. Windows must not overlap on a day.</p></div><SecondaryButton onClick={() => onChange({ ...form, availability: [...form.availability, { day_of_week: 0, start_time: '09:00:00', end_time: '17:00:00', preferred_shift_ids: [] }] })}><Plus className="h-3.5 w-3.5" />Add window</SecondaryButton></div>
      {form.availability.length === 0 ? <p className="mt-3 rounded-lg bg-surface-muted p-3 text-[12px] text-muted">No explicit windows. The optimizer will treat this employee as open availability.</p> : <div className="mt-3 space-y-2">{form.availability.map((window, index) => <div key={`${index}-${window.day_of_week}`} className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 rounded-lg bg-surface-muted p-3">
        <label className="text-[11px] font-semibold text-ink-2">Day<select value={window.day_of_week} onChange={(event) => updateAvailability(index, { day_of_week: Number(event.target.value) })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[12px] font-normal text-ink">{DAY_NAMES.map((day, dayIndex) => <option value={dayIndex} key={day}>{day}</option>)}</select></label>
        <label className="text-[11px] font-semibold text-ink-2">Start<input type="time" value={window.start_time.slice(0, 5)} onChange={(event) => updateAvailability(index, { start_time: event.target.value })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[12px] font-normal text-ink" required /></label>
        <label className="text-[11px] font-semibold text-ink-2">End<input type="time" value={window.end_time.slice(0, 5)} onChange={(event) => updateAvailability(index, { end_time: event.target.value })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[12px] font-normal text-ink" required /></label>
        <button type="button" aria-label={`Remove availability window ${index + 1}`} onClick={() => onChange({ ...form, availability: form.availability.filter((_, itemIndex) => itemIndex !== index) })} className="mb-0.5 w-fit rounded-lg p-2 text-coral hover:bg-coral-soft"><X className="h-4 w-4" /></button>
      </div>)}</div>}
    </div>
    <div className="mt-6 flex justify-end gap-2"><SecondaryButton onClick={onCancel}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add member'}</PrimaryButton></div>
  </form>;
}

function TextField({ label, hint, value, onChange, type = 'text', min, max, step, required = false }: { label: string; hint?: string; value: string; onChange: (value: string) => void; type?: string; min?: string; max?: string; step?: string; required?: boolean }) {
  return <label className="text-[12px] font-semibold text-ink-2">{label}{hint && <span className="ml-1 text-[11px] font-normal text-muted">({hint})</span>}<input type={type} min={min} max={max} step={step} required={required} value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 font-normal text-ink" /></label>;
}

function formatMoney(value: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value);
}
