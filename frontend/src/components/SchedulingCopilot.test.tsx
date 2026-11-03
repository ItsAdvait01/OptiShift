import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SchedulingCopilot from './SchedulingCopilot';
import { confirmEmployeeImport, confirmSchedulingDirective, getTemporarySchedulingDirectives, interpretSchedulingCopilot, previewEmployeeImport } from '../api';

vi.mock('../api', () => ({
  confirmSchedulingDirective: vi.fn(),
  getTemporarySchedulingDirectives: vi.fn(),
  revokeSchedulingDirective: vi.fn(),
  confirmEmployeeImport: vi.fn(),
  previewEmployeeImport: vi.fn(),
  interpretSchedulingCopilot: vi.fn(),
}));

describe('Scheduling Co-pilot', () => {
  it('shows the interpreted scope before confirmation', async () => {
    vi.mocked(interpretSchedulingCopilot).mockResolvedValue({
      status: 'ready', source_text: 'No overtime this week', summary: 'Do not allow overtime from 2026-11-02 through 2026-11-08.',
      explanation: ['Temporary only.'], clarification: null,
      directive: { directive_type: 'allow_overtime', value: false, start_date: '2026-11-02', end_date: '2026-11-08', summary: 'Do not allow overtime' },
    });
    vi.mocked(confirmSchedulingDirective).mockResolvedValue({
      id: 'd1', source_text: 'No overtime this week', status: 'active', directive_type: 'allow_overtime', value: false,
      start_date: '2026-11-02', end_date: '2026-11-08', summary: 'Do not allow overtime', created_at: '2026-11-01T00:00:00Z',
      created_by_user_id: null, created_by_name: 'Owner', revoked_at: null,
    });
    vi.mocked(getTemporarySchedulingDirectives).mockResolvedValue([]);
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    render(<SchedulingCopilot onConfirmed={onConfirmed} />);

    fireEvent.change(screen.getByLabelText('Scheduling Co-pilot instruction'), { target: { value: 'No overtime this week' } });
    fireEvent.click(screen.getByRole('button', { name: 'Interpret' }));
    expect(await screen.findByText(/2026-11-02 through 2026-11-08/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm temporary rule/ }));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledOnce());
    expect(confirmSchedulingDirective).toHaveBeenCalledOnce();
  });

  it('previews workforce CSV and confirms only after review', async () => {
    vi.mocked(previewEmployeeImport).mockResolvedValue({
      status: 'ready', source_name: 'team.csv', detected_columns: ['name', 'role', 'hourly_pay'],
      rows: [{ name: 'Rahul', role: 'Barista', skills: [], hourly_pay: 20, max_weekly_hours: 40, availability: [], status: 'active' }],
      row_errors: [], warnings: [], summary: 'Found 1 valid employee row(s). Review the preview before confirming.',
    });
    vi.mocked(confirmEmployeeImport).mockResolvedValue({
      imported: [{ id: 'employee-1', name: 'Rahul', role: 'Barista', skills: [], hourly_pay: 20, max_weekly_hours: 40, availability: [], status: 'active' }],
      count: 1, source_name: 'team.csv',
    });
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    render(<SchedulingCopilot onConfirmed={onConfirmed} />);

    fireEvent.change(screen.getByLabelText('Workforce CSV import'), { target: { value: 'name,role,hourly_pay\nRahul,Barista,20' } });
    fireEvent.click(screen.getByRole('button', { name: /Preview import/ }));
    expect(await screen.findByText('Found 1 valid employee row(s). Review the preview before confirming.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm 1 employee/ }));
    await waitFor(() => expect(confirmEmployeeImport).toHaveBeenCalledOnce());
    expect(onConfirmed).toHaveBeenCalledOnce();
  });
});
