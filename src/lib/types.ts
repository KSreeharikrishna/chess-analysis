export type Side = 'white' | 'black'
export type Result = '1-0' | '0-1' | '1/2-1/2' | '*'
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily' | 'unknown'

export interface GameRecord {
  id: string
  source: 'chess.com' | 'pgn'
  pgn: string
  white: string
  black: string
  whiteElo: number | null
  blackElo: number | null
  result: Result
  /** Start time in epoch milliseconds, or null when the PGN has no full date. */
  playedAt: number | null
  timeControl: string | null
  timeClass: TimeClass
  opening: string | null
  url: string | null
  /** Lower-cased names of the players this game was imported for. */
  players: string[]
}

export interface GameMove {
  ply: number
  moveNumber: number
  side: Side
  san: string
  uci: string
  fenBefore: string
  fenAfter: string
  /** Seconds left on the mover's clock after the move. */
  clock: number | null
}

export interface ParsedGame {
  startFen: string
  moves: GameMove[]
  /** Set when the final position is over by rule, so the engine is not asked. */
  terminal: 'checkmate' | 'draw' | null
}

/** Engine verdict on one position. Scores are from White's point of view. */
export interface PositionEval {
  /** Centipawns, or null when the engine found a forced mate. */
  cp: number | null
  /** Moves to mate: positive when White mates. 0 when the game ended in mate. */
  mate: number | null
  /** Who is winning when mate is 0, since 0 has no sign. */
  mateFor?: Side
  best: string | null
  pv: string[]
  depth: number
}

export interface StoredAnalysis {
  gameId: string
  engine: string
  moveTimeMs: number
  /** One entry per position: before the first move, then after each move. */
  evals: PositionEval[]
  complete: boolean
  updatedAt: number
}
