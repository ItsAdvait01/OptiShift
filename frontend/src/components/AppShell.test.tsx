import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppShell from './AppShell';
import { createWorkspace, getActivity, getLeaveRequests, getPublishedSchedule, getUserWorkspaces } from '../api';
import { useWorkspace } from '../hooks';
import type { AuthMember, Workspace, WorkspaceMembershipOption } from '../types';
import { THEME_STORAGE_KEY } from '../theme';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, createWorkspace: vi.fn(), getUserWorkspaces: vi.fn(), getActivity: vi.fn(), getLeaveRequests: vi.fn(), getPublishedSchedule: vi.fn() };
});

vi.mock('../hooks', () => ({
  useWorkspace: vi.fn(),
}));

const firstWorkspace: Workspace = {
  id: 'workspace-1',
  name: 'Care Lab',
  location: 'Mumbai',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
};

const secondWorkspace: Workspace = {
  ...firstWorkspace,
  id: 'workspace-2',
  name: 'Care Lab North',
  location: 'Pune',
};

const options: WorkspaceMembershipOption[] = [
  {
    workspace: firstWorkspace,
    membership: {
      id: 'membership-1', workspace_id: 'workspace-1', user_id: 'user-1', role: 'owner', status: 'active',
      created_at: firstWorkspace.created_at, updated_at: firstWorkspace.updated_at,
    },
  },
  {
    workspace: secondWorkspace,
    membership: {
      id: 'membership-2', workspace_id: 'workspace-2', user_id: 'user-1', role: 'manager', status: 'active',
      created_at: firstWorkspace.created_at, updated_at: firstWorkspace.updated_at,
    },
  },
];

const member: AuthMember = {
  user: {
    id: 'user-1', email: 'owner@example.com', display_name: 'Workspace Owner', status: 'active',
    created_at: firstWorkspace.created_at, updated_at: firstWorkspace.updated_at,
  },
  membership: options[0].membership,
};

const mockedGetUserWorkspaces = vi.mocked(getUserWorkspaces);
const mockedCreateWorkspace = vi.mocked(createWorkspace);
const mockedUseWorkspace = vi.mocked(useWorkspace);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActivity).mockResolvedValue([]);
  vi.mocked(getLeaveRequests).mockResolvedValue([]);
  vi.mocked(getPublishedSchedule).mockResolvedValue({ has_published: false, publication: null });
  mockedGetUserWorkspaces.mockResolvedValue(options);
  mockedCreateWorkspace.mockResolvedValue({
    workspace: secondWorkspace,
    membership: options[1].membership,
  });
  mockedUseWorkspace.mockReturnValue({ workspace: firstWorkspace, loading: false, error: null, reload: vi.fn() });
});

describe('AppShell workspace selector', () => {
  it('toggles both themes, persists preference, and restores it after remounting', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const renderShell = () => render(<MemoryRouter><AppShell backendStatus="Backend connected">Content</AppShell></MemoryRouter>);
    const first = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Use dark mode' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    first.unmount();
    const second = renderShell();
    expect(screen.getByRole('button', { name: 'Use light mode' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Use light mode' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    second.unmount();
    window.localStorage.removeItem(THEME_STORAGE_KEY);
  });

  it('loads the real pending count and refreshes it after a workspace mutation', async () => {
    vi.mocked(getLeaveRequests).mockResolvedValue([{ id: 'l1', employee_id: 'e1', start_date: '2026-10-20', end_date: '2026-10-20', category: 'personal', period: 'full_day', reason: '', status: 'pending', created_at: '', updated_at: '', decision_note: null }]);
    render(<MemoryRouter><AppShell backendStatus="Backend connected">Content</AppShell></MemoryRouter>);
    expect(await screen.findByLabelText('1 pending time-off requests')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications coming soon' })).toBeDisabled();
    vi.mocked(getLeaveRequests).mockResolvedValue([]);
    fireEvent(window, new Event('optishift:data-changed'));
    await waitFor(() => expect(screen.queryByLabelText('1 pending time-off requests')).not.toBeInTheDocument());
  });

  it('lists active memberships and delegates a workspace switch', async () => {
    const onWorkspaceChange = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <AppShell
          backendStatus="Backend connected"
          currentMember={member}
          onWorkspaceChange={onWorkspaceChange}
        >
          <div>Workspace content</div>
        </AppShell>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Select workspace' }));
    expect(screen.getByText('Care Lab')).toBeInTheDocument();
    expect(screen.getByText('Care Lab North')).toBeInTheDocument();
    expect(screen.getByText('Pune · manager')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /Care Lab North/ }));
    await waitFor(() => expect(onWorkspaceChange).toHaveBeenCalledWith('workspace-2'));
  });

  it('creates a workspace and delegates selection of the new workspace', async () => {
    const onWorkspaceChange = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <AppShell backendStatus="Backend connected" currentMember={member} onWorkspaceChange={onWorkspaceChange}>
          <div>Workspace content</div>
        </AppShell>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Select workspace' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Create workspace' }));
    fireEvent.change(screen.getByLabelText('New workspace name'), { target: { value: 'Care Lab North' } });
    fireEvent.change(screen.getByLabelText('New workspace location'), { target: { value: 'Pune' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));

    await waitFor(() => expect(mockedCreateWorkspace).toHaveBeenCalledWith({
      name: 'Care Lab North', location: 'Pune', timezone: 'Asia/Kolkata', currency: 'INR',
    }));
    await waitFor(() => expect(onWorkspaceChange).toHaveBeenCalledWith('workspace-2'));
  });
});
