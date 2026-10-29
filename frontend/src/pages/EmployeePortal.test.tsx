import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EmployeePortal from './EmployeePortal';
import {
  createOwnLeave, getEmployees, getOwnEmployee, getOwnLeave, getOwnSchedule, updateOwnAvailability,
} from '../api';
import { THEME_STORAGE_KEY } from '../theme';
import type { Employee, LeaveRequest } from '../types';
import { ApiError } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual, createOwnLeave: vi.fn(), getEmployees: vi.fn(), getOwnEmployee: vi.fn(),
    getOwnLeave: vi.fn(), getOwnSchedule: vi.fn(), updateOwnAvailability: vi.fn(),
  };
});

const employee: Employee = {
  id: 'e1', name: 'Casey', role: 'Technician', skills: ['triage'], hourly_pay: 120,
  max_weekly_hours: 32, status: 'active',
  availability: [{ day_of_week: 1, start_time: '10:00:00', end_time: '14:00:00', preferred_shift_ids: ['template-1'] }],
};
const publishedSchedule = {
  has_schedule: true, is_stale: false, employee_id: 'e1', schedule_id: 'schedule-1',
  generated_at: '2026-10-19T09:00:00Z', publication_version: 4, published_at: '2026-10-20T08:42:00Z',
  assignments: [{ employee_id: 'e1', shift_id: 'shift-1', assigned_date: '2026-10-20' }],
  shifts: [{ id: 'shift-1', template_id: null, name: 'Clinic morning', shift_date: '2026-10-20', start_time: '09:00:00', end_time: '13:00:00', required_role: null }],
};
const request: LeaveRequest = {
  id: 'leave-1', employee_id: 'e1', start_date: '2026-10-23', end_date: '2026-10-23',
  category: 'personal', period: 'full_day', reason: '', status: 'pending', decision_note: null,
  created_at: '2026-10-20T10:00:00Z', updated_at: '2026-10-20T10:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
  vi.mocked(getOwnEmployee).mockResolvedValue(employee);
  vi.mocked(getOwnSchedule).mockResolvedValue(publishedSchedule);
  vi.mocked(getOwnLeave).mockResolvedValue([]);
  vi.mocked(createOwnLeave).mockResolvedValue(request);
  vi.mocked(updateOwnAvailability).mockImplementation(async (availability) => ({ ...employee, availability }));
});

describe('Employee self-service appearance', () => {
  it('supports theme changes while loading, shows real publication metadata, and preserves sign out', async () => {
    const onLogout = vi.fn().mockResolvedValue(undefined);
    render(<EmployeePortal onLogout={onLogout} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(await screen.findByText('Published · v4')).toBeInTheDocument();
    expect(screen.getByText(/^Published /, { selector: 'span.text-muted' })).toHaveTextContent('2026');
    expect(screen.getByText('Clinic morning')).toBeInTheDocument();
    expect(getEmployees).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use light mode' }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1));
  });

  it.each([undefined, null])('handles %s publication metadata without inventing a version or timestamp', async (metadata) => {
    const withoutMetadata = { ...publishedSchedule, publication_version: metadata, published_at: metadata };
    vi.mocked(getOwnSchedule).mockResolvedValue(withoutMetadata);
    render(<EmployeePortal onLogout={vi.fn()} />);
    expect(await screen.findByText('Clinic morning')).toBeInTheDocument();
    expect(screen.queryByText(/Published · v/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Published /)).not.toBeInTheDocument();
  });

  it('retains own-record availability updates and time-off submission after a theme change', async () => {
    render(<EmployeePortal onLogout={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Request time off' }));
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-10-23' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-10-23' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use dark mode' }));
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-10-23');
    vi.mocked(getOwnLeave).mockResolvedValue([request]);
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    await waitFor(() => expect(createOwnLeave).toHaveBeenCalledWith({
      start_date: '2026-10-23', end_date: '2026-10-23', category: 'personal', reason: '',
    }));
    expect(await screen.findByText('pending')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Monday window' }));
    await waitFor(() => expect(updateOwnAvailability).toHaveBeenCalledWith([
      ...employee.availability, { day_of_week: 0, start_time: '09:00:00', end_time: '17:00:00', preferred_shift_ids: [] },
    ]));
    expect(await screen.findByText('Monday')).toBeInTheDocument();
    expect(getEmployees).not.toHaveBeenCalled();
  });

  it('shows an own-record error without falling back to manager roster data', async () => {
    vi.mocked(getOwnEmployee).mockRejectedValue(new ApiError(403, 'No linked employee record'));
    render(<EmployeePortal onLogout={vi.fn()} />);
    expect(await screen.findByText('No linked employee record')).toBeInTheDocument();
    expect(getEmployees).not.toHaveBeenCalled();
    expect(screen.queryByText('Clinic morning')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });
});
