import { applyTimerCommand, INITIAL_TIMER_STATE } from '../services/timer'
import type { TimerCommand, TimerResponse, TimerState } from '../types/timer'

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
  (command: TimerCommand, _sender, sendResponse: (response: TimerResponse) => void) => {
    void (async () => {
      try {
        const currentState = await readState()
        const state =
          command.type === 'get-state'
            ? currentState
            : applyTimerCommand(currentState, command)

        if (command.type !== 'get-state') await writeState(state)
        sendResponse({ ok: true, state })
      } catch (error) {
        sendResponse({
          ok: false,
          state: INITIAL_TIMER_STATE,
          error: error instanceof Error ? error.message : 'Erro inesperado',
        })
      }
    })()

    return true
  },
)
