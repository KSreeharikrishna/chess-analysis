import { expect, test, vi } from 'vitest'
import { cleanUsername, fetchMonth, listMonths, monthIsFinal } from '../src/lib/chesscom'

const options = (fetch: (url: string) => Promise<Response>) => ({ fetch, retryDelaysMs: [0, 0] })

test('accepts usernames and profile links', () => {
  expect(cleanUsername(' Erik ')).toBe('Erik')
  expect(cleanUsername('https://www.chess.com/member/erik')).toBe('erik')
  expect(() => cleanUsername('no spaces allowed')).toThrow(/username/)
})

test('lists months in order', async () => {
  const archives = ['2026/11', '2026/09'].map((m) => `https://api.chess.com/pub/player/erik/games/${m}`)
  const fetch = vi.fn(async (_url: string) => Response.json({ archives }))
  expect(await listMonths('Erik', options(fetch))).toEqual(['2026/09', '2026/11'])
  expect(fetch).toHaveBeenCalledWith('https://api.chess.com/pub/player/erik/games/archives', expect.anything())
})

test('an unknown player fails at once', async () => {
  const fetch = vi.fn(async () => new Response('', { status: 404 }))
  await expect(listMonths('nobody', options(fetch))).rejects.toThrow(/no public games/)
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('waits and retries when refused, then suggests PGN upload', async () => {
  const fetch = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))
  await expect(fetchMonth('erik', '2026/11', options(fetch))).rejects.toThrow(/upload a PGN/)
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('skips variants', async () => {
  const pgn = '[White "a"]\n[Variant "Chess960"]\n\n1. e4 *\n\n\n[White "a"]\n[Black "b"]\n\n1. e4 *\n'
  const result = await fetchMonth('a', '2026/11', options(async () => new Response(pgn)))
  expect(result.games).toHaveLength(1)
  expect(result.skipped).toBe(1)
})

test('a month is final two days after it ends', () => {
  expect(monthIsFinal('2026/11', Date.UTC(2026, 11, 2))).toBe(false)
  expect(monthIsFinal('2026/11', Date.UTC(2026, 11, 4))).toBe(true)
  expect(monthIsFinal('2026/12', Date.UTC(2026, 11, 23))).toBe(false)
})
