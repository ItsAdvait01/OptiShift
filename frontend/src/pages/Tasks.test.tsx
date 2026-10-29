import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Tasks from './Tasks';
import { createTask, deleteTask, getEmployees, getTasks, updateTask } from '../api';
import type { Employee, Task } from '../types';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, createTask: vi.fn(), deleteTask: vi.fn(), getEmployees: vi.fn(), getTasks: vi.fn(), updateTask: vi.fn() };
});

const employee: Employee = {
  id: 'employee-1', name: 'Priya', role: 'Technician', skills: ['triage'], hourly_pay: 100,
  max_weekly_hours: 40, availability: [], status: 'active',
};

const task: Task = {
  id: 'task-1', title: 'Open clinic', task_date: '2026-10-20', start_time: '09:00:00', end_time: '10:00:00',
  employee_id: 'employee-1', required_skills: ['triage'], criticality: 'high', priority: 2, replacement_allowed: true,
};

const mockedGetTasks = vi.mocked(getTasks);
const mockedGetEmployees = vi.mocked(getEmployees);
const mockedCreateTask = vi.mocked(createTask);
const mockedUpdateTask = vi.mocked(updateTask);
const mockedDeleteTask = vi.mocked(deleteTask);

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetTasks.mockResolvedValue([]);
  mockedGetEmployees.mockResolvedValue([employee]);
  mockedCreateTask.mockResolvedValue(task);
  mockedUpdateTask.mockResolvedValue(task);
  mockedDeleteTask.mockResolvedValue(undefined);
});

describe('Tasks page', () => {
  it('creates an operational task without claiming solver assignment', async () => {
    render(<Tasks />);
    fireEvent.change(await screen.findByLabelText('Task title'), { target: { value: 'Open clinic' } });
    fireEvent.change(screen.getByLabelText('Assigned employee'), { target: { value: 'employee-1' } });
    fireEvent.change(screen.getByLabelText('Required skills'), { target: { value: 'triage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));

    await waitFor(() => expect(mockedCreateTask).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Open clinic', employee_id: 'employee-1', required_skills: ['triage'],
    })));
    expect(screen.getByText(/not automatic solver assignments/i)).toBeInTheDocument();
  });

  it('shows loaded tasks and supports editing', async () => {
    mockedGetTasks.mockResolvedValue([task]);
    render(<Tasks />);
    expect(await screen.findByText('Open clinic')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Open clinic' }));
    fireEvent.change(screen.getByLabelText('Edit task title'), { target: { value: 'Updated clinic' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }));
    await waitFor(() => expect(mockedUpdateTask).toHaveBeenCalledWith('task-1', expect.objectContaining({ title: 'Updated clinic' })));
  });
});
