import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ScheduleDemandSetup from './ScheduleDemandSetup';
import {
  createShift,
  createStaffingRequirement,
  deleteShift,
  getShifts,
  getShiftTemplates,
  getStaffingRequirements,
  updateShift,
  updateStaffingRequirement,
} from '../api';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    createShift: vi.fn(),
    createStaffingRequirement: vi.fn(),
    deleteShift: vi.fn(),
    getShifts: vi.fn(),
    getShiftTemplates: vi.fn(),
    getStaffingRequirements: vi.fn(),
    updateShift: vi.fn(),
    updateStaffingRequirement: vi.fn(),
  };
});

const mockedShifts = vi.mocked(getShifts);
const mockedTemplates = vi.mocked(getShiftTemplates);
const mockedRequirements = vi.mocked(getStaffingRequirements);
const mockedCreateShift = vi.mocked(createShift);
const mockedCreateRequirement = vi.mocked(createStaffingRequirement);
const mockedDeleteShift = vi.mocked(deleteShift);
const mockedUpdateShift = vi.mocked(updateShift);
const mockedUpdateRequirement = vi.mocked(updateStaffingRequirement);

beforeEach(() => {
  vi.clearAllMocks();
  mockedShifts.mockResolvedValue([]);
  mockedTemplates.mockResolvedValue([]);
  mockedRequirements.mockResolvedValue([]);
  mockedCreateShift.mockResolvedValue({
    id: 'shift-1', template_id: null, name: 'Morning', shift_date: '2026-10-15',
    start_time: '09:00:00', end_time: '17:00:00', required_role: 'Technician',
  });
  mockedCreateRequirement.mockResolvedValue({
    id: 'requirement-1', shift_id: 'shift-1', min_employees: 2,
    required_skills: ['triage'], minimum_roles: {}, minimum_skills: {},
  });
  mockedDeleteShift.mockResolvedValue(undefined);
  mockedUpdateShift.mockResolvedValue({
    id: 'shift-1', template_id: null, name: 'Updated Morning', shift_date: '2026-10-15',
    start_time: '10:00:00', end_time: '18:00:00', required_role: 'Technician',
  });
  mockedUpdateRequirement.mockResolvedValue({
    id: 'requirement-1', shift_id: 'shift-1', min_employees: 3,
    required_skills: ['triage'], minimum_roles: { Technician: 1 }, minimum_skills: {},
  });
});

describe('Schedule demand setup', () => {
  it('creates a dated shift and its staffing requirement through backend v2', async () => {
    const onDemandChanged = vi.fn().mockResolvedValue(undefined);
    render(<ScheduleDemandSetup onDemandChanged={onDemandChanged} />);

    fireEvent.change(await screen.findByLabelText('Shift name'), { target: { value: 'Morning' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    fireEvent.change(screen.getByLabelText('Required role'), { target: { value: 'Technician' } });
    fireEvent.change(screen.getByLabelText('Minimum staff'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Required skills'), { target: { value: 'triage' } });
    fireEvent.submit(screen.getByRole('heading', { name: 'New dated shift' }).closest('form') as HTMLFormElement);

    await waitFor(() => expect(mockedCreateShift).toHaveBeenCalledWith({
      name: 'Morning', shift_date: '2026-10-15', start_time: '09:00:00', end_time: '17:00:00', required_role: 'Technician',
    }));
    expect(mockedCreateRequirement).toHaveBeenCalledWith({
      shift_id: 'shift-1', min_employees: 2, required_skills: ['triage'], minimum_roles: {}, minimum_skills: {},
    });
    expect(onDemandChanged).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/dated shift and staffing requirement added/i)).toBeInTheDocument();
  });

  it('shows the backend empty state without inventing shifts', async () => {
    render(<ScheduleDemandSetup onDemandChanged={vi.fn().mockResolvedValue(undefined)} />);
    expect(await screen.findByText('No dated shifts yet. Add the first demand record below.')).toBeInTheDocument();
    expect(screen.queryByText('Morning')).not.toBeInTheDocument();
  });

  it('creates a dated shift from an active template without duplicating the requirement request', async () => {
    mockedTemplates.mockResolvedValue([{
      id: 'template-1', name: 'Morning template', start_time: '09:00:00', end_time: '17:00:00',
      required_role: 'Technician', min_employees: 2, required_skills: ['triage'], active: true,
    }]);
    mockedCreateShift.mockResolvedValue({
      id: 'shift-1', template_id: 'template-1', name: 'Morning template', shift_date: '2026-10-15',
      start_time: '09:00:00', end_time: '17:00:00', required_role: 'Technician',
    });
    render(<ScheduleDemandSetup onDemandChanged={vi.fn().mockResolvedValue(undefined)} />);

    fireEvent.change(await screen.findByLabelText('Shift template'), { target: { value: 'template-1' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    fireEvent.submit(screen.getByRole('heading', { name: 'New dated shift' }).closest('form') as HTMLFormElement);

    await waitFor(() => expect(mockedCreateShift).toHaveBeenCalledWith({
      template_id: 'template-1', name: 'Morning template', shift_date: '2026-10-15',
      start_time: '09:00:00', end_time: '17:00:00', required_role: 'Technician',
    }));
    expect(mockedCreateRequirement).not.toHaveBeenCalled();
  });

  it('edits an existing shift and staffing requirement', async () => {
    mockedShifts.mockResolvedValue([{
      id: 'shift-1', template_id: null, name: 'Morning', shift_date: '2026-10-15',
      start_time: '09:00:00', end_time: '17:00:00', required_role: 'Technician',
    }]);
    mockedRequirements.mockResolvedValue([{
      id: 'requirement-1', shift_id: 'shift-1', min_employees: 2,
      required_skills: ['triage'], minimum_roles: {}, minimum_skills: {},
    }]);
    render(<ScheduleDemandSetup onDemandChanged={vi.fn().mockResolvedValue(undefined)} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Morning' }));
    fireEvent.change(screen.getByLabelText('Edit shift name'), { target: { value: 'Updated Morning' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save shift' }));
    await waitFor(() => expect(mockedUpdateShift).toHaveBeenCalledWith('shift-1', expect.objectContaining({ name: 'Updated Morning' })));

    fireEvent.click(screen.getByRole('button', { name: 'Edit staffing for Morning' }));
    fireEvent.change(screen.getByLabelText('Requirement minimum staff'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Minimum role counts'), { target: { value: 'Technician:1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save staffing' }));
    await waitFor(() => expect(mockedUpdateRequirement).toHaveBeenCalledWith('requirement-1', expect.objectContaining({ min_employees: 3, minimum_roles: { Technician: 1 } })));
  });
});
