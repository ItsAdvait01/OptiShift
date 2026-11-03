// Schedule page tests (P05): authoritative current-schedule flow.
// The page must render the backend-stored schedule (not the POST echo) and
// must keep a valid schedule visible when a later run is infeasible.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Schedule from './Schedule';
import {
  getCurrentSchedule,
  getEmployees,
  getPublishedSchedule,
  getScheduleVersions,
  getCurrentScheduleDiff,
  interpretSchedulingCopilot,
  confirmSchedulingDirective,
  getTemporarySchedulingDirectives,
  revokeSchedulingDirective,
  getWorkspace,
  optimizeSchedule,
  publishSchedule,
  downloadPublishedSchedule,
} from '../api';
import { toDateStr } from '../schedule';
import type { CurrentSchedule, Employee } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    getEmployees: vi.fn(),
    getCurrentSchedule: vi.fn(),
    getPublishedSchedule: vi.fn(),
    getScheduleVersions: vi.fn(),
    getCurrentScheduleDiff: vi.fn(),
    interpretSchedulingCopilot: vi.fn(),
    confirmSchedulingDirective: vi.fn(),
    getTemporarySchedulingDirectives: vi.fn(),
    revokeSchedulingDirective: vi.fn(),
    getWorkspace: vi.fn(),
    optimizeSchedule: vi.fn(),
    publishSchedule: vi.fn(),
    downloadPublishedSchedule: vi.fn(),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mockedGetEmployees = vi.mocked(getEmployees);
const mockedGetSchedule = vi.mocked(getCurrentSchedule);
const mockedGetPublished = vi.mocked(getPublishedSchedule);
const mockedGetVersions = vi.mocked(getScheduleVersions);
const mockedGetCurrentDiff = vi.mocked(getCurrentScheduleDiff);
const mockedInterpretCopilot = vi.mocked(interpretSchedulingCopilot);
const mockedGetWorkspace = vi.mocked(getWorkspace);
const mockedOptimize = vi.mocked(optimizeSchedule);
const mockedPublish = vi.mocked(publishSchedule);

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

function scheduleFor(dateStr: string, id = 'sched-1'): CurrentSchedule {
  return {
    id,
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
      <Schedule />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetPublished.mockResolvedValue({ has_published: false, publication: null });
  mockedGetVersions.mockResolvedValue([]);
  mockedGetWorkspace.mockResolvedValue({
    id: 'workspace-1', name: 'Test Workspace', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR',
    created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  });
  mockedPublish.mockResolvedValue({
    already_published: false,
    publication: {
      version: { id: 'version-1', version: 1, schedule_id: 'sched-1', published_at: new Date().toISOString(), published_by_user_id: null, published_by_name: 'Local development', is_current: true },
      schedule: scheduleFor('2026-10-05'),
    },
  });
  mockedGetCurrentDiff.mockResolvedValue({
    from_reference: { version: 1, label: 'Published v1', schedule_id: 'published-schedule', published_at: new Date().toISOString(), published_by_name: 'Owner' },
    to_reference: { version: null, label: 'Current draft', schedule_id: 'draft-schedule', published_at: null, published_by_name: null },
    changes: [], task_impacts: [], metrics_before: null, metrics_after: null,
    labor_cost_delta: 0, total_hours_delta: 0, covered_shifts_delta: 0,
    summary: ['0 schedule change(s) detected.'], explanation: ['No assignment or task impact was detected between these schedule versions.'], has_changes: false,
  });
  mockedInterpretCopilot.mockResolvedValue({
    status: 'ready',
    source_text: 'No overtime this week',
    summary: 'Do not allow overtime this week.',
    explanation: [],
    clarification: null,
    directive: { directive_type: 'allow_overtime', value: false, start_date: '2026-11-02', end_date: '2026-11-08', summary: 'Do not allow overtime' },
  });
  vi.mocked(confirmSchedulingDirective).mockResolvedValue({
    id: 'directive-1', source_text: 'No overtime this week', status: 'active',
    directive_type: 'allow_overtime', value: false, start_date: '2026-11-02', end_date: '2026-11-08',
    summary: 'Do not allow overtime', created_at: new Date().toISOString(), created_by_user_id: null,
    created_by_name: 'Owner', revoked_at: null,
  });
  vi.mocked(getTemporarySchedulingDirectives).mockResolvedValue([]);
  vi.mocked(revokeSchedulingDirective).mockResolvedValue({
    id: 'directive-1', source_text: 'No overtime this week', status: 'revoked', directive_type: 'allow_overtime', value: false,
    start_date: '2026-11-02', end_date: '2026-11-08', summary: 'Do not allow overtime', created_at: new Date().toISOString(),
    created_by_user_id: null, created_by_name: 'Owner', revoked_at: new Date().toISOString(),
  });
});

describe('Schedule with no current schedule', () => {
  it('shows the build empty state', async () => {
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({ has_schedule: false, schedule: null, is_stale: false });
    renderPage();

    expect(
      await screen.findByText("Your schedule hasn't been built yet."),
    ).toBeInTheDocument();
  });
});

describe('Schedule with a current schedule', () => {
  it('renders live coverage and inspects an assignment using the saved requirement', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: false });
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'Coverage' }));
    expect(screen.getByRole('region', { name: 'Staffing coverage' })).toHaveTextContent('1 / 1 assigned');
    fireEvent.click(screen.getByRole('tab', { name: 'Grid' }));
    fireEvent.click(screen.getByTitle('Morning: minimum 1 staff'));
    expect(screen.getByRole('heading', { name: 'Selected shift' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Coverage inspector' })).toHaveTextContent('1 people');
  });

  it('downloads only the published CSV even when the current draft is newer', async () => {
    const today = toDateStr(new Date());
    const published = scheduleFor(today, 'published-schedule');
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today, 'new-draft'), is_stale: false });
    mockedGetPublished.mockResolvedValue({ has_published: true, publication: { schedule: published, version: { id: 'v1', version: 1, schedule_id: published.id, published_at: new Date().toISOString(), published_by_name: 'Owner', published_by_user_id: 'u1', is_current: true } } });
    const createObjectURL = vi.fn().mockReturnValue('blob:published-csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.mocked(downloadPublishedSchedule).mockResolvedValue(new Blob(['csv'], { type: 'text/csv' }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('Published schedule CSV downloaded.')).toBeInTheDocument();
    expect(downloadPublishedSchedule).toHaveBeenCalledWith();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:published-csv');
  });

  it('renders the stored roster, metrics, and generated time', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({
       has_schedule: true,
       schedule: scheduleFor(today),
       is_stale: false,
    });
    renderPage();

    expect(await screen.findByText('Morning')).toBeInTheDocument();
    expect(screen.getByText('Priya')).toBeInTheDocument();
    expect(screen.getByText('₹60.00')).toBeInTheDocument();
    expect(screen.getByText(/Last built/)).toBeInTheDocument();
    expect(screen.getByText('Why this schedule')).toBeInTheDocument();
  });

  it('switches to a weekly calendar view without changing the backend schedule source', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: false });
    renderPage();

    fireEvent.click(await screen.findByRole('tab', { name: 'Calendar' }));
    expect(screen.getByRole('region', { name: 'Schedule calendar' })).toBeInTheDocument();
    expect(screen.getByText('Morning')).toBeInTheDocument();
  });

  it('publishes a fresh generated schedule explicitly', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: false });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Publish schedule' }));
    await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith('sched-1'));
    expect(await screen.findByText(/Schedule published as version 1/)).toBeInTheDocument();
  });

  it('previews verified changes before publishing a newer draft', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today, 'draft-schedule'), is_stale: false });
    mockedGetPublished.mockResolvedValue({
      has_published: true,
      publication: {
        schedule: scheduleFor(today, 'published-schedule'),
        version: { id: 'v1', version: 1, schedule_id: 'published-schedule', published_at: new Date().toISOString(), published_by_name: 'Owner', published_by_user_id: 'u1', is_current: true },
      },
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Preview draft changes/i }));
    expect(await screen.findByRole('region', { name: 'Schedule change preview' })).toHaveTextContent('0 schedule change(s) detected.');
    expect(mockedGetCurrentDiff).toHaveBeenCalledOnce();
  });

  it('formats staff cost using the workspace currency instead of a hardcoded symbol', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetWorkspace.mockResolvedValue({
      id: 'workspace-1', name: 'US Workspace', location: 'New York', timezone: 'America/New_York', currency: 'USD',
      created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
    });
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: false });
    renderPage();

    expect(await screen.findByText('$60.00')).toBeInTheDocument();
    expect(screen.queryByText('₹60.00')).not.toBeInTheDocument();
  });
});

describe('Schedule with a stale schedule', () => {
  it('shows the preserved schedule and a rebuild warning', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockResolvedValue({ has_schedule: true, schedule: scheduleFor(today), is_stale: true });
    renderPage();

    expect(await screen.findByText(/last valid build/i)).toBeInTheDocument();
    expect(screen.getByText('This is the last valid schedule. Schedule inputs changed and it should be rebuilt before publishing or relying on it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Build again' })).toBeInTheDocument();
    expect(screen.getByText('Morning')).toBeInTheDocument();
  });
});

describe('Schedule build flow', () => {
  it('refreshes from the authoritative schedule after optimizing', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule
       .mockResolvedValueOnce({ has_schedule: false, schedule: null, is_stale: false })
       .mockResolvedValueOnce({
         has_schedule: true,
         schedule: scheduleFor(today, 'sched-2'),
         is_stale: false,
      });
    mockedOptimize.mockResolvedValue({
      status: 'optimal',
      run_id: 'run-1',
      schedule_id: 'sched-2',
      current_schedule_id: 'sched-2',
      stored_as_current: true,
      assignments: [],
      metrics: null,
      violations: [],
      objective_breakdown: null,
      solver: { solver: 'PULP_CBC_CMD', status: 'Optimal' },
      explanation: [],
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Build My Schedule Now' }),
    );

    // The page re-reads the stored schedule instead of the POST echo.
    expect(await screen.findByText('Priya')).toBeInTheDocument();
    expect(mockedGetSchedule).toHaveBeenCalledTimes(2);
  });

  it('keeps the previous valid schedule when a run is infeasible', async () => {
    const today = toDateStr(new Date());
    mockedGetEmployees.mockResolvedValue([employee()]);
     mockedGetSchedule.mockResolvedValue({
       has_schedule: true,
       schedule: scheduleFor(today),
       is_stale: false,
    });
    mockedOptimize.mockResolvedValue({
      status: 'infeasible',
      run_id: 'run-2',
      schedule_id: null,
      current_schedule_id: 'sched-1',
      stored_as_current: false,
      assignments: [],
      metrics: null,
      violations: ['Only 1 eligible employee exists for 9 needed.'],
      objective_breakdown: null,
      solver: { solver: 'PULP_CBC_CMD', status: 'Infeasible' },
      explanation: [],
    });
    renderPage();

    expect(await screen.findByText('Priya')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Build My Schedule' }),
    );

    expect(
      await screen.findByText("We couldn't build this schedule yet."),
    ).toBeInTheDocument();
    // Previous schedule still rendered.
    expect(screen.getByText('₹60.00')).toBeInTheDocument();
    expect(screen.getByText('Morning')).toBeInTheDocument();
  });
});

describe('Schedule API error', () => {
  it('shows a customer-friendly error with retry', async () => {
    mockedGetEmployees.mockResolvedValue([employee()]);
    mockedGetSchedule.mockRejectedValue(new Error('down'));
    renderPage();

    expect(
      await screen.findByText("Couldn't load the current schedule."),
    ).toBeInTheDocument();
  });
});
