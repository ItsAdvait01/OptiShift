// OptiShift API client. Single boundary for all backend calls.
// Backend base URL comes from VITE_API_URL; no hardcoded hosts elsewhere.
import { ApiError } from './types';
import type {
  ComparisonEnvelope,
  AuditEvent,
  AuthMember,
  AuthResponse,
  DemoDataset,
  DemoResetResponse,
  Employee,
  EmployeeCreate,
  EmployeeUpdate,
  EmployeeScheduleView,
  Availability,
  LeaveImpact,
  LeaveRequest,
  LeaveRequestCreate,
  ReoptimizationDiff,
  ScheduleGenerationRequest,
  ScheduleGenerationResponse,
  SchedulingRules,
  ScheduleResponse,
  SchedulePublicationEnvelope,
  SchedulePublishResponse,
  ScheduleDiff,
  ScheduleVersionSummary,
  Shift,
  ShiftCreate,
  ShiftTemplate,
  ShiftTemplateCreate,
  ShiftTemplateUpdate,
  ShiftUpdate,
  StaffingRequirement,
  StaffingRequirementCreate,
  StaffingRequirementUpdate,
  Task,
  TaskCreate,
  TaskUpdate,
  Workspace,
  WorkspaceCreate,
  WorkspaceMembershipOption,
  WorkspaceUpdate,
  SelfLeaveRequestCreate,
  WorkspaceInvitationCreated,
  WorkspaceMembership,
  WorkspaceRole,
  CopilotInterpretation,
  TemporarySchedulingDirective,
  EmployeeImportPreview,
  EmployeeImportResponse,
  EmployeeImportRow,
} from './types';

export { ApiError };

export const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:8001';

const AUTH_TOKEN_KEY = 'optishift.access_token';
const WORKSPACE_KEY = 'optishift.workspace_id';

export const AUTH_REQUIRED = import.meta.env.VITE_AUTH_REQUIRED === 'true';

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(AUTH_TOKEN_KEY);
}

export function storeAccessToken(token: string): void {
  window.localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAccessToken(): void {
  window.localStorage.removeItem(AUTH_TOKEN_KEY);
}

export function getActiveWorkspaceId(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(WORKSPACE_KEY);
}

export function setActiveWorkspaceId(workspaceId: string): void {
  window.localStorage.setItem(WORKSPACE_KEY, workspaceId);
}

export function clearActiveWorkspaceId(): void {
  window.localStorage.removeItem(WORKSPACE_KEY);
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toDetail(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === 'string') return detail;
    return JSON.stringify(detail);
  }
  if (typeof body === 'string' && body.length > 0) return body;
  return fallback;
}

async function request<T>(
  path: string,
  init?: RequestInit,
  options: { includeWorkspaceHeader?: boolean } = {},
): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers(init?.headers);
    headers.set('Content-Type', 'application/json');
    const token = getAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const workspaceId = getActiveWorkspaceId();
    if (workspaceId && options.includeWorkspaceHeader !== false) {
      headers.set('X-OptiShift-Workspace', workspaceId);
    }
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new ApiError(0, 'Could not reach the OptiShift backend.');
  }
  const body = await parseBody(response);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      toDetail(body, `Request failed (${response.status}).`),
    );
  }
  if (init?.method && init.method !== 'GET') {
    window.dispatchEvent(new Event('optishift:data-changed'));
  }
  return body as T;
}

export async function getActivity(limit = 10): Promise<AuditEvent[]> {
  return request<AuditEvent[]>(`/api/v1/activity?limit=${encodeURIComponent(limit)}`);
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function bootstrapAccount(
  email: string,
  displayName: string,
  password: string,
): Promise<AuthResponse> {
  return request<AuthResponse>('/api/v1/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ email, display_name: displayName, password }),
  });
}

export async function getCurrentUser(): Promise<AuthMember> {
  return request<AuthMember>('/api/v1/auth/me');
}

export async function getUserWorkspaces(): Promise<WorkspaceMembershipOption[]> {
  // Membership discovery must not depend on a stale workspace selector from a
  // previous account. The backend still authenticates the bearer session.
  return request<WorkspaceMembershipOption[]>('/api/v1/auth/workspaces', undefined, {
    includeWorkspaceHeader: false,
  });
}

export async function createWorkspace(
  payload: WorkspaceCreate,
): Promise<WorkspaceMembershipOption> {
  return request<WorkspaceMembershipOption>('/api/v1/auth/workspaces', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, { includeWorkspaceHeader: false });
}

export async function logout(): Promise<void> {
  try {
    await request<null>('/api/v1/auth/logout', { method: 'POST' });
  } finally {
    clearAccessToken();
    clearActiveWorkspaceId();
  }
}

export async function getWorkspaceMembers(): Promise<AuthMember[]> {
  return request<AuthMember[]>('/api/v1/workspace/members');
}

export async function createWorkspaceInvitation(
  email: string,
  role: Exclude<WorkspaceRole, 'owner'>,
): Promise<WorkspaceInvitationCreated> {
  return request<WorkspaceInvitationCreated>('/api/v1/workspace/invitations', {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
}

export async function updateWorkspaceMemberRole(
  membershipId: string,
  role: WorkspaceRole,
): Promise<WorkspaceMembership> {
  return request<WorkspaceMembership>(
    `/api/v1/workspace/members/${encodeURIComponent(membershipId)}/role`,
    { method: 'PATCH', body: JSON.stringify({ role }) },
  );
}

export async function revokeWorkspaceMember(membershipId: string): Promise<WorkspaceMembership> {
  return request<WorkspaceMembership>(
    `/api/v1/workspace/members/${encodeURIComponent(membershipId)}`,
    { method: 'DELETE' },
  );
}

export async function linkEmployeeAccount(employeeId: string, userId: string): Promise<Employee> {
  return request<Employee>(`/api/v1/employees/${encodeURIComponent(employeeId)}/link`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });
}

export async function unlinkEmployeeAccount(employeeId: string): Promise<Employee> {
  return request<Employee>(`/api/v1/employees/${encodeURIComponent(employeeId)}/link`, {
    method: 'DELETE',
  });
}

export async function getOwnEmployee(): Promise<Employee> {
  return request<Employee>('/api/v1/me/employee');
}

export async function updateOwnAvailability(availability: Availability[]): Promise<Employee> {
  return request<Employee>('/api/v1/me/employee/availability', {
    method: 'PATCH',
    body: JSON.stringify({ availability }),
  });
}

export async function getOwnSchedule(): Promise<EmployeeScheduleView> {
  return request<EmployeeScheduleView>('/api/v1/me/schedule');
}

export async function getOwnLeave(): Promise<LeaveRequest[]> {
  return request<LeaveRequest[]>('/api/v1/me/leave');
}

export async function createOwnLeave(payload: SelfLeaveRequestCreate): Promise<LeaveRequest> {
  return request<LeaveRequest>('/api/v1/me/leave', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function checkHealth(): Promise<{ status: string }> {
  return request<{ status: string }>('/health');
}

export async function getEmployees(): Promise<Employee[]> {
  return request<Employee[]>('/api/v1/employees');
}

export async function getEmployee(employeeId: string): Promise<Employee> {
  return request<Employee>(
    `/api/v1/employees/${encodeURIComponent(employeeId)}`,
  );
}

export async function createEmployee(
  employee: EmployeeCreate,
): Promise<Employee> {
  return request<Employee>('/api/v1/employees', {
    method: 'POST',
    body: JSON.stringify(employee),
  });
}

export async function updateEmployee(
  employeeId: string,
  employee: EmployeeUpdate,
): Promise<Employee> {
  return request<Employee>(`/api/v1/employees/${encodeURIComponent(employeeId)}`, {
    method: 'PATCH',
    body: JSON.stringify(employee),
  });
}

export async function deactivateEmployee(employeeId: string): Promise<Employee> {
  return request<Employee>(`/api/v1/employees/${encodeURIComponent(employeeId)}`, {
    method: 'DELETE',
  });
}

export async function getWorkspace(): Promise<Workspace> {
  return request<Workspace>('/api/v1/workspace');
}

export async function updateWorkspace(patch: WorkspaceUpdate): Promise<Workspace> {
  return request<Workspace>('/api/v1/workspace', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function getShiftTemplates(): Promise<ShiftTemplate[]> {
  return request<ShiftTemplate[]>('/api/v1/shift-templates');
}

export async function createShiftTemplate(payload: ShiftTemplateCreate): Promise<ShiftTemplate> {
  return request<ShiftTemplate>('/api/v1/shift-templates', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateShiftTemplate(
  templateId: string,
  payload: ShiftTemplateUpdate,
): Promise<ShiftTemplate> {
  return request<ShiftTemplate>(`/api/v1/shift-templates/${encodeURIComponent(templateId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deactivateShiftTemplate(templateId: string): Promise<ShiftTemplate> {
  return request<ShiftTemplate>(`/api/v1/shift-templates/${encodeURIComponent(templateId)}`, {
    method: 'DELETE',
  });
}

export async function getShifts(): Promise<Shift[]> {
  return request<Shift[]>('/api/v1/shifts');
}

export async function createShift(payload: ShiftCreate): Promise<Shift> {
  return request<Shift>('/api/v1/shifts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateShift(shiftId: string, payload: ShiftUpdate): Promise<Shift> {
  return request<Shift>(`/api/v1/shifts/${encodeURIComponent(shiftId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteShift(shiftId: string): Promise<void> {
  await request<null>(`/api/v1/shifts/${encodeURIComponent(shiftId)}`, {
    method: 'DELETE',
  });
}

export async function getStaffingRequirements(): Promise<StaffingRequirement[]> {
  return request<StaffingRequirement[]>('/api/v1/requirements');
}

export async function createStaffingRequirement(
  payload: StaffingRequirementCreate,
): Promise<StaffingRequirement> {
  return request<StaffingRequirement>('/api/v1/requirements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateStaffingRequirement(
  requirementId: string,
  payload: StaffingRequirementUpdate,
): Promise<StaffingRequirement> {
  return request<StaffingRequirement>(`/api/v1/requirements/${encodeURIComponent(requirementId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteStaffingRequirement(requirementId: string): Promise<void> {
  await request<null>(`/api/v1/requirements/${encodeURIComponent(requirementId)}`, {
    method: 'DELETE',
  });
}

export async function getTasks(): Promise<Task[]> {
  return request<Task[]>('/api/v1/tasks');
}

export async function createTask(payload: TaskCreate): Promise<Task> {
  return request<Task>('/api/v1/tasks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateTask(taskId: string, payload: TaskUpdate): Promise<Task> {
  return request<Task>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteTask(taskId: string): Promise<void> {
  await request<null>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}

export async function optimizeSchedule(
  payload: ScheduleGenerationRequest,
): Promise<ScheduleGenerationResponse> {
  // Workspace inputs and rule profile stay backend-owned. Only the requested
  // date range crosses the API boundary.
  return request<ScheduleGenerationResponse>('/api/v1/optimize', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getCurrentSchedule(): Promise<ScheduleResponse> {
  // The single authoritative schedule. Absence is data (HTTP 200 with
  // has_schedule=false), not an error.
  return request<ScheduleResponse>('/api/v1/schedule');
}

export async function getPublishedSchedule(): Promise<SchedulePublicationEnvelope> {
  return request<SchedulePublicationEnvelope>('/api/v1/schedule/published');
}

export async function getScheduleVersions(): Promise<ScheduleVersionSummary[]> {
  return request<ScheduleVersionSummary[]>('/api/v1/schedule/versions');
}

export async function getCurrentScheduleDiff(): Promise<ScheduleDiff> {
  return request<ScheduleDiff>('/api/v1/schedule/diff');
}

export async function getScheduleVersionDiff(
  version: number,
  againstVersion?: number,
): Promise<ScheduleDiff> {
  const query = againstVersion === undefined ? '' : `?against_version=${encodeURIComponent(againstVersion)}`;
  return request<ScheduleDiff>(`/api/v1/schedule/versions/${encodeURIComponent(version)}/diff${query}`);
}

export async function interpretSchedulingCopilot(text: string): Promise<CopilotInterpretation> {
  return request<CopilotInterpretation>('/api/v1/copilot/interpret', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function confirmSchedulingDirective(
  sourceText: string,
  directive: CopilotInterpretation['directive'],
): Promise<TemporarySchedulingDirective> {
  if (!directive) throw new ApiError(422, 'There is no confirmed directive to apply.');
  return request<TemporarySchedulingDirective>('/api/v1/copilot/directives', {
    method: 'POST',
    body: JSON.stringify({ source_text: sourceText, directive }),
  });
}

export async function getTemporarySchedulingDirectives(): Promise<TemporarySchedulingDirective[]> {
  return request<TemporarySchedulingDirective[]>('/api/v1/copilot/directives');
}

export async function revokeSchedulingDirective(directiveId: string): Promise<TemporarySchedulingDirective> {
  return request<TemporarySchedulingDirective>(`/api/v1/copilot/directives/${encodeURIComponent(directiveId)}`, {
    method: 'DELETE',
  });
}

export async function previewEmployeeImport(content: string, sourceName?: string): Promise<EmployeeImportPreview> {
  return request<EmployeeImportPreview>('/api/v1/copilot/employees/import/preview', {
    method: 'POST',
    body: JSON.stringify({ content, source_name: sourceName }),
  });
}

export async function confirmEmployeeImport(
  rows: EmployeeImportRow[],
  sourceName?: string,
): Promise<EmployeeImportResponse> {
  return request<EmployeeImportResponse>('/api/v1/copilot/employees/import/confirm', {
    method: 'POST',
    body: JSON.stringify({ rows, source_name: sourceName }),
  });
}

export async function publishSchedule(scheduleId: string): Promise<SchedulePublishResponse> {
  return request<SchedulePublishResponse>('/api/v1/schedule/publish', {
    method: 'POST',
    body: JSON.stringify({ schedule_id: scheduleId }),
  });
}

export async function downloadPublishedSchedule(): Promise<Blob> {
  const headers = new Headers();
  const token = getAccessToken();
  const workspaceId = getActiveWorkspaceId();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (workspaceId) headers.set('X-OptiShift-Workspace', workspaceId);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/schedule/published/export`, { headers });
  } catch {
    throw new ApiError(0, 'Could not reach the OptiShift backend.');
  }
  if (!response.ok) {
    const body = await parseBody(response);
    throw new ApiError(response.status, toDetail(body, `Request failed (${response.status}).`));
  }
  return response.blob();
}

// ---------------------------------------------------------------------------
// P08 — Persisted workspace rules consumed by backend optimization
// ---------------------------------------------------------------------------

export async function getSchedulingRules(): Promise<SchedulingRules> {
  return request<SchedulingRules>('/api/v1/rules');
}

export async function updateSchedulingRules(rules: SchedulingRules): Promise<SchedulingRules> {
  return request<SchedulingRules>('/api/v1/rules', {
    method: 'PUT',
    body: JSON.stringify(rules),
  });
}

// ---------------------------------------------------------------------------
// P06 — Demo Mode + Baseline Comparison
// ---------------------------------------------------------------------------

export async function getDemoDataset(): Promise<DemoDataset> {
  // Read-only UrbanBrew Café scenario; the frontend renders it verbatim.
  return request<DemoDataset>('/api/v1/demo');
}

export async function runDemo(): Promise<ComparisonEnvelope> {
  // Baseline → P03 optimizer → comparison, all inside the backend's demo
  // workspace. The user's team and current schedule are never touched.
  return request<ComparisonEnvelope>('/api/v1/demo/run', { method: 'POST' });
}

export async function getDemoComparison(): Promise<ComparisonEnvelope> {
  return request<ComparisonEnvelope>('/api/v1/demo/comparison');
}

export async function resetDemo(): Promise<DemoResetResponse> {
  return request<DemoResetResponse>('/api/v1/demo/reset', { method: 'POST' });
}

export async function generateComparison(): Promise<ComparisonEnvelope> {
  // Normal mode: compare the current schedule against a manual baseline of
  // the same inputs. Only runs when the user explicitly asks for it.
  return request<ComparisonEnvelope>('/api/v1/comparison', { method: 'POST' });
}

export async function getComparison(): Promise<ComparisonEnvelope> {
  return request<ComparisonEnvelope>('/api/v1/comparison');
}

// ---------------------------------------------------------------------------
// P07 — Leave, approval, and re-optimization
// ---------------------------------------------------------------------------

export async function getLeaveRequests(): Promise<LeaveRequest[]> {
  return request<LeaveRequest[]>('/api/v1/leave');
}

export async function createLeaveRequest(payload: LeaveRequestCreate): Promise<LeaveRequest> {
  return request<LeaveRequest>('/api/v1/leave', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getLeaveImpact(leaveId: string): Promise<LeaveImpact> {
  return request<LeaveImpact>(`/api/v1/leave/${encodeURIComponent(leaveId)}/impact`);
}

export async function approveLeaveRequest(leaveId: string, note?: string): Promise<LeaveRequest> {
  return request<LeaveRequest>(`/api/v1/leave/${encodeURIComponent(leaveId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
}

export async function rejectLeaveRequest(leaveId: string, note?: string): Promise<LeaveRequest> {
  return request<LeaveRequest>(`/api/v1/leave/${encodeURIComponent(leaveId)}/reject`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
}

export async function reoptimizeSchedule(): Promise<ReoptimizationDiff> {
  return request<ReoptimizationDiff>('/api/v1/reoptimize', { method: 'POST' });
}

export function friendlyErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return "Couldn't reach the OptiShift backend. Is it running?";
    }
    return error.detail || 'Something went wrong. Please try again.';
  }
  return 'Something went wrong. Please try again.';
}
