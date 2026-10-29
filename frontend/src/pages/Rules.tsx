import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, LoaderCircle, RotateCcw, Save } from 'lucide-react';
import { getCurrentSchedule, getSchedulingRules, updateSchedulingRules } from '../api';
import { LoadingState, PageHeader, PrimaryButton, SecondaryButton } from '../components/ui';
import type { SchedulingRules } from '../types';

export default function Rules() {
  const [saved, setSaved] = useState<SchedulingRules | null>(null);
  const [draft, setDraft] = useState<SchedulingRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scheduleStale, setScheduleStale] = useState(false);
  const hasChanges = Boolean(saved && draft && JSON.stringify(saved) !== JSON.stringify(draft));

  const loadRules = useCallback(async () => {
    try {
      const rules = await getSchedulingRules();
      setSaved(rules);
      setDraft(rules);
    } catch (reason: unknown) {
      setError(errorText(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  function change<K extends keyof SchedulingRules>(key: K, value: SchedulingRules[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
    setNotice(null);
  }

  function changeWeight(key: keyof SchedulingRules['weights'], value: number) {
    setDraft((current) => current ? { ...current, weights: { ...current.weights, [key]: value } } : current);
    setNotice(null);
  }

  async function save() {
    if (!draft || !hasChanges) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await updateSchedulingRules(draft);
      setSaved(result);
      setDraft(result);
      const schedule = await getCurrentSchedule().catch(() => null);
      setScheduleStale(Boolean(schedule?.is_stale));
      setNotice('Rules saved. The backend will apply these settings to the next schedule optimization.');
    } catch (reason: unknown) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (!saved) return;
    setDraft(saved);
    setNotice('Unsaved changes discarded.');
    setError(null);
  }

  if (loading) return <LoadingState message="Loading saved scheduling rules…" />;
  if (!draft || !saved) return <section className="rounded-xl border border-line bg-surface p-6 shadow-soft"><PageHeader title="Rules" /><div role="alert" className="mt-4 rounded-lg bg-coral-soft p-4 text-sm text-on-coral-soft">{error ?? 'Scheduling rules are unavailable.'}<button type="button" onClick={() => { setLoading(true); setError(null); void loadRules(); }} className="ml-3 underline">Retry</button></div></section>;

  return (
    <main className="flex w-full flex-col gap-6 pb-6">
      <PageHeader eyebrow="Workspace configuration" title="Scheduling Rules" subtitle="Configure the constraints and priorities the backend optimizer uses for future schedules."
        actions={<><SecondaryButton onClick={discard} disabled={!hasChanges || saving}><RotateCcw className="h-4 w-4" />Discard changes</SecondaryButton><PrimaryButton onClick={save} disabled={!hasChanges || saving}>{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? 'Saving…' : 'Save rules'}</PrimaryButton></>} />

      <section className="rounded-xl border border-brand-soft bg-brand-pale p-[18px] text-[13px] text-ink"><h2 className="font-bold">How custom rules affect schedules</h2><p className="mt-1 leading-relaxed text-ink-2">Hours, rest, shift-count limits, overtime policy, and supported objective weights are persisted by the backend. Saving changes does not generate or edit a schedule; the optimizer uses the saved profile on its next run.</p></section>

      {error && <div role="alert" className="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{error}</div>}
      {notice && <div role="status" className="rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{notice}</div>}
      {scheduleStale && <div role="status" className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning-soft p-3 text-[13px] text-warning"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>These changes make the saved schedule stale. Generate a new schedule before treating it as current.</span></div>}

      <div className="grid grid-cols-1 items-start gap-space-lg lg:grid-cols-5">
        <div className="flex flex-col gap-space-lg lg:col-span-3">
          <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft">
            <div className="mb-5"><h2 className="text-[17px] font-bold tracking-tight text-ink">Working-hour constraints</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">Hard limits are enforced by the optimizer and checked independently after solving.</p></div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <NumberField label="Normal weekly hours cap" help="Workspace-level normal limit; individual employee caps can be lower." value={draft.default_max_weekly_hours} min={1} max={168} step={1} suffix="hours / week" onChange={(value) => change('default_max_weekly_hours', value)} />
              <NumberField label="Maximum shift length" help="Longest single shift an employee may be assigned." value={draft.max_hours_per_day} min={1} max={24} step={0.5} suffix="hours / day" onChange={(value) => change('max_hours_per_day', value)} />
              <NumberField label="Minimum rest between shifts" help="Minimum gap between the end of one shift and the next start." value={draft.minimum_rest_hours} min={0} max={168} step={0.5} suffix="hours rest" onChange={(value) => change('minimum_rest_hours', value)} />
              <NumberField label="Shifts per employee per day" help="Maximum number of separate shifts assigned to one employee on a day." value={draft.max_shifts_per_day} min={1} max={24} step={1} suffix="shifts / day" onChange={(value) => change('max_shifts_per_day', value)} />
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft">
            <div className="mb-4"><h2 className="text-[17px] font-bold tracking-tight text-ink">Overtime policy</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">The optimizer respects the selected policy when checking weekly hours.</p></div>
            <div className="space-y-3">
              <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${draft.allow_overtime ? 'border-outline-variant' : 'border-primary bg-secondary-container/40'}`}><input type="radio" name="overtime" checked={!draft.allow_overtime} onChange={() => change('allow_overtime', false)} className="mt-1 accent-primary" /><span><span className="block text-sm font-semibold text-on-surface">Avoid overtime</span><span className="mt-1 block text-xs text-on-surface-variant">Keep assignments within the normal weekly cap whenever possible.</span></span></label>
              <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${draft.allow_overtime ? 'border-primary bg-secondary-container/40' : 'border-outline-variant'}`}><input type="radio" name="overtime" checked={draft.allow_overtime} onChange={() => change('allow_overtime', true)} className="mt-1 accent-primary" /><span><span className="block text-sm font-semibold text-on-surface">Allow limited overtime</span><span className="mt-1 block text-xs text-on-surface-variant">Backend permits up to 4 additional hours per week when needed for feasibility.</span></span></label>
            </div>
          </section>
        </div>

        <section className="rounded-xl border border-line bg-surface p-[19px] shadow-soft lg:col-span-2">
          <div className="mb-5"><h2 className="text-[17px] font-bold tracking-tight text-ink">Optimization priorities</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">Set relative weights for supported soft goals. Hard constraints remain mandatory.</p></div>
          <div className="space-y-5">
            <WeightField label="Labor cost" value={draft.weights.labor_cost} description="Prefer lower total labor cost." onChange={(value) => changeWeight('labor_cost', value)} />
            <WeightField label="Extra hours" value={draft.weights.extra_hours} description="Penalize hours above normal weekly limits." onChange={(value) => changeWeight('extra_hours', value)} />
            <WeightField label="Workload balance" value={draft.weights.balance} description="Prefer a more even distribution of assigned hours." onChange={(value) => changeWeight('balance', value)} />
          </div>
          <p className="mt-5 rounded-lg bg-surface-container-low p-3 text-xs text-on-surface-variant">Weights are relative priorities, not percentages. A value of 0 disables that soft objective; hard constraints cannot be disabled here.</p>
          <div className="mt-5 border-t border-outline-variant/30 pt-4"><h3 className="text-sm font-semibold text-on-surface">Saved with this profile</h3><p className="mt-1 text-xs text-on-surface-variant">{draft.honor_preferences ? 'Preference-related settings are preserved.' : 'Preference-related settings are disabled.'} Weekend rotation setting is preserved, but is not presented as an active optimizer control.</p><p className="mt-3 flex items-center gap-1 text-xs text-secondary"><Check className="h-3.5 w-3.5" />Changes require an explicit save.</p></div>
        </section>
      </div>
    </main>
  );
}

function NumberField({ label, help, value, min, max, step, suffix, onChange }: { label: string; help: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (value: number) => void }) {
  return <label className="block rounded-lg border border-line bg-surface-muted p-4"><span className="block text-[13px] font-bold text-ink">{label}</span><span className="mt-1 block min-h-9 text-[11px] leading-relaxed text-muted">{help}</span><span className="mt-3 flex items-center gap-2"><input aria-label={label} type="number" min={min} max={max} step={step} value={value} onChange={(event) => onChange(event.currentTarget.value === '' ? min : Number(event.currentTarget.value))} className="tnum w-24 rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-[13px] font-semibold text-ink" /><span className="text-[11px] text-muted">{suffix}</span></span></label>;
}

function WeightField({ label, description, value, onChange }: { label: string; description: string; value: number; onChange: (value: number) => void }) {
  return <label className="block"><span className="block text-sm font-semibold text-on-surface">{label}</span><span className="mt-1 block text-xs text-on-surface-variant">{description}</span><span className="mt-2 flex items-center gap-2"><input aria-label={`${label} weight`} type="number" min="0" step="0.1" value={value} onChange={(event) => onChange(event.currentTarget.value === '' ? 0 : Number(event.currentTarget.value))} className="w-24 rounded-md border border-outline-variant bg-surface-container-lowest px-2 py-1.5 text-sm font-semibold text-on-surface" /><span className="text-xs text-on-surface-variant">relative weight</span></span></label>;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}
