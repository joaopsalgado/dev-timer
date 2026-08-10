import type { ProviderId } from './work'

export type TimerStatus = 'idle' | 'running' | 'paused' | 'finished'

export interface Task {
  id: string
  reference: string
  title: string
  project: string
  gitlab?: {
    projectId: number
    issueIid: number
    boardId: number
  }
  source?: {
    provider: ProviderId
    projectId: string
    boardId: string
    itemId: string
  }
}

export interface TimerState {
  selectedTask: Task | null
  status: TimerStatus
  accumulatedMs: number
  runningSince: number | null
  finishedAt: number | null
}

export type TimerCommand =
  | { type: 'get-state' }
  | { type: 'select-task'; task: Task }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'finish' }
  | { type: 'change-task' }

export interface TimerResponse {
  ok: boolean
  state: TimerState
  error?: string
}
