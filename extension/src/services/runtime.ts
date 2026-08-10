import type { TimerCommand, TimerResponse } from '../types/timer'
import type { WorkCommand, WorkResponse } from '../types/work'

export async function sendTimerCommand(command: TimerCommand): Promise<TimerResponse> {
  return chrome.runtime.sendMessage(command) as Promise<TimerResponse>
}

export async function sendWorkCommand<T>(command: WorkCommand): Promise<WorkResponse<T>> {
  return chrome.runtime.sendMessage(command) as Promise<WorkResponse<T>>
}
