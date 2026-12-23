import type { ParsedGame, PositionEval } from './types'

export const ENGINE_NAME = 'Stockfish 19 lite'

/** The part of a Web Worker the engine needs, so tests can supply a fake. */
export interface EnginePort {
  postMessage(command: string): void
  terminate(): void
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: ((event: { message?: string }) => void) | null
}

/** Reads the score, depth and line from a UCI "info" message. */
export function parseInfo(line: string, whiteToMove: boolean): Omit<PositionEval, 'best'> | null {
  // Bounds are half-finished searches, not scores.
  if (!line.startsWith('info ') || /\b(lower|upper)bound\b/.test(line)) return null
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line)
  const pv = /\bpv (.+)$/.exec(line)
  if (!score || !pv) return null
  const value = Number(score[2]) * (whiteToMove ? 1 : -1)
  return {
    cp: score[1] === 'cp' ? value : null,
    mate: score[1] === 'mate' ? value : null,
    depth: Number(/\bdepth (\d+)/.exec(line)?.[1] ?? 0),
    pv: pv[1]!.trim().split(/\s+/),
  }
}

export class Engine {
  private listener: ((line: string) => void) | null = null
  private fail: ((error: Error) => void) | null = null
  private broken: Error | null = null

  private constructor(private port: EnginePort) {
    port.onmessage = ({ data }) => {
      for (const line of String(data).split('\n')) this.listener?.(line.trim())
    }
    port.onerror = ({ message }) => {
      this.broken = new Error(`The chess engine stopped working${message ? `: ${message}` : ''}`)
      this.fail?.(this.broken)
    }
  }

  static async start(port: EnginePort): Promise<Engine> {
    const engine = new Engine(port)
    await engine.request('uci', (line) => line === 'uciok', 60_000)
    port.postMessage('setoption name Hash value 32')
    await engine.ready()
    return engine
  }

  async newGame(): Promise<void> {
    this.port.postMessage('ucinewgame')
    await this.ready()
  }

  /** Evaluates the position after `ply` moves of the game. */
  async evaluate(game: ParsedGame, ply: number, moveTimeMs: number, signal?: AbortSignal): Promise<PositionEval> {
    signal?.throwIfAborted()
    const played = game.moves.slice(0, ply)
    const fen = played.at(-1)?.fenAfter ?? game.startFen
    const whiteToMove = fen.split(' ')[1] === 'w'
    if (ply === game.moves.length && game.terminal) {
      const over = { best: null, pv: [], depth: 0 }
      return game.terminal === 'checkmate'
        ? { ...over, cp: null, mate: 0, mateFor: whiteToMove ? 'black' : 'white' }
        : { ...over, cp: 0, mate: null }
    }

    // Sending the moves rather than the position lets the engine see repetitions.
    const moves = played.length ? ` moves ${played.map((move) => move.uci).join(' ')}` : ''
    this.port.postMessage(`position fen ${game.startFen}${moves}`)

    let info: Omit<PositionEval, 'best'> | null = null
    let best: string | null = null
    const stop = () => this.port.postMessage('stop')
    signal?.addEventListener('abort', stop, { once: true })
    try {
      await this.request(
        `go movetime ${moveTimeMs}`,
        (line) => {
          info = parseInfo(line, whiteToMove) ?? info
          best = /^bestmove (\S+)/.exec(line)?.[1] ?? null
          return best !== null
        },
        moveTimeMs + 30_000,
      )
    } finally {
      signal?.removeEventListener('abort', stop)
    }
    signal?.throwIfAborted()
    if (!info || best === '(none)') throw new Error('The chess engine returned no evaluation')
    return { ...(info as Omit<PositionEval, 'best'>), best }
  }

  quit(): void {
    this.port.terminate()
  }

  private ready(): Promise<void> {
    return this.request('isready', (line) => line === 'readyok', 30_000)
  }

  /** Sends a command and waits until `done` accepts a reply line. */
  private request(command: string, done: (line: string) => boolean, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.broken) return reject(this.broken)
      const finish = (settle: () => void) => {
        clearTimeout(timer)
        this.listener = null
        this.fail = null
        settle()
      }
      const timer = setTimeout(() => {
        this.broken = new Error('The chess engine did not respond')
        finish(() => reject(this.broken))
      }, timeoutMs)
      this.listener = (line) => done(line) && finish(resolve)
      this.fail = (error) => finish(() => reject(error))
      this.port.postMessage(command)
    })
  }
}
