import type {
  GitLabBoard,
  GitLabBoardColumn,
  GitLabConfig,
  GitLabGroup,
  GitLabIssue,
  GitLabIssueDetail,
  GitLabMoveIssueResult,
  GitLabPreferences,
  GitLabProject,
  GitLabSnapshot,
  GitLabTimeStats,
  GitLabUser,
} from '../types/gitlab'

const CONFIG_KEY = 'gitlabConfig'
const PREFERENCES_KEY = 'gitlabPreferences'
const TOKENS_KEY = 'gitlabTokens'

// Extensions cannot keep an encryption key secret from a user with access to
// their browser profile. Persisting the OAuth tokens is nevertheless required
// to survive extension reloads, so access is restricted to trusted extension
// contexts and chrome.storage.session remains the hot, in-memory copy.
let tokenStorageHardened = false

interface GitLabTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
}

interface ApiUser {
  id: number
  name: string
  username: string
  avatar_url: string | null
}

interface ApiGroup {
  id: number
  name: string
  full_path: string
  avatar_url: string | null
}

interface ApiProject {
  id: number
  name: string
  path_with_namespace: string
  avatar_url: string | null
}

interface ApiBoard {
  id: number
  name: string | null
  labels?: Array<{ name: string }>
  milestone?: { title: string } | null
}

interface ApiIssue {
  id: number
  iid: number
  title: string
  project_id: number
  web_url: string
  references: { full: string }
  state?: 'opened' | 'closed'
  labels?: string[]
  description?: string | null
  assignees?: Array<{ id: number; name: string; username: string; avatar_url: string | null }>
  time_stats?: {
    human_total_time_spent: string | null
    total_time_spent: number
    human_time_estimate: string | null
  }
}

interface ApiBoardList {
  id: number
  list_type?: string
  label?: { id: number; name: string; color: string } | null
  milestone?: { id: number; title: string } | null
  assignee?: { id: number; name: string; username: string } | null
  iteration?: { id: number; title: string } | null
}

function normalizeBaseUrl(value: string): string {
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('A instância do GitLab deve usar HTTPS.')
  }
  return url.origin
}

async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(64))
  const verifier = base64Url(bytes)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64Url(new Uint8Array(digest)) }
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

async function readConfig(): Promise<GitLabConfig | null> {
  const stored = await chrome.storage.local.get(CONFIG_KEY)
  return (stored[CONFIG_KEY] as GitLabConfig | undefined) ?? null
}

async function readPreferences(): Promise<GitLabPreferences> {
  const stored = await chrome.storage.local.get(PREFERENCES_KEY)
  const preferences = stored[PREFERENCES_KEY] as Partial<GitLabPreferences> | undefined
  return {
    project: preferences?.project ?? null,
    board: preferences?.board ?? null,
    column: preferences?.column ?? null,
  }
}

async function readTokens(): Promise<GitLabTokens | null> {
  await hardenTokenStorage()
  const session = await chrome.storage.session.get(TOKENS_KEY)
  const sessionTokens = session[TOKENS_KEY] as GitLabTokens | undefined
  if (sessionTokens) return sessionTokens

  const persisted = await chrome.storage.local.get(TOKENS_KEY)
  const persistedTokens = persisted[TOKENS_KEY] as GitLabTokens | undefined
  if (!persistedTokens) return null

  await chrome.storage.session.set({ [TOKENS_KEY]: persistedTokens })
  return persistedTokens
}

async function saveTokens(tokens: GitLabTokens): Promise<void> {
  await hardenTokenStorage()
  await Promise.all([
    chrome.storage.session.set({ [TOKENS_KEY]: tokens }),
    chrome.storage.local.set({ [TOKENS_KEY]: tokens }),
  ])
}

async function hardenTokenStorage(): Promise<void> {
  if (tokenStorageHardened) return
  await Promise.all([
    chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
    chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  ])
  tokenStorageHardened = true
}

async function exchangeToken(config: GitLabConfig, body: URLSearchParams): Promise<GitLabTokens> {
  const response = await fetch(`${config.baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const json = await response.json() as {
    access_token: string
    refresh_token: string
    expires_in: number
    error?: string
    error_description?: string
  }
  if (!response.ok) {
    const detail = json.error_description ?? json.error ?? `HTTP ${response.status}`
    throw new Error(`O GitLab recusou a autenticação: ${detail}`)
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in * 1000) - 30_000,
  }
}

async function validTokens(config: GitLabConfig): Promise<GitLabTokens> {
  const tokens = await readTokens()
  if (!tokens) throw new Error('Sua sessão expirou. Conecte-se novamente.')
  if (tokens.expiresAt > Date.now()) return tokens

  const refreshed = await exchangeToken(config, new URLSearchParams({
    client_id: config.clientId,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
    redirect_uri: chrome.identity.getRedirectURL('gitlab'),
  }))
  await saveTokens(refreshed)
  return refreshed
}

async function apiResponse(path: string, params?: URLSearchParams, init?: RequestInit): Promise<Response> {
  const config = await readConfig()
  if (!config) throw new Error('GitLab ainda não foi configurado.')
  const tokens = await validTokens(config)
  const url = new URL(`${config.baseUrl}/api/v4${path}`)
  params?.forEach((value, key) => url.searchParams.append(key, value))
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
      ...(init?.headers as Record<string, string> | undefined),
    },
  })
  if (!response.ok) throw new Error(response.status === 401 ? 'Sua sessão do GitLab expirou.' : `Erro do GitLab (${response.status}).`)
  return response
}

async function api<T>(path: string, params?: URLSearchParams, init?: RequestInit): Promise<T> {
  return (await apiResponse(path, params, init)).json() as Promise<T>
}

async function apiPage<T>(path: string, params: URLSearchParams): Promise<{ data: T; nextPage: string | null }> {
  const response = await apiResponse(path, params)
  return { data: await response.json() as T, nextPage: response.headers.get('x-next-page') }
}

export async function connectGitLab(input: GitLabConfig): Promise<GitLabSnapshot> {
  const config = { baseUrl: normalizeBaseUrl(input.baseUrl), clientId: input.clientId.trim() }
  if (!config.clientId) throw new Error('Informe o Application ID do OAuth.')

  const { verifier, challenge } = await createPkce()
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const redirectUri = chrome.identity.getRedirectURL('gitlab')
  const authorize = new URL(`${config.baseUrl}/oauth/authorize`)
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'api',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString()

  const callback = await chrome.identity.launchWebAuthFlow({ url: authorize.toString(), interactive: true })
  if (!callback) throw new Error('Login cancelado.')
  const callbackUrl = new URL(callback)
  if (callbackUrl.searchParams.get('state') !== state) throw new Error('Resposta OAuth inválida.')
  const code = callbackUrl.searchParams.get('code')
  if (!code) throw new Error(callbackUrl.searchParams.get('error_description') ?? 'O GitLab não retornou autorização.')

  const tokens = await exchangeToken(config, new URLSearchParams({
    client_id: config.clientId,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code_verifier: verifier,
  }))
  await chrome.storage.local.set({ [CONFIG_KEY]: config })
  await saveTokens(tokens)
  return getGitLabSnapshot()
}

export async function disconnectGitLab(): Promise<GitLabSnapshot> {
  await Promise.all([
    chrome.storage.session.remove(TOKENS_KEY),
    chrome.storage.local.remove([CONFIG_KEY, PREFERENCES_KEY, TOKENS_KEY]),
  ])
  return getGitLabSnapshot()
}

export async function getGitLabSnapshot(): Promise<GitLabSnapshot> {
  const [config, preferences, tokens] = await Promise.all([readConfig(), readPreferences(), readTokens()])
  if (!config || !tokens) return { authenticated: false, config, user: null, preferences }
  try {
    const raw = await api<ApiUser>('/user')
    return {
      authenticated: true,
      config,
      user: { id: raw.id, name: raw.name, username: raw.username, avatarUrl: raw.avatar_url },
      preferences,
    }
  } catch {
    return { authenticated: false, config, user: null, preferences }
  }
}

export async function listGroups(): Promise<GitLabGroup[]> {
  const raw = await api<ApiGroup[]>('/groups', new URLSearchParams({
    min_access_level: '10', per_page: '100', order_by: 'name', sort: 'asc', active: 'true',
  }))
  return raw.map((group) => ({ id: group.id, name: group.name, fullPath: group.full_path, avatarUrl: group.avatar_url }))
}

export async function listProjects(): Promise<GitLabProject[]> {
  const raw: ApiProject[] = []
  let page = 1
  while (true) {
    const result = await apiPage<ApiProject[]>('/projects', new URLSearchParams({
      membership: 'true', simple: 'true', per_page: '100', order_by: 'name', sort: 'asc', page: String(page),
    }))
    raw.push(...result.data)
    const nextPage = Number(result.nextPage)
    if (!Number.isSafeInteger(nextPage) || nextPage <= page) break
    page = nextPage
  }
  return raw.map((project) => ({
    id: project.id,
    name: project.name,
    pathWithNamespace: project.path_with_namespace,
    avatarUrl: project.avatar_url,
  }))
}

export async function selectProject(project: GitLabProject): Promise<GitLabPreferences> {
  const preferences = { project, board: null, column: null }
  await chrome.storage.local.set({ [PREFERENCES_KEY]: preferences })
  return preferences
}

export async function navigateGitLabBack(destination: 'projects' | 'boards' | 'columns'): Promise<GitLabPreferences> {
  const current = await readPreferences()
  const preferences: GitLabPreferences = destination === 'projects'
    ? { project: null, board: null, column: null }
    : destination === 'boards'
      ? { project: current.project, board: null, column: null }
      : { project: current.project, board: current.board, column: null }
  await chrome.storage.local.set({ [PREFERENCES_KEY]: preferences })
  return preferences
}

export async function listBoards(projectId: number): Promise<GitLabBoard[]> {
  const preferences = await readPreferences()
  const project = preferences.project
  if (!project || project.id !== projectId) throw new Error('Selecione o projeto novamente.')
  const raw = await api<ApiBoard[]>(`/projects/${projectId}/boards`)
  return raw.map((board) => ({
    id: board.id,
    name: board.name || 'Development',
    projectId: project.id,
    projectName: project.name,
    projectPath: project.pathWithNamespace,
  }))
}

export async function selectBoard(board: GitLabBoard): Promise<GitLabPreferences> {
  const updated = {
    project: { id: board.projectId, name: board.projectName, pathWithNamespace: board.projectPath, avatarUrl: null },
    board,
    column: null,
  }
  await chrome.storage.local.set({ [PREFERENCES_KEY]: updated })
  return updated
}

export async function selectColumn(column: GitLabBoardColumn): Promise<GitLabPreferences> {
  const preferences = await readPreferences()
  const updated = { ...preferences, column }
  await chrome.storage.local.set({ [PREFERENCES_KEY]: updated })
  return updated
}

export async function listIssues(projectId: number, boardId: number, columnId: string): Promise<GitLabIssue[]> {
  const board = await api<ApiBoard>(`/projects/${projectId}/boards/${boardId}`)
  const columns = await listBoardColumns(projectId, boardId)
  const column = columns.find((item) => item.id === columnId)
  if (!column) throw new Error('A coluna selecionada não pertence mais a este board.')

  const params = new URLSearchParams({ scope: 'all', per_page: '100' })
  const labels = board.labels?.map((label) => label.name) ?? []
  if (column.type === 'label' && column.labelName) labels.push(column.labelName)
  if (labels.length) params.set('labels', [...new Set(labels)].join(','))
  if (board.milestone?.title) params.set('milestone', board.milestone.title)
  if (column.type === 'closed') params.set('state', 'closed')
  else params.set('state', 'opened')
  if (column.type === 'open') {
    const boardLabels = columns.flatMap((item) => item.type === 'label' && item.labelName ? [item.labelName] : [])
    if (boardLabels.length) params.set('not[labels]', boardLabels.join(','))
  }
  if (column.type === 'milestone' && column.milestoneId) params.set('milestone_id', String(column.milestoneId))
  if (column.type === 'assignee' && column.assigneeId) params.set('assignee_id', String(column.assigneeId))
  if (column.type === 'iteration' && column.iterationId) params.set('iteration_id', String(column.iterationId))
  const raw = await api<ApiIssue[]>(`/projects/${projectId}/issues`, params)
  return raw.map((issue) => ({
    id: issue.id,
    iid: issue.iid,
    title: issue.title,
    projectId: issue.project_id,
    projectName: issue.references.full.split('#')[0].replace(/\/$/, ''),
    webUrl: issue.web_url,
  }))
}

export async function getIssueDetail(projectId: number, issueIid: number): Promise<GitLabIssueDetail> {
  const issue = await api<ApiIssue>(`/projects/${projectId}/issues/${issueIid}`)
  return {
    id: issue.id,
    iid: issue.iid,
    title: issue.title,
    description: issue.description ?? null,
    state: issue.state ?? 'opened',
    projectId: issue.project_id,
    projectName: issue.references.full.split('#')[0].replace(/\/$/, ''),
    webUrl: issue.web_url,
    assignees: (issue.assignees ?? []).map((assignee) => ({
      id: assignee.id,
      name: assignee.name,
      username: assignee.username,
      avatarUrl: assignee.avatar_url,
    })),
    labels: issue.labels ?? [],
    timeSpent: issue.time_stats?.human_total_time_spent ?? null,
    timeSpentSeconds: issue.time_stats?.total_time_spent ?? 0,
    timeEstimate: issue.time_stats?.human_time_estimate ?? null,
  }
}

function mapBoardList(list: ApiBoardList): GitLabBoardColumn {
  if (list.label) {
    return {
      id: `label:${list.label.id}`,
      title: list.label.name,
      type: 'label',
      labelId: list.label.id,
      labelName: list.label.name,
      color: list.label.color,
      movable: true,
    }
  }

  if (list.milestone) return { id: `list:${list.id}`, title: list.milestone.title, type: 'milestone', milestoneId: list.milestone.id, movable: false, unavailableReason: 'Movimentação para milestone ainda não é suportada.' }
  if (list.assignee) return { id: `list:${list.id}`, title: list.assignee.name, type: 'assignee', assigneeId: list.assignee.id, movable: false, unavailableReason: 'Movimentação para responsável ainda não é suportada.' }
  if (list.iteration) return { id: `list:${list.id}`, title: list.iteration.title, type: 'iteration', iterationId: list.iteration.id, movable: false, unavailableReason: 'Movimentação para iteration ainda não é suportada.' }

  const kind = list.list_type ?? 'desconhecida'
  return {
    id: `list:${list.id}`,
    title: `Coluna ${kind}`,
    type: 'unsupported',
    movable: false,
    unavailableReason: `Mover para colunas do tipo “${kind}” ainda não é suportado.`,
  }
}

export async function listBoardColumns(projectId: number, boardId: number): Promise<GitLabBoardColumn[]> {
  const lists = await api<ApiBoardList[]>(`/projects/${projectId}/boards/${boardId}/lists`)
  return [
    { id: 'open', title: 'Open', type: 'open', movable: true },
    ...lists.map(mapBoardList),
    { id: 'closed', title: 'Closed', type: 'closed', movable: true },
  ]
}

export async function moveIssue(
  projectId: number,
  boardId: number,
  issueIid: number,
  columnId: string,
): Promise<GitLabMoveIssueResult> {
  const columns = await listBoardColumns(projectId, boardId)
  const target = columns.find((column) => column.id === columnId)
  if (!target) throw new Error('A coluna escolhida não pertence mais a este board. Atualize a lista de colunas.')
  if (!target.movable) throw new Error(target.unavailableReason ?? 'Esta coluna não aceita movimentação pela extensão.')

  const labelColumns = columns.filter(
    (column): column is GitLabBoardColumn & { labelName: string } => column.type === 'label' && Boolean(column.labelName),
  )
  const params = new URLSearchParams()

  if (target.type === 'closed') {
    params.set('state_event', 'close')
  } else {
    params.set('state_event', 'reopen')
    if (target.type === 'label' && target.labelName) params.set('add_labels', target.labelName)

    const labelsToRemove = labelColumns
      .filter((column) => target.type !== 'label' || column.id !== target.id)
      .map((column) => column.labelName)
    if (labelsToRemove.length) params.set('remove_labels', labelsToRemove.join(','))
  }

  const issue = await api<ApiIssue>(`/projects/${projectId}/issues/${issueIid}`, undefined, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
  })

  return {
    issueIid: issue.iid,
    column: target,
    state: issue.state ?? (target.type === 'closed' ? 'closed' : 'opened'),
    labels: issue.labels ?? [],
    message: `Issue #${issue.iid} movida para “${target.title}”.`,
  }
}

export async function addSpentTime(projectId: number, issueIid: number, elapsedMs: number): Promise<GitLabTimeStats> {
  const seconds = Math.max(1, Math.floor(elapsedMs / 1000))
  const raw = await api<{
    human_total_time_spent: string | null
    total_time_spent: number
  }>(`/projects/${projectId}/issues/${issueIid}/add_spent_time`, undefined, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      duration: `${seconds}s`,
      summary: 'Registrado pelo Dev Timer',
    }),
  })
  return {
    humanTotalTimeSpent: raw.human_total_time_spent,
    totalTimeSpent: raw.total_time_spent,
  }
}
