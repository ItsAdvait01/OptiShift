// API client tests (P04) with a mocked fetch boundary.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  getActivity,
  bootstrapAccount,
  approveLeaveRequest,
  createLeaveRequest,
  createEmployee,
  createWorkspace,
  deactivateEmployee,
  friendlyErrorMessage,
  getEmployees,
  getCurrentUser,
  getUserWorkspaces,
  getOwnEmployee,
  getOwnLeave,
  getOwnSchedule,
  getPublishedSchedule,
  getScheduleVersions,
  getCurrentScheduleDiff,
  getScheduleVersionDiff,
  publishSchedule,
  downloadPublishedSchedule,
  logout,
  getWorkspace,
  getWorkspaceMembers,
  getSchedulingRules,
  getLeaveImpact,
  getLeaveRequests,
  optimizeSchedule,
  reoptimizeSchedule,
  updateEmployee,
  updateOwnAvailability,
  updateSchedulingRules,
  updateWorkspace,
  updateWorkspaceMemberRole,
  createWorkspaceInvitation,
  revokeWorkspaceMember,
  linkEmployeeAccount,
  unlinkEmployeeAccount,
  getShiftTemplates,
  createShiftTemplate,
  updateShiftTemplate,
  deactivateShiftTemplate,
  getShifts,
  createShift,
  updateShift as updateDatedShift,
  deleteShift,
  getStaffingRequirements,
  createStaffingRequirement,
  updateStaffingRequirement,
  deleteStaffingRequirement,
  getTasks,
  createTask,
  updateTask,
  deleteTask,
  storeAccessToken,
  setActiveWorkspaceId,
  createOwnLeave,
  interpretSchedulingCopilot,
  confirmSchedulingDirective,
  getTemporarySchedulingDirectives,
  revokeSchedulingDirective,
  previewEmployeeImport,
  confirmEmployeeImport,
} from './api';
import type { CopilotInterpretation, EmployeeImportPreview } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('local auth API boundary', () => {
  it('loads real activity with bearer and workspace scope', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    storeAccessToken('test-session');
    setActiveWorkspaceId('workspace-1');
    await getActivity(6);
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/activity?limit=6');
    expect(fetchMock.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer test-session');
    expect(fetchMock.mock.calls[0][1].headers.get('X-OptiShift-Workspace')).toBe('workspace-1');
  });
  it('bootstraps, attaches the bearer token, reads the user, and logs out', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'token-1', token_type: 'bearer' }, 201))
      .mockResolvedValueOnce(jsonResponse({ user: { id: 'user-1' }, membership: { role: 'owner' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const bootstrapped = await bootstrapAccount('owner@example.com', 'Owner', 'password-123');
    storeAccessToken(bootstrapped.access_token);
    setActiveWorkspaceId('workspace-1');
    await getCurrentUser();
    await logout();

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/auth/bootstrap');
    expect(fetchMock.mock.calls[1][1].headers.get('Authorization')).toBe('Bearer token-1');
    expect(fetchMock.mock.calls[2][0]).toContain('/api/v1/auth/logout');
    expect(window.localStorage.getItem('optishift.access_token')).toBeNull();
    expect(window.localStorage.getItem('optishift.workspace_id')).toBeNull();
  });

  it('discovers memberships without trusting a stale workspace selector', async () => {
    const workspaces = [{
      membership: { id: 'membership-1', workspace_id: 'workspace-1', role: 'owner' },
      workspace: { id: 'workspace-1', name: 'Clinic', location: 'Mumbai' },
    }];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(workspaces));
    vi.stubGlobal('fetch', fetchMock);
    storeAccessToken('token-1');
    setActiveWorkspaceId('workspace-from-another-account');

    await expect(getUserWorkspaces()).resolves.toEqual(workspaces);

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-1');
    expect(headers.get('X-OptiShift-Workspace')).toBeNull();
  });

  it('creates a workspace without sending the currently selected workspace header', async () => {
    const created = {
      workspace: { id: 'workspace-2', name: 'North Clinic' },
      membership: { id: 'membership-2', workspace_id: 'workspace-2', role: 'owner' },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(created, 201));
    vi.stubGlobal('fetch', fetchMock);
    storeAccessToken('token-1');
    setActiveWorkspaceId('workspace-1');

    await expect(createWorkspace({ name: 'North Clinic', location: 'Pune', timezone: 'Asia/Kolkata', currency: 'INR' })).resolves.toEqual(created);

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/auth/workspaces');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect((fetchMock.mock.calls[0][1].headers as Headers).get('X-OptiShift-Workspace')).toBeNull();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      name: 'North Clinic', location: 'Pune', timezone: 'Asia/Kolkata', currency: 'INR',
    });
  });
});

describe('employee self-service API boundary', () => {
  it('uses own-record routes and never sends an employee id from the client', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: 'employee-1', user_id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'employee-1', availability: [] }))
      .mockResolvedValueOnce(jsonResponse({ has_schedule: true, assignments: [], shifts: [] }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ id: 'leave-1', employee_id: 'employee-1' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    storeAccessToken('employee-token');

    await getOwnEmployee();
    await updateOwnAvailability([]);
    await getOwnSchedule();
    await getOwnLeave();
    await createOwnLeave({
      start_date: '2026-10-08',
      end_date: '2026-10-08',
      category: 'personal',
      reason: 'Appointment',
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      expect.stringContaining('/api/v1/me/employee'),
      expect.stringContaining('/api/v1/me/employee/availability'),
      expect.stringContaining('/api/v1/me/schedule'),
      expect.stringContaining('/api/v1/me/leave'),
      expect.stringContaining('/api/v1/me/leave'),
    ]);
    expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toEqual({
      start_date: '2026-10-08',
      end_date: '2026-10-08',
      category: 'personal',
      reason: 'Appointment',
    });
    expect(JSON.stringify(fetchMock.mock.calls[4][1].body)).not.toContain('employee_id');
  });
});

describe('getEmployees', () => {
  it('returns the parsed team list', async () => {
    const team = [{ id: 'a', name: 'Priya' }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(team)));
    await expect(getEmployees()).resolves.toEqual(team);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/employees'),
      expect.anything(),
    );
  });

  it('maps HTTP errors to ApiError with the backend detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ detail: 'boom' }, 500)),
    );
    const err = await getEmployees().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).detail).toBe('boom');
  });

  it('maps network failure to a connection ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const err = await getEmployees().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect(friendlyErrorMessage(err)).toMatch(/backend/i);
  });
});

describe('createEmployee', () => {
  it('POSTs the payload and returns the created employee', async () => {
    const created = { id: 'x', name: 'Arjun' };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(created, 201));
    vi.stubGlobal('fetch', fetchMock);
    const result = await createEmployee({
      name: 'Arjun',
      role: 'Barista',
      skills: [],
      hourly_pay: 17,
      max_weekly_hours: 40,
      availability: [],
      status: 'active',
    });
    expect(result).toEqual(created);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  });
});

describe('v2 workspace and employee mutation API', () => {
  it('PATCHes an employee and DELETEs an employee by encoded id', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: 'employee/1', name: 'Updated' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'employee/1', status: 'inactive' }));
    vi.stubGlobal('fetch', fetchMock);

    await updateEmployee('employee/1', { name: 'Updated', status: 'active' });
    await deactivateEmployee('employee/1');

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/employees/employee%2F1');
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: 'Updated', status: 'active' });
    expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');
  });

  it('reads and persists only the backend-supported workspace profile', async () => {
    const workspace = { id: 'workspace-1', name: 'Clinic', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(workspace))
      .mockResolvedValueOnce(jsonResponse(workspace));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getWorkspace()).resolves.toEqual(workspace);
    await expect(updateWorkspace({ name: 'Clinic', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR' })).resolves.toEqual(workspace);

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/workspace');
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'Clinic', location: 'Mumbai', timezone: 'Asia/Kolkata', currency: 'INR' });
  });
});

describe('workspace access API', () => {
  it('uses the membership, invitation, revocation, and employee-link routes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ invitation: { id: 'invite-1' }, invitation_token: 'token' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'membership-1', role: 'manager' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'membership-1', status: 'revoked' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'employee-1', user_id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'employee-1', user_id: null }));
    vi.stubGlobal('fetch', fetchMock);

    await getWorkspaceMembers();
    await createWorkspaceInvitation('manager@example.com', 'manager');
    await updateWorkspaceMemberRole('membership-1', 'manager');
    await revokeWorkspaceMember('membership-1');
    await linkEmployeeAccount('employee-1', 'user-1');
    await unlinkEmployeeAccount('employee-1');

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/workspace/members');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[4][0]).toContain('/api/v1/employees/employee-1/link');
    expect(fetchMock.mock.calls[4][1].method).toBe('POST');
    expect(fetchMock.mock.calls[5][1].method).toBe('DELETE');
  });
});

describe('schedule demand API', () => {
  it('covers template, dated-shift, and staffing-requirement CRUD', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 'template-1', name: 'Morning' }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'template-1', name: 'Morning' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'template-1', name: 'Updated' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'template-1', active: false }))
      .mockResolvedValueOnce(jsonResponse([{ id: 'shift-1', name: 'Morning' }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'shift-1', name: 'Morning' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'shift-1', name: 'Updated' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse([{ id: 'requirement-1', shift_id: 'shift-1' }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'requirement-1', shift_id: 'shift-1' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'requirement-1', min_employees: 2 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await getShiftTemplates();
    await createShiftTemplate({ name: 'Morning', start_time: '09:00:00', end_time: '17:00:00' });
    await updateShiftTemplate('template/1', { name: 'Updated' });
    await deactivateShiftTemplate('template/1');
    await getShifts();
    await createShift({ name: 'Morning', shift_date: '2026-10-20', start_time: '09:00:00', end_time: '17:00:00' });
    await updateDatedShift('shift/1', { name: 'Updated' });
    await deleteShift('shift/1');
    await getStaffingRequirements();
    await createStaffingRequirement({ shift_id: 'shift-1', min_employees: 1 });
    await updateStaffingRequirement('requirement/1', { min_employees: 2 });
    await deleteStaffingRequirement('requirement/1');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      expect.stringContaining('/api/v1/shift-templates'),
      expect.stringContaining('/api/v1/shift-templates'),
      expect.stringContaining('/api/v1/shift-templates/template%2F1'),
      expect.stringContaining('/api/v1/shift-templates/template%2F1'),
      expect.stringContaining('/api/v1/shifts'),
      expect.stringContaining('/api/v1/shifts'),
      expect.stringContaining('/api/v1/shifts/shift%2F1'),
      expect.stringContaining('/api/v1/shifts/shift%2F1'),
      expect.stringContaining('/api/v1/requirements'),
      expect.stringContaining('/api/v1/requirements'),
      expect.stringContaining('/api/v1/requirements/requirement%2F1'),
      expect.stringContaining('/api/v1/requirements/requirement%2F1'),
    ]);
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[7][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[11][1].method).toBe('DELETE');
  });
});

describe('schedule publication API', () => {
  it('reads publication state/history and posts only the schedule id', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ has_published: false, publication: null }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ publication: { version: { version: 1 } }, already_published: false }));
    vi.stubGlobal('fetch', fetchMock);

    await getPublishedSchedule();
    await getScheduleVersions();
    await publishSchedule('schedule/1');

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/schedule/published');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/schedule/versions');
    expect(fetchMock.mock.calls[2][0]).toContain('/api/v1/schedule/publish');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ schedule_id: 'schedule/1' });
  });

  it('loads draft and historical schedule diffs through the backend', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ has_changes: true, changes: [], task_impacts: [] }))
      .mockResolvedValueOnce(jsonResponse({ has_changes: false, changes: [], task_impacts: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await getCurrentScheduleDiff();
    await getScheduleVersionDiff(2, 1);

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/schedule/diff');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/schedule/versions/2/diff?against_version=1');
  });

  it('downloads the published schedule as a CSV blob', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('schedule_version,employee_name\n1,Rahul\n', {
      status: 200,
      headers: { 'Content-Type': 'text/csv' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const blob = await downloadPublishedSchedule();
    expect(blob.type).toBe('text/csv');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/schedule/published/export');
  });
});

describe('Scheduling Co-pilot API', () => {
  it('interprets a request and confirms only the reviewed directive', async () => {
    const interpretation: CopilotInterpretation = {
      status: 'ready',
      source_text: 'No overtime this week',
      summary: 'Do not allow overtime.',
      explanation: [],
      clarification: null,
      directive: {
        directive_type: 'allow_overtime',
        value: false,
        start_date: '2026-11-02',
        end_date: '2026-11-08',
        summary: 'Do not allow overtime',
      },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(interpretation))
      .mockResolvedValueOnce(jsonResponse({ id: 'directive-1', ...interpretation.directive }, 201));
    vi.stubGlobal('fetch', fetchMock);

    await expect(interpretSchedulingCopilot('No overtime this week')).resolves.toEqual(interpretation);
    await confirmSchedulingDirective('No overtime this week', interpretation.directive);

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/copilot/interpret');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/copilot/directives');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      source_text: 'No overtime this week',
      directive: interpretation.directive,
    });
  });

  it('lists and revokes temporary rules', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ id: 'directive/1', status: 'revoked' }));
    vi.stubGlobal('fetch', fetchMock);
    await getTemporarySchedulingDirectives();
    await revokeSchedulingDirective('directive/1');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/copilot/directives');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/copilot/directives/directive%2F1');
    expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');
  });

  it('previews and confirms workforce imports through the review boundary', async () => {
    const preview: EmployeeImportPreview = {
      status: 'ready', source_name: 'team.csv', detected_columns: ['name', 'role', 'hourly_pay'],
      rows: [{ name: 'Rahul', role: 'Barista', skills: [], hourly_pay: 20, max_weekly_hours: 40, availability: [], status: 'active' }],
      row_errors: [], warnings: [], summary: 'Found 1 valid employee row(s).',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse({ imported: [{ id: 'employee-1', name: 'Rahul' }], count: 1, source_name: 'team.csv' }));
    vi.stubGlobal('fetch', fetchMock);

    await previewEmployeeImport('name,role,hourly_pay\nRahul,Barista,20', 'team.csv');
    await confirmEmployeeImport([...preview.rows], 'team.csv');

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/copilot/employees/import/preview');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/copilot/employees/import/confirm');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      rows: preview.rows,
      source_name: 'team.csv',
    });
  });
});

describe('operational task API', () => {
  it('lists, creates, updates, and deletes tasks through the manager API', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 'task-1', title: 'Open' }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'task-1', title: 'Open' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'task-1', title: 'Updated' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await getTasks();
    await createTask({ title: 'Open', task_date: '2026-10-20', start_time: '09:00:00', end_time: '10:00:00' });
    await updateTask('task/1', { title: 'Updated' });
    await deleteTask('task/1');

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/tasks');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][0]).toContain('/api/v1/tasks/task%2F1');
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
  });
});

describe('optimizeSchedule', () => {
  it('POSTs the problem and returns the optimizer answer untouched', async () => {
    const answer = { status: 'optimal', assignments: [], violations: [] };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(answer));
    vi.stubGlobal('fetch', fetchMock);
    const result = await optimizeSchedule({
      start_date: '2026-10-05',
      end_date: '2026-10-11',
    });
    expect(result.status).toBe('optimal');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/optimize');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      start_date: '2026-10-05',
      end_date: '2026-10-11',
    });
  });
});

describe('P07 leave API methods', () => {
  it('uses the v2 leave routes and posts typed workflow actions', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 'leave-1', status: 'pending' }]))
      .mockResolvedValueOnce(jsonResponse({ leave: { id: 'leave-1' }, impacted_shifts: [] }))
      .mockResolvedValueOnce(jsonResponse({ id: 'leave-1', status: 'approved' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'optimal', stored_as_current: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLeaveRequests()).resolves.toHaveLength(1);
    await getLeaveImpact('leave/1');
    await approveLeaveRequest('leave/1');
    await reoptimizeSchedule();

    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/leave/leave%2F1/impact');
    expect(fetchMock.mock.calls[2][0]).toContain('/api/v1/leave/leave%2F1/approve');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(fetchMock.mock.calls[3][0]).toContain('/api/v1/reoptimize');
  });

  it('posts new leave requests without computing any scheduling impact in the client', async () => {
    const payload = {
      employee_id: 'e1', start_date: '2026-10-09', end_date: '2026-10-09',
      period: 'morning' as const, category: 'personal' as const, reason: '',
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: 'leave-1', ...payload, status: 'pending' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    await createLeaveRequest(payload);
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/leave');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(payload);
  });
});

describe('P08 scheduling rules API methods', () => {
  it('reads and persists the rule profile through the versioned rules resource', async () => {
    const rules = {
      default_max_weekly_hours: 36,
      max_hours_per_day: 9,
      minimum_rest_hours: 11,
      max_shifts_per_day: 2,
      allow_overtime: true,
      rotate_weekends: true,
      honor_preferences: true,
      weights: { labor_cost: 1.5, extra_hours: 8, preference: 0, balance: 0.7 },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(rules))
      .mockResolvedValueOnce(jsonResponse(rules));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSchedulingRules()).resolves.toEqual(rules);
    await expect(updateSchedulingRules(rules)).resolves.toEqual(rules);

    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/rules');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/rules');
    expect(fetchMock.mock.calls[1][1].method).toBe('PUT');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(rules);
  });
});
