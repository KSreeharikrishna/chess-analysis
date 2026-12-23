import type { GameRecord, Side, TimeClass } from './types'

export type Outcome = 'won' | 'lost' | 'drawn'

export interface Filters {
  /** Lower-cased player name, or '' for every player. */
  player: string
  from: string
  to: string
  timeClass: TimeClass | ''
  side: Side | ''
  outcome: Outcome | ''
}

export const NO_FILTERS: Filters = { player: '', from: '', to: '', timeClass: '', side: '', outcome: '' }

export function sideOf(game: GameRecord, player: string): Side | null {
  if (!player) return null
  if (game.white.toLowerCase() === player) return 'white'
  if (game.black.toLowerCase() === player) return 'black'
  return null
}

/** The side the report should be about, when the game belongs to one player. */
export function ownSide(game: GameRecord, player: string): Side | null {
  const names = player ? [player] : game.players
  const sides = new Set(names.map((name) => sideOf(game, name)).filter((side) => side !== null))
  return sides.size === 1 ? [...sides][0]! : null
}

export function outcomeOf(game: GameRecord, side: Side): Outcome | null {
  if (game.result === '*') return null
  if (game.result === '1/2-1/2') return 'drawn'
  return (game.result === '1-0') === (side === 'white') ? 'won' : 'lost'
}

/** Dates are compared in UTC, the zone the PGN records them in. */
export function matches(game: GameRecord, filters: Filters): boolean {
  const day = game.playedAt === null ? null : new Date(game.playedAt).toISOString().slice(0, 10)
  if (filters.from && (!day || day < filters.from)) return false
  if (filters.to && (!day || day > filters.to)) return false
  if (filters.timeClass && game.timeClass !== filters.timeClass) return false
  if (!filters.player) return true
  // Colour and result only mean something relative to one player.
  const side = sideOf(game, filters.player)
  if (!side) return false
  if (filters.side && side !== filters.side) return false
  return !filters.outcome || outcomeOf(game, side) === filters.outcome
}
