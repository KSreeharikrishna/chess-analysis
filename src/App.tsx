import { useCallback, useEffect, useState } from 'react'
import { ImportPanel } from './components/ImportPanel'
import { Library } from './components/Library'
import { QueueBar } from './components/QueueBar'
import { Report } from './components/Report'
import { clearAll, getAnalysedIds, getGames } from './lib/db'
import type { GameRecord } from './lib/types'
import { queue, useOpenGameId, useQueue, useSaved } from './state'

export function App() {
  const [games, setGames] = useState<GameRecord[] | null>(null)
  const [analysed, setAnalysed] = useState<Set<string>>(new Set())
  const [failure, setFailure] = useState('')
  const [player, setPlayer] = useSaved<string>('player', '')
  const [moveTimeMs, setMoveTimeMs] = useSaved<number>('moveTimeMs', 500)
  const openId = useOpenGameId()
  const { finished } = useQueue()

  const reload = useCallback(async () => {
    try {
      const [nextGames, nextAnalysed] = await Promise.all([getGames(), getAnalysedIds()])
      setGames(nextGames)
      setAnalysed(nextAnalysed)
      setFailure('')
    } catch {
      setGames([])
      setFailure('This browser is not letting the site store games. Private windows and blocked site data can cause this.')
    }
  }, [])

  useEffect(() => void reload(), [reload, finished])
  useEffect(() => {
    // Braces matter: some browsers return a promise here, which React would call.
    window.scrollTo(0, 0)
  }, [openId])

  const clear = async () => {
    await queue.stop()
    await clearAll()
    setPlayer('')
    await reload()
  }

  const open = openId ? games?.find((game) => game.id === openId) : undefined

  return (
    <>
      <header className="site-header">
        <a className="brand" href="#/">
          <img src="./icon.svg" alt="" width="28" height="28" />
          Chess Game Auditor
        </a>
        {openId && <a href="#/">All games</a>}
      </header>
      <QueueBar games={games ?? []} />
      <main>
        {failure && <p className="notice error" role="alert">{failure}</p>}
        {games === null ? (
          <p className="muted">Loading your games…</p>
        ) : openId ? (
          open ? (
            <Report key={open.id} game={open} player={player} moveTimeMs={moveTimeMs} />
          ) : (
            <p className="notice">That game is not stored in this browser. <a href="#/">See all games</a></p>
          )
        ) : (
          <>
            <ImportPanel
              onImported={async (name) => {
                if (name) setPlayer(name.toLowerCase())
                await reload()
              }}
            />
            {games.length > 0 && (
              <Library
                games={games}
                analysed={analysed}
                player={player}
                onPlayer={setPlayer}
                moveTimeMs={moveTimeMs}
                onMoveTime={setMoveTimeMs}
                onClear={clear}
              />
            )}
          </>
        )}
      </main>
      <footer>
        <p>
          Your games and results stay in this browser. Analysis by{' '}
          <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a>. Free software under{' '}
          <a href="https://github.com/KSreeharikrishna/chess-analysis">GPL 3, source on GitHub</a>. Not affiliated with
          Chess.com.
        </p>
      </footer>
    </>
  )
}
