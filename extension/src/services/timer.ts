import type { Task, TimerCommand, TimerState } from '../types/timer'

export const INITIAL_TIMER_STATE: TimerState = {
  selectedTask: null,
  status: 'idle',
  accumulatedMs: 0,
  runningSince: null,
  finishedAt: null,
}

export function getElapsedMs(state: TimerState, now = Date.now()): number {
  if (state.status !== 'running' || state.runningSince === null) {
    return state.accumulatedMs
  }

  return state.accumulatedMs + Math.max(0, now - state.runningSince)
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return [hours, minutes, seconds]
    .map((value) => value.toString().padStart(2, '0'))
    .join(':')
}

function freshTaskState(task: Task): TimerState {
  return {
    ...INITIAL_TIMER_STATE,
    selectedTask: task,
  }
}

export function applyTimerCommand(
  state: TimerState,
  command: Exclude<TimerCommand, { type: 'get-state' }>,
  now = Date.now(),
): TimerState {
  switch (command.type) {
    case 'select-task':
      return freshTaskState(command.task)

    case 'start':
      if (!state.selectedTask || state.status !== 'idle') return state
      return { ...state, status: 'running', runningSince: now, finishedAt: null }

    case 'pause':
      if (state.status !== 'running') return state
      return {
        ...state,
        status: 'paused',
        accumulatedMs: getElapsedMs(state, now),
        runningSince: null,
      }

    case 'resume':
      if (state.status !== 'paused') return state
      return { ...state, status: 'running', runningSince: now }

    case 'restart':
      if (!state.selectedTask) return state
      return {
        ...state,
        status: 'running',
        accumulatedMs: 0,
        runningSince: now,
        finishedAt: null,
      }

    case 'finish':
      if (state.status !== 'running' && state.status !== 'paused') return state
      return {
        ...state,
        status: 'finished',
        accumulatedMs: getElapsedMs(state, now),
        runningSince: null,
        finishedAt: now,
      }

    case 'change-task':
      return INITIAL_TIMER_STATE
  }
}
