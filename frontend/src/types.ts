// OptiShift frontend domain types (P04+).
// These types mirror the canonical backend_v2 contract. The frontend renders
// backend-owned schedules and never recreates optimizer/domain logic locally.

export interface Availability {
  day_of_week: number; // 0=Monday .. 6=Sunday
  start_time: string; // "HH:MM:SS"
  end_time: string;
  preferred_shift_ids: string[];
}

export interface Employee {
  id: string;
  user_id?: string | null;
  name: string;
  role: string;
  skills: string[];
  hourly_pay: number;
  max_weekly_hours: number;
  availability: Availability[];
  status: 'active' | 'inactive';
}

export interface EmployeeCreate {
  name: string;
  role: string;
  skills: string[];
  hourly_pay: number;
  max_weekly_hours: number;
  availability: Availability[];
  status: 'active' | 'inactive';
}

export interface EmployeeUpdate {
  name?: string;
  role?: string;
  skills?: string[];
  hourly_pay?: number;
  max_weekly_hours?: number;
  availability?: Availability[];
  status?: 'active' | 'inactive';
}

export interface ShiftTemplate {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  required_role: string | null;
  min_employees: number;
  required_skills: string[];
  active: boolean;
}

export interface ShiftTemplateCreate {
  name: string;
  start_time: string;
  end_time: string;
  required_role?: string | null;
  min_employees?: number;
  required_skills?: string[];
  active?: boolean;
}

export interface ShiftTemplateUpdate {
  name?: string;
  start_time?: string;
  end_time?: string;
  required_role?: string | null;
  min_employees?: number;
  required_skills?: string[];
  active?: boolean;
}

export interface Shift {
  id: string;
  template_id: string | null;
  name: string;
  shift_date: string; // "YYYY-MM-DD"
  start_time: string;
  end_time: string;
  required_role: string | null;
}

export interface ShiftCreate {
  template_id?: string | null;
  name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  required_role?: string | null;
}

export interface ShiftUpdate {
  template_id?: string | null;
  name?: string;
  shift_date?: string;
  start_time?: string;
  end_time?: string;
  required_role?: string | null;
}

export interface StaffingRequirement {
  id: string;
  shift_id: string;
  min_employees: number;
  required_skills: string[];
  minimum_roles: Record<string, number>;
  minimum_skills: Record<string, number>;
}

export interface StaffingRequirementCreate {
  shift_id: string;
  min_employees: number;
  required_skills?: string[];
  minimum_roles?: Record<string, number>;
  minimum_skills?: Record<string, number>;
}

export interface StaffingRequirementUpdate {
  shift_id?: string;
  min_employees?: number;
  required_skills?: string[];
  minimum_roles?: Record<string, number>;
  minimum_skills?: Record<string, number>;
}

export type TaskCriticality = 'critical' | 'high' | 'medium' | 'low';

export interface Task {
  id: string;
  title: string;
  task_date: string;
  start_time: string;
  end_time: string;
  employee_id: string | null;
  required_skills: string[];
  criticality: TaskCriticality;
  priority: number;
  replacement_allowed: boolean;
}

export interface TaskCreate {
  title: string;
  task_date: string;
  start_time: string;
  end_time: string;
  employee_id?: string | null;
  required_skills?: string[];
  criticality?: TaskCriticality;
  priority?: number;
  replacement_allowed?: boolean;
}

export interface TaskUpdate {
  title?: string;
  task_date?: string;
  start_time?: string;
  end_time?: string;
  employee_id?: string | null;
  required_skills?: string[];
  criticality?: TaskCriticality;
  priority?: number;
  replacement_allowed?: boolean;
}

export interface ObjectiveWeights {
  labor_cost: number;
  extra_hours: number;
  preference: number;
  balance: number;
}

export interface OptimizeRequest {
  employees: Employee[];
  shifts: Shift[];
  requirements: StaffingRequirement[];
  weights?: ObjectiveWeights;
}

export interface Assignment {
  employee_id: string;
  shift_id: string;
  assigned_date: string;
}

export interface OptimizationMetrics {
  total_labor_cost: number;
  total_hours: number;
  extra_hours_total: number;
  max_hours_per_employee: number;
  min_hours_per_employee: number;
  employee_hours: Record<string, number>;
  shifts_staffed: number;
  shifts_total: number;
}

export interface ObjectiveBreakdown {
  labor_cost: number;
  labor_cost_weighted: number;
  extra_hours: number;
  extra_hours_weighted: number;
  preference_penalty: number;
  preference_weighted: number;
  balance_term: number;
  balance_weighted: number;
  total_objective: number;
}

export type OptimizationStatus = 'optimal' | 'infeasible' | 'error';

export interface OptimizationResult {
  status: OptimizationStatus;
  assignments: Assignment[];
  metrics: OptimizationMetrics | null;
  violations: string[];
  objective_breakdown: ObjectiveBreakdown | null;
  solver: { solver: string; status: string; solve_seconds?: number | null };
  explanation: string[];
}

export interface ScheduleGenerationRequest {
  start_date: string;
  end_date: string;
}

export interface ScheduleGenerationResponse extends OptimizationResult {
  run_id: string;
  schedule_id: string | null;
  current_schedule_id: string | null;
  stored_as_current: boolean;
}
export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

// Authoritative current schedule (P05). Mirrors the backend
// CurrentSchedule / ScheduleResponse — rendered verbatim, never rebuilt.
export interface CurrentSchedule {
  id: string;
  generated_at: string; // ISO-8601 timestamp
  status: OptimizationStatus;
  assignments: Assignment[];
  shifts: Shift[];
  employees: Employee[];
  requirements: StaffingRequirement[];
  // Present on every backend_v2 response; optional here so focused UI tests
  // can use small schedule fixtures without duplicating the full snapshot.
  rules?: SchedulingRules;
  metrics: OptimizationMetrics;
  objective_breakdown: ObjectiveBreakdown | null;
  explanation: string[];
  solver: { solver: string; status: string; solve_seconds?: number | null };
  input_snapshot?: ScheduleInputSnapshot;
  input_hash?: string;
}

export interface ScheduleInputSnapshot {
  workspace_id: string;
  start_date: string;
  end_date: string;
  employees: Employee[];
  shifts: Shift[];
  requirements: StaffingRequirement[];
  rules: SchedulingRules;
  leave_requests: LeaveRequest[];
  temporary_directives?: TemporarySchedulingDirective[];
}

export interface ScheduleResponse {
  has_schedule: boolean;
  schedule: CurrentSchedule | null;
  is_stale: boolean;
}

export interface ScheduleVersionSummary {
  id: string;
  version: number;
  schedule_id: string;
  published_at: string;
  published_by_user_id: string | null;
  published_by_name: string;
  is_current: boolean;
}

export interface SchedulePublication {
  version: ScheduleVersionSummary;
  schedule: CurrentSchedule;
}

export interface SchedulePublicationEnvelope {
  has_published: boolean;
  publication: SchedulePublication | null;
}

export interface SchedulePublishResponse {
  publication: SchedulePublication;
  already_published: boolean;
}

export interface ScheduleDiffReference {
  version: number | null;
  label: string;
  schedule_id: string | null;
  published_at: string | null;
  published_by_name: string | null;
}

export type ScheduleChangeType =
  | 'assignment_added'
  | 'assignment_removed'
  | 'employee_replaced'
  | 'shift_changed';

export interface ScheduleChange {
  change_type: ScheduleChangeType;
  assigned_date: string;
  shift_id: string;
  shift_name: string;
  old_employee_id: string | null;
  old_employee_name: string | null;
  new_employee_id: string | null;
  new_employee_name: string | null;
  old_start_time: string | null;
  old_end_time: string | null;
  new_start_time: string | null;
  new_end_time: string | null;
  explanation: string;
}

export interface ScheduleTaskImpact {
  task_id: string;
  title: string;
  task_date: string;
  start_time: string;
  end_time: string;
  employee_id: string | null;
  employee_name: string | null;
  criticality: TaskCriticality;
  impact_type: string;
  requires_review: boolean;
  explanation: string;
}

export interface ScheduleDiff {
  from_reference: ScheduleDiffReference;
  to_reference: ScheduleDiffReference;
  changes: ScheduleChange[];
  task_impacts: ScheduleTaskImpact[];
  metrics_before: OptimizationMetrics | null;
  metrics_after: OptimizationMetrics | null;
  labor_cost_delta: number | null;
  total_hours_delta: number | null;
  covered_shifts_delta: number | null;
  summary: string[];
  explanation: string[];
  has_changes: boolean;
}

export type CopilotDirectiveType =
  | 'allow_overtime'
  | 'max_hours_per_day'
  | 'minimum_rest_hours'
  | 'max_shifts_per_day';

export interface TemporarySchedulingDirectiveDraft {
  directive_type: CopilotDirectiveType;
  value: boolean | number;
  start_date: string;
  end_date: string;
  summary: string;
}

export interface CopilotInterpretation {
  status: 'ready' | 'needs_clarification' | 'unsupported';
  source_text: string;
  summary: string;
  explanation: string[];
  clarification: string | null;
  directive: TemporarySchedulingDirectiveDraft | null;
}

export interface TemporarySchedulingDirective extends TemporarySchedulingDirectiveDraft {
  id: string;
  source_text: string;
  status: 'active' | 'revoked';
  created_at: string;
  created_by_user_id: string | null;
  created_by_name: string;
  revoked_at: string | null;
}

export interface EmployeeImportRow {
  name: string;
  role: string;
  skills: string[];
  hourly_pay: number;
  max_weekly_hours: number;
  availability: Availability[];
  status: 'active' | 'inactive';
}

export interface EmployeeImportPreview {
  status: 'ready' | 'needs_review' | 'invalid';
  source_name: string | null;
  detected_columns: string[];
  rows: EmployeeImportRow[];
  row_errors: string[];
  warnings: string[];
  summary: string;
}

export interface EmployeeImportResponse {
  imported: Employee[];
  count: number;
  source_name: string | null;
}

// ---------------------------------------------------------------------------
// P06 — Demo Mode + Baseline Comparison
// ---------------------------------------------------------------------------

export interface Business {
  id: string;
  name: string;
  location: string;
}

// Backend-owned UrbanBrew Café scenario served by GET /api/v1/demo.
// Rendered verbatim — the frontend never builds demo data itself.
export interface DemoDataset {
  business: Business;
  description: string;
  horizon_days: number;
  week_start: string; // "YYYY-MM-DD"
  week_end: string;
  currency: string;
  currency_symbol: string;
  employees: Employee[];
  shifts: Shift[];
  requirements: StaffingRequirement[];
}

export interface Workspace {
  id: string;
  name: string;
  location: string;
  timezone: string;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceUpdate {
  name?: string;
  location?: string;
  timezone?: string;
  currency?: string;
}

export interface WorkspaceCreate {
  name: string;
  location?: string;
  timezone?: string;
  currency?: string;
}

export type WorkspaceRole = 'owner' | 'manager' | 'employee';

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'disabled';
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMembership {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  status: 'active' | 'revoked';
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMembershipOption {
  membership: WorkspaceMembership;
  workspace: Workspace;
}

export interface AuthResponse {
  access_token: string;
  token_type: 'bearer';
  user: AuthUser;
  membership: WorkspaceMembership;
}

export interface AuthMember {
  user: AuthUser;
  membership: WorkspaceMembership;
}

export interface WorkspaceInvitation {
  id: string;
  workspace_id: string;
  email: string;
  role: WorkspaceRole;
  invited_by_user_id: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface WorkspaceInvitationCreated {
  invitation: WorkspaceInvitation;
  invitation_token: string;
}

export interface EmployeeScheduleView {
  has_schedule: boolean;
  is_stale: boolean;
  employee_id: string;
  schedule_id: string | null;
  generated_at: string | null;
  assignments: Assignment[];
  shifts: Shift[];
  publication_version?: number | null;
  published_at?: string | null;
}

export interface AuditEvent {
  id: string;
  workspace_id: string;
  occurred_at: string;
  actor_type: string;
  actor_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  request_id: string | null;
  metadata: Record<string, unknown>;
}

export interface SelfLeaveRequestCreate {
  start_date: string;
  end_date: string;
  period?: LeavePeriod;
  category: LeaveCategory;
  reason?: string;
}

// Deterministic manual-approach baseline (never claims optimality).
export interface BaselineSchedule {
  status: 'baseline';
  assignments: Assignment[];
  shifts: Shift[];
  employees: Employee[];
  requirements: StaffingRequirement[];
  metrics: OptimizationMetrics;
  solver: { solver: string; status: string; solve_seconds?: number | null };
  explanation: string[];
}

// Signed deltas. Positive cost_saved = money saved; negative means the
// optimized schedule costs more and is reported honestly, never flipped.
export interface ComparisonImprovements {
  cost_saved: number | null;
  cost_saved_percent: number | null;
  hours_change: number | null;
  coverage_change: number | null;
  extra_hours_change: number | null;
  work_balance_change: number | null;
}

export interface ScheduleComparison {
  id: string;
  generated_at: string;
  currency: string;
  currency_symbol: string;
  baseline: BaselineSchedule;
  optimized: CurrentSchedule;
  improvements: ComparisonImprovements;
  summary: string;
}

// Envelope for comparison reads; absence is data (HTTP 200), mirroring the
// schedule envelope.
export interface ComparisonEnvelope {
  has_comparison: boolean;
  comparison: ScheduleComparison | null;
}

export interface DemoResetResponse {
  reset: boolean;
}

// ---------------------------------------------------------------------------
// P08 — Workspace scheduling rules (backend-enforced settings)
// ---------------------------------------------------------------------------

export interface SchedulingRules {
  default_max_weekly_hours: number;
  max_hours_per_day: number;
  minimum_rest_hours: number;
  max_shifts_per_day: number;
  allow_overtime: boolean;
  // Returned by the API for round-tripping; not exposed as active controls
  // until the optimizer has the historical preference inputs to enforce it.
  rotate_weekends: boolean;
  honor_preferences: boolean;
  weights: ObjectiveWeights;
}

// ---------------------------------------------------------------------------
// P07 — Leave, approval, and re-optimization
// ---------------------------------------------------------------------------

export type LeavePeriod = 'full_day' | 'morning' | 'evening';
export type LeaveCategory =
  | 'personal'
  | 'sick'
  | 'vacation'
  | 'family'
  | 'education'
  | 'other';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';
export type LeaveActorRole = 'owner' | 'manager' | 'employee' | 'local-development';

export interface LeaveActor {
  user_id: string | null;
  name: string;
  role: LeaveActorRole;
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  period: LeavePeriod;
  category: LeaveCategory;
  reason: string;
  status: LeaveStatus;
  created_at: string;
  updated_at: string;
  decision_note: string | null;
  submitted_by?: LeaveActor | null;
}

export interface LeaveRequestCreate {
  employee_id: string;
  start_date: string;
  end_date: string;
  period: LeavePeriod;
  category: LeaveCategory;
  reason: string;
}

export interface ReplacementCandidate {
  employee_id: string;
  employee_name: string;
  qualified: boolean;
  skills_match_percent: number;
  projected_weekly_hours: number | null;
  projected_weekly_cap: number | null;
  blocked_reason: string | null;
}

export interface ImpactedShift {
  shift_id: string;
  shift_name: string;
  shift_date: string;
  affected_assignment_count: number;
  required_staffing: number;
  current_staffing: number;
  candidates: ReplacementCandidate[];
}

export interface ImpactedTask {
  task_id: string;
  title: string;
  task_date: string;
  criticality: string;
}

export interface LeaveImpact {
  leave: LeaveRequest;
  impacted_shifts: ImpactedShift[];
  impacted_tasks: ImpactedTask[];
  risk_level: 'none' | 'low' | 'medium' | 'high';
  explanation: string[];
}

export interface AssignmentChange {
  employee_id: string;
  shift_id: string;
  assigned_date: string;
}

export interface ReoptimizationDiff {
  status: OptimizationStatus;
  stored_as_current: boolean;
  before_schedule_id: string;
  after_schedule_id: string | null;
  assignments_added: AssignmentChange[];
  assignments_removed: AssignmentChange[];
  metrics_before: OptimizationMetrics;
  metrics_after: OptimizationMetrics | null;
  violations: string[];
  explanation: string[];
}
