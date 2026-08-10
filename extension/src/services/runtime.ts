import type { TimerCommand, TimerResponse } from '../types/timer'

export async function sendTimerCommand(command: TimerCommand): Promise<TimerResponse> {
  return chrome.runtime.sendMessage(command) as Promise<TimerResponse>
}
