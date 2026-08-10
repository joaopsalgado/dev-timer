import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gitHubProvider } from './github-provider'

let local: Record<string, unknown>
let session: Record<string, unknown>

function storage(area: () => Record<string, unknown>) {
  return {
    get: vi.fn(async (key: string) => ({ [key]: area()[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => Object.assign(area(), values)),
    remove: vi.fn(async (keys: string | string[]) => { for (const key of Array.isArray(keys) ? keys : [keys]) delete area()[key] }),
    setAccessLevel: vi.fn(async () => undefined),
  }
}

function response(data: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => ({ data }) } as Response
}

beforeEach(() => {
  local = { githubConfig: { provider: 'github', clientId: 'client-id' }, githubTokens: { accessToken: 'token' }, githubPreferences: { project: { id: 'owner', name: 'Acme', path: 'acme', avatarUrl: null }, board: null, column: null } }
  session = {}
  vi.stubGlobal('chrome', { storage: { local: storage(() => local), session: storage(() => session) }, identity: { getRedirectURL: () => 'https://extension.chromiumapp.org/github' } })
  vi.stubGlobal('fetch', vi.fn())
})

describe('GitHub Projects provider', () => {
  it('rehydrates the OAuth token and loads the signed-in user', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ viewer: { id: 'U1', login: 'joao', name: 'João', avatarUrl: null } }))
    const snapshot = await gitHubProvider.snapshot()
    expect(snapshot.authenticated).toBe(true)
    expect(snapshot.user?.username).toBe('joao')
    expect(session.githubTokens).toEqual({ accessToken: 'token' })
  })

  it('maps the Status field options to movable columns', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ node: { fields: { nodes: [{ id: 'F1', name: 'Status', options: [{ id: 'O1', name: 'Doing', color: 'YELLOW' }] }] } } }))
    const columns = await gitHubProvider.listColumns('owner', 'P1')
    expect(columns).toEqual([{ id: 'O1', title: 'Doing', color: 'YELLOW', movable: true, metadata: { fieldId: 'F1' } }])
  })

  it('returns every project item assigned to the selected status', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ node: { items: { nodes: [
      { id: 'PVTI1', fieldValueByName: { optionId: 'O1' }, content: { id: 'I1', number: 12, title: 'Visible', url: 'https://github.com/acme/app/issues/12', repository: { nameWithOwner: 'acme/app' } } },
      { id: 'PVTI2', fieldValueByName: { optionId: 'O2' }, content: { id: 'I2', number: 13, title: 'Other', url: 'https://github.com/acme/app/issues/13', repository: { nameWithOwner: 'acme/app' } } },
    ] } } }))
    const items = await gitHubProvider.listItems('owner', 'P1', 'O1')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ itemId: 'PVTI1', number: '12', title: 'Visible' })
  })

  it('paginates Project items before filtering the selected status', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(response({ node: { items: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 'next' } } } }))
      .mockResolvedValueOnce(response({ node: { items: { nodes: [{ id: 'PVTI3', fieldValueByName: { optionId: 'O1' }, content: { id: 'I3', title: 'Page two' } }], pageInfo: { hasNextPage: false, endCursor: null } } } }))
    const items = await gitHubProvider.listItems('owner', 'P1', 'O1')
    expect(items.map((item) => item.title)).toEqual(['Page two'])
    const secondBody = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))
    expect(secondBody.variables.cursor).toBe('next')
  })

  it('loads issue details for the provider-independent detail popup', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ node: { id: 'PVTI1', content: { id: 'I1', number: 12, title: 'Details', body: 'Description', url: 'https://github.com/acme/app/issues/12', state: 'OPEN', repository: { nameWithOwner: 'acme/app' }, assignees: { nodes: [{ id: 'U1', login: 'joao', name: 'João', avatarUrl: null }] }, labels: { nodes: [{ name: 'bug' }] } } } }))
    const item = await gitHubProvider.getItemDetail('owner', 'P1', 'PVTI1')
    expect(item).toMatchObject({ number: '12', description: 'Description', state: 'open', labels: ['bug'], timeSpent: null })
    expect(item.assignees[0].username).toBe('joao')
  })

  it('moves an item by updating the Project Status field', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(response({ node: { fields: { nodes: [{ id: 'F1', name: 'Status', options: [{ id: 'O2', name: 'Done', color: 'GREEN' }] }] } } }))
      .mockResolvedValueOnce(response({ updateProjectV2ItemFieldValue: { projectV2Item: { id: 'PVTI1' } } }))
    const moved = await gitHubProvider.moveItem('owner', 'P1', 'PVTI1', 'O2')
    expect(moved.column.title).toBe('Done')
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))
    expect(body.variables).toEqual({ project: 'P1', item: 'PVTI1', field: 'F1', option: 'O2' })
  })

  it('declares that remote time tracking is unsupported', async () => {
    await expect(gitHubProvider.addSpentTime('owner', 'PVTI1', 5000)).resolves.toMatchObject({ supported: false })
  })
})
