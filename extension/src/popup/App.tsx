import { useEffect, useMemo, useState } from 'react'
import { formatElapsed, getElapsedMs, INITIAL_TIMER_STATE } from '../services/timer'
import { sendTimerCommand, sendWorkCommand } from '../services/runtime'
import type { Task, TimerCommand, TimerState } from '../types/timer'
import type { ProviderId, WorkBoard, WorkColumn, WorkItem, WorkMoveResult, WorkPreferences, WorkProject, WorkSnapshot, WorkTimeResult } from '../types/work'

const CLIENT_IDS: Record<ProviderId, string> = {
  gitlab: import.meta.env.VITE_GITLAB_CLIENT_ID ?? '',
  github: import.meta.env.VITE_GITHUB_CLIENT_ID ?? '',
}
const PROVIDER_NAMES: Record<ProviderId, string> = { gitlab: 'GitLab', github: 'GitHub Projects' }
const EMPTY_SNAPSHOT: WorkSnapshot = { authenticated: false, provider: null, config: null, user: null, preferences: { project: null, board: null, column: null }, capabilities: null }
const STATUS_LABEL: Record<TimerState['status'], string> = { idle: 'Pronto para iniciar', running: 'Cronometrando', paused: 'Pausado', finished: 'Tarefa finalizada' }
const REPOSITORIES_PER_PAGE = 8

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
}

function App() {
  const [timer, setTimer] = useState<TimerState>(INITIAL_TIMER_STATE)
  const [work, setWork] = useState<WorkSnapshot>(EMPTY_SNAPSHOT)
  const [providerChoice, setProviderChoice] = useState<ProviderId | null>(null)
  const [projects, setProjects] = useState<WorkProject[]>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [projectSearch, setProjectSearch] = useState('')
  const [projectPage, setProjectPage] = useState(1)
  const [boards, setBoards] = useState<WorkBoard[]>([])
  const [columns, setColumns] = useState<WorkColumn[]>([])
  const [items, setItems] = useState<WorkItem[]>([])
  const [moveMessage, setMoveMessage] = useState<string | null>(null)
  const [baseUrl, setBaseUrl] = useState('https://gitlab.com')
  const [clientId, setClientId] = useState('')
  const [customInstance, setCustomInstance] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [initialized, setInitialized] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { void initialize() }, [])
  useEffect(() => {
    if (timer.status !== 'running') return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [timer.status])
  const elapsed = useMemo(() => getElapsedMs(timer, now), [timer, now])
  const filteredProjects = useMemo(() => {
    const search = normalizeSearch(projectSearch.trim())
    if (!search) return projects
    return projects.filter((project) => normalizeSearch(`${project.name} ${project.path}`).includes(search))
  }, [projects, projectSearch])
  const projectPageCount = Math.max(1, Math.ceil(filteredProjects.length / REPOSITORIES_PER_PAGE))
  const currentProjectPage = Math.min(projectPage, projectPageCount)
  const visibleProjects = filteredProjects.slice((currentProjectPage - 1) * REPOSITORIES_PER_PAGE, currentProjectPage * REPOSITORIES_PER_PAGE)

  function taskSource(task = timer.selectedTask) {
    if (task?.source) return task.source
    if (task?.gitlab) return { provider: 'gitlab' as const, projectId: String(task.gitlab.projectId), boardId: String(task.gitlab.boardId), itemId: String(task.gitlab.issueIid) }
    return null
  }

  async function initialize() {
    setLoading(true)
    const [timerResponse, workResponse] = await Promise.all([sendTimerCommand({ type: 'get-state' }), sendWorkCommand<WorkSnapshot>({ type: 'work:get-snapshot' })])
    if (timerResponse.ok) setTimer(timerResponse.state)
    if (workResponse.ok && workResponse.data) {
      const snapshot = workResponse.data
      setWork(snapshot)
      if (snapshot.provider) setProviderChoice(snapshot.provider)
      if (snapshot.config) { setClientId(snapshot.config.clientId); setBaseUrl(snapshot.config.baseUrl ?? 'https://gitlab.com'); setCustomInstance(snapshot.config.provider === 'gitlab' && snapshot.config.baseUrl !== 'https://gitlab.com') }
      if (snapshot.authenticated && !timerResponse.state.selectedTask) {
        if (!snapshot.preferences.project) setInitialized(true)
        await restoreSelection(snapshot)
      }
    }
    const source = taskSource(timerResponse.state.selectedTask)
    if (source && !workResponse.data?.authenticated) {
      setWork((current) => ({ ...current, provider: source.provider, config: current.config?.provider === source.provider ? current.config : null }))
      setProviderChoice(source.provider)
      if (workResponse.data?.config?.provider !== source.provider) {
        setClientId(CLIENT_IDS[source.provider])
        setBaseUrl('https://gitlab.com')
        setCustomInstance(false)
      }
    }
    if (source && workResponse.data?.authenticated && timerResponse.state.status === 'finished') await loadTaskColumns(source)
    setLoading(false)
    setInitialized(true)
  }

  async function request<T>(operation: () => Promise<{ ok: boolean; data?: T; error?: string }>): Promise<T | undefined> {
    setLoading(true); setError(null)
    try {
      const response = await operation()
      if (!response.ok) throw new Error(response.error)
      return response.data
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Não foi possível acessar o provedor.'
      setError(message)
      if (/sessão|autenticação|unauthorized|bad credentials/i.test(message)) setWork((current) => ({ ...current, authenticated: false, user: null }))
    } finally { setLoading(false) }
  }

  async function restoreSelection(snapshot: WorkSnapshot) {
    if (!snapshot.preferences.project) return loadProjects()
    if (!snapshot.preferences.board) return loadBoards(snapshot.preferences.project.id)
    if (!snapshot.preferences.column) return loadColumns(snapshot.preferences.project.id, snapshot.preferences.board.id)
    return loadItems(snapshot.preferences.project.id, snapshot.preferences.board.id, snapshot.preferences.column.id)
  }

  function chooseProvider(provider: ProviderId) { setProviderChoice(provider); setClientId(CLIENT_IDS[provider]); setError(null); setCustomInstance(false); setBaseUrl('https://gitlab.com') }

  async function connect() {
    if (!providerChoice) return
    let normalizedBaseUrl: string | undefined
    if (providerChoice === 'gitlab') {
      try { normalizedBaseUrl = new URL(baseUrl).origin } catch { setError('Informe uma URL válida para o GitLab.'); return }
      if (normalizedBaseUrl !== 'https://gitlab.com') {
        const granted = await chrome.permissions.request({ origins: [`${normalizedBaseUrl}/*`] })
        if (!granted) { setError('Autorize o acesso à instância informada para continuar.'); return }
      }
    }
    const data = await request(() => sendWorkCommand<WorkSnapshot>({ type: 'work:connect', config: { provider: providerChoice, clientId, baseUrl: normalizedBaseUrl } }))
    if (data) {
      setWork(data)
      if (!timer.selectedTask) await loadProjects()
    }
  }
  async function loadProjects() {
    setLoadingProjects(true)
    try {
      const data = await request(() => sendWorkCommand<WorkProject[]>({ type: 'work:list-projects' }))
      if (data) { setProjects(data); setProjectSearch(''); setProjectPage(1) }
    } finally {
      setLoadingProjects(false)
    }
  }
  async function chooseProject(project: WorkProject) {
    const prefs = await request(() => sendWorkCommand<WorkPreferences>({ type: 'work:select-project', project })); if (!prefs) return
    setWork((current) => ({ ...current, preferences: prefs })); setProjects([]); setProjectSearch(''); setProjectPage(1); setItems([]); await loadBoards(project.id)
  }
  async function loadBoards(projectId: string) { const data = await request(() => sendWorkCommand<WorkBoard[]>({ type: 'work:list-boards', projectId })); if (data) setBoards(data) }
  async function chooseBoard(board: WorkBoard) {
    const prefs = await request(() => sendWorkCommand<WorkPreferences>({ type: 'work:select-board', board })); if (!prefs) return
    setWork((current) => ({ ...current, preferences: prefs })); setBoards([]); await loadColumns(board.projectId, board.id)
  }
  async function loadColumns(projectId: string, boardId: string) { const data = await request(() => sendWorkCommand<WorkColumn[]>({ type: 'work:list-columns', projectId, boardId })); if (data) setColumns(data.filter((column) => column.movable)) }
  async function chooseColumn(column: WorkColumn) {
    const prefs = await request(() => sendWorkCommand<WorkPreferences>({ type: 'work:select-column', column })); if (!prefs) return
    setWork((current) => ({ ...current, preferences: prefs })); setColumns([])
    if (prefs.project && prefs.board) await loadItems(prefs.project.id, prefs.board.id, column.id)
  }
  async function loadItems(projectId: string, boardId: string, columnId: string) { const data = await request(() => sendWorkCommand<WorkItem[]>({ type: 'work:list-items', projectId, boardId, columnId })); if (data) setItems(data) }
  async function navigateBack(destination: 'projects' | 'boards' | 'columns') {
    const prefs = await request(() => sendWorkCommand<WorkPreferences>({ type: 'work:navigate-back', destination })); if (!prefs) return
    setWork((current) => ({ ...current, preferences: prefs })); setProjects([]); setBoards([]); setColumns([]); setItems([])
    if (destination === 'projects') await loadProjects()
    if (destination === 'boards' && prefs.project) await loadBoards(prefs.project.id)
    if (destination === 'columns' && prefs.project && prefs.board) await loadColumns(prefs.project.id, prefs.board.id)
  }
  async function disconnect() {
    const data = await request(() => sendWorkCommand<WorkSnapshot>({ type: 'work:disconnect' }))
    if (data) { setWork(data); setProviderChoice(null); setClientId(''); setProjects([]); setProjectSearch(''); setProjectPage(1); setBoards([]); setColumns([]); setItems([]) }
  }
  async function execute(command: TimerCommand) {
    const data = await request(() => sendTimerCommand(command).then((response) => ({ ...response, data: response.state })))
    if (data) {
      setTimer(data)
      setNow(Date.now())
      if (command.type === 'change-task') {
        setColumns([])
        setMoveMessage(null)
      }
    }
  }
  function selectItem(item: WorkItem) {
    if (!work.provider) return
    const task: Task = { id: item.id, reference: item.number === 'Draft' ? 'Draft' : `#${item.number}`, title: item.title, project: item.projectName, source: { provider: work.provider, projectId: item.projectId, boardId: item.boardId, itemId: item.itemId } }
    setColumns([])
    setMoveMessage(null)
    void execute({ type: 'select-task', task })
  }
  async function loadTaskColumns(source = taskSource()) { if (!source) return setError('Selecione novamente a tarefa.'); const data = await request(() => sendWorkCommand<WorkColumn[]>({ type: 'work:list-columns', projectId: source.projectId, boardId: source.boardId })); if (data) { setColumns(data); setMoveMessage(null) } }
  async function openTaskDetail() {
    const source = taskSource(); if (!source) return setError('Selecione novamente a tarefa para abrir os detalhes.')
    const url = new URL(chrome.runtime.getURL('detail.html')); url.searchParams.set('projectId', source.projectId); url.searchParams.set('boardId', source.boardId); url.searchParams.set('itemId', source.itemId)
    await chrome.windows.create({ url: url.toString(), type: 'popup', width: 620, height: 720 })
  }

  function renderHeader() {
    return <header className="app-header"><img className="brand-mark" src="/icons/icon-128.png" alt="" /><div><h1>Dev Timer</h1><p>{work.user ? `@${work.user.username}` : work.provider ? PROVIDER_NAMES[work.provider] : 'Integrações'}</p></div><span className="privacy-badge">Privado</span></header>
  }
  function renderFooter() {
    return <footer className="app-footer">
      <div className="footer-actions">
        <button className="refresh-button" disabled={loading} onClick={() => window.location.reload()}><span aria-hidden="true">↻</span> Atualizar</button>
        {work.authenticated && <button className="disconnect-button" disabled={loading} onClick={() => void disconnect()}>Desconectar</button>}
      </div>
      <span>Credenciais OAuth protegidas no armazenamento da extensão.</span>
    </footer>
  }
  function renderLogin() {
    if (!providerChoice) return <section className="task-list"><div className="section-heading"><p className="eyebrow">Integrações</p><h2>Escolha seu provedor</h2><p>Conecte sua conta via OAuth, sem copiar tokens.</p></div><div className="task-cards"><button className="choice-card" onClick={() => chooseProvider('gitlab')}><span>GitLab</span><span>→</span></button><button className="choice-card" onClick={() => chooseProvider('github')}><span>GitHub Projects</span><span>→</span></button></div></section>
    const name = PROVIDER_NAMES[providerChoice]
    return <section className="task-list">{!timer.selectedTask && <button className="back-button page-back" onClick={() => setProviderChoice(null)}><span aria-hidden="true">←</span> Voltar</button>}<div className="section-heading"><p className="eyebrow">Integração</p><h2>Conecte seu {name}</h2><p>{timer.selectedTask ? 'Sua sessão expirou. Entre novamente para continuar.' : 'Entre pelo OAuth oficial. Nenhum token precisa ser copiado.'}</p></div><div className="form-stack">
      {providerChoice === 'gitlab' && customInstance && <label>URL da instância<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://gitlab.empresa.com" /></label>}
      {(providerChoice === 'github' || customInstance || !CLIENT_IDS.gitlab) && <label>{providerChoice === 'gitlab' ? 'Application ID' : 'Client ID'}<input value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="ID público da aplicação OAuth" /></label>}
      <button className="button button-primary button-wide" disabled={loading || !clientId} onClick={() => void connect()}>{loading ? 'Conectando…' : customInstance ? 'Entrar na instância GitLab' : `Entrar com ${name}`}</button>
      {providerChoice === 'gitlab' && <button className="button button-secondary button-wide instance-toggle" type="button" disabled={loading} onClick={() => { const useCustomInstance = !customInstance; setCustomInstance(useCustomInstance); setBaseUrl(useCustomInstance ? '' : 'https://gitlab.com'); setClientId(CLIENT_IDS.gitlab) }}><span aria-hidden="true">{customInstance ? '←' : '↗'}</span>{customInstance ? 'Usar GitLab.com' : 'Conectar outra instância'}</button>}
      <p className="helper">Callback OAuth: <code>{chrome.identity.getRedirectURL(providerChoice)}</code></p>
    </div></section>
  }
  function renderChoices<T extends { id: string }>(eyebrow: string, title: string, values: T[], label: (value: T) => string, choose: (value: T) => Promise<void>, onBack?: () => Promise<void>) {
    return <section className="task-list">{onBack && <button className="back-button page-back" onClick={() => void onBack()}><span aria-hidden="true">←</span> Voltar</button>}<div className="section-heading"><p className="eyebrow">{eyebrow}</p><h2>{title}</h2><p>Mostramos apenas itens aos quais sua conta tem acesso.</p></div><div className="task-cards">{values.map((value) => <button className="choice-card" key={value.id} disabled={loading} onClick={() => void choose(value)}><span>{label(value)}</span><span>→</span></button>)}</div>{!loading && values.length === 0 && <div className="empty-state">Nenhum item disponível.</div>}</section>
  }
  function renderProjectChoices() {
    const isGitLab = work.provider === 'gitlab'
    const hasNoResults = !loading && filteredProjects.length === 0
    return <section className="task-list"><div className="section-heading"><p className="eyebrow">{work.capabilities!.projectLabel}</p><h2>{isGitLab ? 'Escolha um repositório' : 'Escolha uma conta ou organização'}</h2><p>{isGitLab ? 'Pesquise pelo nome ou caminho do repositório.' : 'Pesquise pelo nome ou identificador da conta.'}</p></div>
      <label className="repository-search"><span>Pesquisar</span><input type="search" value={projectSearch} onChange={(event) => { setProjectSearch(event.target.value); setProjectPage(1) }} placeholder={isGitLab ? 'Ex.: equipe/api' : 'Ex.: acme'} disabled={loading} /></label>
      {!loading && projects.length > 0 && <p className="results-count">{filteredProjects.length} {filteredProjects.length === 1 ? 'resultado' : 'resultados'}</p>}
      <div className="task-cards">{visibleProjects.map((project) => <button className="choice-card" key={project.id} disabled={loading} onClick={() => void chooseProject(project)}><span>{project.path}</span><span>→</span></button>)}</div>
      {loadingProjects && <div className="empty-state" role="status" aria-live="polite">{isGitLab ? 'Carregando repositórios…' : 'Carregando contas e organizações…'}</div>}
      {hasNoResults && <div className="empty-state">{projects.length === 0 ? 'Nenhum repositório disponível.' : 'Nenhum repositório encontrado.'}</div>}
      {filteredProjects.length > REPOSITORIES_PER_PAGE && <nav className="pagination" aria-label="Paginação de repositórios"><button disabled={loading || currentProjectPage === 1} onClick={() => setProjectPage(currentProjectPage - 1)}>← Anterior</button><span>Página {currentProjectPage} de {projectPageCount}</span><button disabled={loading || currentProjectPage === projectPageCount} onClick={() => setProjectPage(currentProjectPage + 1)}>Próxima →</button></nav>}
    </section>
  }
  function renderProviderContent() {
    const caps = work.capabilities!
    if (!work.preferences.project || projects.length) return renderProjectChoices()
    if (!work.preferences.board || boards.length) return renderChoices(caps.boardLabel, work.preferences.project.path, boards, (board) => board.name, chooseBoard, () => navigateBack('projects'))
    if (!work.preferences.column || columns.length) return renderChoices('Colunas', work.preferences.board.name, columns, (column) => column.title, chooseColumn, () => navigateBack('boards'))
    return <section className="task-list"><div className="section-heading context-heading"><div><p className="eyebrow">{work.preferences.board.path}</p><h2>{work.preferences.column.title}</h2><p>Todos os {caps.itemLabel.toLowerCase()} desta coluna.</p></div><button className="back-button" onClick={() => void navigateBack('columns')}><span aria-hidden="true">←</span> Voltar</button></div><div className="task-cards">{items.map((item) => <button className="task-card" key={item.itemId} disabled={loading} onClick={() => selectItem(item)}><span className="task-reference">{item.number === 'Draft' ? 'Draft' : `#${item.number}`}</span><span className="task-title">{item.title}</span><span className="task-project">{item.projectName}</span><span className="task-arrow">→</span></button>)}{!loading && items.length === 0 && <div className="empty-state">Nenhum item encontrado nesta coluna.</div>}</div></section>
  }
  function renderTimer() {
    const source = taskSource()
    const restart = () => { if (elapsed === 0 || window.confirm('Reiniciar e zerar o tempo atual?')) void execute({ type: 'restart' }) }
    const finish = async () => {
      if (!source) return setError('Selecione novamente a tarefa para vinculá-la ao provedor.')
      const remote = work.capabilities?.remoteTimeTracking
      if (!window.confirm(`Finalizar a tarefa com ${formatElapsed(elapsed)}${remote ? ` e registrar no ${PROVIDER_NAMES[source.provider]}` : ''}?`)) return
      const elapsedToSync = elapsed
      if (timer.status === 'running') await execute({ type: 'pause' })
      const result = await request(() => sendWorkCommand<WorkTimeResult>({ type: 'work:add-spent-time', projectId: source.projectId, itemId: source.itemId, elapsedMs: elapsedToSync }))
      if (!result) return
      await execute({ type: 'finish' }); setMoveMessage(result.message ?? null); await loadTaskColumns(source)
    }
    const move = async (column: WorkColumn) => { if (!source || !column.movable) return; const result = await request(() => sendWorkCommand<WorkMoveResult>({ type: 'work:move-item', projectId: source.projectId, boardId: source.boardId, itemId: source.itemId, columnId: column.id })); if (result) { setMoveMessage(result.message); setColumns([]) } }
    return <main className="app-shell">{renderHeader()}{error && <div className="error-message">{error}</div>}<section className="timer-panel">
      <div className="selected-task"><div><span>{timer.selectedTask!.project}</span><h2>{timer.selectedTask!.reference} {timer.selectedTask!.title}</h2></div><div className="task-header-actions"><button className="detail-button" onClick={() => void openTaskDetail()}>Ver detalhes</button>{(timer.status === 'idle' || timer.status === 'finished') && <button className="back-button" onClick={() => void execute({ type: 'change-task' })}><span aria-hidden="true">←</span> Voltar</button>}</div></div>
      <div className={`timer-display timer-${timer.status}`}><div className="status-line"><span className="status-dot" />{STATUS_LABEL[timer.status]}</div><time>{formatElapsed(elapsed)}</time></div><div className="actions">{timer.status === 'idle' && <button className="button button-primary button-wide" onClick={() => void execute({ type: 'start' })}>▶ Iniciar</button>}{timer.status === 'running' && <><button className="button button-secondary" onClick={() => void execute({ type: 'pause' })}>Ⅱ Pausar</button><button className="button button-success" disabled={loading || (Boolean(work.capabilities?.remoteTimeTracking) && !work.authenticated)} onClick={() => void finish()}>✓ Finalizar</button></>}{timer.status === 'paused' && <><button className="button button-primary" onClick={() => void execute({ type: 'resume' })}>▶ Continuar</button><button className="button button-success" disabled={loading || (Boolean(work.capabilities?.remoteTimeTracking) && !work.authenticated)} onClick={() => void finish()}>✓ Finalizar</button></>}{timer.status === 'finished' && <button className="button button-primary button-wide" onClick={() => void execute({ type: 'change-task' })}>Escolher outra tarefa</button>}</div>
      {(timer.status === 'running' || timer.status === 'paused') && <button className="restart-button" onClick={restart}>↻ Reiniciar cronômetro</button>}{columns.length === 0 && !moveMessage && <button className="move-issue-button" disabled={loading || !work.authenticated} onClick={() => void loadTaskColumns()}>Mover para outra coluna</button>}{timer.status === 'finished' && <div className="finished-summary"><span>{work.capabilities?.remoteTimeTracking ? `Tempo contabilizado no ${work.provider ? PROVIDER_NAMES[work.provider] : 'provedor'}` : 'Tempo salvo no Dev Timer'}</span><strong>{formatElapsed(timer.accumulatedMs)}</strong></div>}{columns.length > 0 && <div className="column-picker"><div><span className="eyebrow">Board</span><h3>Mover para outra coluna</h3></div><div className="column-options">{columns.map((column) => <button key={column.id} className="column-option" disabled={loading || !column.movable} title={column.unavailableReason} onClick={() => void move(column)}><span className="column-color" style={{ background: column.color ?? '#64748b' }} /><span>{column.title}</span></button>)}</div></div>}{moveMessage && <div className="success-message">{moveMessage}</div>}
    </section>{renderFooter()}</main>
  }

  if (!initialized) return <main className="app-shell">{renderHeader()}<section className="task-list"><div className="empty-state">Carregando…</div></section>{renderFooter()}</main>
  if (!work.authenticated) return <main className="app-shell">{renderHeader()}{error && <div className="error-message">{error}</div>}{renderLogin()}{renderFooter()}</main>
  if (timer.selectedTask) return renderTimer()
  return <main className="app-shell">{renderHeader()}{error && <div className="error-message">{error}</div>}{renderProviderContent()}{renderFooter()}</main>
}

export default App
