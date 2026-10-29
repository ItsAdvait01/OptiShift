import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  createShift,
  createStaffingRequirement,
  deleteShift,
  deleteStaffingRequirement,
  friendlyErrorMessage,
  getShiftTemplates,
  getShifts,
  getStaffingRequirements,
  updateShift,
  updateStaffingRequirement,
} from '../api';
import { toDateStr } from '../schedule';
import {
  ErrorState,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
} from './ui';
import ShiftTemplateManagement from './ShiftTemplateManagement';
import type {
  Shift,
  ShiftTemplate,
  StaffingRequirement,
} from '../types';

interface DemandForm {
  template_id: string;
  name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  required_role: string;
  min_employees: string;
  required_skills: string;
}

interface RequirementForm {
  min_employees: string;
  required_skills: string;
  minimum_roles: string;
  minimum_skills: string;
}

function initialForm(): DemandForm {
  return {
    template_id: '',
    name: '',
    shift_date: toDateStr(new Date()),
    start_time: '09:00',
    end_time: '17:00',
    required_role: '',
    min_employees: '1',
    required_skills: '',
  };
}

function shiftForm(shift: Shift): DemandForm {
  return {
    template_id: shift.template_id ?? '',
    name: shift.name,
    shift_date: shift.shift_date,
    start_time: shift.start_time.slice(0, 5),
    end_time: shift.end_time.slice(0, 5),
    required_role: shift.required_role ?? '',
    min_employees: '1',
    required_skills: '',
  };
}

function requirementForm(requirement: StaffingRequirement): RequirementForm {
  return {
    min_employees: String(requirement.min_employees),
    required_skills: requirement.required_skills.join(', '),
    minimum_roles: formatCounts(requirement.minimum_roles),
    minimum_skills: formatCounts(requirement.minimum_skills),
  };
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

function parseSkills(value: string): string[] {
  return value.split(',').map((skill) => skill.trim()).filter(Boolean);
}

function parseCounts(value: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const part of value.split(',').map((item) => item.trim()).filter(Boolean)) {
    const separator = part.lastIndexOf(':');
    const name = separator >= 0 ? part.slice(0, separator).trim() : part.trim();
    const countText = separator >= 0 ? part.slice(separator + 1).trim() : '';
    const count = Number(countText);
    if (!name || !Number.isInteger(count) || count < 1) {
      throw new Error('Use comma-separated name:count values, for example Barista:1.');
    }
    result[name] = count;
  }
  return result;
}

function formatCounts(counts: Record<string, number>): string {
  return Object.entries(counts).map(([name, count]) => `${name}:${count}`).join(', ');
}

export default function ScheduleDemandSetup({ onDemandChanged }: { onDemandChanged: () => Promise<void> }) {
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [requirements, setRequirements] = useState<StaffingRequirement[]>([]);
  const [form, setForm] = useState<DemandForm>(initialForm);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [editingShiftForm, setEditingShiftForm] = useState<DemandForm>(initialForm);
  const [editingRequirementId, setEditingRequirementId] = useState<string | null>(null);
  const [editingRequirementForm, setEditingRequirementForm] = useState<RequirementForm>({ min_employees: '1', required_skills: '', minimum_roles: '', minimum_skills: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [templateList, shiftList, requirementList] = await Promise.all([
        getShiftTemplates(),
        getShifts(),
        getStaffingRequirements(),
      ]);
      setTemplates(templateList);
      setShifts(shiftList);
      setRequirements(requirementList);
    } catch (loadError: unknown) {
      setError(friendlyErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeTemplates = useMemo(() => templates.filter((template) => template.active), [templates]);
  const requirementByShift = useMemo(() => new Map(requirements.map((requirement) => [requirement.shift_id, requirement])), [requirements]);

  function applyTemplate(templateId: string, current: DemandForm): DemandForm {
    const template = activeTemplates.find((item) => item.id === templateId);
    if (!template) return { ...current, template_id: '' };
    return {
      ...current,
      template_id: template.id,
      name: template.name,
      start_time: template.start_time.slice(0, 5),
      end_time: template.end_time.slice(0, 5),
      required_role: template.required_role ?? '',
      min_employees: String(template.min_employees),
      required_skills: template.required_skills.join(', '),
    };
  }

  async function addDemand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    let createdShift: Shift | null = null;
    let requirementCreated = false;
    try {
      const payload = {
        ...(form.template_id ? { template_id: form.template_id } : {}),
        name: form.name.trim(),
        shift_date: form.shift_date,
        start_time: normalizeTime(form.start_time),
        end_time: normalizeTime(form.end_time),
        required_role: form.required_role.trim() || null,
      };
      createdShift = await createShift(payload);
      if (!form.template_id) {
        await createStaffingRequirement({
          shift_id: createdShift.id,
          min_employees: Number(form.min_employees),
          required_skills: parseSkills(form.required_skills),
          minimum_roles: {},
          minimum_skills: {},
        });
      }
      requirementCreated = true;
      setForm(initialForm());
      setNotice('Dated shift and staffing requirement added. You can build the schedule now.');
      await Promise.all([load(), onDemandChanged()]);
    } catch (saveError: unknown) {
      if (createdShift && !requirementCreated) {
        try {
          await deleteShift(createdShift.id);
        } catch {
          // Preserve the original error; reload will expose any failed rollback.
        }
      }
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveShift(shiftId: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateShift(shiftId, {
        template_id: editingShiftForm.template_id || null,
        name: editingShiftForm.name.trim(),
        shift_date: editingShiftForm.shift_date,
        start_time: normalizeTime(editingShiftForm.start_time),
        end_time: normalizeTime(editingShiftForm.end_time),
        required_role: editingShiftForm.required_role.trim() || null,
      });
      setEditingShiftId(null);
      setNotice('Dated shift updated. The current schedule may now be stale.');
      await Promise.all([load(), onDemandChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function removeShift(shift: Shift) {
    if (!window.confirm(`Delete the ${shift.name} dated shift? Its staffing requirement will also be deleted.`)) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await deleteShift(shift.id);
      setNotice('Dated shift and its staffing requirement deleted.');
      await Promise.all([load(), onDemandChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveRequirement(requirementId: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const formValue = editingRequirementForm;
      await updateStaffingRequirement(requirementId, {
        min_employees: Number(formValue.min_employees),
        required_skills: parseSkills(formValue.required_skills),
        minimum_roles: parseCounts(formValue.minimum_roles),
        minimum_skills: parseCounts(formValue.minimum_skills),
      });
      setEditingRequirementId(null);
      setNotice('Staffing requirement updated. The current schedule may now be stale.');
      await Promise.all([load(), onDemandChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function removeRequirement(requirement: StaffingRequirement) {
    if (!window.confirm('Delete this staffing requirement? The dated shift will remain without demand.')) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await deleteStaffingRequirement(requirement.id);
      setNotice('Staffing requirement deleted.');
      await Promise.all([load(), onDemandChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  return <div className="space-y-6">
    <ShiftTemplateManagement onChanged={onDemandChanged} />
    <section className="min-w-0 rounded-xl border border-line bg-surface p-[19px] shadow-soft" aria-label="Schedule demand setup">
      <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-brand">Workspace inputs</p>
          <h2 className="mt-2 text-[17px] font-bold tracking-tight text-ink">Manage dated shifts and staffing needs</h2>
          <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-muted">These backend-owned demand records drive optimization. Changes preserve the last valid schedule but mark it stale until rebuilt.</p>
        </div>
        <SecondaryButton onClick={() => void load()} disabled={loading || saving}><RefreshCw className="h-4 w-4" />Refresh</SecondaryButton>
      </div>
      {error && <div className="mt-4"><ErrorState title="Could not load schedule inputs" body={error} retry={<SecondaryButton onClick={() => void load()}>Retry</SecondaryButton>} /></div>}
      {notice && <p role="status" className="mt-4 rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{notice}</p>}
      {loading ? <div className="mt-4"><LoadingState message="Loading dated shifts and staffing needs…" /></div> : <>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-[12px]">
            <thead><tr className="border-b border-line bg-surface-muted text-[10px] uppercase tracking-[.08em] text-muted"><th className="px-3 py-3">Shift</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Time</th><th className="px-3 py-3">Staffing</th><th className="px-3 py-3">Role counts</th><th className="px-3 py-3">Skill counts</th><th className="px-3 py-3">Actions</th></tr></thead>
            <tbody className="divide-y divide-line">
              {shifts.slice().sort((left, right) => `${left.shift_date}${left.start_time}`.localeCompare(`${right.shift_date}${right.start_time}`)).map((shift) => {
                const requirement = requirementByShift.get(shift.id);
                return <tr key={shift.id} className="hover:bg-surface-muted">
                  <td className="px-3 py-3 font-medium text-on-surface">{shift.name}<span className="block text-xs text-on-surface-variant">{shift.required_role || 'Any role'}{shift.template_id ? ' · template' : ''}</span></td>
                  <td className="px-3 py-3 text-on-surface-variant">{shift.shift_date}</td>
                  <td className="px-3 py-3 text-on-surface-variant">{shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</td>
                  <td className="px-3 py-3 text-on-surface-variant">{requirement ? <><span className="block">{requirement.min_employees} staff</span><span className="text-xs">{requirement.required_skills.length ? requirement.required_skills.join(', ') : 'No required skills'}</span></> : 'No requirement'}</td>
                  <td className="px-3 py-3 text-on-surface-variant">{requirement && Object.keys(requirement.minimum_roles).length ? formatCounts(requirement.minimum_roles) : '—'}</td>
                  <td className="px-3 py-3 text-on-surface-variant">{requirement && Object.keys(requirement.minimum_skills).length ? formatCounts(requirement.minimum_skills) : '—'}</td>
                  <td className="px-3 py-3"><div className="flex items-center gap-1"><button type="button" className="rounded-md p-2 text-on-surface-variant hover:bg-surface-container-low" aria-label={`Edit ${shift.name}`} onClick={() => { setEditingShiftId(shift.id); setEditingShiftForm(shiftForm(shift)); }}><Pencil className="h-4 w-4" /></button>{requirement && <button type="button" className="rounded-md p-2 text-on-surface-variant hover:bg-surface-container-low" aria-label={`Edit staffing for ${shift.name}`} onClick={() => { setEditingRequirementId(requirement.id); setEditingRequirementForm(requirementForm(requirement)); }}><span className="text-xs font-semibold">Staff</span></button>}<button type="button" className="rounded-md p-2 text-on-surface-variant hover:bg-error-container hover:text-on-error-container" aria-label={`Delete ${shift.name}`} onClick={() => void removeShift(shift)}><Trash2 className="h-4 w-4" /></button></div></td>
                </tr>;
              })}
            </tbody>
          </table>
          {shifts.length === 0 && <p className="rounded-lg bg-surface-container-low p-4 text-sm text-on-surface-variant">No dated shifts yet. Add the first demand record below.</p>}
        </div>
        {editingShiftId && <InlineShiftEditor shift={shifts.find((shift) => shift.id === editingShiftId)} form={editingShiftForm} setForm={setEditingShiftForm} templates={activeTemplates} saving={saving} onSave={() => void saveShift(editingShiftId)} onCancel={() => setEditingShiftId(null)} />}
        {editingRequirementId && <InlineRequirementEditor form={editingRequirementForm} setForm={setEditingRequirementForm} saving={saving} onSave={() => void saveRequirement(editingRequirementId)} onCancel={() => setEditingRequirementId(null)} />}
        {requirements.filter((requirement) => !shifts.some((shift) => shift.id === requirement.shift_id)).map((requirement) => <div key={requirement.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/25 bg-warning-soft p-3 text-[12px] text-warning"><span>Orphaned staffing requirement {requirement.id} is not attached to a visible shift.</span><button type="button" className="font-semibold underline" onClick={() => void removeRequirement(requirement)}>Delete</button></div>)}
        <form onSubmit={addDemand} className="mt-5 rounded-lg border border-line bg-surface-muted p-4">
          <h3 className="text-[13px] font-bold text-ink">New dated shift</h3>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="text-[11px] font-semibold text-ink-2">Use template<select aria-label="Shift template" value={form.template_id} onChange={(event) => setForm(applyTemplate(event.target.value, form))} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink"><option value="">Custom dated shift</option>{activeTemplates.map((template) => <option key={template.id} value={template.id}>{template.name} · {template.start_time.slice(0, 5)}–{template.end_time.slice(0, 5)}</option>)}</select></label>
            <Field label="Shift name" value={form.name} onChange={(value) => setForm({ ...form, name: value })} required />
            <Field label="Date" type="date" value={form.shift_date} onChange={(value) => setForm({ ...form, shift_date: value })} required />
            <Field label="Start" type="time" value={form.start_time} onChange={(value) => setForm({ ...form, start_time: value })} required />
            <Field label="End" type="time" value={form.end_time} onChange={(value) => setForm({ ...form, end_time: value })} required />
            <Field label="Required role" value={form.required_role} onChange={(value) => setForm({ ...form, required_role: value })} placeholder="Optional" />
            {!form.template_id && <><Field label="Minimum staff" type="number" min="0" step="1" value={form.min_employees} onChange={(value) => setForm({ ...form, min_employees: value })} required /><Field label="Required skills" value={form.required_skills} onChange={(value) => setForm({ ...form, required_skills: value })} placeholder="Comma-separated" /></>}
          </div>
          <div className="mt-4 flex justify-end"><PrimaryButton type="submit" disabled={saving || !form.name || !form.shift_date}>{saving ? 'Adding…' : <><Plus className="h-4 w-4" />Add shift demand</>}</PrimaryButton></div>
        </form>
      </>}
    </section>
  </div>;
}

function InlineShiftEditor({ shift, form, setForm, templates, saving, onSave, onCancel }: { shift?: Shift; form: DemandForm; setForm: (form: DemandForm) => void; templates: ShiftTemplate[]; saving: boolean; onSave: () => void; onCancel: () => void }) {
  if (!shift) return null;
  return <div className="mt-4 rounded-lg border border-brand/25 bg-brand-pale p-4"><h3 className="text-[13px] font-bold text-ink">Edit {shift.name}</h3><div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3"><label className="text-[11px] font-semibold text-ink-2">Template<select aria-label="Edit shift template" value={form.template_id} onChange={(event) => setForm({ ...form, template_id: event.target.value })} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink"><option value="">Custom dated shift</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label><Field label="Edit shift name" value={form.name} onChange={(value) => setForm({ ...form, name: value })} required /><Field label="Edit date" type="date" value={form.shift_date} onChange={(value) => setForm({ ...form, shift_date: value })} required /><Field label="Edit start" type="time" value={form.start_time} onChange={(value) => setForm({ ...form, start_time: value })} required /><Field label="Edit end" type="time" value={form.end_time} onChange={(value) => setForm({ ...form, end_time: value })} required /><Field label="Edit required role" value={form.required_role} onChange={(value) => setForm({ ...form, required_role: value })} placeholder="Optional" /></div><div className="mt-3 flex justify-end gap-2"><SecondaryButton onClick={onCancel} disabled={saving}>Cancel</SecondaryButton><PrimaryButton onClick={onSave} disabled={saving || !form.name}>{saving ? 'Saving…' : 'Save shift'}</PrimaryButton></div></div>;
}

function InlineRequirementEditor({ form, setForm, saving, onSave, onCancel }: { form: RequirementForm; setForm: (form: RequirementForm) => void; saving: boolean; onSave: () => void; onCancel: () => void }) {
  return <div className="mt-4 rounded-lg border border-primary/30 bg-primary-fixed/20 p-4"><h3 className="text-sm font-semibold text-on-surface">Edit staffing requirement</h3><p className="mt-1 text-xs text-on-surface-variant">Use comma-separated name:count values for role and skill minimums, for example Barista:1.</p><div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"><Field label="Requirement minimum staff" type="number" min="0" step="1" value={form.min_employees} onChange={(value) => setForm({ ...form, min_employees: value })} required /><Field label="Requirement required skills" value={form.required_skills} onChange={(value) => setForm({ ...form, required_skills: value })} placeholder="Comma-separated" /><Field label="Minimum role counts" value={form.minimum_roles} onChange={(value) => setForm({ ...form, minimum_roles: value })} placeholder="Barista:1, Manager:1" /><Field label="Minimum skill counts" value={form.minimum_skills} onChange={(value) => setForm({ ...form, minimum_skills: value })} placeholder="opening:1" /></div><div className="mt-3 flex justify-end gap-2"><SecondaryButton onClick={onCancel} disabled={saving}>Cancel</SecondaryButton><PrimaryButton onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save staffing'}</PrimaryButton></div></div>;
}

function Field({ label, value, onChange, type = 'text', placeholder, min, step, required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string; min?: string; step?: string; required?: boolean }) {
  return <label className="text-[11px] font-semibold text-ink-2">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={min} step={step} required={required} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink" /></label>;
}
