import { useCallback, useEffect, useState } from 'react';
import { friendlyErrorMessage, getActivity, getLeaveRequests, getPublishedSchedule } from './api';
import type { AuditEvent, LeaveRequest, SchedulePublicationEnvelope } from './types';

// Workspace-scoped supporting data. Failures are kept independent so an
// unavailable activity feed cannot hide an otherwise valid publication.
export function useOperations() {
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [publication, setPublication] = useState<SchedulePublicationEnvelope | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([getLeaveRequests(), getActivity(6), getPublishedSchedule()]).then(([leaveResult, activityResult, publicationResult]) => {
      if (cancelled) return;
      const nextErrors: Record<string, string> = {};
      if (leaveResult.status === 'fulfilled') setLeaves(leaveResult.value);
      else nextErrors.leaves = friendlyErrorMessage(leaveResult.reason);
      if (activityResult.status === 'fulfilled') setActivity(activityResult.value);
      else nextErrors.activity = friendlyErrorMessage(activityResult.reason);
      if (publicationResult.status === 'fulfilled') setPublication(publicationResult.value);
      else nextErrors.publication = friendlyErrorMessage(publicationResult.reason);
      setErrors(nextErrors);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [revision]);

  useEffect(() => {
    window.addEventListener('optishift:data-changed', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('optishift:data-changed', reload);
      window.removeEventListener('focus', reload);
    };
  }, [reload]);

  return { leaves, activity, publication, errors, loading, reload };
}
