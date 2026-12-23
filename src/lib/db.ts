import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { GameRecord, StoredAnalysis } from './types'

interface Schema extends DBSchema {
  games: { key: string; value: GameRecord }
  analyses: { key: string; value: StoredAnalysis }
  /** When each Chess.com month was last downloaded, keyed "username/2026/11". */
  months: { key: string; value: number }
}

let connection: Promise<IDBPDatabase<Schema>> | null = null

function db() {
  connection ??= openDB<Schema>('chess-game-auditor', 1, {
    upgrade(database) {
      database.createObjectStore('games', { keyPath: 'id' })
      database.createObjectStore('analyses', { keyPath: 'gameId' })
      database.createObjectStore('months')
    },
  })
  return connection
}

export const getGames = async () => (await db()).getAll('games')
export const getGame = async (id: string) => (await db()).get('games', id)
export const getAnalysis = async (gameId: string) => (await db()).get('analyses', gameId)
export const saveAnalysis = async (analysis: StoredAnalysis) => void (await (await db()).put('analyses', analysis))
export const getMonthFetchedAt = async (key: string) => (await db()).get('months', key)
export const setMonthFetchedAt = async (key: string, at: number) => void (await (await db()).put('months', at, key))

export async function getAnalysedIds(): Promise<Set<string>> {
  const analyses = await (await db()).getAll('analyses')
  return new Set(analyses.filter((analysis) => analysis.complete).map((analysis) => analysis.gameId))
}

/** Stores games and returns how many were new. Known games keep their analysis. */
export async function saveGames(games: GameRecord[]): Promise<number> {
  const tx = (await db()).transaction('games', 'readwrite')
  let added = 0
  for (const game of games) {
    const known = await tx.store.get(game.id)
    if (!known) added++
    const players = [...new Set([...(known?.players ?? []), ...game.players])]
    // Keep the first copy's moves so a saved analysis always matches them.
    await tx.store.put({ ...(known ?? game), players })
  }
  await tx.done
  return added
}

export async function clearAll(): Promise<void> {
  const tx = (await db()).transaction(['games', 'analyses', 'months'], 'readwrite')
  await Promise.all([
    tx.objectStore('games').clear(),
    tx.objectStore('analyses').clear(),
    tx.objectStore('months').clear(),
    tx.done,
  ])
}
