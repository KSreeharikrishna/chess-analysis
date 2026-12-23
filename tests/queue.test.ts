import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { clearAll, getAnalysis, saveGames } from '../src/lib/db'
import { parseInfo, type EnginePort } from '../src/lib/engine'
import { matches, NO_FILTERS, ownSide } from '../src/lib/filters'
import { toGameRecord } from '../src/lib/pgn'
import { AnalysisQueue } from '../src/lib/queue'
import { SAMPLE_PGN } from '../src/lib/sample'

/** Answers like Stockfish. `hang` leaves a search running until "stop". */
class FakePort implements EnginePort {
  static searches = 0
  static hangAt = Infinity
  onmessage: EnginePort['onmessage'] = null
  onerror: EnginePort['onerror'] = null
  postMessage(command: string) {
    const reply = (...lines: string[]) =>
      queueMicrotask(() => lines.forEach((data) => this.onmessage?.({ data })))
    const result = ['info depth 9 score cp 20 pv a2a3 a7a6', 'bestmove a2a3']
    if (command === 'uci') reply('uciok')
    else if (command === 'isready') reply('readyok')
    else if (command === 'stop') reply(...result)
    else if (command.startsWith('go') && ++FakePort.searches !== FakePort.hangAt) reply(...result)
  }
  terminate() {}
}

const sample = toGameRecord(SAMPLE_PGN, 'pgn', ['Paul Morphy'])
const POSITIONS = 34 // 33 moves and the start; the final checkmate needs no search.

async function until(queue: AnalysisQueue, done: () => boolean) {
  if (done()) return
  await new Promise<void>((resolve) => {
    const off = queue.subscribe(() => {
      if (!done()) return
      off()
      resolve()
    })
  })
}

beforeEach(async () => {
  FakePort.searches = 0
  FakePort.hangAt = Infinity
  await clearAll()
  await saveGames([sample])
})

test('analyses a game once and never repeats it', async () => {
  const queue = new AnalysisQueue(() => new FakePort())
  queue.add([sample.id, sample.id], 100)
  await until(queue, () => queue.getState().finished === 1)
  const saved = await getAnalysis(sample.id)
  expect(saved).toMatchObject({ complete: true, moveTimeMs: 100 })
  expect(saved!.evals).toHaveLength(POSITIONS)
  expect(saved!.evals[1]!.cp).toBe(-20) // Black to move, so the sign flips.
  expect(saved!.evals.at(-1)).toMatchObject({ mate: 0, mateFor: 'white' })
  expect(FakePort.searches).toBe(POSITIONS - 1)

  queue.add([sample.id], 100)
  await until(queue, () => queue.getState().finished === 2)
  expect(FakePort.searches).toBe(POSITIONS - 1)
})

test('stopping keeps progress and the next run continues from it', async () => {
  FakePort.hangAt = 11
  const queue = new AnalysisQueue(() => new FakePort())
  queue.add([sample.id], 100)
  await until(queue, () => FakePort.searches === 11 || queue.getState().current?.evals.length === 10)
  await queue.stop()
  expect(await getAnalysis(sample.id)).toMatchObject({ complete: false })
  expect((await getAnalysis(sample.id))!.evals).toHaveLength(10)
  expect(queue.getState().current).toBeNull()

  const before = FakePort.searches
  queue.add([sample.id], 100)
  await until(queue, () => queue.getState().finished === 1)
  expect(FakePort.searches - before).toBe(POSITIONS - 1 - 10)
})

test('one bad game does not stop the rest', async () => {
  const queue = new AnalysisQueue(() => new FakePort())
  queue.add(['missing', sample.id], 100)
  await until(queue, () => queue.getState().finished === 1)
  expect(queue.getState().errors.missing).toMatch(/no longer/)
})

test('importing a known game again adds the player and is not counted as new', async () => {
  expect(await saveGames([{ ...sample, players: ['someone'] }])).toBe(0)
})

test('ignores unfinished scores from the engine', () => {
  expect(parseInfo('info depth 5 score cp 40 lowerbound pv e2e4', true)).toBeNull()
  expect(parseInfo('info depth 7 score mate -2 nodes 1 pv e2e4 e7e5', false)).toMatchObject({ mate: 2, cp: null, depth: 7 })
})

test('filters by colour, result, game type and date', () => {
  const game = { ...sample, playedAt: Date.UTC(2026, 10, 3, 23), timeClass: 'blitz' as const }
  const player = 'paul morphy'
  expect(matches(game, { ...NO_FILTERS, player, side: 'white', outcome: 'won', timeClass: 'blitz' })).toBe(true)
  expect(matches(game, { ...NO_FILTERS, player, side: 'black' })).toBe(false)
  expect(matches(game, { ...NO_FILTERS, player, outcome: 'lost' })).toBe(false)
  expect(matches(game, { ...NO_FILTERS, from: '2026-11-03', to: '2026-11-03' })).toBe(true)
  expect(matches(game, { ...NO_FILTERS, from: '2026-11-04' })).toBe(false)
  expect(ownSide(game, '')).toBe('white')
})
