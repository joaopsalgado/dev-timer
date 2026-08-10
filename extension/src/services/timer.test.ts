import { describe, expect, it } from 'vitest'
import { applyTimerCommand, formatElapsed, getElapsedMs, INITIAL_TIMER_STATE } from './timer'
import type { Task, TimerState } from '../types/timer'

const task: Task = {
  id: 'issue-1',
  reference: 'dev-timer#7',
  title: 'Implementar autenticação',
  project: 'dev-timer',
  gitlab: { projectId: 42, issueIid: 7, boardId: 3 },
}

describe('timer', () => {
  it('acumula somente o intervalo em execução', () => {
    const running: TimerState = {
      ...INITIAL_TIMER_STATE,
      selectedTask: task,
      status: 'running',
      accumulatedMs: 2_000,
      runningSince: 10_000,
    }

    expect(getElapsedMs(running, 15_500)).toBe(7_500)
  })

  it('preserva o tempo acumulado ao pausar e retomar', () => {
    const selected = applyTimerCommand(INITIAL_TIMER_STATE, { type: 'select-task', task })
    const running = applyTimerCommand(selected, { type: 'start' }, 1_000)
    const paused = applyTimerCommand(running, { type: 'pause' }, 6_000)
    const resumed = applyTimerCommand(paused, { type: 'resume' }, 20_000)
    const finished = applyTimerCommand(resumed, { type: 'finish' }, 23_000)

    expect(paused.accumulatedMs).toBe(5_000)
    expect(finished.accumulatedMs).toBe(8_000)
    expect(finished.status).toBe('finished')
  })

  it('ignora comandos inválidos sem alterar o estado', () => {
    expect(applyTimerCommand(INITIAL_TIMER_STATE, { type: 'start' }, 1_000)).toBe(INITIAL_TIMER_STATE)
    expect(applyTimerCommand(INITIAL_TIMER_STATE, { type: 'pause' }, 1_000)).toBe(INITIAL_TIMER_STATE)
  })

  it('formata horas, minutos e segundos', () => {
    expect(formatElapsed(3_661_999)).toBe('01:01:01')
  })
})
