import { getAnalysis, getGame, saveAnalysis } from './db'
import { Engine, ENGINE_NAME, type EnginePort } from './engine'
import { parseGame } from './pgn'
import type { PositionEval } from './types'

export interface QueueState {
  current: { gameId: string; evals: PositionEval[]; total: number; moveTimeMs: number } | null
  waiting: string[]
  /** Why games could not be analysed, by game id. */
  errors: Record<string, string>
  /** Goes up each time a game finishes, so views know to reload. */
  finished: number
}

const SAVE_EVERY = 8

/** Analyses games one after another and saves progress so work is never repeated. */
export class AnalysisQueue {
  private state: QueueState = { current: null, waiting: [], errors: {}, finished: 0 }
  private listeners = new Set<() => void>()
  private jobs: { gameId: string; moveTimeMs: number; fresh: boolean }[] = []
  private engine: Engine | null = null
  private abort = new AbortController()
  private run: Promise<void> | null = null

  constructor(private createPort: () => EnginePort) {}

  getState = (): QueueState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** `fresh` replaces a saved analysis instead of reusing it. */
  add(gameIds: string[], moveTimeMs: number, fresh = false): void {
    const known = new Set([...this.jobs.map((job) => job.gameId), this.state.current?.gameId])
    const added = gameIds.filter((id) => !known.has(id))
    this.jobs.push(...added.map((gameId) => ({ gameId, moveTimeMs, fresh })))
    const errors = Object.fromEntries(Object.entries(this.state.errors).filter(([id]) => !added.includes(id)))
    this.update({ errors, waiting: this.jobs.map((job) => job.gameId) })
    this.start()
  }

  /** Stops now. Positions already evaluated are kept for next time. */
  async stop(): Promise<void> {
    this.jobs = []
    this.update({ waiting: [] })
    this.abort.abort()
    await this.run
  }

  private start(): void {
    if (this.run) return
    this.abort = new AbortController()
    const { signal } = this.abort
    this.run = this.work(signal).finally(() => {
      this.run = null
      this.update({ current: null })
      if (this.jobs.length) this.start()
    })
  }

  private async work(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const job = this.jobs.shift()
      if (!job) return
      this.update({ waiting: this.jobs.map(({ gameId }) => gameId) })
      try {
        await this.analyse(job, signal)
        this.update({ finished: this.state.finished + 1 })
      } catch (error) {
        if (signal.aborted) return
        const message = error instanceof Error ? error.message : String(error)
        this.update({ errors: { ...this.state.errors, [job.gameId]: message } })
        // A fresh engine for the next game, in case this one is stuck.
        this.engine?.quit()
        this.engine = null
      }
    }
  }

  private async analyse(job: { gameId: string; moveTimeMs: number; fresh: boolean }, signal: AbortSignal) {
    const { gameId, moveTimeMs, fresh } = job
    const [record, saved] = await Promise.all([getGame(gameId), getAnalysis(gameId)])
    if (!record) throw new Error('This game is no longer in your library')
    if (saved?.complete && !fresh) return

    const game = parseGame(record.pgn)
    const total = game.moves.length + 1
    // Half-finished work is only reused at the same time per position.
    const reusable = saved && !saved.complete && saved.moveTimeMs === moveTimeMs && saved.engine === ENGINE_NAME
    let evals = reusable ? saved.evals.slice(0, total) : []
    this.update({ current: { gameId, evals, total, moveTimeMs } })

    const save = () =>
      saveAnalysis({
        gameId,
        engine: ENGINE_NAME,
        moveTimeMs,
        evals,
        complete: evals.length === total,
        updatedAt: Date.now(),
      })

    this.engine ??= await this.startEngine()
    await this.engine.newGame()
    try {
      while (evals.length < total) {
        evals = [...evals, await this.engine.evaluate(game, evals.length, moveTimeMs, signal)]
        this.update({ current: { gameId, evals, total, moveTimeMs } })
        // A redo keeps the old complete analysis until the new one is ready.
        if (!saved?.complete && evals.length % SAVE_EVERY === 0) await save()
      }
    } finally {
      if (evals.length === total || (evals.length > 0 && !saved?.complete)) await save()
    }
  }

  private async startEngine(): Promise<Engine> {
    const port = this.createPort()
    try {
      return await Engine.start(port)
    } catch (error) {
      port.terminate()
      throw error
    }
  }

  private update(change: Partial<QueueState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
}
