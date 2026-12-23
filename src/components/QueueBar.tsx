import type { GameRecord } from '../lib/types'
import { gameHref, queue, useQueue } from '../state'

export function QueueBar({ games }: { games: GameRecord[] }) {
  const { current, waiting } = useQueue()
  if (!current) return null
  const game = games.find(({ id }) => id === current.gameId)
  const done = current.evals.length
  const seconds = Math.ceil(((current.total - done) * current.moveTimeMs) / 1000)
  return (
    <div className="queue-bar">
      <progress value={done} max={current.total} aria-label="Analysis progress" />
      <p>
        Analysing {game ? <a href={gameHref(game.id)}>{game.white} vs {game.black}</a> : 'a game'}: position {done} of{' '}
        {current.total}, about {seconds} s left
        {waiting.length > 0 && `. ${waiting.length} more waiting`}
        <span className="muted"> Keep this page open.</span>
      </p>
      <button type="button" onClick={() => void queue.stop()}>Stop</button>
    </div>
  )
}
