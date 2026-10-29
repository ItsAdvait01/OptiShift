import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TimeOff from './TimeOff';
import {
  approveLeaveRequest,
  createLeaveRequest,
  getCurrentSchedule,
  getEmployees,
  getLeaveImpact,
  getLeaveRequests,
  rejectLeaveRequest,
  reoptimizeSchedule,
} from '../api';
import type {
  Employee,
  LeaveImpact,
  LeaveRequest,
  ReoptimizationDiff,
  ScheduleResponse,
} from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    approveLeaveRequest: vi.fn(),
    createLeaveRequest: vi.fn(),
    getCurrentSchedule: vi.fn(),
    getEmployees: vi.fn(),
    getLeaveImpact: vi.fn(),
    getLeaveRequests: vi.fn(),
    rejectLeaveRequest: vi.fn(),
    reoptimizeSchedule: vi.fn(),
  };
});

const mockedApprove = vi.mocked(approveLeaveRequest);
const mockedCreate = vi.mocked(createLeaveRequest);
const mockedSchedule = vi.mocked(getCurrentSchedule);
const mockedEmployees = vi.mocked(getEmployees);
const mockedImpact = vi.mocked(getLeaveImpact);
const mockedLeave = vi.mocked(getLeaveRequests);
const mockedReject = vi.mocked(rejectLeaveRequest);
const mockedReoptimize = vi.mocked(reoptimizeSchedule);

const employee: Employee = {
  id: 'e1', name: 'Priya Sharma', role: 'Barista', skills: ['barista'],
  hourly_pay: 100, max_weekly_hours: 24, availability: [], status: 'active',
};
const replacementEmployee: Employee = {
  id: 'e2', name: 'Rahul', role: 'Barista', skills: ['barista'],
  hourly_pay: 120, max_weekly_hours: 24, availability: [], status: 'active',
};

const pendingRequest: LeaveRequest = {
  id: 'leave-1', employee_id: 'e1', start_date: '2026-10-09', end_date: '2026-10-09',
  period: 'full_day', category: 'personal', reason: 'Family event', status: 'pending',
  created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z', decision_note: null,
  submitted_by: { user_id: 'manager-1', name: 'Workspace Manager', role: 'manager' },
};

const impact: LeaveImpact = {
  leave: pendingRequest,
  impacted_shifts: [{
    shift_id: 'shift-1', shift_name: 'Morning', shift_date: '2026-10-09',
    affected_assignment_count: 1, required_staffing: 1, current_staffing: 1,
    candidates: [{
      employee_id: 'e2', employee_name: 'Rahul', qualified: true,
      skills_match_percent: 100, projected_weekly_hours: 12,
      projected_weekly_cap: 40, blocked_reason: null,
    }],
  }],
  impacted_tasks: [], risk_level: 'medium', explanation: ['One scheduled shift is affected.'],
};

function schedule(isStale: boolean): ScheduleResponse {
  return {
    has_schedule: true,
    is_stale: isStale,
    schedule: {
      id: 'schedule-1', generated_at: '2026-10-01T00:00:00Z', status: 'optimal',
      assignments: [], shifts: [{
         id: 'shift-1', name: 'Morning', shift_date: '2026-10-09',
         template_id: null, start_time: '07:00:00', end_time: '11:00:00', required_role: null,
      }], employees: [employee], requirements: [],
      metrics: {
        total_labor_cost: 100, total_hours: 4, extra_hours_total: 0,
        max_hours_per_employee: 4, min_hours_per_employee: 4,
        employee_hours: { e1: 4 }, shifts_staffed: 1, shifts_total: 1,
      }, objective_breakdown: null, explanation: [], solver: { solver: 'PuLP/CBC', status: 'Optimal' },
    },
  };
}

function reoptimization(): ReoptimizationDiff {
  return {
    status: 'optimal', stored_as_current: true, before_schedule_id: 'schedule-1',
    after_schedule_id: 'schedule-2',
    assignments_added: [{ employee_id: 'e2', shift_id: 'shift-1', assigned_date: '2026-10-09' }],
    assignments_removed: [{ employee_id: 'e1', shift_id: 'shift-1', assigned_date: '2026-10-09' }],
    metrics_before: {
      total_labor_cost: 100, total_hours: 4, extra_hours_total: 0,
      max_hours_per_employee: 4, min_hours_per_employee: 4,
      employee_hours: { e1: 4 }, shifts_staffed: 1, shifts_total: 1,
    },
    metrics_after: {
      total_labor_cost: 120, total_hours: 4, extra_hours_total: 0,
      max_hours_per_employee: 4, min_hours_per_employee: 0,
      employee_hours: { e2: 4 }, shifts_staffed: 1, shifts_total: 1,
    },
    violations: [], explanation: ['Re-optimized with approved leave.'],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedEmployees.mockResolvedValue([employee, replacementEmployee]);
  mockedLeave.mockResolvedValue([pendingRequest]);
  mockedImpact.mockResolvedValue(impact);
  mockedSchedule.mockResolvedValue(schedule(false));
  mockedApprove.mockResolvedValue({ ...pendingRequest, status: 'approved' });
  mockedReject.mockResolvedValue({ ...pendingRequest, status: 'rejected' });
  mockedCreate.mockResolvedValue(pendingRequest);
  mockedReoptimize.mockResolvedValue(reoptimization());
});

describe('P07 Time Off workflow', () => {
  it('renders backend impact and replacement data, then displays the real re-optimization diff', async () => {
    let approved = false;
    mockedLeave.mockImplementation(async () => [approved ? { ...pendingRequest, status: 'approved' } : pendingRequest]);
    mockedSchedule.mockImplementation(async () => schedule(approved));
    mockedApprove.mockImplementation(async () => {
      approved = true;
      return { ...pendingRequest, status: 'approved' };
    });
    render(<TimeOff />);

    expect((await screen.findAllByText('Priya Sharma')).length).toBeGreaterThan(0);
    expect(screen.getByText('Workspace Manager')).toBeInTheDocument();
    expect(screen.getByText('medium risk')).toBeInTheDocument();
    expect(screen.getByText(/Morning · .* — 1 currently \/ 1 required/)).toBeInTheDocument();
    expect(screen.getByText(/Eligible: Rahul/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const updateButton = await screen.findByRole('button', { name: 'Update Schedule' });
    fireEvent.click(updateButton);
    expect(await screen.findByText('Schedule updated from the solver result')).toBeInTheDocument();
    expect(screen.getByText(/Rahul → Morning/)).toBeInTheDocument();
    expect(mockedReoptimize).toHaveBeenCalledTimes(1);
  });

  it('submits the Add Time Off form with backend field names', async () => {
    render(<TimeOff />);
    fireEvent.click(await screen.findByRole('button', { name: /Record Team Time Off/ }));
    fireEvent.change(screen.getByLabelText('Team member'), { target: { value: 'e1' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-10-09' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-10-09' } });
    fireEvent.change(screen.getByRole('combobox', { name: /Time of day/ }), { target: { value: 'morning' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Time Off' }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith({
      employee_id: 'e1', start_date: '2026-10-09', end_date: '2026-10-09',
      period: 'morning', category: 'personal', reason: '',
    }));
  });

  it('shows an honest empty state and does not expose review actions without pending requests', async () => {
    mockedLeave.mockResolvedValue([]);
    render(<TimeOff />);
    expect(await screen.findByText('No pending time-off requests')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('uses backend risk even when there are no affected shifts', async () => {
    mockedImpact.mockResolvedValue({ ...impact, risk_level: 'high', impacted_shifts: [], impacted_tasks: [] });
    render(<TimeOff />);
    expect(await screen.findByText('high risk')).toBeInTheDocument();
    expect(screen.getByText('No current scheduled shifts are affected')).toBeInTheDocument();
    const summary = within(screen.getByRole('region', { name: 'Leave summary' }));
    expect(summary.getByText('Coverage Risk').parentElement?.parentElement).toHaveTextContent('1');
  });

  it('shows unavailable risk instead of a safe result when impact loading fails', async () => {
    mockedImpact.mockRejectedValue(new Error('Impact service offline'));
    render(<TimeOff />);
    expect(await screen.findByText('Risk unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Impact unavailable:/)).toBeInTheDocument();
    expect(screen.queryByText('No coverage risk')).not.toBeInTheDocument();
    const summary = within(screen.getByRole('region', { name: 'Leave summary' }));
    expect(summary.getByText('Coverage Risk').parentElement?.parentElement).toHaveTextContent('—');
  });
});
