// Overview page tests (P05): schedule-aware dashboard rendering.
// API boundary is mocked; every asserted number comes from the mocked
// backend payload (never hardcoded expectations of solver behavior).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Overview from './Overview';
import { generateComparison, getActivity, getComparison, getCurrentSchedule, getEmployees, getLeaveRequests, getPublishedSchedule, getWorkspace } from '../api';
import { toDateStr } from '../schedule';
import type { CurrentSchedule, Employee } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    getEmployees: vi.fn(),
    getCurrentSchedule: vi.fn(),
    getComparison: vi.fn(),
    generateComparison: vi.fn(),
    optimizeSchedule: vi.fn(),
    getActivity: vi.fn(),
    getLeaveRequests: vi.fn(),
    getPublishedSchedule: vi.fn(),
    getWorkspace: vi.fn(),
  };
});

const mockedGetEmployees = vi.mocked(getEmployees);
const mockedGetSchedule = vi.mocked(getCurrentSchedule);
const mockedGetComparison = vi.mocked(getComparison);
const mockedGenerateComparison = vi.mocked(generateComparison);

function employee(): Employee {
  return {
    id: 'e1',
    name: 'Priya',
    role: 'Barista',
    skills: ['barista'],
    hourly_pay: 15,
    max_weekly_hours: 24,
    availability: [],
    status: 'active',
  };
}

function scheduleFor(dateStr: string): CurrentSchedule {
  return {
    id: 'sched-1',
    generated_at: new Date().toISOString(),
    status: 'optimal',
    assignments: [
      { employee_id: 'e1', shift_id: `m-${dateStr}`, assigned_date: dateStr },
    ],
    shifts: [
      {
         id: `m-${dateStr}`,
         template_id: null,
        name: 'Morning',
        shift_date: dateStr,
        start_time: '08:00:00',
        end_time: '12:00:00',
        required_role: null,
      },
    ],
    employees: [employee()],
    requirements: [
      {
        id: 'req-1',
        shift_id: `m-${dateStr}`,
         min_employees: 1,
         required_skills: [],
         minimum_roles: {},
         minimum_skills: {},
      },
    ],
    metrics: {
      total_labor_cost: 60,
      total_hours: 4,
      extra_hours_total: 0,
      max_hours_per_employee: 4,
      min_hours_per_employee: 4,
      employee_hours: { e1: 4 },
      shifts_staffed: 1,
      shifts_total: 1,
    },
    objective_breakdown: null,
    explanation: ['Priya covers the morning rush.'],
    solver: { solver: 'PULP_CBC_CMD', status: 'Optimal', solve_seconds: 0.03 },
  };
}

function renderPage() {
  render(
    <MemoryRouter>
      <Overview />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // No baseline comparison by default: Money Saved stays honestly "—".
  mockedGetComparison.mockResolvedValue({ has_comparison: false, comparison: null });
  mockedGenerateComparison.mockResolvedValue({ has_comparison: false, comparison: null });
  vi.mocked(getActivity).mockResolvedValue([]);
  vi.mocked(getLeaveRequests).mockResolvedValue([]);
  vi.mocked(getPublishedSchedule).mockResolvedValue({ has_published: false, publication: null });
  vi.mocked(getWorkspace).mockResolvedValue({ id: 'default', name: 'Test', location: '', currency: 'INR', timezone: 'Asia/Kolkata', created_at: '', updated_at: '' });
});

describe('Overview with no schedule', () => {
  it('shows honest empty states and keeps Money Saved unavailable', async () => {
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({ has_schedule: false, schedule: null, is_stale: false });
    renderPage();

    expect(
      await screen.findByText("Your schedule hasn't been built yet."),
    ).toBeInTheDocument();
    expect(await screen.findByText('No recent activity yet.')).toBeInTheDocument();
    expect(
      screen.getByText('Run a baseline comparison to see savings'),
    ).toBeInTheDocument();
    // No fabricated coverage or cost.
    expect(screen.queryByText('All required shifts covered.')).not.toBeInTheDocument();
  });
});

describe('Overview with a current schedule', () => {
  it('renders backend metrics, health, today staffing, and activity', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({
       has_schedule: true,
       schedule: scheduleFor(today),
       is_stale: false,
     });
    vi.mocked(getActivity).mockResolvedValue([{ id: 'a1', workspace_id: 'default', occurred_at: new Date().toISOString(), actor_type: 'user', actor_id: 'u1', action: 'schedule.generated', resource_type: 'schedule_run', resource_id: 'r1', request_id: null, metadata: {} }]);
    renderPage();

    expect(await screen.findByText('₹60.00')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(
      screen.getByText('All required shifts covered.'),
    ).toBeInTheDocument();
    // The weekly pulse displays the real assignment and its time tooltip.
    expect(screen.getByTitle('Morning: 08:00–12:00')).toHaveTextContent('AM');
    expect(screen.getByText('Priya')).toBeInTheDocument();
    // Activity reflects the real generation event.
    expect(await screen.findByText('Schedule built')).toBeInTheDocument();
    // Money Saved is still honestly unavailable without a comparison.
    expect(
      screen.getByText('Run a baseline comparison to see savings'),
    ).toBeInTheDocument();
  });
});

describe('Overview with a stale schedule', () => {
  it('keeps the last valid roster visible but labels it as stale', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: true });
    renderPage();

    expect(await screen.findByText('This is the last valid schedule. Schedule inputs changed, so build a new schedule before treating it as current.')).toBeInTheDocument();
    expect(screen.getByTitle('Morning: 08:00–12:00')).toHaveTextContent('AM');
  });
});

describe('Overview API error', () => {
  it('shows a customer-friendly schedule error with retry', async () => {
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockRejectedValue(new Error('down'));
    renderPage();

    expect(
      await screen.findByText("Couldn't load the current schedule."),
    ).toBeInTheDocument();
  });
});

describe('Overview baseline comparison', () => {
  it('uses workspace currency and actual publication metadata in the new hero', async () => {
    const current = scheduleFor(toDateStr(new Date()));
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: current, is_stale: false });
    vi.mocked(getWorkspace).mockResolvedValue({ id: 'default', name: 'US workspace', location: '', currency: 'USD', timezone: 'America/New_York', created_at: '', updated_at: '' });
    vi.mocked(getPublishedSchedule).mockResolvedValue({ has_published: true, publication: { schedule: current, version: { id: 'v1', version: 3, schedule_id: current.id, published_at: new Date().toISOString(), published_by_user_id: 'u1', published_by_name: 'Owner', is_current: true } } });
    renderPage();
    expect(await screen.findByText('Current schedule is published')).toBeInTheDocument();
    expect(await screen.findByText('$60.00')).toBeInTheDocument();
    expect(screen.queryByText('₹60.00')).not.toBeInTheDocument();
  });

  it('requests and renders backend comparison data only after an explicit action', async () => {
    const today = toDateStr(new Date());
    const optimized = scheduleFor(today);
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: optimized, is_stale: false });
    mockedGenerateComparison.mockResolvedValue({
      has_comparison: true,
      comparison: {
        id: 'comparison-1',
        generated_at: new Date().toISOString(),
        currency: 'INR',
        currency_symbol: '₹',
        baseline: {
          status: 'baseline',
          assignments: optimized.assignments,
          shifts: optimized.shifts,
          employees: optimized.employees,
          requirements: optimized.requirements,
          metrics: { ...optimized.metrics, total_labor_cost: 80 },
          solver: { solver: 'manual-baseline', status: 'deterministic' },
          explanation: ['Backend baseline'],
        },
        optimized,
        improvements: {
          cost_saved: 20,
          cost_saved_percent: 25,
          hours_change: 0,
          coverage_change: 0,
          extra_hours_change: 0,
          work_balance_change: 0,
        },
        summary: 'Backend measured ₹20 saved.',
      },
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Run baseline comparison' }));
    expect(mockedGenerateComparison).toHaveBeenCalledTimes(1);
    expect((await screen.findAllByText('₹20 saved')).length).toBeGreaterThan(0);
    expect(screen.getByText('₹80')).toBeInTheDocument();
  });
});
