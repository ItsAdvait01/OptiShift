import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Rules from './Rules';
import { getCurrentSchedule, getSchedulingRules, updateSchedulingRules } from '../api';
import type { SchedulingRules } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    getCurrentSchedule: vi.fn(),
    getSchedulingRules: vi.fn(),
    updateSchedulingRules: vi.fn(),
  };
});

const mockedGetCurrentSchedule = vi.mocked(getCurrentSchedule);
const mockedGetRules = vi.mocked(getSchedulingRules);
const mockedUpdateRules = vi.mocked(updateSchedulingRules);

const rules: SchedulingRules = {
  default_max_weekly_hours: 40,
  max_hours_per_day: 8,
  minimum_rest_hours: 12,
  max_shifts_per_day: 1,
  allow_overtime: false,
  rotate_weekends: true,
  honor_preferences: true,
  weights: { labor_cost: 1, extra_hours: 10, preference: 0, balance: 0.5 },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetRules.mockResolvedValue(rules);
  mockedUpdateRules.mockImplementation(async (value) => value);
  mockedGetCurrentSchedule.mockResolvedValue({ has_schedule: false, schedule: null, is_stale: false });
});

describe('Rules page', () => {
  it('loads saved rules and persists edited hard limits and objective weights', async () => {
    render(<Rules />);

    const weeklyCap = await screen.findByLabelText('Normal weekly hours cap');
    expect(weeklyCap).toHaveValue(40);
    fireEvent.change(weeklyCap, { target: { value: '36' } });
    fireEvent.change(screen.getByLabelText('Labor cost weight'), { target: { value: '1.8' } });
    fireEvent.click(screen.getByRole('radio', { name: /allow limited overtime/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Rules saved.');
    expect(mockedUpdateRules).toHaveBeenCalledWith({
      ...rules,
      default_max_weekly_hours: 36,
      allow_overtime: true,
      weights: { ...rules.weights, labor_cost: 1.8 },
    });
    expect(mockedGetCurrentSchedule).toHaveBeenCalledTimes(1);
  });

  it('warns when saved rule changes make the current schedule stale', async () => {
    mockedGetCurrentSchedule.mockResolvedValue({ has_schedule: true, schedule: null, is_stale: true });
    mockedUpdateRules.mockResolvedValue({ ...rules, max_hours_per_day: 7 });
    render(<Rules />);

    fireEvent.change(await screen.findByLabelText('Maximum shift length'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));

    expect(await screen.findByText(/saved schedule stale/i)).toBeInTheDocument();
    expect(screen.getByText(/generate a new schedule/i)).toBeInTheDocument();
  });

  it('shows a retryable error instead of fabricated rule defaults when loading fails', async () => {
    mockedGetRules.mockRejectedValue(new Error('Rules service unavailable'));
    render(<Rules />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Rules service unavailable');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
