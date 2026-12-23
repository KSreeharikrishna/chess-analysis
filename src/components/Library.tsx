import { useMemo, useState } from 'react'
import { matches, NO_FILTERS, outcomeOf, ownSide, type Filters } from '../lib/filters'
import type { GameRecord } from '../lib/types'
import { gameHref, queue, useQueue } from '../state'
import { MoveTimeSelect } from './MoveTimeSelect'

interface Props {
  games: GameRecord[]
  analysed: Set<string>
  player: string
  onPlayer: (player: string) => void
  moveTimeMs: number
  onMoveTime: (ms: number) => void
  onClear: () => Promise<void>
}

const PAGE = 50

/** Spells a stored lower-case name the way the games do. */
function displayName(games: GameRecord[], player: string): string {
  for (const game of games) {
    if (game.white.toLowerCase() === player) return game.white
    if (game.black.toLowerCase() === player) return game.black
  }
  return player
}

export function Library({ games, analysed, player, onPlayer, moveTimeMs, onMoveTime, onClear }: Props) {
  const [rest, setRest] = useState<Omit<Filters, 'player'>>(NO_FILTERS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState(PAGE)
  const [confirming, setConfirming] = useState(false)
  const { current, waiting, errors } = useQueue()

  const players = useMemo(() => [...new Set(games.flatMap((game) => game.players))].sort(), [games])
  const activePlayer = players.includes(player) ? player : ''
  const visible = useMemo(
    () =>
      games
        .filter((game) => matches(game, { ...rest, player: activePlayer }))
        .sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)),
    [games, rest, activePlayer],
  )
  const chosen = visible.filter((game) => selected.has(game.id))
  const toAnalyse = chosen.filter((game) => !analysed.has(game.id))
  const allChosen = visible.length > 0 && chosen.length === visible.length

  const set = (change: Partial<Filters>) => {
    setRest({ ...rest, ...change })
    setShown(PAGE)
  }
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  const statusOf = (game: GameRecord) => {
    if (current?.gameId === game.id) return 'Analysing…'
    if (waiting.includes(game.id)) return 'Waiting'
    if (errors[game.id]) return <span className="error-text" title={errors[game.id]}>Failed: {errors[game.id]}</span>
    return analysed.has(game.id) ? 'Analysed' : <span className="muted">Not analysed</span>
  }

  return (
    <section aria-label="Your games">
      <h2>Your games</h2>
      <div className="filters">
        <label>
          Player
          <select value={activePlayer} onChange={(event) => onPlayer(event.target.value)}>
            <option value="">Everyone</option>
            {players.map((name) => <option key={name} value={name}>{displayName(games, name)}</option>)}
          </select>
        </label>
        <label>From <input type="date" value={rest.from} onChange={(event) => set({ from: event.target.value })} /></label>
        <label>To <input type="date" value={rest.to} onChange={(event) => set({ to: event.target.value })} /></label>
        <label>
          Game type
          <select value={rest.timeClass} onChange={(event) => set({ timeClass: event.target.value as Filters['timeClass'] })}>
            <option value="">All</option>
            <option value="bullet">Bullet</option>
            <option value="blitz">Blitz</option>
            <option value="rapid">Rapid</option>
            <option value="daily">Daily</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        {activePlayer && (
          <>
            <label>
              Colour
              <select value={rest.side} onChange={(event) => set({ side: event.target.value as Filters['side'] })}>
                <option value="">Both</option>
                <option value="white">White</option>
                <option value="black">Black</option>
              </select>
            </label>
            <label>
              Result
              <select value={rest.outcome} onChange={(event) => set({ outcome: event.target.value as Filters['outcome'] })}>
                <option value="">All</option>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
                <option value="drawn">Drawn</option>
              </select>
            </label>
          </>
        )}
      </div>

      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={toAnalyse.length === 0}
          onClick={() => {
            queue.add(toAnalyse.map((game) => game.id), moveTimeMs)
            setSelected(new Set())
          }}
        >
          {toAnalyse.length ? `Analyse ${toAnalyse.length} selected` : 'Analyse selected'}
        </button>
        <MoveTimeSelect value={moveTimeMs} onChange={onMoveTime} />
        <span className="muted">
          {visible.length} of {games.length} games
          {chosen.length > toAnalyse.length && `, ${chosen.length - toAnalyse.length} selected already analysed`}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="notice">No games match these filters.</p>
      ) : (
        <div className="table-scroll">
          <table className="games">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label={`Select all ${visible.length} games`}
                    checked={allChosen}
                    onChange={() => setSelected(allChosen ? new Set() : new Set(visible.map((game) => game.id)))}
                  />
                </th>
                <th>Date</th>
                <th>White</th>
                <th>Black</th>
                <th>Result</th>
                <th>Type</th>
                <th>Opening</th>
                <th>Analysis</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, shown).map((game) => {
                const side = ownSide(game, activePlayer)
                const outcome = side && outcomeOf(game, side)
                return (
                  <tr key={game.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${game.white} vs ${game.black}`}
                        checked={selected.has(game.id)}
                        onChange={() => toggle(game.id)}
                      />
                    </td>
                    <td className="nowrap">
                      <a href={gameHref(game.id)}>
                        {game.playedAt === null
                          ? 'Open game'
                          : new Date(game.playedAt).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
                      </a>
                    </td>
                    <td className={side === 'white' ? 'own' : ''}>{game.white} <span className="muted">{game.whiteElo}</span></td>
                    <td className={side === 'black' ? 'own' : ''}>{game.black} <span className="muted">{game.blackElo}</span></td>
                    <td className="nowrap">{game.result.replaceAll('1/2', '½')} <span className="muted">{outcome}</span></td>
                    <td>{game.timeClass === 'unknown' ? '' : game.timeClass}</td>
                    <td>{game.opening}</td>
                    <td>{statusOf(game)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {visible.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, visible.length - shown)} more</button>
      )}

      <div className="danger-zone">
        {confirming ? (
          <>
            <span>Delete all {games.length} games and their analysis from this browser? This cannot be undone.</span>
            <button type="button" className="danger" onClick={() => void onClear().then(() => setConfirming(false))}>Delete everything</button>
            <button type="button" onClick={() => setConfirming(false)}>Keep my games</button>
          </>
        ) : (
          <button type="button" className="link" onClick={() => setConfirming(true)}>Delete all games from this browser</button>
        )}
      </div>
    </section>
  )
}
