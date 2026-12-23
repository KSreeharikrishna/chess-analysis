import type { GameMove, ParsedGame, PositionEval, Side } from './types'

export type Verdict = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'
export type ErrorVerdict = Exclude<Verdict, 'best' | 'good'>

/**
 * How many points of winning chance (0 to 100) a move must lose to earn each
 * verdict. These match the thresholds Lichess uses.
 */
export const THRESHOLDS: Record<ErrorVerdict, number> = { inaccuracy: 5, mistake: 10, blunder: 15 }

export const ERROR_VERDICTS: ErrorVerdict[] = ['blunder', 'mistake', 'inaccuracy']
export const SYMBOL: Record<Verdict, string> = {
  best: '',
  good: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
}

/** Beyond ten pawns the game is decided, so a bigger lead changes nothing. */
const CP_CAP = 1000

/** White's winning chance, 0 to 100, using the curve Lichess fitted to real games. */
export function whiteWinChance(evaluation: PositionEval): number {
  let cp = evaluation.cp ?? 0
  if (evaluation.mate !== null) {
    if (evaluation.mate === 0) return evaluation.mateFor === 'white' ? 100 : 0
    cp = evaluation.mate > 0 ? CP_CAP : -CP_CAP
  }
  cp = Math.max(-CP_CAP, Math.min(CP_CAP, cp))
  return 100 / (1 + Math.exp(-0.00368208 * cp))
}

export function formatEval(evaluation: PositionEval): string {
  if (evaluation.mate === 0) return '#'
  if (evaluation.mate !== null) return `${evaluation.mate < 0 ? '−' : ''}#${Math.abs(evaluation.mate)}`
  const pawns = (evaluation.cp ?? 0) / 100
  if (Math.abs(pawns) < 0.05) return '0.0'
  return `${pawns > 0 ? '+' : '−'}${Math.abs(pawns).toFixed(1)}`
}

export interface AssessedMove extends GameMove {
  before: PositionEval
  after: PositionEval
  /** White's winning chance after the move. */
  whiteChance: number
  /** The mover's winning chance before and after the move. */
  chanceBefore: number
  chanceAfter: number
  /** Winning chance the move gave away, never negative. */
  loss: number
  accuracy: number
  verdict: Verdict
}

export interface SideSummary {
  moves: number
  accuracy: number | null
  averageLoss: number | null
  counts: Record<ErrorVerdict, number>
}

export interface Assessment {
  moves: AssessedMove[]
  white: SideSummary
  black: SideSummary
}

function verdictFor(loss: number): Verdict {
  if (loss >= THRESHOLDS.blunder) return 'blunder'
  if (loss >= THRESHOLDS.mistake) return 'mistake'
  if (loss >= THRESHOLDS.inaccuracy) return 'inaccuracy'
  return 'good'
}

function summarise(moves: AssessedMove[]): SideSummary {
  const mean = (pick: (move: AssessedMove) => number) =>
    moves.length ? moves.reduce((sum, move) => sum + pick(move), 0) / moves.length : null
  const count = (verdict: Verdict) => moves.filter((move) => move.verdict === verdict).length
  return {
    moves: moves.length,
    accuracy: mean((move) => move.accuracy),
    averageLoss: mean((move) => move.loss),
    counts: { blunder: count('blunder'), mistake: count('mistake'), inaccuracy: count('inaccuracy') },
  }
}

/** Judges every move whose positions before and after have been evaluated. */
export function assess(game: ParsedGame, evals: PositionEval[]): Assessment {
  const moves = game.moves.slice(0, Math.max(0, evals.length - 1)).map((move, index): AssessedMove => {
    const before = evals[index]!
    const after = evals[index + 1]!
    const forMover = (chance: number) => (move.side === 'white' ? chance : 100 - chance)
    const chanceBefore = forMover(whiteWinChance(before))
    const chanceAfter = forMover(whiteWinChance(after))
    // The engine's own choice is never an error. Any drop there only means the
    // next search saw further than this one.
    const isBest = move.uci === before.best
    const loss = isBest ? 0 : Math.max(0, chanceBefore - chanceAfter)
    return {
      ...move,
      before,
      after,
      whiteChance: whiteWinChance(after),
      chanceBefore,
      chanceAfter,
      loss,
      // Lichess's published accuracy curve: 100 for no loss, falling quickly.
      accuracy: Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669)),
      verdict: isBest ? 'best' : verdictFor(loss),
    }
  })
  const of = (side: Side) => summarise(moves.filter((move) => move.side === side))
  return { moves, white: of('white'), black: of('black') }
}

/** The most costly errors, returned in the order they were played. */
export function turningPoints(moves: AssessedMove[], limit = 5): AssessedMove[] {
  return moves
    .filter((move) => move.loss >= THRESHOLDS.inaccuracy)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, limit)
    .sort((a, b) => a.ply - b.ply)
}
