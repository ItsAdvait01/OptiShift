import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Login from './Login';
import { bootstrapAccount, login, storeAccessToken } from '../api';
import { THEME_STORAGE_KEY } from '../theme';
import type { AuthResponse } from '../types';
import { ApiError } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, bootstrapAccount: vi.fn(), login: vi.fn(), storeAccessToken: vi.fn() };
});

const response: AuthResponse = {
  access_token: 'session-token', token_type: 'bearer',
  user: {
    id: 'user-1', email: 'owner@example.com', display_name: 'Workspace Owner', status: 'active',
    created_at: '2026-10-20T00:00:00Z', updated_at: '2026-10-20T00:00:00Z',
  },
  membership: {
    id: 'member-1', user_id: 'user-1', workspace_id: 'workspace-1', role: 'owner', status: 'active',
    created_at: '2026-10-20T00:00:00Z', updated_at: '2026-10-20T00:00:00Z',
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
  vi.mocked(login).mockResolvedValue(response);
  vi.mocked(bootstrapAccount).mockResolvedValue(response);
});

describe('Login appearance and authentication', () => {
  it.each(['login', 'bootstrap'] as const)('preserves the %s form while switching themes and authenticates through the existing endpoint', async (mode) => {
    const onAuthenticated = vi.fn().mockResolvedValue(undefined);
    render(<Login onAuthenticated={onAuthenticated} />);
    if (mode === 'bootstrap') fireEvent.click(screen.getByRole('button', { name: 'First run? Set up the owner account' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    if (mode === 'bootstrap') fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Workspace Owner' } });

    fireEvent.click(screen.getByRole('button', { name: 'Use dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.getByLabelText('Email')).toHaveValue('owner@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Use light mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    fireEvent.click(screen.getByRole('button', { name: mode === 'bootstrap' ? 'Create owner account' : 'Sign in' }));

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(storeAccessToken).toHaveBeenCalledWith('session-token');
    if (mode === 'bootstrap') {
      expect(bootstrapAccount).toHaveBeenCalledWith('owner@example.com', 'Workspace Owner', 'password123');
      expect(login).not.toHaveBeenCalled();
    } else {
      expect(login).toHaveBeenCalledWith('owner@example.com', 'password123');
      expect(bootstrapAccount).not.toHaveBeenCalled();
    }
  });

  it('keeps authentication failures visible in a saved dark theme', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    vi.mocked(login).mockRejectedValue(new ApiError(401, 'Invalid credentials'));
    const onAuthenticated = vi.fn();
    render(<Login onAuthenticated={onAuthenticated} />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid credentials');
    expect(screen.getByRole('button', { name: 'Use light mode' })).toBeInTheDocument();
    expect(storeAccessToken).not.toHaveBeenCalled();
    expect(onAuthenticated).not.toHaveBeenCalled();
  });
});
