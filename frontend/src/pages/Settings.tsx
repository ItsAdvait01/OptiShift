import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Building2, Clock3, Save } from 'lucide-react';
import { friendlyErrorMessage, updateWorkspace } from '../api';
import { useWorkspace } from '../hooks';
import {
  Card,
  ErrorState,
  LoadingState,
  NoticeState,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
} from '../components/ui';
import type { Workspace, WorkspaceUpdate } from '../types';

type WorkspaceForm = Required<WorkspaceUpdate>;

function formFromWorkspace(workspace: Workspace): WorkspaceForm {
  return {
    name: workspace.name,
    location: workspace.location,
    timezone: workspace.timezone,
    currency: workspace.currency,
  };
}

export default function Settings() {
  const { workspace, loading, error, reload } = useWorkspace();
  const [draft, setDraft] = useState<WorkspaceForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (workspace) setDraft(formFromWorkspace(workspace));
  }, [workspace]);

  const dirty = workspace && draft
    ? JSON.stringify(draft) !== JSON.stringify(formFromWorkspace(workspace))
    : false;

  function updateField<K extends keyof WorkspaceForm>(field: K, value: WorkspaceForm[K]) {
    setDraft((current) => current ? { ...current, [field]: value } : current);
    setNotice(null);
    setSaveError(null);
  }

  function discard() {
    if (workspace) setDraft(formFromWorkspace(workspace));
    setNotice(null);
    setSaveError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    setNotice(null);
    try {
      const saved = await updateWorkspace({
        name: draft.name.trim(),
        location: draft.location.trim(),
        timezone: draft.timezone.trim(),
        currency: draft.currency.trim().toUpperCase(),
      });
      setDraft(formFromWorkspace(saved));
      setNotice('Workspace profile saved. Scheduling rules remain managed on the Rules page.');
      await reload();
    } catch (error: unknown) {
      setSaveError(friendlyErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex w-full flex-col gap-6" id="settings-content">
      <PageHeader
        eyebrow="Workspace configuration"
        title="Settings"
        subtitle="Keep your workspace identity, location, timezone, and currency up to date."
        actions={<><SecondaryButton onClick={discard} disabled={!dirty || saving}>Discard</SecondaryButton><PrimaryButton type="button" disabled={!draft || !dirty || saving} onClick={() => (document.getElementById('workspace-settings-form') as HTMLFormElement | null)?.requestSubmit()}><Save className="h-4 w-4" />{saving ? 'Saving…' : 'Save changes'}</PrimaryButton></>}
      />

      {loading && <LoadingState message="Loading workspace settings…" />}
      {error && <ErrorState title="Could not load workspace settings" body={error} retry={<SecondaryButton onClick={() => void reload()}>Retry</SecondaryButton>} />}
      {saveError && <ErrorState title="Could not save workspace settings" body={saveError} />}
      {notice && <NoticeState tone="success" title="Saved" body={notice} />}

      {draft && !loading && !error && <form id="workspace-settings-form" onSubmit={save} className="flex flex-col gap-6">
        <Card className="p-[19px]">
          <div className="flex items-start gap-3 border-b border-line pb-4"><span className="rounded-lg bg-brand-soft p-2 text-on-brand-soft"><Building2 className="h-5 w-5" /></span><div><h2 className="text-[17px] font-bold tracking-tight text-ink">Workspace profile</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">The profile used throughout this workspace.</p></div></div>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Workspace name" value={draft.name} onChange={(value) => updateField('name', value)} required />
            <Field label="Location" value={draft.location} onChange={(value) => updateField('location', value)} required />
            <Field label="Timezone" value={draft.timezone} onChange={(value) => updateField('timezone', value)} hint="IANA timezone, for example Asia/Kolkata" required />
            <Field label="Currency" value={draft.currency} onChange={(value) => updateField('currency', value.toUpperCase())} hint="Three-letter code" maxLength={3} required />
          </div>
          {workspace && <p className="mt-5 break-words border-t border-line pt-4 text-[10px] text-muted">Last updated {formatTimestamp(workspace.updated_at)} · Workspace ID {workspace.id}</p>}
        </Card>

        <Card className="bg-surface-muted p-[19px]">
          <div className="flex items-start gap-3"><span className="rounded-lg bg-brand-pale p-2 text-brand"><Clock3 className="h-5 w-5" /></span><div><h2 className="text-[17px] font-bold tracking-tight text-ink">Where to manage scheduling behavior</h2><p className="mt-1 text-[12px] leading-relaxed text-muted">Manage hour limits, rest, overtime, and optimization priorities on the Rules page. Update team availability from My Team.</p></div></div>
        </Card>
      </form>}
    </main>
  );
}

function Field({ label, hint, value, onChange, required = false, maxLength }: { label: string; hint?: string; value: string; onChange: (value: string) => void; required?: boolean; maxLength?: number }) {
  return <label className="text-[12px] font-semibold text-ink-2">{label}{hint && <span className="ml-1 text-[11px] font-normal text-muted">({hint})</span>}<input value={value} onChange={(event) => onChange(event.target.value)} required={required} maxLength={maxLength} className="mt-1 block h-10 w-full rounded-lg border border-line-strong bg-surface-muted px-3 font-normal text-ink" /></label>;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
