import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addSpentTime, getGitLabSnapshot, getIssueDetail, listBoardColumns, listIssues, listProjects, moveIssue } from './gitlab'

const config = { baseUrl: 'https://gitlab.com', clientId: 'public-client-id' }
const tokens = { accessToken: 'access-token', refreshToken: 'refresh-token', expiresAt: Date.now() + 60_000 }
let local: Record<string, unknown>
let session: Record<string, unknown>

function storage(area: () => Record<string, unknown>) {
  return {
    get: vi.fn(async (key: string) => ({ [key]: area()[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => Object.assign(area(), values)),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete area()[key]
    }),
    setAccessLevel: vi.fn(async () => undefined),
  }
}

function response(body: unknown, ok = true, status = 200, headers: Record<string, string> = {}): Response {
  return { ok, status, headers: new Headers(headers), json: async () => body } as Response
}

beforeEach(() => {
  local = { gitlabConfig: config, gitlabTokens: tokens }
  session = { gitlabTokens: tokens }
  vi.stubGlobal('chrome', {
    storage: { local: storage(() => local), session: storage(() => session) },
    identity: { getRedirectURL: () => 'https://extension.chromiumapp.org/gitlab' },
  })
  vi.stubGlobal('fetch', vi.fn())
})

describe('GitLab integration', () => {
  it('loads all project pages exposed by GitLab', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(response([{ id: 1, name: 'Alpha', path_with_namespace: 'team/alpha', avatar_url: null }], true, 200, { 'x-next-page': '2' }))
      .mockResolvedValueOnce(response([{ id: 2, name: 'Support', path_with_namespace: 'team/support', avatar_url: null }]))

    const projects = await listProjects()

    expect(projects.map((project) => project.pathWithNamespace)).toEqual(['team/alpha', 'team/support'])
    expect(new URL(String(vi.mocked(fetch).mock.calls[0][0])).searchParams.get('page')).toBe('1')
    expect(new URL(String(vi.mocked(fetch).mock.calls[1][0])).searchParams.get('page')).toBe('2')
  })

  it('rehydrates the OAuth session from persistent storage after a reload', async () => {
    session = {}
    vi.mocked(fetch).mockResolvedValueOnce(response({ id: 7, name: 'João', username: 'joao', avatar_url: null }))

    const snapshot = await getGitLabSnapshot()

    expect(snapshot.authenticated).toBe(true)
    expect(session.gitlabTokens).toEqual(tokens)
  })

  it('sends elapsed seconds when adding spent time', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ human_total_time_spent: '5s', total_time_spent: 5 }))

    const stats = await addSpentTime(42, 9, 5_900)

    expect(stats.totalTimeSpent).toBe(5)
    const [, init] = vi.mocked(fetch).mock.calls[0]
    expect(init?.method).toBe('POST')
    expect((init?.body as URLSearchParams).get('duration')).toBe('5s')
  })

  it('maps label and default board columns', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response([
      { id: 10, label: { id: 20, name: 'Doing', color: '#10b981' } },
      { id: 11, list_type: 'milestone', milestone: { title: 'Sprint 1' } },
    ]))

    const columns = await listBoardColumns(42, 3)

    expect(columns.map((column) => column.title)).toEqual(['Open', 'Doing', 'Sprint 1', 'Closed'])
    expect(columns[2].movable).toBe(false)
  })

  it('moves an issue between label columns of the same board', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(response([
        { id: 10, label: { id: 20, name: 'Doing', color: '#f59e0b' } },
        { id: 11, label: { id: 21, name: 'Done', color: '#10b981' } },
      ]))
      .mockResolvedValueOnce(response({ iid: 9, state: 'opened', labels: ['Done'] }))

    const result = await moveIssue(42, 3, 9, 'label:21')

    expect(result.column.title).toBe('Done')
    const [, init] = vi.mocked(fetch).mock.calls[1]
    const body = init?.body as URLSearchParams
    expect(body.get('add_labels')).toBe('Done')
    expect(body.get('remove_labels')).toBe('Doing')
    expect(body.get('state_event')).toBe('reopen')
  })

  it('lists every issue in the selected column without assignee filters', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(response({ id: 3, name: 'Development', labels: [], milestone: null }))
      .mockResolvedValueOnce(response([{ id: 10, label: { id: 20, name: 'Doing', color: '#10b981' } }]))
      .mockResolvedValueOnce(response([{ id: 91, iid: 9, title: 'Issue', project_id: 42, web_url: 'https://gitlab.com/p/42/-/issues/9', references: { full: 'p/42#9' } }]))

    const issues = await listIssues(42, 3, 'label:20')

    expect(issues).toHaveLength(1)
    const requestUrl = new URL(String(vi.mocked(fetch).mock.calls[2][0]))
    expect(requestUrl.searchParams.get('scope')).toBe('all')
    expect(requestUrl.searchParams.get('labels')).toBe('Doing')
    expect(requestUrl.searchParams.get('state')).toBe('opened')
    expect(requestUrl.searchParams.has('assignee_id')).toBe(false)
    expect(requestUrl.searchParams.has('assignee_username')).toBe(false)
  })

  it('loads complete issue details for the secondary popup', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({
      id: 91, iid: 9, title: 'Issue detail', description: 'Full description', state: 'opened',
      project_id: 42, web_url: 'https://gitlab.com/p/42/-/issues/9', references: { full: 'p/42#9' },
      labels: ['Doing'], assignees: [{ id: 7, name: 'João', username: 'joao', avatar_url: null }],
      time_stats: { human_total_time_spent: '1h 5m', total_time_spent: 3900, human_time_estimate: '2h' },
    }))

    const issue = await getIssueDetail(42, 9)

    expect(issue.description).toBe('Full description')
    expect(issue.assignees[0].username).toBe('joao')
    expect(issue.labels).toEqual(['Doing'])
    expect(issue.timeSpentSeconds).toBe(3900)
  })
})
