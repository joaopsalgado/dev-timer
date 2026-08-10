import { useEffect, useMemo, useState } from 'react'
import { formatElapsed, getElapsedMs, INITIAL_TIMER_STATE } from '../services/timer'
import { sendTimerCommand } from '../services/runtime'
import type { Task, TimerCommand, TimerState } from '../types/timer'

const DEMO_TASKS: Task[] = [
  { id: '421', reference: '#421', title: 'Implementar autenticação', project: 'Dev Timer' },
  { id: '425', reference: '#425', title: 'Criar endpoint de tarefas', project: 'Dev Timer' },
  { id: '431', reference: '#431', title: 'Adicionar testes da extensão', project: 'Dev Timer' },
]

const STATUS_LABEL: Record<TimerState['status'], string> = {
  idle: 'Pronto para iniciar',
  running: 'Cronometrando',
  paused: 'Pausado',
  finished: 'Tarefa finalizada',
}

function App() {
  const [timer, setTimer] = useState<TimerState>(INITIAL_TIMER_STATE)
  const [now, setNow] = useState(Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void execute({ type: 'get-state' })
  }, [])

  useEffect(() => {
    if (timer.status !== 'running') return
    const interval = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(interval)
  }, [timer.status])

  const elapsed = useMemo(() => getElapsedMs(timer, now), [timer, now])

  async function execute(command: TimerCommand) {
    setLoading(true)
    setError(null)
    try {
      const response = await sendTimerCommand(command)
      if (!response.ok) throw new Error(response.error)
      setTimer(response.state)
      setNow(Date.now())
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'Não foi possível atualizar o cronômetro.')
    } finally {
      setLoading(false)
    }
  }

  function restart() {
    if (elapsed > 0 && !window.confirm('Reiniciar o cronômetro e zerar o tempo atual?')) return
    void execute({ type: 'restart' })
  }

  function finish() {
    if (!window.confirm(`Finalizar a tarefa com ${formatElapsed(elapsed)}?`)) return
    void execute({ type: 'finish' })
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true">&lt;/&gt;</div>
        <div>
          <h1>Dev Timer</h1>
          <p>MVP local</p>
        </div>
        <span className="privacy-badge">Privado</span>
      </header>

      {error && <div className="error-message">{error}</div>}

      {!timer.selectedTask ? (
        <section className="task-list" aria-label="Tarefas disponíveis">
          <div className="section-heading">
            <p className="eyebrow">Tarefas</p>
            <h2>O que vamos fazer?</h2>
            <p>Dados simulados até conectarmos o GitLab.</p>
          </div>

          <div className="task-cards">
            {DEMO_TASKS.map((task) => (
              <button
                className="task-card"
                disabled={loading}
                key={task.id}
                onClick={() => void execute({ type: 'select-task', task })}
              >
                <span className="task-reference">{task.reference}</span>
                <span className="task-title">{task.title}</span>
                <span className="task-project">{task.project}</span>
                <span className="task-arrow" aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="timer-panel">
          <div className="selected-task">
            <div>
              <span>{timer.selectedTask.project}</span>
              <h2>{timer.selectedTask.reference} {timer.selectedTask.title}</h2>
            </div>
            {timer.status === 'idle' && (
              <button className="text-button" onClick={() => void execute({ type: 'change-task' })}>
                Trocar
              </button>
            )}
          </div>

          <div className={`timer-display timer-${timer.status}`}>
            <div className="status-line">
              <span className="status-dot" />
              {STATUS_LABEL[timer.status]}
            </div>
            <time>{formatElapsed(elapsed)}</time>
          </div>

          <div className="actions">
            {timer.status === 'idle' && (
              <button className="button button-primary button-wide" disabled={loading} onClick={() => void execute({ type: 'start' })}>
                ▶ Iniciar
              </button>
            )}

            {timer.status === 'running' && (
              <>
                <button className="button button-secondary" disabled={loading} onClick={() => void execute({ type: 'pause' })}>Ⅱ Pausar</button>
                <button className="button button-success" disabled={loading} onClick={finish}>✓ Finalizar</button>
              </>
            )}

            {timer.status === 'paused' && (
              <>
                <button className="button button-primary" disabled={loading} onClick={() => void execute({ type: 'resume' })}>▶ Continuar</button>
                <button className="button button-success" disabled={loading} onClick={finish}>✓ Finalizar</button>
              </>
            )}

            {timer.status === 'finished' && (
              <button className="button button-primary button-wide" disabled={loading} onClick={() => void execute({ type: 'change-task' })}>
                Escolher outra tarefa
              </button>
            )}
          </div>

          {(timer.status === 'running' || timer.status === 'paused') && (
            <button className="restart-button" disabled={loading} onClick={restart}>↻ Reiniciar cronômetro</button>
          )}

          {timer.status === 'finished' && (
            <div className="finished-summary">
              <span>Tempo contabilizado</span>
              <strong>{formatElapsed(timer.accumulatedMs)}</strong>
              <p>A integração com o board do GitLab entra na próxima fase.</p>
            </div>
          )}
        </section>
      )}

      <footer>O cronômetro continua mesmo com o popup fechado.</footer>
    </main>
  )
}

export default App
