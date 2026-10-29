import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  createShiftTemplate,
  deactivateShiftTemplate,
  friendlyErrorMessage,
  getShiftTemplates,
  updateShiftTemplate,
} from '../api';
import {
  ErrorState,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from './ui';
import type { ShiftTemplate, ShiftTemplateCreate, ShiftTemplateUpdate } from '../types';

interface TemplateForm {
  name: string;
  start_time: string;
  end_time: string;
  required_role: string;
  min_employees: string;
  required_skills: string;
}

function emptyTemplateForm(): TemplateForm {
  return {
    name: '',
    start_time: '09:00',
    end_time: '17:00',
    required_role: '',
    min_employees: '1',
    required_skills: '',
  };
}

function templateToForm(template: ShiftTemplate): TemplateForm {
  return {
    name: template.name,
    start_time: template.start_time.slice(0, 5),
    end_time: template.end_time.slice(0, 5),
    required_role: template.required_role ?? '',
    min_employees: String(template.min_employees),
    required_skills: template.required_skills.join(', '),
  };
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

function formPayload(form: TemplateForm): ShiftTemplateCreate {
  return {
    name: form.name.trim(),
    start_time: normalizeTime(form.start_time),
    end_time: normalizeTime(form.end_time),
    required_role: form.required_role.trim() || null,
    min_employees: Number(form.min_employees),
    required_skills: form.required_skills.split(',').map((skill) => skill.trim()).filter(Boolean),
    active: true,
  };
}

export default function ShiftTemplateManagement({
  onChanged,
}: {
  onChanged: () => Promise<void>;
}) {
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [form, setForm] = useState<TemplateForm>(emptyTemplateForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingForm, setEditingForm] = useState<TemplateForm>(emptyTemplateForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTemplates(await getShiftTemplates());
    } catch (loadError: unknown) {
      setError(friendlyErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createShiftTemplate(formPayload(form));
      setForm(emptyTemplateForm());
      setNotice('Shift template created.');
      await Promise.all([load(), onChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveTemplate(templateId: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = formPayload(editingForm) as ShiftTemplateUpdate;
      await updateShiftTemplate(templateId, payload);
      setEditingId(null);
      setNotice('Shift template updated.');
      await Promise.all([load(), onChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function deactivateTemplate(template: ShiftTemplate) {
    if (!window.confirm(`Deactivate the ${template.name} template? Existing dated shifts will remain.`)) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await deactivateShiftTemplate(template.id);
      setNotice('Shift template deactivated. Existing dated shifts were preserved.');
      await Promise.all([load(), onChanged()]);
    } catch (saveError: unknown) {
      setError(friendlyErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="min-w-0 rounded-xl border border-line bg-surface p-[19px] shadow-soft" aria-label="Shift template management">
      <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-brand">Reusable demand</p>
          <h2 className="mt-2 text-[17px] font-bold tracking-tight text-ink">Shift templates</h2>
          <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-muted">Save common shift times and staffing defaults. Deactivating a template does not change existing dated shifts.</p>
        </div>
        <SecondaryButton onClick={() => void load()} disabled={loading || saving}><RefreshCw className="h-4 w-4" />Refresh</SecondaryButton>
      </div>
      {error && <div className="mt-4"><ErrorState title="Could not save shift templates" body={error} retry={<SecondaryButton onClick={() => void load()}>Retry</SecondaryButton>} /></div>}
      {notice && <p role="status" className="mt-4 rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{notice}</p>}
      {loading ? <div className="mt-4"><LoadingState message="Loading shift templates…" /></div> : (
        <div className="mt-5 space-y-3">
          {templates.length === 0 && <p className="rounded-lg bg-surface-container-low p-4 text-sm text-on-surface-variant">No shift templates yet. Add a reusable pattern below.</p>}
          {templates.map((template) => (
            <div key={template.id} className="rounded-lg border border-line border-l-[3px] border-l-brand bg-surface-muted p-3">
              {editingId === template.id ? (
                <TemplateEditor form={editingForm} setForm={setEditingForm} saving={saving} onSave={() => void saveTemplate(template.id)} onCancel={() => setEditingId(null)} />
              ) : (
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-[13px] font-bold text-ink">{template.name}</p>
                    <p className="tnum mt-1 text-[11px] text-ink-2">{template.start_time.slice(0, 5)}–{template.end_time.slice(0, 5)} · {template.required_role || 'Any role'} · minimum {template.min_employees}</p>
                    <p className="mt-1 text-[11px] text-muted">{template.required_skills.length ? `Skills: ${template.required_skills.join(', ')}` : 'No required skills'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={template.active ? 'success' : 'neutral'}>{template.active ? 'Active' : 'Inactive'}</StatusBadge>
                    <button type="button" className="rounded-md p-2 text-on-surface-variant hover:bg-surface-container-low" aria-label={`Edit ${template.name}`} onClick={() => { setEditingId(template.id); setEditingForm(templateToForm(template)); }}><Pencil className="h-4 w-4" /></button>
                    {template.active && <button type="button" className="rounded-md p-2 text-on-surface-variant hover:bg-error-container hover:text-on-error-container" aria-label={`Deactivate ${template.name}`} onClick={() => void deactivateTemplate(template)}><Trash2 className="h-4 w-4" /></button>}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <form onSubmit={addTemplate} className="mt-5 rounded-lg border border-line bg-surface-muted p-4">
        <h3 className="text-[13px] font-bold text-ink">New shift template</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Template name" value={form.name} onChange={(value) => setForm({ ...form, name: value })} required />
          <Field label="Start" type="time" value={form.start_time} onChange={(value) => setForm({ ...form, start_time: value })} required />
          <Field label="End" type="time" value={form.end_time} onChange={(value) => setForm({ ...form, end_time: value })} required />
          <Field label="Template required role" value={form.required_role} onChange={(value) => setForm({ ...form, required_role: value })} placeholder="Optional" />
          <Field label="Template minimum staff" type="number" min="0" step="1" value={form.min_employees} onChange={(value) => setForm({ ...form, min_employees: value })} required />
          <Field label="Template required skills" value={form.required_skills} onChange={(value) => setForm({ ...form, required_skills: value })} placeholder="Comma-separated" />
        </div>
        <div className="mt-4 flex justify-end"><PrimaryButton type="submit" disabled={saving || !form.name}>{saving ? 'Saving…' : <><Plus className="h-4 w-4" />Add template</>}</PrimaryButton></div>
      </form>
    </section>
  );
}

function TemplateEditor({ form, setForm, saving, onSave, onCancel }: { form: TemplateForm; setForm: (form: TemplateForm) => void; saving: boolean; onSave: () => void; onCancel: () => void }) {
  return <div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <Field label="Template name" value={form.name} onChange={(value) => setForm({ ...form, name: value })} required />
      <Field label="Start" type="time" value={form.start_time} onChange={(value) => setForm({ ...form, start_time: value })} required />
      <Field label="End" type="time" value={form.end_time} onChange={(value) => setForm({ ...form, end_time: value })} required />
      <Field label="Template required role" value={form.required_role} onChange={(value) => setForm({ ...form, required_role: value })} placeholder="Optional" />
      <Field label="Template minimum staff" type="number" min="0" step="1" value={form.min_employees} onChange={(value) => setForm({ ...form, min_employees: value })} required />
      <Field label="Template required skills" value={form.required_skills} onChange={(value) => setForm({ ...form, required_skills: value })} placeholder="Comma-separated" />
    </div>
    <div className="mt-3 flex justify-end gap-2"><SecondaryButton onClick={onCancel} disabled={saving}>Cancel</SecondaryButton><PrimaryButton onClick={onSave} disabled={saving || !form.name}>{saving ? 'Saving…' : 'Save template'}</PrimaryButton></div>
  </div>;
}

function Field({ label, value, onChange, type = 'text', placeholder, min, step, required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string; min?: string; step?: string; required?: boolean }) {
  return <label className="text-[11px] font-semibold text-ink-2">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={min} step={step} required={required} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink" /></label>;
}
