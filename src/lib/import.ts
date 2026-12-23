import { fetchMonth, monthIsFinal } from './chesscom'
import { getMonthFetchedAt, saveGames, setMonthFetchedAt } from './db'
import { commonPlayer, parseGame, readTags, splitPgn, toGameRecord } from './pgn'
import type { GameRecord } from './types'

export interface PgnImport {
  games: GameRecord[]
  /** One sentence for each game that could not be read. */
  problems: string[]
  player: string | null
}

/** Reads PGN text, checking that every move is legal. */
export async function importPgn(
  text: string,
  playerName: string,
  onProgress?: (done: number, total: number) => void,
): Promise<PgnImport> {
  const parts = splitPgn(text)
  const games: GameRecord[] = []
  const problems: string[] = []
  for (const [index, pgn] of parts.entries()) {
    try {
      const record = toGameRecord(pgn, 'pgn', [])
      parseGame(pgn)
      games.push(record)
    } catch (error) {
      const { White = '?', Black = '?' } = readTags(pgn)
      const reason = error instanceof Error ? error.message : String(error)
      problems.push(`Game ${index + 1} (${White} vs ${Black}): ${reason}`)
    }
    if (index % 20 === 19) {
      onProgress?.(index + 1, parts.length)
      await new Promise((resolve) => setTimeout(resolve)) // Let the page repaint.
    }
  }

  const typed = playerName.trim().toLowerCase()
  const player = typed ? playerName.trim() : commonPlayer(games)
  if (player) {
    for (const game of games) {
      const names = [game.white.toLowerCase(), game.black.toLowerCase()]
      if (names.includes(player.toLowerCase())) game.players = [player.toLowerCase()]
    }
  }
  return { games, problems, player: player ?? null }
}

export interface MonthsImport {
  added: number
  skippedGames: number
  unchangedMonths: number
}

/** Downloads months one at a time and saves each before asking for the next. */
export async function importMonths(
  username: string,
  months: string[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (month: string, index: number) => void } = {},
): Promise<MonthsImport> {
  const result: MonthsImport = { added: 0, skippedGames: 0, unchangedMonths: 0 }
  // Newest first, so a refusal part-way still leaves the most useful games.
  for (const [index, month] of [...months].reverse().entries()) {
    const key = `${username.toLowerCase()}/${month}`
    const fetchedAt = await getMonthFetchedAt(key)
    if (fetchedAt && monthIsFinal(month, fetchedAt)) {
      result.unchangedMonths++
      continue
    }
    onProgress?.(month, index)
    const startedAt = Date.now()
    const { games, skipped } = await fetchMonth(username, month, { signal })
    result.added += await saveGames(games)
    result.skippedGames += skipped
    await setMonthFetchedAt(key, startedAt)
  }
  return result
}
