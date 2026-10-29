import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link2, MailPlus, ShieldCheck, UserMinus, UserRoundCog } from 'lucide-react';
import {
  createWorkspaceInvitation,
  friendlyErrorMessage,
  getWorkspaceMembers,
  linkEmployeeAccount,
  revokeWorkspaceMember,
  unlinkEmployeeAccount,
  updateWorkspaceMemberRole,
} from '../api';
import {
  ErrorState,
  LoadingState,
  NoticeState,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from './ui';
import type { AuthMember, Employee, WorkspaceRole } from '../types';

export default function WorkspaceAccessPanel({
  employees,
  onEmployeesChanged,
}: {
  employees: Employee[];
  onEmployeesChanged: () => Promise<void>;
}) {
  const [members, setMembers] = useState<AuthMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'manager' | 'employee'>('employee');
  const [invitationToken, setInvitationToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMembers(await getWorkspaceMembers());
    } catch (loadError: unknown) {
      setError(friendlyErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const employeeMembers = useMemo(
    () => members.filter((member) => member.membership.role === 'employee' && member.membership.status === 'active'),
    [members],
  );

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setInvitationToken(null);
    try {
      const created = await createWorkspaceInvitation(email.trim(), inviteRole);
      setEmail('');
      setInvitationToken(created.invitation_token);
      setNotice(`Invitation created for ${created.invitation.email}.`);
      await loadMembers();
    } catch (inviteError: unknown) {
      setError(friendlyErrorMessage(inviteError));
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(member: AuthMember, role: WorkspaceRole) {
    if (role === member.membership.role) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateWorkspaceMemberRole(member.membership.id, role);
      await loadMembers();
      setNotice(`${member.user.email} is now a ${role}.`);
    } catch (roleError: unknown) {
      setError(friendlyErrorMessage(roleError));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(member: AuthMember) {
    if (!window.confirm(`Revoke ${member.user.email}'s workspace access?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await revokeWorkspaceMember(member.membership.id);
      await loadMembers();
      setNotice(`${member.user.email}'s access was revoked.`);
    } catch (revokeError: unknown) {
      setError(friendlyErrorMessage(revokeError));
    } finally {
      setBusy(false);
    }
  }

  async function link(employee: Employee, userId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await linkEmployeeAccount(employee.id, userId);
      await onEmployeesChanged();
      setNotice(`${employee.name} is now linked to that employee account.`);
    } catch (linkError: unknown) {
      setError(friendlyErrorMessage(linkError));
    } finally {
      setBusy(false);
    }
  }

  async function unlink(employee: Employee) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await unlinkEmployeeAccount(employee.id);
      await onEmployeesChanged();
      setNotice(`${employee.name}'s account link was removed.`);
    } catch (unlinkError: unknown) {
      setError(friendlyErrorMessage(unlinkError));
    } finally {
      setBusy(false);
    }
  }

  return <section className="min-w-0 rounded-xl border border-line bg-surface p-[19px] shadow-soft" aria-label="Workspace access">
    <div className="flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-start md:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-wider text-brand">Workspace access</p><h2 className="mt-2 text-[17px] font-bold tracking-tight text-ink">Members and employee accounts</h2><p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-muted">Invite managers and employees, control roles, and connect an employee account to one roster record for self-service.</p></div><span className="w-fit rounded-lg bg-brand-pale p-2 text-brand"><ShieldCheck className="h-5 w-5" /></span></div>
    {error && <div className="mt-4"><ErrorState title="Access action failed" body={error} retry={<SecondaryButton onClick={() => void loadMembers()}>Retry</SecondaryButton>} /></div>}
    {notice && <div className="mt-4"><NoticeState tone="success" title="Access updated" body={notice} /></div>}
    {invitationToken && <div className="mt-4 rounded-lg border border-info/25 bg-info-soft p-4 text-[12px] text-info"><p className="font-bold">Local invitation token</p><p className="mt-1">Copy this token into the invitation acceptance flow. A production deployment should deliver it through a secure email channel instead.</p><code className="mt-2 block break-all rounded-lg border border-line bg-surface p-2 text-[11px] text-ink">{invitationToken}</code></div>}
    <form onSubmit={invite} className="mt-5 rounded-lg border border-line bg-surface-muted p-4">
      <div className="flex items-center gap-2 text-[13px] font-bold text-ink"><MailPlus className="h-4 w-4 text-brand" />Invite a workspace member</div>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_180px_auto]">
        <label className="text-[11px] font-semibold text-ink-2">Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="person@example.com" className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-normal text-ink" /></label>
        <label className="text-[11px] font-semibold text-ink-2">Role<select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as 'manager' | 'employee')} className="mt-1 block h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px] font-normal text-ink"><option value="employee">Employee</option><option value="manager">Manager</option></select></label>
        <div className="flex items-end"><PrimaryButton type="submit" disabled={busy}><MailPlus className="h-4 w-4" />Invite</PrimaryButton></div>
      </div>
    </form>
    {loading ? <div className="mt-5"><LoadingState message="Loading workspace members…" /></div> : <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-[12px]">
      <thead><tr className="border-b border-line bg-surface-muted text-[10px] uppercase tracking-[.08em] text-muted"><th className="px-3 py-3">Account</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Status</th><th className="px-3 py-3 text-right">Access</th></tr></thead>
      <tbody className="divide-y divide-line">{members.map((member) => <tr key={member.membership.id} className="hover:bg-surface-muted">
        <td className="px-3 py-[14px]"><p className="text-[13px] font-bold text-ink">{member.user.display_name}</p><p className="mt-1 text-[11px] text-muted">{member.user.email}</p></td>
        <td className="px-3 py-[14px]">{member.membership.role === 'owner' ? <StatusBadge tone="info">owner</StatusBadge> : <select aria-label={`Role for ${member.user.email}`} value={member.membership.role} disabled={busy} onChange={(event) => void changeRole(member, event.target.value as WorkspaceRole)} className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12px] text-ink"><option value="manager">manager</option><option value="employee">employee</option><option value="owner">owner</option></select>}</td>
        <td className="px-3 py-[14px]"><StatusBadge tone={member.membership.status === 'active' ? 'success' : 'neutral'}>{member.membership.status}</StatusBadge></td>
        <td className="px-3 py-[14px] text-right">{member.membership.role !== 'owner' && member.membership.status === 'active' && <button type="button" disabled={busy} onClick={() => void revoke(member)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-coral hover:underline"><UserMinus className="h-3.5 w-3.5" />Revoke</button>}</td>
      </tr>)}</tbody>
    </table>{members.length === 0 && <p className="mt-3 rounded-lg bg-surface-muted p-4 text-[13px] text-muted">No member accounts have been invited yet. The current local compatibility mode may also require strict auth before invitations can be created.</p>}</div>}
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex items-center gap-2"><Link2 className="h-4 w-4 text-brand" /><div><h3 className="text-[13px] font-bold text-ink">Link employee accounts</h3><p className="mt-1 text-[11px] leading-relaxed text-muted">Only employee-role accounts can be linked. Each account can represent one roster employee in this workspace.</p></div></div>
      <div className="mt-3 space-y-2">{employees.filter((employee) => employee.status === 'active').map((employee) => <div key={employee.id} className="flex flex-col gap-2 rounded-lg border border-line bg-surface-muted p-3 md:flex-row md:items-center md:justify-between">
        <div><p className="text-[13px] font-bold text-ink">{employee.name}</p><p className="mt-1 text-[11px] text-muted">{employee.user_id ? 'Linked to an employee account' : 'Not linked'}</p></div>
        {employee.user_id ? <SecondaryButton onClick={() => void unlink(employee)} disabled={busy}><UserRoundCog className="h-3.5 w-3.5" />Unlink account</SecondaryButton> : <select aria-label={`Link account for ${employee.name}`} disabled={busy || employeeMembers.length === 0} defaultValue="" onChange={(event) => { if (event.target.value) void link(employee, event.target.value); }} className="h-9 max-w-full rounded-lg border border-line-strong bg-surface px-2 text-[12px] text-ink"><option value="">{employeeMembers.length ? 'Select employee account' : 'Invite an employee first'}</option>{employeeMembers.filter((member) => !employees.some((item) => item.user_id === member.user.id)).map((member) => <option key={member.user.id} value={member.user.id}>{member.user.display_name} · {member.user.email}</option>)}</select>}
      </div>)}</div>
    </div>
  </section>;
}
