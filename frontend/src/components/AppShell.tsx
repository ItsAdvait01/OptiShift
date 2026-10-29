// Forest & Sage shell: persistent desktop sidebar, mobile horizontal navigation,
// workspace controls, and a theme-aware header around the routed content.
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  Palmtree,
  Play,
  Settings,
  SlidersHorizontal,
  Store,
  Users,
  Zap,
  LoaderCircle,
  Bell,
  LogOut,
  Moon,
  Sun,
} from 'lucide-react';
import { createWorkspace, friendlyErrorMessage, getUserWorkspaces } from '../api';
import { useWorkspace } from '../hooks';
import { useTheme } from '../theme';
import { useOperations } from '../useOperations';
import type { AuthMember, WorkspaceCreate, WorkspaceMembershipOption } from '../types';

interface NavItem {
  to: string;
  label: string;
  hint: string;
  icon: ReactNode;
  badge?: number;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Overview',
    hint: "Today's summary",
    icon: <LayoutDashboard className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/schedule',
    label: 'Schedule',
    hint: 'See who works when',
    icon: <CalendarDays className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/demo',
    label: 'Demo Mode',
    hint: 'UrbanBrew walkthrough',
    icon: <Play className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/team',
    label: 'My Team',
    hint: 'Staff & work limits',
    icon: <Users className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/time-off',
    label: 'Time Off',
    hint: 'Vacation & requests',
    icon: <Palmtree className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/tasks',
    label: 'Tasks',
    hint: 'Operational work',
    icon: <ClipboardList className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/rules',
    label: 'Rules',
    hint: 'Shift & hour limits',
    icon: <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
  {
    to: '/settings',
    label: 'Settings',
    hint: 'Store & preferences',
    icon: <Settings className="h-[18px] w-[18px]" aria-hidden="true" />,
  },
];

function SidebarNav({ pendingCount }: { pendingCount: number | null }) {
  return (
    <nav className="shell-nav" aria-label="Primary">
      {['Workspace', 'Configuration'].map((group) => <div key={group} className="shell-nav-group">
      <p className="shell-nav-heading">{group}</p>
      {NAV_ITEMS.filter((item) => group === 'Configuration' ? ['/rules', '/settings'].includes(item.to) : !['/rules', '/settings'].includes(item.to)).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) =>
            `shell-nav-link flex items-start gap-3 transition-colors ${
              isActive
                ? 'bg-brand-dark text-on-brand-dark font-semibold shadow-soft'
                : 'text-muted hover:bg-surface-soft hover:text-ink'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={`mt-0.5 shrink-0 ${isActive ? 'text-on-brand-dark' : 'text-muted'}`}>
                {item.icon}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center justify-between">
                  <span className="whitespace-nowrap text-[13px] font-semibold leading-5">{item.label}</span>
                  {item.to === '/time-off' && pendingCount != null && pendingCount > 0 && (
                    <span aria-label={`${pendingCount} pending time-off requests`} className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-coral px-1 text-[10px] font-bold text-on-brand">
                      {pendingCount}
                    </span>
                  )}
                </span>
                <span className={`shell-nav-hint mt-0.5 text-[10px] leading-4 ${isActive ? 'text-brand-highlight' : 'text-muted'}`}>{item.hint}</span>
              </span>
            </>
          )}
        </NavLink>
      ))}</div>)}
    </nav>
  );
}

export default function AppShell({
  backendStatus,
  currentMember,
  onLogout,
  onWorkspaceChange,
  children,
}: {
  backendStatus: string;
  currentMember?: AuthMember | null;
  onLogout?: () => Promise<void>;
  onWorkspaceChange?: (workspaceId: string) => Promise<void>;
  children: ReactNode;
}) {
  const isConnected = backendStatus === 'Backend connected';
  const { theme, toggleTheme } = useTheme();
  const [openedAt] = useState(() => new Date());
  const { workspace } = useWorkspace();
  const operations = useOperations();
  const workspaceLabel = workspace ? `${workspace.name} · ${workspace.location}` : 'Workspace';
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceMembershipOption[]>([]);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(Boolean(onWorkspaceChange));
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceSwitching, setWorkspaceSwitching] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [createWorkspaceBusy, setCreateWorkspaceBusy] = useState(false);
  const [createWorkspaceError, setCreateWorkspaceError] = useState<string | null>(null);
  const [createWorkspaceForm, setCreateWorkspaceForm] = useState<WorkspaceCreate>({
    name: '',
    location: '',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
  });

  const loadWorkspaceOptions = useCallback(async () => {
    if (!onWorkspaceChange) return;
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      setWorkspaceOptions(await getUserWorkspaces());
    } catch (error: unknown) {
      setWorkspaceError(friendlyErrorMessage(error));
    } finally {
      setWorkspaceLoading(false);
    }
  }, [onWorkspaceChange]);

  useEffect(() => {
    void loadWorkspaceOptions();
  }, [loadWorkspaceOptions]);

  const currentOption = workspaceOptions.find(
    (option) => option.workspace.id === workspace?.id,
  );
  const identityName = currentMember?.user.display_name ?? 'Workspace manager';
  const identityRole = currentOption?.membership.role ?? currentMember?.membership.role ?? 'owner';
  const identityInitials = identityName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'WM';

  async function chooseWorkspace(workspaceId: string): Promise<void> {
    setWorkspaceMenuOpen(false);
    if (!onWorkspaceChange || workspaceId === workspace?.id) return;
    setWorkspaceSwitching(true);
    try {
      await onWorkspaceChange(workspaceId);
    } finally {
      setWorkspaceSwitching(false);
    }
  }

  async function submitCreateWorkspace(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!onWorkspaceChange) return;
    setCreateWorkspaceBusy(true);
    setCreateWorkspaceError(null);
    try {
      const created = await createWorkspace({
        name: createWorkspaceForm.name.trim(),
        location: createWorkspaceForm.location?.trim() || undefined,
        timezone: createWorkspaceForm.timezone?.trim() || undefined,
        currency: createWorkspaceForm.currency?.trim().toUpperCase() || undefined,
      });
      setCreateWorkspaceOpen(false);
      setWorkspaceSwitching(true);
      await onWorkspaceChange(created.workspace.id);
    } catch (error: unknown) {
      setCreateWorkspaceError(friendlyErrorMessage(error));
      setWorkspaceSwitching(false);
    } finally {
      setCreateWorkspaceBusy(false);
    }
  }

  return (
    <div className="app-shell text-ink">
      {/* ── Persistent Sidebar ─────────────────────────────────── */}
      <aside className="app-sidebar">
        {/* Brand */}
        <div className="shell-brand flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-brand-dark text-on-brand-dark shadow-soft">
            <Zap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col">
            <span className="text-[16px] font-bold leading-5 tracking-tight text-ink">OptiShift</span>
            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Operations engine</span>
          </div>
        </div>

        {/* Navigation */}
        <div className="shell-nav-container">
          <SidebarNav pendingCount={operations.loading || operations.errors.leaves ? null : operations.leaves.filter((leave) => leave.status === 'pending').length} />
        </div>

        {/* Backend connection state, never a fabricated optimizer result. */}
        <div className="shell-help mx-1 mt-4 rounded-[10px] border border-line bg-surface-muted p-3">
          <p className="op-eyebrow">System health</p>
          <div className="mt-2 flex items-center gap-2 text-xs font-bold"><span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-brand ring-4 ring-brand-soft' : 'bg-coral'}`} />{backendStatus}</div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">{operations.publication?.has_published ? `Published schedule v${operations.publication.publication?.version.version}` : 'Workspace operations console'}</p>
        </div>
        <div className="shell-profile mt-4 hidden items-center gap-2.5 border-t border-line px-2 pt-3 md:flex">
          <div className="op-avatar" aria-label={identityName}>{identityInitials}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold" title={identityName}>{identityName}</p><p className="mt-0.5 text-[10px] capitalize text-muted">Workspace {identityRole}</p></div>
          {onLogout && <button type="button" onClick={() => void onLogout()} className="text-muted hover:text-brand" aria-label="Sign out" title="Sign out"><LogOut className="h-4 w-4" /></button>}
        </div>
      </aside>

      {/* ── Right Panel ────────────────────────────────────────── */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Sticky Top Header */}
        <header className="shell-topbar">
          {/* Workspace Selector */}
          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              className="flex max-w-full items-center gap-2 rounded-lg px-1 text-left transition-colors enabled:hover:bg-surface-soft disabled:cursor-default"
              aria-label="Select workspace"
              aria-haspopup="menu"
              aria-expanded={workspaceMenuOpen}
              disabled={!onWorkspaceChange || workspaceSwitching}
              onClick={() => setWorkspaceMenuOpen((open) => !open)}
            >
              <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-brand"><Store className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0"><span className="block max-w-[260px] truncate text-[13px] font-bold text-ink">{workspaceLabel}</span><span className="mt-0.5 hidden text-[11px] text-muted sm:block">{new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: workspace?.timezone || undefined }).format(openedAt)} · {workspace?.timezone ?? 'Local time'}</span></span>
              {workspaceSwitching ? (
                <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
              )}
            </button>
            {workspaceMenuOpen && onWorkspaceChange && (
              <div role="menu" aria-label="Available workspaces" className="absolute left-0 top-full z-20 mt-2 max-h-[70dvh] w-80 max-w-[calc(100vw-28px)] overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-panel">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Your workspaces</div>
                {workspaceLoading && <div className="px-2 py-3 text-sm text-muted">Loading workspaces…</div>}
                {workspaceError && (
                  <div className="m-1 rounded-md border border-coral-soft bg-coral-soft p-2 text-xs text-on-coral-soft" role="alert">
                    <p>{workspaceError}</p>
                    <button type="button" className="mt-1 font-semibold underline" onClick={() => void loadWorkspaceOptions()}>Retry</button>
                  </div>
                )}
                {!workspaceLoading && !workspaceError && workspaceOptions.length === 0 && (
                  <div className="px-2 py-3 text-sm text-muted">No active workspace memberships.</div>
                )}
                {!workspaceLoading && !workspaceError && workspaceOptions.map((option) => {
                  const selected = option.workspace.id === workspace?.id;
                  return (
                    <button
                      key={option.workspace.id}
                      type="button"
                      role="menuitem"
                      className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left hover:bg-surface-soft"
                      onClick={() => void chooseWorkspace(option.workspace.id)}
                    >
                      <span className="mt-0.5 w-4 shrink-0 text-brand">{selected && <Check className="h-4 w-4" aria-hidden="true" />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{option.workspace.name}</span>
                        <span className="block truncate text-[11px] text-muted">{option.workspace.location} · {option.membership.role}</span>
                      </span>
                    </button>
                  );
                })}
                <div className="mt-1 border-t border-line pt-1">
                  {!createWorkspaceOpen ? (
                    <button
                      type="button"
                      className="w-full rounded-md px-2 py-2 text-left text-[13px] font-semibold text-brand hover:bg-surface-soft"
                      onClick={() => {
                        setCreateWorkspaceError(null);
                        setCreateWorkspaceOpen(true);
                      }}
                    >
                      + Create workspace
                    </button>
                  ) : (
                    <form aria-label="Create workspace" onSubmit={(event) => void submitCreateWorkspace(event)} className="space-y-2 px-2 py-2">
                      <div className="text-[13px] font-semibold text-ink">Create workspace</div>
                      {createWorkspaceError && <div role="alert" className="rounded-md border border-coral-soft bg-coral-soft p-2 text-xs text-on-coral-soft">{createWorkspaceError}</div>}
                      <label className="block text-[11px] font-medium text-ink-2">
                        Name
                        <input
                          aria-label="New workspace name"
                          required
                          maxLength={120}
                          value={createWorkspaceForm.name}
                          onChange={(event) => setCreateWorkspaceForm((form) => ({ ...form, name: event.target.value }))}
                          className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-[12px] text-ink"
                        />
                      </label>
                      <label className="block text-[11px] font-medium text-ink-2">
                        Location
                        <input
                          aria-label="New workspace location"
                          maxLength={160}
                          value={createWorkspaceForm.location}
                          onChange={(event) => setCreateWorkspaceForm((form) => ({ ...form, location: event.target.value }))}
                          className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-[12px] text-ink"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block text-[11px] font-medium text-ink-2">
                          Timezone
                          <input
                            aria-label="New workspace timezone"
                            required
                            value={createWorkspaceForm.timezone}
                            onChange={(event) => setCreateWorkspaceForm((form) => ({ ...form, timezone: event.target.value }))}
                            className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-[12px] text-ink"
                          />
                        </label>
                        <label className="block text-[11px] font-medium text-ink-2">
                          Currency
                          <input
                            aria-label="New workspace currency"
                            required
                            minLength={3}
                            maxLength={3}
                            value={createWorkspaceForm.currency}
                            onChange={(event) => setCreateWorkspaceForm((form) => ({ ...form, currency: event.target.value.toUpperCase() }))}
                            className="mt-1 h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-[12px] uppercase text-ink"
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <button type="button" disabled={createWorkspaceBusy} onClick={() => setCreateWorkspaceOpen(false)} className="rounded-md px-2 py-1.5 text-[12px] text-muted hover:bg-surface-soft">Cancel</button>
                        <button type="submit" disabled={createWorkspaceBusy} className="rounded-md bg-brand px-3 py-1.5 text-[12px] font-semibold text-on-brand disabled:opacity-60">{createWorkspaceBusy ? 'Creating…' : 'Create workspace'}</button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right side: notification + user */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="shell-icon-button"
              aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
              aria-pressed={theme === 'dark'}
              title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Moon className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            {/* Bell */}
            <button type="button" disabled aria-label="Notifications coming soon" title="Notifications coming soon" className="shell-icon-button hidden opacity-40 sm:inline-flex">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </button>
            <Link to="/schedule" className="op-primary whitespace-nowrap">Build schedule</Link>
            {onLogout && <button type="button" onClick={() => void onLogout()} className="shell-icon-button md:hidden" aria-label="Sign out" title="Sign out"><LogOut className="h-4 w-4" /></button>}
          </div>
        </header>

        {/* Page Content */}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="shell-content">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
