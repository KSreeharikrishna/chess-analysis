import { splitPgn, toGameRecord, UnsupportedGameError } from './pgn'
import type { GameRecord } from './types'

const API = 'https://api.chess.com/pub/player'
const DAY = 24 * 60 * 60 * 1000

export class ChessComError extends Error {}

const REFUSED =
  'Chess.com did not answer. It may be limiting requests from your network, or you may be offline. ' +
  'Wait a few minutes and try again, or upload a PGN file instead.'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
interface Options {
  signal?: AbortSignal
  fetch?: Fetch
  /** Waits before each retry. Requests are never sent in parallel. */
  retryDelaysMs?: number[]
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function get(url: string, { signal, fetch: send = fetch, retryDelaysMs = [5000, 20000] }: Options) {
  for (let attempt = 0; ; attempt++) {
    let response: Response | null = null
    try {
      response = await send(url, { signal })
    } catch (error) {
      if (signal?.aborted) throw error
      // Chess.com's refusals lack the header that lets a page read them, so a
      // refusal and a lost connection both arrive here as a network error.
    }
    if (response?.ok) return response
    if (response?.status === 404 || response?.status === 410) {
      throw new ChessComError('Chess.com has no public games for that username. Check the spelling.')
    }
    const delay = retryDelaysMs[attempt]
    if (delay === undefined) throw new ChessComError(REFUSED)
    await wait(delay, signal)
  }
}

export function cleanUsername(input: string): string {
  const name = input.trim().replace(/^https?:\/\/(www\.)?chess\.com\/(member|player)\//i, '').replace(/\/.*$/, '')
  if (!/^[A-Za-z0-9_-]{2,50}$/.test(name)) {
    throw new ChessComError('Enter a Chess.com username, for example "erik".')
  }
  return name
}

/** Months with games, oldest first, as "2026/11". */
export async function listMonths(username: string, options: Options = {}): Promise<string[]> {
  const response = await get(`${API}/${username.toLowerCase()}/games/archives`, options)
  const body = (await response.json()) as { archives?: string[] }
  return (body.archives ?? []).flatMap((url) => /(\d{4}\/\d{2})$/.exec(url)?.[1] ?? []).sort()
}

export async function fetchMonth(
  username: string,
  month: string,
  options: Options = {},
): Promise<{ games: GameRecord[]; skipped: number }> {
  const response = await get(`${API}/${username.toLowerCase()}/games/${month}/pgn`, options)
  const games: GameRecord[] = []
  let skipped = 0
  for (const pgn of splitPgn(await response.text())) {
    try {
      games.push(toGameRecord(pgn, 'chess.com', [username]))
    } catch (error) {
      if (!(error instanceof UnsupportedGameError)) throw error
      skipped++
    }
  }
  return { games, skipped }
}

/**
 * Whether a month fetched at `fetchedAt` can no longer change. Chess.com
 * refreshes its data within 24 hours, so allow two days after the month ends.
 */
export function monthIsFinal(month: string, fetchedAt: number): boolean {
  const [year, number] = month.split('/').map(Number) as [number, number]
  return fetchedAt > Date.UTC(year, number, 1) + 2 * DAY
}
