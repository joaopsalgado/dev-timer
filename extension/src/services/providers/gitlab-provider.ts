import {
  addSpentTime,
  connectGitLab,
  disconnectGitLab,
  getGitLabSnapshot,
  getIssueDetail,
  listBoardColumns,
  listBoards,
  listIssues,
  listProjects,
  moveIssue,
  navigateGitLabBack,
  selectBoard,
  selectColumn,
  selectProject,
} from '../gitlab'
import type { GitLabBoard, GitLabBoardColumn, GitLabPreferences, GitLabProject, GitLabSnapshot } from '../../types/gitlab'
import type { WorkBoard, WorkColumn, WorkItem, WorkItemDetail, WorkPreferences, WorkProject, WorkProvider, WorkSnapshot } from '../../types/work'

const capabilities = { remoteTimeTracking: true, moveItems: true, projectLabel: 'Projetos', boardLabel: 'Issue boards', itemLabel: 'Issues' }

const mapProject = (value: GitLabProject): WorkProject => ({ id: String(value.id), name: value.name, path: value.pathWithNamespace, avatarUrl: value.avatarUrl })
const unmapProject = (value: WorkProject): GitLabProject => ({ id: Number(value.id), name: value.name, pathWithNamespace: value.path, avatarUrl: value.avatarUrl })
const mapBoard = (value: GitLabBoard): WorkBoard => ({ id: String(value.id), name: value.name, projectId: String(value.projectId), projectName: value.projectName, path: value.projectPath })
const unmapBoard = (value: WorkBoard): GitLabBoard => ({ id: Number(value.id), name: value.name, projectId: Number(value.projectId), projectName: value.projectName, projectPath: value.path })
const mapColumn = (value: GitLabBoardColumn): WorkColumn => ({ id: value.id, title: value.title, color: value.color, movable: value.movable, unavailableReason: value.unavailableReason, metadata: { type: value.type } })
const unmapColumn = (value: WorkColumn): GitLabBoardColumn => ({ id: value.id, title: value.title, color: value.color, movable: value.movable, unavailableReason: value.unavailableReason, type: (value.metadata?.type ?? 'unsupported') as GitLabBoardColumn['type'] })
const mapPreferences = (value: GitLabPreferences): WorkPreferences => ({ project: value.project ? mapProject(value.project) : null, board: value.board ? mapBoard(value.board) : null, column: value.column ? mapColumn(value.column) : null })
const mapSnapshot = (value: GitLabSnapshot): WorkSnapshot => ({
  authenticated: value.authenticated,
  provider: 'gitlab',
  config: value.config ? { provider: 'gitlab', ...value.config } : null,
  user: value.user ? { ...value.user, id: String(value.user.id) } : null,
  preferences: mapPreferences(value.preferences),
  capabilities,
})

export const gitLabProvider: WorkProvider = {
  id: 'gitlab', capabilities,
  async connect(config) { return mapSnapshot(await connectGitLab({ baseUrl: config.baseUrl ?? 'https://gitlab.com', clientId: config.clientId })) },
  async disconnect() { await disconnectGitLab() },
  async snapshot() { return mapSnapshot(await getGitLabSnapshot()) },
  async listProjects() { return (await listProjects()).map(mapProject) },
  async selectProject(project) { return mapPreferences(await selectProject(unmapProject(project))) },
  async listBoards(projectId) { return (await listBoards(Number(projectId))).map(mapBoard) },
  async selectBoard(board) { return mapPreferences(await selectBoard(unmapBoard(board))) },
  async listColumns(projectId, boardId) { return (await listBoardColumns(Number(projectId), Number(boardId))).map(mapColumn) },
  async selectColumn(column) { return mapPreferences(await selectColumn(unmapColumn(column))) },
  async listItems(projectId, boardId, columnId): Promise<WorkItem[]> {
    return (await listIssues(Number(projectId), Number(boardId), columnId)).map((issue) => ({ id: String(issue.id), itemId: String(issue.iid), number: String(issue.iid), title: issue.title, projectId: String(issue.projectId), projectName: issue.projectName, boardId, webUrl: issue.webUrl }))
  },
  async getItemDetail(projectId, boardId, itemId): Promise<WorkItemDetail> {
    const issue = await getIssueDetail(Number(projectId), Number(itemId))
    return { id: String(issue.id), itemId, number: String(issue.iid), title: issue.title, projectId, projectName: issue.projectName, boardId, webUrl: issue.webUrl, description: issue.description, state: issue.state, assignees: issue.assignees.map((a) => ({ ...a, id: String(a.id) })), labels: issue.labels, timeSpent: issue.timeSpent, timeSpentSeconds: issue.timeSpentSeconds, timeEstimate: issue.timeEstimate }
  },
  async moveItem(projectId, boardId, itemId, columnId) { const result = await moveIssue(Number(projectId), Number(boardId), Number(itemId), columnId); return { itemId, column: mapColumn(result.column), message: result.message } },
  async addSpentTime(projectId, itemId, elapsedMs) { const result = await addSpentTime(Number(projectId), Number(itemId), elapsedMs); return { supported: true, totalTimeSpent: result.totalTimeSpent } },
  async navigateBack(destination) { return mapPreferences(await navigateGitLabBack(destination)) },
}
