export interface GitLabConfig {
  baseUrl: string
  clientId: string
}

export interface GitLabUser {
  id: number
  name: string
  username: string
  avatarUrl: string | null
}

export interface GitLabGroup {
  id: number
  name: string
  fullPath: string
  avatarUrl: string | null
}

export interface GitLabProject {
  id: number
  name: string
  pathWithNamespace: string
  avatarUrl: string | null
}

export interface GitLabBoard {
  id: number
  name: string
  projectId: number
  projectName: string
  projectPath: string
}

export interface GitLabIssue {
  id: number
  iid: number
  title: string
  projectId: number
  projectName: string
  webUrl: string
}

export interface GitLabIssueDetail extends GitLabIssue {
  description: string | null
  state: 'opened' | 'closed'
  assignees: Array<{ id: number; name: string; username: string; avatarUrl: string | null }>
  labels: string[]
  timeSpent: string | null
  timeSpentSeconds: number
  timeEstimate: string | null
}

export type GitLabBoardColumnType = 'label' | 'milestone' | 'assignee' | 'iteration' | 'open' | 'closed' | 'unsupported'

export interface GitLabBoardColumn {
  id: string
  title: string
  type: GitLabBoardColumnType
  labelId?: number
  labelName?: string
  milestoneId?: number
  assigneeId?: number
  iterationId?: number
  color?: string
  movable: boolean
  unavailableReason?: string
}

export interface GitLabMoveIssueResult {
  issueIid: number
  column: GitLabBoardColumn
  state: 'opened' | 'closed'
  labels: string[]
  message: string
}

export interface GitLabTimeStats {
  humanTotalTimeSpent: string | null
  totalTimeSpent: number
}

export interface GitLabPreferences {
  project: GitLabProject | null
  board: GitLabBoard | null
  column: GitLabBoardColumn | null
}

export interface GitLabSnapshot {
  authenticated: boolean
  config: GitLabConfig | null
  user: GitLabUser | null
  preferences: GitLabPreferences
}
