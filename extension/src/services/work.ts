import type { ProviderId, WorkCommand, WorkProvider, WorkSnapshot } from '../types/work'
import { gitHubProvider } from './providers/github-provider'
import { gitLabProvider } from './providers/gitlab-provider'

const ACTIVE_PROVIDER_KEY = 'activeWorkProvider'
const providers: Record<ProviderId, WorkProvider> = { gitlab: gitLabProvider, github: gitHubProvider }
const emptySnapshot: WorkSnapshot = { authenticated: false, provider: null, config: null, user: null, preferences: { project: null, board: null, column: null }, capabilities: null }

async function activeProvider(): Promise<WorkProvider | null> {
  const stored = await chrome.storage.local.get(ACTIVE_PROVIDER_KEY)
  const id = stored[ACTIVE_PROVIDER_KEY] as ProviderId | undefined
  if (id) return providers[id]
  // Migra instalações anteriores à camada multi-provedor sem invalidar a sessão.
  const legacyGitLab = await gitLabProvider.snapshot()
  if (legacyGitLab.config) {
    await chrome.storage.local.set({ [ACTIVE_PROVIDER_KEY]: 'gitlab' })
    return gitLabProvider
  }
  return null
}

export async function handleWorkCommand(command: WorkCommand): Promise<unknown> {
  if (command.type === 'work:connect') {
    const provider = providers[command.config.provider]
    const result = await provider.connect(command.config)
    await chrome.storage.local.set({ [ACTIVE_PROVIDER_KEY]: provider.id })
    return result
  }
  const provider = await activeProvider()
  if (command.type === 'work:get-snapshot') return provider ? provider.snapshot() : emptySnapshot
  if (!provider) throw new Error('Escolha e conecte um provedor primeiro.')
  switch (command.type) {
    case 'work:disconnect':
      await provider.disconnect()
      await chrome.storage.local.remove(ACTIVE_PROVIDER_KEY)
      return emptySnapshot
    case 'work:navigate-back': return provider.navigateBack(command.destination)
    case 'work:list-projects': return provider.listProjects()
    case 'work:select-project': return provider.selectProject(command.project)
    case 'work:list-boards': return provider.listBoards(command.projectId)
    case 'work:select-board': return provider.selectBoard(command.board)
    case 'work:list-columns': return provider.listColumns(command.projectId, command.boardId)
    case 'work:select-column': return provider.selectColumn(command.column)
    case 'work:list-items': return provider.listItems(command.projectId, command.boardId, command.columnId)
    case 'work:get-item-detail': return provider.getItemDetail(command.projectId, command.boardId, command.itemId)
    case 'work:move-item': return provider.moveItem(command.projectId, command.boardId, command.itemId, command.columnId)
    case 'work:add-spent-time': return provider.addSpentTime(command.projectId, command.itemId, command.elapsedMs)
  }
}
