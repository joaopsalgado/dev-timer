import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { sendWorkCommand } from '../services/runtime'
import type { WorkItemDetail } from '../types/work'
import './styles.css'

function DetailPage() {
  const [item, setItem] = useState<WorkItemDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const projectId = params.get('projectId') ?? ''
    const boardId = params.get('boardId') ?? ''
    const itemId = params.get('itemId') ?? ''
    if (!projectId || !boardId || !itemId) { setError('A tarefa informada é inválida.'); return }
    void sendWorkCommand<WorkItemDetail>({ type: 'work:get-item-detail', projectId, boardId, itemId })
      .then((response) => { if (!response.ok || !response.data) throw new Error(response.error ?? 'Não foi possível carregar a tarefa.'); setItem(response.data) })
      .catch((caught) => setError(caught instanceof Error ? caught.message : 'Não foi possível carregar a tarefa.'))
  }, [])

  if (error) return <main className="detail-shell"><div className="detail-error">{error}</div></main>
  if (!item) return <main className="detail-shell"><div className="detail-loading">Carregando detalhes…</div></main>
  const reference = item.number === 'Draft' ? 'Draft' : `#${item.number}`
  return <main className="detail-shell">
    <header className="detail-header"><div><p>{item.projectName}</p><h1>{reference} {item.title}</h1></div><span className={`state state-${item.state}`}>{item.state}</span></header>
    <section className="detail-section"><h2>Descrição</h2><div className="description">{item.description || 'Esta tarefa não possui descrição.'}</div></section>
    <div className="detail-grid"><section className="detail-section"><h2>Responsáveis</h2><div className="assignees">{item.assignees.length ? item.assignees.map((assignee) => <div className="assignee" key={assignee.id}>{assignee.avatarUrl ? <img src={assignee.avatarUrl} alt="" /> : <span className="avatar-fallback">{assignee.name.slice(0, 1)}</span>}<div><strong>{assignee.name}</strong><small>@{assignee.username}</small></div></div>) : <span className="muted">Sem responsável</span>}</div></section>
      <section className="detail-section"><h2>Tempo</h2><dl className="time-stats"><div><dt>Registrado</dt><dd>{item.timeSpent ?? 'Não disponível'}</dd></div><div><dt>Estimativa</dt><dd>{item.timeEstimate ?? 'Não definida'}</dd></div></dl></section></div>
    <section className="detail-section"><h2>Labels</h2><div className="labels">{item.labels.length ? item.labels.map((label) => <span key={label}>{label}</span>) : <span className="muted">Sem labels</span>}</div></section>
    {item.webUrl && <a className="provider-link" href={item.webUrl} target="_blank" rel="noreferrer">Abrir no provedor <span aria-hidden="true">↗</span></a>}
  </main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><DetailPage /></StrictMode>)
