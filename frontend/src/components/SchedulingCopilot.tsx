import { useEffect, useState } from 'react';
import { Check, LoaderCircle, MessageSquareText, Sparkles } from 'lucide-react';
import { confirmEmployeeImport, confirmSchedulingDirective, getTemporarySchedulingDirectives, interpretSchedulingCopilot, previewEmployeeImport, revokeSchedulingDirective } from '../api';
import type { CopilotInterpretation, EmployeeImportPreview, TemporarySchedulingDirective } from '../types';

export default function SchedulingCopilot({ onConfirmed }: { onConfirmed: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [interpretation, setInterpretation] = useState<CopilotInterpretation | null>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [directives, setDirectives] = useState<TemporarySchedulingDirective[]>([]);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<EmployeeImportPreview | null>(null);

  async function loadDirectives() {
    try {
      setDirectives(await getTemporarySchedulingDirectives());
    } catch {
      // The interpretation workflow remains usable if the optional list fails.
    }
  }

  useEffect(() => {
    void loadDirectives();
  }, []);

  async function interpret() {
    if (text.trim().length < 3) return;
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      setInterpretation(await interpretSchedulingCopilot(text));
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not interpret that instruction.');
    } finally {
      setWorking(false);
    }
  }

  async function confirm() {
    if (!interpretation?.directive) return;
    setWorking(true);
    setError(null);
    try {
      await confirmSchedulingDirective(interpretation.source_text, interpretation.directive);
      await onConfirmed();
      await loadDirectives();
      setNotice('Temporary rule confirmed. Build a new schedule to apply it.');
      setInterpretation(null);
      setText('');
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not confirm that rule.');
    } finally {
      setWorking(false);
    }
  }

  async function revoke(id: string) {
    setWorking(true);
    setError(null);
    try {
      await revokeSchedulingDirective(id);
      await loadDirectives();
      await onConfirmed();
      setNotice('Temporary rule revoked. Build again to remove its effect from the schedule.');
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not revoke that rule.');
    } finally {
      setWorking(false);
    }
  }

  async function previewImport() {
    if (!importText.trim()) return;
    setWorking(true);
    setError(null);
    try {
      setImportPreview(await previewEmployeeImport(importText, 'pasted-workforce-data.csv'));
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not preview the workforce import.');
    } finally {
      setWorking(false);
    }
  }

  async function confirmImport() {
    if (!importPreview?.rows.length) return;
    setWorking(true);
    setError(null);
    try {
      const result = await confirmEmployeeImport(importPreview.rows, importPreview.source_name ?? undefined);
      await onConfirmed();
      setImportPreview(null);
      setImportText('');
      setNotice(`${result.count} employee(s) imported. Review availability before building a schedule.`);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'Could not confirm the workforce import.');
    } finally {
      setWorking(false);
    }
  }

  return <section aria-label="Scheduling Co-pilot" className="op-panel p-[18px]">
    <div className="flex items-start gap-3"><span className="rounded-lg bg-brand-pale p-2 text-brand"><MessageSquareText className="h-5 w-5" /></span><div><p className="op-eyebrow">Scheduling Co-pilot</p><h2 className="mt-1 text-[17px] font-bold tracking-tight">Describe a temporary rule</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">Use natural language. OptiShift will interpret the request, show the exact date range and effect, and wait for your confirmation before saving it.</p></div></div>
    <div className="mt-4 flex flex-col gap-2 sm:flex-row"><textarea aria-label="Scheduling Co-pilot instruction" value={text} onChange={(event) => setText(event.currentTarget.value)} placeholder="Example: No overtime this week" rows={2} className="min-h-16 flex-1 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand" /><button type="button" onClick={() => void interpret()} disabled={working || text.trim().length < 3} className="op-primary self-start sm:self-stretch">{working ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Interpret</button></div>
    <p className="mt-2 text-[11px] text-muted">Supported first slice: overtime, maximum daily hours, minimum rest, and daily shift-count limits with a date or week scope.</p>
    {error && <p role="alert" className="mt-3 rounded-lg bg-error-container p-3 text-xs text-on-error-container">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-lg bg-secondary-container p-3 text-xs text-on-secondary-container">{notice}</p>}
    {interpretation && <div className={`mt-4 rounded-lg border p-4 ${interpretation.status === 'ready' ? 'border-brand-soft bg-brand-pale' : 'border-warning/25 bg-warning-soft'}`}><p className="text-sm font-semibold text-ink">{interpretation.summary}</p>{interpretation.explanation.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-ink-2">{interpretation.explanation.map((item) => <li key={item}>{item}</li>)}</ul>}{interpretation.clarification && <p className="mt-3 text-xs font-semibold text-warning">{interpretation.clarification}</p>}{interpretation.directive && <button type="button" onClick={() => void confirm()} disabled={working} className="op-primary mt-3">{working ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Confirm temporary rule</button>}</div>}
    {directives.length > 0 && <div className="mt-4 border-t border-line pt-4"><h3 className="text-xs font-bold uppercase tracking-wide text-primary">Active temporary rules</h3><ul className="mt-2 space-y-2">{directives.map((directive) => <li key={directive.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low p-3 text-xs"><span><strong>{directive.summary}</strong><span className="ml-2 text-muted">{directive.start_date} → {directive.end_date}</span></span><button type="button" onClick={() => void revoke(directive.id)} disabled={working} className="font-semibold text-primary underline">Revoke</button></li>)}</ul></div>}
    <div className="mt-4 border-t border-line pt-4"><h3 className="text-xs font-bold uppercase tracking-wide text-primary">Import workforce data</h3><p className="mt-1 text-xs text-muted">Paste CSV or TSV from a spreadsheet. Preview first; nothing is added until you confirm the reviewed rows.</p><textarea aria-label="Workforce CSV import" value={importText} onChange={(event) => setImportText(event.currentTarget.value)} placeholder="name,role,hourly_pay,max_weekly_hours,skills,availability\nRahul,Barista,20,40,barista;cashier,Mon 09:00-17:00;Tue 09:00-17:00" rows={4} className="mt-3 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-brand" /><button type="button" onClick={() => void previewImport()} disabled={working || !importText.trim()} className="op-secondary mt-2">{working ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Preview import</button></div>
    {importPreview && <div className={`mt-4 rounded-lg border p-4 ${importPreview.status === 'invalid' ? 'border-error/25 bg-error-container' : 'border-brand-soft bg-brand-pale'}`}><p className="text-sm font-semibold text-ink">{importPreview.summary}</p>{importPreview.warnings.map((warning) => <p key={warning} className="mt-2 text-xs text-warning">{warning}</p>)}{importPreview.row_errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-error">{importPreview.row_errors.map((item) => <li key={item}>{item}</li>)}</ul>}{importPreview.rows.length > 0 && <><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-1">Name</th><th className="p-1">Role</th><th className="p-1">Pay</th><th className="p-1">Availability</th></tr></thead><tbody>{importPreview.rows.map((row) => <tr key={`${row.name}-${row.role}`} className="border-t border-line"><td className="p-1 font-semibold">{row.name}</td><td className="p-1">{row.role}</td><td className="p-1">{row.hourly_pay}</td><td className="p-1">{row.availability.length ? `${row.availability.length} window(s)` : 'Unrestricted'}</td></tr>)}</tbody></table></div><button type="button" onClick={() => void confirmImport()} disabled={working || importPreview.status === 'invalid'} className="op-primary mt-3"><Check className="h-4 w-4" />Confirm {importPreview.rows.length} employee(s)</button></>}</div>}
  </section>;
}
