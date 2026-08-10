import type { ProviderConfig, WorkBoard, WorkColumn, WorkItem, WorkItemDetail, WorkPreferences, WorkProject, WorkProvider, WorkSnapshot, WorkUser } from '../../types/work'

const CONFIG_KEY = 'githubConfig'
const TOKENS_KEY = 'githubTokens'
const PREFERENCES_KEY = 'githubPreferences'
const capabilities = { remoteTimeTracking: false, moveItems: true, projectLabel: 'Contas e organizações', boardLabel: 'Projects', itemLabel: 'Itens' }
let storageHardened = false

interface GitHubTokens { accessToken: string; refreshToken?: string; expiresAt?: number }
interface GitHubProjectItemContent { __typename: string; id?: string; number?: number; title: string; body?: string | null; url?: string; state?: string; repository?: { nameWithOwner: string }; assignees?: { nodes: Array<{ id: string; login: string; name: string | null; avatarUrl: string | null }> }; labels?: { nodes: Array<{ name: string }> } }
interface GitHubProjectItem { id: string; fieldValueByName?: null | { optionId?: string }; content: GitHubProjectItemContent | null }

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

async function createPkce() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(64)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64Url(new Uint8Array(digest)) }
}

async function hardenStorage() {
  if (storageHardened) return
  await Promise.all([
    chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
    chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  ])
  storageHardened = true
}

async function readConfig(): Promise<ProviderConfig | null> {
  const stored = await chrome.storage.local.get(CONFIG_KEY)
  return (stored[CONFIG_KEY] as ProviderConfig | undefined) ?? null
}

async function readTokens(): Promise<GitHubTokens | null> {
  await hardenStorage()
  const session = await chrome.storage.session.get(TOKENS_KEY)
  if (session[TOKENS_KEY]) return session[TOKENS_KEY] as GitHubTokens
  const local = await chrome.storage.local.get(TOKENS_KEY)
  const tokens = local[TOKENS_KEY] as GitHubTokens | undefined
  if (tokens) await chrome.storage.session.set({ [TOKENS_KEY]: tokens })
  return tokens ?? null
}

async function saveTokens(tokens: GitHubTokens) {
  await hardenStorage()
  await Promise.all([chrome.storage.local.set({ [TOKENS_KEY]: tokens }), chrome.storage.session.set({ [TOKENS_KEY]: tokens })])
}

async function exchangeToken(config: ProviderConfig, body: URLSearchParams): Promise<GitHubTokens> {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  })
  const token = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; error?: string }
  if (!response.ok || !token.access_token) throw new Error(`O GitHub recusou a autenticação: ${token.error_description ?? token.error ?? response.status}`)
  return { accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 - 30_000 : undefined }
}

async function validTokens(): Promise<GitHubTokens> {
  const [config, tokens] = await Promise.all([readConfig(), readTokens()])
  if (!config || !tokens) throw new Error('Sua sessão do GitHub expirou. Conecte-se novamente.')
  if (!tokens.expiresAt || tokens.expiresAt > Date.now()) return tokens
  if (!tokens.refreshToken) throw new Error('Sua sessão do GitHub expirou. Conecte-se novamente.')
  const refreshed = await exchangeToken(config, new URLSearchParams({ client_id: config.clientId, grant_type: 'refresh_token', refresh_token: tokens.refreshToken }))
  refreshed.refreshToken ??= tokens.refreshToken
  await saveTokens(refreshed)
  return refreshed
}

async function preferences(): Promise<WorkPreferences> {
  const stored = await chrome.storage.local.get(PREFERENCES_KEY)
  const value = stored[PREFERENCES_KEY] as Partial<WorkPreferences> | undefined
  return { project: value?.project ?? null, board: value?.board ?? null, column: value?.column ?? null }
}

async function savePreferences(value: WorkPreferences) {
  await chrome.storage.local.set({ [PREFERENCES_KEY]: value })
  return value
}

async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const tokens = await validTokens()
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.accessToken}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ query, variables }),
  })
  if (response.status === 401) throw new Error('Sua sessão do GitHub expirou. Conecte-se novamente.')
  const payload = await response.json() as { data?: T; errors?: Array<{ message: string }> }
  if (!response.ok || payload.errors?.length || !payload.data) throw new Error(`Erro do GitHub: ${payload.errors?.map((e) => e.message).join('; ') || response.status}`)
  return payload.data
}

async function viewer(): Promise<WorkUser> {
  const data = await graphql<{ viewer: { id: string; login: string; name: string | null; avatarUrl: string | null } }>('query { viewer { id login name avatarUrl } }')
  return { id: data.viewer.id, username: data.viewer.login, name: data.viewer.name ?? data.viewer.login, avatarUrl: data.viewer.avatarUrl }
}

async function connect(config: ProviderConfig): Promise<WorkSnapshot> {
  const normalized = { provider: 'github' as const, clientId: config.clientId.trim() }
  if (!normalized.clientId) throw new Error('Informe o Client ID do GitHub OAuth App.')
  const { verifier, challenge } = await createPkce()
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const redirectUri = chrome.identity.getRedirectURL('github')
  const authorize = new URL('https://github.com/login/oauth/authorize')
  authorize.search = new URLSearchParams({ client_id: normalized.clientId, redirect_uri: redirectUri, scope: 'read:user read:org project repo', state, code_challenge: challenge, code_challenge_method: 'S256' }).toString()
  const callback = await chrome.identity.launchWebAuthFlow({ url: authorize.toString(), interactive: true })
  if (!callback) throw new Error('Login cancelado.')
  const callbackUrl = new URL(callback)
  if (callbackUrl.searchParams.get('state') !== state) throw new Error('Resposta OAuth inválida.')
  const code = callbackUrl.searchParams.get('code')
  if (!code) throw new Error(callbackUrl.searchParams.get('error_description') ?? 'O GitHub não retornou autorização.')
  const token = await exchangeToken(normalized, new URLSearchParams({ client_id: normalized.clientId, code, redirect_uri: redirectUri, code_verifier: verifier }))
  await chrome.storage.local.set({ [CONFIG_KEY]: normalized })
  await saveTokens(token)
  return snapshot()
}

async function snapshot(): Promise<WorkSnapshot> {
  const [config, prefs, tokens] = await Promise.all([readConfig(), preferences(), readTokens()])
  if (!config || !tokens) return { authenticated: false, provider: 'github', config, user: null, preferences: prefs, capabilities }
  try { return { authenticated: true, provider: 'github', config, user: await viewer(), preferences: prefs, capabilities } }
  catch { return { authenticated: false, provider: 'github', config, user: null, preferences: prefs, capabilities } }
}

export const gitHubProvider: WorkProvider = {
  id: 'github', capabilities, connect,
  async disconnect() { await Promise.all([chrome.storage.session.remove(TOKENS_KEY), chrome.storage.local.remove([CONFIG_KEY, TOKENS_KEY, PREFERENCES_KEY])]) },
  snapshot,
  async listProjects() {
    const data = await graphql<{ viewer: { id: string; login: string; name: string | null; avatarUrl: string | null; organizations: { nodes: Array<{ id: string; login: string; name: string | null; avatarUrl: string | null }> } } }>(`query { viewer { id login name avatarUrl organizations(first: 100) { nodes { id login name avatarUrl } } } }`)
    const owners = [data.viewer, ...data.viewer.organizations.nodes]
    return owners.map((owner) => ({ id: owner.id, name: owner.name ?? owner.login, path: owner.login, avatarUrl: owner.avatarUrl }))
  },
  async selectProject(project) { return savePreferences({ project, board: null, column: null }) },
  async listBoards(projectId) {
    const data = await graphql<{ node: null | { projectsV2: { nodes: Array<{ id: string; number: number; title: string; url: string }> } } }>(`query($id: ID!) { node(id: $id) { ... on User { projectsV2(first: 100) { nodes { id number title url } } } ... on Organization { projectsV2(first: 100) { nodes { id number title url } } } } }`, { id: projectId })
    const owner = (await preferences()).project
    return (data.node?.projectsV2.nodes ?? []).map((board) => ({ id: board.id, name: board.title, projectId, projectName: owner?.name ?? '', path: `${owner?.path ?? ''}/${board.title}`, url: board.url }))
  },
  async selectBoard(board) { const current = await preferences(); return savePreferences({ project: current.project, board, column: null }) },
  async listColumns(_projectId, boardId) {
    const data = await graphql<{ node: null | { fields: { nodes: Array<{ id?: string; name?: string; options?: Array<{ id: string; name: string; color: string }> }> } } }>(`query($id: ID!) { node(id: $id) { ... on ProjectV2 { fields(first: 100) { nodes { ... on ProjectV2SingleSelectField { id name options { id name color } } } } } } }`, { id: boardId })
    const field = data.node?.fields.nodes.find((item) => item.name?.toLocaleLowerCase() === 'status')
    if (!field?.id || !field.options) throw new Error('Este GitHub Project não possui um campo Status.')
    const fieldId = field.id
    return field.options.map((option) => ({ id: option.id, title: option.name, color: option.color, movable: true, metadata: { fieldId } }))
  },
  async selectColumn(column) { const current = await preferences(); return savePreferences({ ...current, column }) },
  async listItems(projectId, boardId, columnId) {
    const nodes: GitHubProjectItem[] = []
    let cursor: string | null = null
    let hasNextPage = true
    while (hasNextPage) {
      const data: { node: null | { items: { nodes: GitHubProjectItem[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null } } } } = await graphql(`query($id: ID!, $cursor: String) { node(id: $id) { ... on ProjectV2 { items(first: 100, after: $cursor) { nodes { id fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId } } content { __typename ... on Issue { id number title url repository { nameWithOwner } } ... on PullRequest { id number title url repository { nameWithOwner } } ... on DraftIssue { id title } } } pageInfo { hasNextPage endCursor } } } } }`, { id: boardId, cursor })
      nodes.push(...(data.node?.items.nodes ?? []))
      hasNextPage = data.node?.items.pageInfo?.hasNextPage ?? false
      cursor = data.node?.items.pageInfo?.endCursor ?? null
    }
    const owner = (await preferences()).project
    return nodes.filter((item) => item.fieldValueByName?.optionId === columnId && item.content).map((item) => ({ id: item.content!.id ?? item.id, itemId: item.id, number: item.content!.number ? String(item.content!.number) : 'Draft', title: item.content!.title, projectId, projectName: item.content!.repository?.nameWithOwner ?? owner?.name ?? 'GitHub', boardId, webUrl: item.content!.url ?? '' }))
  },
  async getItemDetail(projectId, boardId, itemId) {
    const data = await graphql<{ node: null | { id: string; content: GitHubProjectItemContent | null } }>(`query($id: ID!) { node(id: $id) { ... on ProjectV2Item { id content { __typename ... on Issue { id number title body url state repository { nameWithOwner } assignees(first: 20) { nodes { id login name avatarUrl } } labels(first: 20) { nodes { name } } } ... on PullRequest { id number title body url state repository { nameWithOwner } assignees(first: 20) { nodes { id login name avatarUrl } } labels(first: 20) { nodes { name } } } ... on DraftIssue { id title body assignees(first: 20) { nodes { id login name avatarUrl } } } } } } }`, { id: itemId })
    const content = data.node?.content
    if (!data.node || !content) throw new Error('O item não está mais disponível neste Project.')
    return { id: content.id ?? data.node.id, itemId, number: content.number ? String(content.number) : 'Draft', title: content.title, projectId, projectName: content.repository?.nameWithOwner ?? 'GitHub', boardId, webUrl: content.url ?? '', description: content.body ?? null, state: content.state?.toLowerCase() ?? 'draft', assignees: (content.assignees?.nodes ?? []).map((a) => ({ id: a.id, username: a.login, name: a.name ?? a.login, avatarUrl: a.avatarUrl })), labels: (content.labels?.nodes ?? []).map((label) => label.name), timeSpent: null, timeSpentSeconds: 0, timeEstimate: null }
  },
  async moveItem(_projectId, boardId, itemId, columnId) {
    const columns = await this.listColumns('', boardId)
    const column = columns.find((value) => value.id === columnId)
    if (!column?.metadata?.fieldId) throw new Error('Coluna do GitHub Project inválida.')
    await graphql(`mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) { updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option } }) { projectV2Item { id } } }`, { project: boardId, item: itemId, field: column.metadata.fieldId, option: columnId })
    return { itemId, column, message: `Item movido para ${column.title}.` }
  },
  async addSpentTime() { return { supported: false, message: 'O GitHub Projects não oferece registro nativo universal de tempo. O tempo foi mantido no Dev Timer.' } },
  async navigateBack(destination) {
    const current = await preferences()
    if (destination === 'projects') return savePreferences({ project: null, board: null, column: null })
    if (destination === 'boards') return savePreferences({ project: current.project, board: null, column: null })
    return savePreferences({ project: current.project, board: current.board, column: null })
  },
}
