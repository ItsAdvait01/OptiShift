import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Settings from './Settings';
import { getWorkspace, updateWorkspace } from '../api';
import type { Workspace } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, getWorkspace: vi.fn(), updateWorkspace: vi.fn() };
});

const workspace: Workspace = {
  id: 'workspace-1', name: 'Care Lab', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR',
  created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
};
const mockedGetWorkspace = vi.mocked(getWorkspace);
const mockedUpdateWorkspace = vi.mocked(updateWorkspace);

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetWorkspace.mockResolvedValue(workspace);
  mockedUpdateWorkspace.mockImplementation(async (patch) => ({ ...workspace, ...patch }));
});

describe('Settings workspace profile', () => {
  it('loads backend workspace values and removes unsupported prototype controls', async () => {
    render(<Settings />);
    expect(await screen.findByLabelText('Workspace name')).toHaveValue('Care Lab');
    expect(screen.getByLabelText('Location')).toHaveValue('Mumbai');
    expect(screen.queryByText(/UrbanBrew/)).not.toBeInTheDocument();
    expect(screen.queryByText('Reset Workspace')).not.toBeInTheDocument();
    expect(screen.queryByText('Send Test Notification')).not.toBeInTheDocument();
  });

  it('PATCHes only supported profile fields and displays success', async () => {
    render(<Settings />);
    fireEvent.change(await screen.findByLabelText('Workspace name'), { target: { value: 'Care Lab North' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mockedUpdateWorkspace).toHaveBeenCalledWith({
      name: 'Care Lab North', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR',
    }));
    expect(await screen.findByText(/Workspace profile saved/)).toBeInTheDocument();
  });

  it('discards unsaved changes', async () => {
    render(<Settings />);
    fireEvent.change(await screen.findByLabelText('Workspace name'), { target: { value: 'Unsaved' } });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Care Lab');
    expect(mockedUpdateWorkspace).not.toHaveBeenCalled();
  });

  it('shows a retryable error instead of fabricated defaults', async () => {
    mockedGetWorkspace.mockRejectedValue(new Error('offline'));
    render(<Settings />);
    expect(await screen.findByText('Could not load workspace settings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Workspace name')).not.toBeInTheDocument();
  });
});
