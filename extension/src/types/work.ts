export type ProviderId = 'gitlab' | 'github'

export interface ProviderConfig { provider: ProviderId; clientId: string; baseUrl?: string }
export interface ProviderCapabilities { remoteTimeTracking: boolean; moveItems: boolean; projectLabel: string; boardLabel: string; itemLabel: string }
export interface WorkUser { id: string; name: string; username: string; avatarUrl: string | null }
export interface WorkProject { id: string; name: string; path: string; avatarUrl: string | null }
export interface WorkBoard { id: string; name: string; projectId: string; projectName: string; path: string; url?: string }
export interface WorkColumn { id: string; title: string; color?: string; movable: boolean; unavailableReason?: string; metadata?: Record<string, string> }
export interface WorkItem { id: string; itemId: string; number: string; title: string; projectId: string; projectName: string; boardId: string; webUrl: string }
export interface WorkItemDetail extends WorkItem { description: string | null; state: string; assignees: Array<{ id: string; name: string; username: string; avatarUrl: string | null }>; labels: string[]; timeSpent: string | null; timeSpentSeconds: number; timeEstimate: string | null }
export interface WorkPreferences { project: WorkProject | null; board: WorkBoard | null; column: WorkColumn | null }
export interface WorkSnapshot { authenticated: boolean; provider: ProviderId | null; config: ProviderConfig | null; user: WorkUser | null; preferences: WorkPreferences; capabilities: ProviderCapabilities | null }
export interface WorkMoveResult { itemId: string; column: WorkColumn; message: string }
export interface WorkTimeResult { supported: boolean; totalTimeSpent?: number; message?: string }

export type WorkCommand =
  | { type: 'work:get-snapshot' }
  | { type: 'work:connect'; config: ProviderConfig }
  | { type: 'work:disconnect' }
  | { type: 'work:navigate-back'; destination: 'projects' | 'boards' | 'columns' }
  | { type: 'work:list-projects' }
  | { type: 'work:select-project'; project: WorkProject }
  | { type: 'work:list-boards'; projectId: string }
  | { type: 'work:select-board'; board: WorkBoard }
  | { type: 'work:list-columns'; projectId: string; boardId: string }
  | { type: 'work:select-column'; column: WorkColumn }
  | { type: 'work:list-items'; projectId: string; boardId: string; columnId: string }
  | { type: 'work:get-item-detail'; projectId: string; boardId: string; itemId: string }
  | { type: 'work:move-item'; projectId: string; boardId: string; itemId: string; columnId: string }
  | { type: 'work:add-spent-time'; projectId: string; itemId: string; elapsedMs: number }

export interface WorkResponse<T = WorkSnapshot> { ok: boolean; data?: T; error?: string }

export interface WorkProvider {
  readonly id: ProviderId
  readonly capabilities: ProviderCapabilities
  connect(config: ProviderConfig): Promise<WorkSnapshot>
  disconnect(): Promise<void>
  snapshot(): Promise<WorkSnapshot>
  listProjects(): Promise<WorkProject[]>
  selectProject(project: WorkProject): Promise<WorkPreferences>
  listBoards(projectId: string): Promise<WorkBoard[]>
  selectBoard(board: WorkBoard): Promise<WorkPreferences>
  listColumns(projectId: string, boardId: string): Promise<WorkColumn[]>
  selectColumn(column: WorkColumn): Promise<WorkPreferences>
  listItems(projectId: string, boardId: string, columnId: string): Promise<WorkItem[]>
  getItemDetail(projectId: string, boardId: string, itemId: string): Promise<WorkItemDetail>
  moveItem(projectId: string, boardId: string, itemId: string, columnId: string): Promise<WorkMoveResult>
  addSpentTime(projectId: string, itemId: string, elapsedMs: number): Promise<WorkTimeResult>
  navigateBack(destination: 'projects' | 'boards' | 'columns'): Promise<WorkPreferences>
}
