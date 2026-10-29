import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WorkspaceAccessPanel from './WorkspaceAccessPanel';
import {
  createWorkspaceInvitation,
  getWorkspaceMembers,
  linkEmployeeAccount,
  updateWorkspaceMemberRole,
} from '../api';
import type { AuthMember, Employee } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    createWorkspaceInvitation: vi.fn(),
    getWorkspaceMembers: vi.fn(),
    linkEmployeeAccount: vi.fn(),
    updateWorkspaceMemberRole: vi.fn(),
  };
});

const employee: Employee = {
  id: 'employee-1',
  name: 'Jordan',
  role: 'Technician',
  skills: ['triage'],
  hourly_pay: 100,
  max_weekly_hours: 40,
  availability: [],
  status: 'active',
  user_id: null,
};

const members: AuthMember[] = [{
  user: {
    id: 'user-1', email: 'employee@example.com', display_name: 'Employee Account', status: 'active',
    created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  },
  membership: {
    id: 'membership-1', workspace_id: 'default', user_id: 'user-1', role: 'employee', status: 'active',
    created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  },
}];

const mockedMembers = vi.mocked(getWorkspaceMembers);
const mockedInvite = vi.mocked(createWorkspaceInvitation);
const mockedRole = vi.mocked(updateWorkspaceMemberRole);
const mockedLink = vi.mocked(linkEmployeeAccount);

beforeEach(() => {
  vi.clearAllMocks();
  mockedMembers.mockResolvedValue(members);
  mockedInvite.mockResolvedValue({
    invitation: {
      id: 'invite-1', workspace_id: 'default', email: 'manager@example.com', role: 'manager',
      invited_by_user_id: 'owner-1', expires_at: '2026-10-08T00:00:00Z', accepted_at: null,
      created_at: '2026-10-01T00:00:00Z',
    },
    invitation_token: 'local-token',
  });
  mockedRole.mockResolvedValue(members[0].membership);
  mockedLink.mockResolvedValue({ ...employee, user_id: 'user-1' });
});

describe('WorkspaceAccessPanel', () => {
  it('invites a member and displays the local invitation token', async () => {
    render(<WorkspaceAccessPanel employees={[employee]} onEmployeesChanged={vi.fn().mockResolvedValue(undefined)} />);
    expect(await screen.findByText('Employee Account')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'manager@example.com' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'manager' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));

    await waitFor(() => expect(mockedInvite).toHaveBeenCalledWith('manager@example.com', 'manager'));
    expect(await screen.findByText('local-token')).toBeInTheDocument();
  });

  it('changes roles and links an employee account through the backend boundary', async () => {
    render(<WorkspaceAccessPanel employees={[employee]} onEmployeesChanged={vi.fn().mockResolvedValue(undefined)} />);
    const role = await screen.findByRole('combobox', { name: 'Role for employee@example.com' });
    fireEvent.change(role, { target: { value: 'manager' } });
    await waitFor(() => expect(mockedRole).toHaveBeenCalledWith('membership-1', 'manager'));

    fireEvent.change(screen.getByRole('combobox', { name: 'Link account for Jordan' }), { target: { value: 'user-1' } });
    await waitFor(() => expect(mockedLink).toHaveBeenCalledWith('employee-1', 'user-1'));
  });
});
