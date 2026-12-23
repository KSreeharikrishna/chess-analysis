import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { commonPlayer, lineToSan, parseGame, splitPgn, timeClassOf, toGameRecord } from '../src/lib/pgn'
import { importPgn } from '../src/lib/import'
import { SAMPLE_PGN } from '../src/lib/sample'

const mixed = readFileSync(new URL('./fixtures/mixed.pgn', import.meta.url), 'utf8')

test('splits a file and ignores tags quoted in comments', () => {
  expect(splitPgn(mixed)).toHaveLength(4)
  expect(splitPgn(mixed.replace(/\n/g, '\r\n'))).toHaveLength(4)
  expect(splitPgn('1. e4 e5 *')).toHaveLength(1)
  expect(splitPgn('  \n')).toHaveLength(0)
})

test('an unclosed comment does not swallow the next game', () => {
  expect(splitPgn('[Event "A"]\n\n1. e4 {oops e5 *\n\n[Event "B"]\n\n1. d4 *')).toHaveLength(2)
})

test('reads game details from Chess.com tags', () => {
  const game = toGameRecord(splitPgn(mixed)[0]!, 'pgn', ['SampleHero'])
  expect(game).toMatchObject({
    id: 'chess.com/game/live/100000000001',
    white: 'SampleHero',
    whiteElo: 812,
    result: '1-0',
    timeClass: 'blitz',
    opening: 'Kings Pawn Opening Wayward Queen Attack',
    playedAt: Date.UTC(2026, 10, 3, 18, 20, 5),
    players: ['samplehero'],
  })
})

test('replays moves with clocks and detects checkmate', () => {
  const game = parseGame(splitPgn(mixed)[0]!)
  expect(game.moves.map((move) => move.san)).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'])
  expect(game.moves[0]).toMatchObject({ uci: 'e2e4', side: 'white', moveNumber: 1, clock: 180.9 })
  expect(game.terminal).toBe('checkmate')
})

test('variations do not leak into the main line', () => {
  expect(parseGame(splitPgn(mixed)[1]!).moves).toHaveLength(8)
})

test('imports good games and explains the rest', async () => {
  const result = await importPgn(mixed, '')
  expect(result.games).toHaveLength(2)
  expect(result.problems).toHaveLength(2)
  expect(result.problems[0]).toMatch(/SampleHero.*RivalThree/)
  expect(result.problems[1]).toMatch(/Chess960/)
  expect(result.player).toBe('SampleHero')
  expect(result.games[1]!.players).toEqual(['samplehero'])
})

test('uploading the same game twice gives the same id', () => {
  expect(toGameRecord(SAMPLE_PGN, 'pgn', []).id).toBe(toGameRecord(SAMPLE_PGN, 'pgn', []).id)
})

test('groups time controls like Chess.com', () => {
  expect(['60', '120+1', '180', '300+5', '600', '900+10', '1/86400', '40/7200:3600', '-', undefined].map(timeClassOf)).toEqual(
    ['bullet', 'bullet', 'blitz', 'blitz', 'rapid', 'rapid', 'daily', 'rapid', 'unknown', 'unknown'],
  )
})

test('names the shared player only when there is exactly one', () => {
  expect(commonPlayer([{ white: 'A', black: 'B' }, { white: 'c', black: 'a' }])).toBe('A')
  expect(commonPlayer([{ white: 'A', black: 'B' }, { white: 'B', black: 'A' }])).toBeNull()
  expect(commonPlayer([{ white: 'A', black: 'B' }])).toBeNull()
})

test('writes engine lines as readable moves', () => {
  const start = parseGame(SAMPLE_PGN).startFen
  expect(lineToSan(start, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3')
  const afterE4 = parseGame(SAMPLE_PGN).moves[0]!.fenAfter
  expect(lineToSan(afterE4, ['e7e5', 'g1f3'])).toBe('1... e5 2. Nf3')
})
