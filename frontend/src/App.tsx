import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import {
  AUTH_REQUIRED,
  checkHealth,
  clearAccessToken,
  clearActiveWorkspaceId,
  getAccessToken,
  getActiveWorkspaceId,
  getCurrentUser,
  getUserWorkspaces,
  logout,
  setActiveWorkspaceId,
} from './api';
import type { AuthMember } from './types';

import Overview from './pages/Overview';
import Schedule from './pages/Schedule';
import Team from './pages/Team';
import TimeOff from './pages/TimeOff';
import Tasks from './pages/Tasks';
import Rules from './pages/Rules';
import Settings from './pages/Settings';

import DemoMode from './pages/DemoMode';
import Login from './pages/Login';
import EmployeePortal from './pages/EmployeePortal';

function App() {
  const [backendStatus, setBackendStatus] = useState('Checking backend…');
  const [authReady, setAuthReady] = useState(!AUTH_REQUIRED);
  const [authenticated, setAuthenticated] = useState(!AUTH_REQUIRED);
  const [currentMember, setCurrentMember] = useState<AuthMember | null>(null);

  async function loadAuthentication(): Promise<void> {
    if (!AUTH_REQUIRED) {
      setAuthenticated(true);
      setCurrentMember(null);
      setAuthReady(true);
      return;
    }
    if (!getAccessToken()) {
      clearActiveWorkspaceId();
      setAuthenticated(false);
      setAuthReady(true);
      return;
    }
    try {
      const workspaces = await getUserWorkspaces();
      if (workspaces.length === 0) {
        throw new Error('No active workspace membership exists for this account.');
      }
      const activeWorkspaceId = getActiveWorkspaceId();
      const selected = workspaces.find(
        (option) => option.membership.workspace_id === activeWorkspaceId,
      ) ?? workspaces[0];
      if (selected.membership.workspace_id !== activeWorkspaceId) {
        setActiveWorkspaceId(selected.membership.workspace_id);
      }
      setCurrentMember(await getCurrentUser());
      setAuthenticated(true);
    } catch {
      clearAccessToken();
      clearActiveWorkspaceId();
      setAuthenticated(false);
      setCurrentMember(null);
    } finally {
      setAuthReady(true);
    }
  }

  useEffect(() => {
    void loadAuthentication();
    checkHealth()
      .then(() => setBackendStatus('Backend connected'))
      .catch(() => setBackendStatus('Backend unreachable'));
  }, []);

  async function signOut(): Promise<void> {
    await logout();
    setAuthenticated(false);
    setCurrentMember(null);
  }

  async function switchWorkspace(workspaceId: string): Promise<void> {
    setActiveWorkspaceId(workspaceId);
    setAuthReady(false);
    await loadAuthentication();
  }

  if (!authReady) {
    return <main className="flex min-h-screen items-center justify-center bg-canvas text-sm text-muted">Checking workspace access…</main>;
  }

  if (AUTH_REQUIRED && !authenticated) {
    return <Login onAuthenticated={loadAuthentication} />;
  }

  if (AUTH_REQUIRED && currentMember?.membership.role === 'employee') {
    return <EmployeePortal onLogout={signOut} />;
  }

  return (
    <Router>
      <AppShell
        key={currentMember?.membership.workspace_id ?? 'compatibility-workspace'}
        backendStatus={backendStatus}
        currentMember={currentMember}
        onLogout={AUTH_REQUIRED ? signOut : undefined}
        onWorkspaceChange={AUTH_REQUIRED ? switchWorkspace : undefined}
      >
        <Routes>
          <Route path="/" element={<Overview displayName={currentMember?.user.display_name} />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/demo" element={<DemoMode />} />
          <Route path="/team" element={<Team />} />
          <Route path="/time-off" element={<TimeOff />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/overview" element={<Navigate to="/" replace />} />
          <Route path="/my-team" element={<Navigate to="/team" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </Router>
  );
}

export default App;
