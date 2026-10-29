import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Team from './Team';
import {
  createEmployee,
  deactivateEmployee,
  getCurrentSchedule,
  getEmployees,
  getWorkspace,
  updateEmployee,
} from '../api';
import type { Employee } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    createEmployee: vi.fn(),
    deactivateEmployee: vi.fn(),
    getCurrentSchedule: vi.fn(),
    getEmployees: vi.fn(),
    getWorkspace: vi.fn(),
    updateEmployee: vi.fn(),
  };
});

const employee: Employee = {
  id: 'e1', name: 'Casey', role: 'Technician', skills: ['lab', 'triage'],
  hourly_pay: 120, max_weekly_hours: 32, status: 'active',
  availability: [{ day_of_week: 0, start_time: '09:00:00', end_time: '17:00:00', preferred_shift_ids: ['template-1'] }],
};

const mockedEmployees = vi.mocked(getEmployees);
const mockedSchedule = vi.mocked(getCurrentSchedule);
const mockedCreate = vi.mocked(createEmployee);
const mockedUpdate = vi.mocked(updateEmployee);
const mockedDeactivate = vi.mocked(deactivateEmployee);

beforeEach(() => {
  vi.clearAllMocks();
  mockedEmployees.mockResolvedValue([employee]);
  vi.mocked(getWorkspace).mockResolvedValue({ id: 'default', name: 'Test', location: '', timezone: 'Asia/Kolkata', currency: 'INR', created_at: '', updated_at: '' });
  mockedSchedule.mockResolvedValue({ has_schedule: false, schedule: null, is_stale: false });
  mockedCreate.mockResolvedValue(employee);
  mockedUpdate.mockResolvedValue(employee);
  mockedDeactivate.mockResolvedValue({ ...employee, status: 'inactive' });
});

describe('Team workspace workflow', () => {
  it('uses the selected workspace currency for hourly pay', async () => {
    vi.mocked(getWorkspace).mockResolvedValue({ id: 'default', name: 'US workspace', location: '', timezone: 'America/New_York', currency: 'USD', created_at: '', updated_at: '' });
    render(<Team />);
    expect(await screen.findByText('$120.00')).toBeInTheDocument();
    expect(screen.queryByText('₹120.00')).not.toBeInTheDocument();
  });
  it('renders real employee fields without prototype content', async () => {
    render(<Team />);
    expect((await screen.findAllByText('Casey')).length).toBeGreaterThan(0);
    expect(screen.getByText('Technician')).toBeInTheDocument();
    expect(screen.getByText('lab')).toBeInTheDocument();
    expect(screen.getByText('triage')).toBeInTheDocument();
    expect(screen.getByText('Mon · 09:00–17:00')).toBeInTheDocument();
    expect(screen.getByText('₹120.00')).toBeInTheDocument();
    expect(screen.getByText('32 hrs')).toBeInTheDocument();
    expect(screen.getByText('—h scheduled')).toBeInTheDocument();
    expect(screen.queryByText(/Prototype Simulator/)).not.toBeInTheDocument();
    expect(screen.queryByText(/UrbanBrew/)).not.toBeInTheDocument();
  });

  it('shows backend schedule hours separately from the employee weekly cap', async () => {
    mockedSchedule.mockResolvedValue({
      has_schedule: true, is_stale: false,
      schedule: {
        id: 'saved-schedule', generated_at: '2026-10-20T00:00:00Z', status: 'optimal',
        assignments: [], shifts: [], employees: [employee], requirements: [],
        metrics: {
          total_labor_cost: 1440, total_hours: 12, extra_hours_total: 0,
          max_hours_per_employee: 12, min_hours_per_employee: 12,
          employee_hours: { e1: 12 }, shifts_staffed: 0, shifts_total: 0,
        },
        objective_breakdown: null, explanation: [], solver: { solver: 'PuLP/CBC', status: 'Optimal' },
      },
    });
    render(<Team />);
    expect(await screen.findByText('12h scheduled')).toBeInTheDocument();
    expect(screen.getByText('32 hrs')).toBeInTheDocument();
  });

  it('creates an employee with canonical v2 fields and explicit availability', async () => {
    render(<Team />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add team member' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Jordan' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Role' }), { target: { value: 'Technician' } });
    fireEvent.change(screen.getByLabelText(/Skills/), { target: { value: 'lab, triage' } });
    fireEvent.change(screen.getByLabelText('Hourly pay'), { target: { value: '130' } });
    fireEvent.change(screen.getByLabelText('Maximum weekly hours'), { target: { value: '36' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add window' }));
    fireEvent.submit(screen.getByRole('heading', { name: 'Add team member' }).closest('form') as HTMLFormElement);
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith({
      name: 'Jordan', role: 'Technician', skills: ['lab', 'triage'], hourly_pay: 130,
      max_weekly_hours: 36, status: 'active',
      availability: [{ day_of_week: 0, start_time: '09:00:00', end_time: '17:00:00', preferred_shift_ids: [] }],
    }));
    expect(await screen.findByText(/Team member added/)).toBeInTheDocument();
  });

  it('updates employee fields while preserving availability preferences', async () => {
    render(<Team />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Casey Updated' } });
    fireEvent.submit(screen.getByRole('heading', { name: 'Edit team member' }).closest('form') as HTMLFormElement);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith('e1', {
      name: 'Casey Updated', role: 'Technician', skills: ['lab', 'triage'], hourly_pay: 120,
      max_weekly_hours: 32, status: 'active', availability: employee.availability,
    }));
  });

  it('soft-deactivates an employee and refreshes schedule staleness', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedSchedule
      .mockResolvedValueOnce({ has_schedule: false, schedule: null, is_stale: false })
      .mockResolvedValueOnce({ has_schedule: true, schedule: null, is_stale: true });
    render(<Team />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(mockedDeactivate).toHaveBeenCalledWith('e1'));
    expect(await screen.findByText('Schedule needs a rebuild')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('shows a retryable error instead of a sample roster when the backend is unavailable', async () => {
    mockedEmployees.mockRejectedValue(new Error('offline'));
    render(<Team />);
    expect(await screen.findByText('Could not load the team')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Casey')).not.toBeInTheDocument();
  });
});
