import { expect, test } from 'vitest'
import { assess, formatEval, turningPoints, whiteWinChance } from '../src/lib/assess'
import { parseGame } from '../src/lib/pgn'
import type { PositionEval } from '../src/lib/types'

const cp = (value: number, best = 'a2a3'): PositionEval => ({ cp: value, mate: null, best, pv: [best], depth: 12 })
const mate = (value: number): PositionEval => ({ cp: null, mate: value, best: 'a2a3', pv: ['a2a3'], depth: 12 })
const game = parseGame('1. e4 e5 2. Nf3 Nc6 *')

test('winning chance is even at 0 and symmetric', () => {
  expect(whiteWinChance(cp(0))).toBe(50)
  expect(whiteWinChance(cp(200)) + whiteWinChance(cp(-200))).toBeCloseTo(100)
  expect(whiteWinChance(mate(3))).toBeGreaterThan(97)
  expect(whiteWinChance({ ...cp(0), cp: null, mate: 0, mateFor: 'black' })).toBe(0)
})

test('judges each move from the side that played it', () => {
  const { moves, white, black } = assess(game, [cp(30), cp(-300), cp(-300), cp(-300), cp(300)])
  expect(moves.map((move) => move.verdict)).toEqual(['blunder', 'good', 'good', 'blunder'])
  expect(white.counts.blunder).toBe(1)
  expect(black.counts.blunder).toBe(1)
  expect(moves[3]!.chanceBefore).toBeGreaterThan(moves[3]!.chanceAfter)
})

test('the same drop counts for less once the game is decided', () => {
  const level = assess(game, [cp(0), cp(-250)]).moves[0]!
  const won = assess(game, [cp(950), cp(700)]).moves[0]!
  expect(level.verdict).toBe('blunder')
  expect(won.verdict).toBe('good')
})

test('playing the engine move is never an error', () => {
  const move = assess(game, [cp(100, 'e2e4'), cp(-100)]).moves[0]!
  expect(move).toMatchObject({ verdict: 'best', loss: 0 })
  expect(move.accuracy).toBeCloseTo(100, 1)
})

test('handles a game that is only partly analysed', () => {
  expect(assess(game, []).moves).toHaveLength(0)
  expect(assess(game, [cp(0), cp(0)]).moves).toHaveLength(1)
  expect(assess(game, [cp(0), cp(0)]).black.accuracy).toBeNull()
})

test('turning points are the costliest errors in playing order', () => {
  const { moves } = assess(game, [cp(0), cp(-200), cp(200), cp(200), cp(900)])
  expect(turningPoints(moves, 2).map((move) => move.ply)).toEqual([2, 4])
})

test('formats evaluations', () => {
  expect([cp(134), cp(-50), cp(2), mate(-3), mate(0)].map(formatEval)).toEqual(['+1.3', '−0.5', '0.0', '−#3', '#'])
})
