import { applyTimerCommand, INITIAL_TIMER_STATE } from '../services/timer'
import type { TimerCommand, TimerResponse, TimerState } from '../types/timer'
import type { WorkCommand, WorkResponse } from '../types/work'
import { handleWorkCommand } from '../services/work'

const STORAGE_KEY = 'devTimerState'

async function readState(): Promise<TimerState> {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  return (stored[STORAGE_KEY] as TimerState | undefined) ?? INITIAL_TIMER_STATE
}

async function writeState(state: TimerState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: state })
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  if (!stored[STORAGE_KEY]) await writeState(INITIAL_TIMER_STATE)
})

chrome.runtime.onMessage.addListener(
  (command: TimerCommand | WorkCommand, _sender, sendResponse: (response: TimerResponse | WorkResponse<unknown>) => void) => {
    void (async () => {
      try {
        if (command.type.startsWith('work:')) {
          const data = await handleWorkCommand(command as WorkCommand)
          sendResponse({ ok: true, data })
          return
        }

        const timerCommand = command as TimerCommand
        const currentState = await readState()
        const state =
          timerCommand.type === 'get-state'
            ? currentState
            : applyTimerCommand(currentState, timerCommand)

        if (timerCommand.type !== 'get-state') await writeState(state)
        sendResponse({ ok: true, state })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Erro inesperado'
        if (command.type.startsWith('work:')) sendResponse({ ok: false, error: message })
        else sendResponse({ ok: false, state: INITIAL_TIMER_STATE, error: message })
      }
    })()

    return true
  },
)
