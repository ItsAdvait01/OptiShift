import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ClipboardList, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  createTask,
  deleteTask,
  friendlyErrorMessage,
  getEmployees,
  getTasks,
  updateTask,
} from '../api';
import { ErrorState, LoadingState, PageHeader, PrimaryButton, SecondaryButton } from '../components/ui';
import type { Employee, Task, TaskCreate, TaskCriticality } from '../types';

interface TaskForm {
  title: string;
  task_date: string;
  start_time: string;
  end_time: string;
  employee_id: string;
  required_skills: string;
  criticality: TaskCriticality;
  priority: string;
  replacement_allowed: boolean;
}

function initialForm(): TaskForm {
  return {
    title: '',
    task_date: new Date().toISOString().slice(0, 10),
    start_time: '09:00',
    end_time: '10:00',
    employee_id: '',
    required_skills: '',
    criticality: 'medium',
    priority: '3',
    replacement_allowed: true,
  };
}

function formFromTask(task: Task): TaskForm {
  return {
    title: task.title,
    task_date: task.task_date,
    start_time: task.start_time.slice(0, 5),
    end_time: task.end_time.slice(0, 5),
    employee_id: task.employee_id ?? '',
    required_skills: task.required_skills.join(', '),
    criticality: task.criticality,
    priority: String(task.priority),
    replacement_allowed: task.replacement_allowed,
  };
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

function toPayload(form: TaskForm): TaskCreate {
  return {
    title: form.title.trim(),
    task_date: form.task_date,
    start_time: normalizeTime(form.start_time),
    end_time: normalizeTime(form.end_time),
    employee_id: form.employee_id || null,
    required_skills: form.required_skills.split(',').map((skill) => skill.trim()).filter(Boolean),
    criticality: form.criticality,
    priority: Number(form.priority),
    replacement_allowed: form.replacement_allowed,
  };
}

export default function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [form, setForm] = useState<TaskForm>(initialForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingForm, setEditingForm] = useState<TaskForm>(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskList, employeeList] = await Promise.all([getTasks(), getEmployees()]);
      setTasks(taskList);
      setEmployees(employeeList);
    } catch (loadError: unknown) {
      setError(friendlyErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createTask(toPayload(form));
      setForm(initialForm());
      setNotice('Operational task created.');
      await load();
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveTask(taskId: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateTask(taskId, toPayload(editingForm));
      setEditingId(null);
      setNotice('Operational task updated.');
      await load();
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function removeTask(task: Task) {
    if (!window.confirm(`Delete the ${task.title} task?`)) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await deleteTask(task.id);
      setNotice('Operational task deleted.');
      await load();
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  return <main className="flex w-full flex-col gap-6" id="tasks-view">
    <PageHeader eyebrow="Operational work" title="Tasks" subtitle="Track operational tasks that may be affected by leave. Tasks are records for impact analysis, not automatic solver assignments."
      actions={<SecondaryButton onClick={() => void load()} disabled={loading || saving}><RefreshCw className="h-4 w-4" />Refresh</SecondaryButton>} />
    {error && <ErrorState title="Could not load operational tasks" body={error} retry={<SecondaryButton onClick={() => void load()}>Retry</SecondaryButton>} />}
    {notice && <p role="status" className="rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{notice}</p>}
    {loading ? <LoadingState message="Loading operational tasks…" /> : <>
      <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-soft" aria-label="Operational task list">
        <div className="flex items-center gap-2 border-b border-line px-[19px] py-[18px]"><ClipboardList className="h-4 w-4 text-brand" /><h2 className="text-[17px] font-bold tracking-tight text-ink">Operational tasks</h2></div>
        {tasks.length === 0 ? <div className="m-4 rounded-lg bg-surface-muted p-6 text-center text-[13px] text-muted">No operational tasks yet. Add the first task below.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-[12px]">
          <thead><tr className="bg-surface-muted text-[10px] uppercase tracking-[.08em] text-muted"><th className="px-[18px] py-3">Task</th><th className="px-3 py-3">Window</th><th className="px-3 py-3">Owner</th><th className="px-3 py-3">Priority</th><th className="px-3 py-3">Replacement</th><th className="px-3 py-3">Actions</th></tr></thead>
          <tbody className="divide-y divide-line">{tasks.slice().sort((left, right) => `${left.task_date}${left.start_time}`.localeCompare(`${right.task_date}${right.start_time}`)).map((task) => <tr key={task.id} className="hover:bg-surface-muted">{editingId === task.id ? <td colSpan={6} className="bg-surface-muted p-4"><TaskEditor form={editingForm} setForm={setEditingForm} employees={employees} saving={saving} onSave={() => void saveTask(task.id)} onCancel={() => setEditingId(null)} /></td> : <>
            <td className="px-[18px] py-[14px]"><p className="text-[13px] font-bold text-ink">{task.title}</p><p className="mt-1 text-[10px] text-muted">{task.criticality} · skills: {task.required_skills.length ? task.required_skills.join(', ') : 'none'}</p></td>
            <td className="tnum px-3 py-[14px] text-ink-2">{task.task_date}<span className="mt-1 block text-[11px] text-muted">{task.start_time.slice(0, 5)}–{task.end_time.slice(0, 5)}</span></td>
            <td className="px-3 py-[14px] text-ink-2">{employees.find((employee) => employee.id === task.employee_id)?.name ?? 'Unassigned'}</td>
            <td className="tnum px-3 py-[14px] text-ink-2">{task.priority}</td><td className="px-3 py-[14px] text-ink-2">{task.replacement_allowed ? 'Allowed' : 'Not allowed'}</td>
            <td className="px-3 py-[14px]"><div className="flex items-center gap-1"><button type="button" aria-label={`Edit ${task.title}`} className="rounded-lg p-2 text-ink-2 hover:bg-surface-soft" onClick={() => { setEditingId(task.id); setEditingForm(formFromTask(task)); }}><Pencil className="h-4 w-4" /></button><button type="button" aria-label={`Delete ${task.title}`} className="rounded-lg p-2 text-coral hover:bg-coral-soft" onClick={() => void removeTask(task)}><Trash2 className="h-4 w-4" /></button></div></td>
          </>}</tr>)}</tbody>
        </table></div>}
      </section>
      <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft" aria-label="Create operational task"><h2 className="text-[17px] font-bold tracking-tight text-ink">New operational task</h2><form onSubmit={addTask} className="mt-4"><TaskEditor form={form} setForm={setForm} employees={employees} saving={saving} onSave={undefined} onCancel={undefined} submit /><div className="mt-4 flex justify-end"><PrimaryButton type="submit" disabled={saving || !form.title}>{saving ? 'Saving…' : <><Plus className="h-4 w-4" />Add task</>}</PrimaryButton></div></form></section>
    </>}
  </main>;
}

function TaskEditor({ form, setForm, employees, saving, onSave, onCancel, submit = false }: { form: TaskForm; setForm: (form: TaskForm) => void; employees: Employee[]; saving: boolean; onSave?: () => void; onCancel?: () => void; submit?: boolean }) {
  return <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
    <Field label={submit ? 'Task title' : 'Edit task title'} value={form.title} onChange={(value) => setForm({ ...form, title: value })} required />
    <Field label={submit ? 'Task date' : 'Edit task date'} type="date" value={form.task_date} onChange={(value) => setForm({ ...form, task_date: value })} required />
    <Field label={submit ? 'Start time' : 'Edit start time'} type="time" value={form.start_time} onChange={(value) => setForm({ ...form, start_time: value })} required />
    <Field label={submit ? 'End time' : 'Edit end time'} type="time" value={form.end_time} onChange={(value) => setForm({ ...form, end_time: value })} required />
    <label className="text-[11px] font-semibold text-ink-2">Assigned employee<select aria-label={submit ? 'Assigned employee' : 'Edit assigned employee'} value={form.employee_id} onChange={(event) => setForm({ ...form, employee_id: event.target.value })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface-muted px-2 text-[13px] font-normal text-ink"><option value="">Unassigned</option>{employees.filter((employee) => employee.status === 'active').map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
    <Field label={submit ? 'Required skills' : 'Edit required skills'} value={form.required_skills} onChange={(value) => setForm({ ...form, required_skills: value })} placeholder="Comma-separated" />
    <label className="text-[11px] font-semibold text-ink-2">Criticality<select aria-label={submit ? 'Criticality' : 'Edit criticality'} value={form.criticality} onChange={(event) => setForm({ ...form, criticality: event.target.value as TaskCriticality })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface-muted px-2 text-[13px] font-normal text-ink"><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
    <Field label={submit ? 'Priority (1–5)' : 'Edit priority (1–5)'} type="number" min="1" max="5" step="1" value={form.priority} onChange={(value) => setForm({ ...form, priority: value })} required />
    <label className="flex items-center gap-2 self-end pb-2 text-[11px] font-semibold text-ink-2"><input type="checkbox" className="accent-brand" checked={form.replacement_allowed} onChange={(event) => setForm({ ...form, replacement_allowed: event.target.checked })} />Replacement allowed</label>
    {!submit && <div className="md:col-span-3 flex justify-end gap-2"><SecondaryButton onClick={onCancel} disabled={saving}>Cancel</SecondaryButton><PrimaryButton onClick={onSave} disabled={saving || !form.title}>{saving ? 'Saving…' : 'Save task'}</PrimaryButton></div>}
  </div>;
}

function Field({ label, value, onChange, type = 'text', placeholder, min, max, step, required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string; min?: string; max?: string; step?: string; required?: boolean }) {
  return <label className="text-[11px] font-semibold text-ink-2">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={min} max={max} step={step} required={required} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface-muted px-2 text-[13px] font-normal text-ink" /></label>;
}
