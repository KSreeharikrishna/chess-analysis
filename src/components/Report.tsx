import { useEffect, useMemo, useRef, useState } from 'react'
import { Chessboard } from 'react-chessboard'
import {
  assess,
  ERROR_VERDICTS,
  formatEval,
  SYMBOL,
  THRESHOLDS,
  turningPoints,
  whiteWinChance,
  type AssessedMove,
  type SideSummary,
} from '../lib/assess'
import { getAnalysis } from '../lib/db'
import { ownSide } from '../lib/filters'
import { lineToSan, parseGame } from '../lib/pgn'
import type { GameMove, GameRecord, ParsedGame, Side, StoredAnalysis } from '../lib/types'
import { queue, useQueue } from '../state'
import { EvalChart } from './EvalChart'

const moveLabel = (move: GameMove) => `${move.moveNumber}${move.side === 'white' ? '.' : '...'} ${move.san}`
const percent = (value: number | null) => (value === null ? '–' : `${value.toFixed(0)}%`)

function clock(seconds: number): string {
  const whole = Math.floor(seconds)
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`
}

interface Props {
  game: GameRecord
  player: string
  moveTimeMs: number
}

export function Report(props: Props) {
  const parsed = useMemo(() => {
    try {
      return parseGame(props.game.pgn)
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }, [props.game.pgn])
  if (typeof parsed === 'string') return <p className="notice error">This game could not be read: {parsed}</p>
  return <LoadedReport {...props} parsed={parsed} />
}

function LoadedReport({ game, player, moveTimeMs, parsed }: Props & { parsed: ParsedGame }) {
  const own = ownSide(game, player)
  const [saved, setSaved] = useState<StoredAnalysis>()
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(own === 'black')
  const [about, setAbout] = useState<Side | 'both'>(own ?? 'both')
  const { current, waiting, errors, finished } = useQueue()

  const live = current?.gameId === game.id ? current : null
  useEffect(() => {
    let cancelled = false
    void getAnalysis(game.id).then((analysis) => !cancelled && setSaved(analysis))
    return () => {
      cancelled = true
    }
  }, [game.id, finished, live === null])

  // While a finished game is analysed again, keep showing its finished report.
  const evals = (saved?.complete ? saved.evals : (live?.evals ?? saved?.evals)) ?? []
  const assessment = useMemo(() => assess(parsed, evals), [parsed, evals])
  const complete = evals.length === parsed.moves.length + 1

  const last = parsed.moves.length
  const go = (next: number) => setPly(Math.max(0, Math.min(last, next)))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if ((event.target as HTMLElement).closest('input, select, textarea')) return
      const step = { ArrowLeft: -1, ArrowRight: 1, Home: -last, End: last }[event.key]
      if (step === undefined) return
      event.preventDefault()
      setPly((value) => Math.max(0, Math.min(last, value + step)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])

  const move = parsed.moves[ply - 1]
  const judged: AssessedMove | undefined = assessment.moves[ply - 1]
  const position = evals[ply]
  const chance = position ? whiteWinChance(position) : null
  const isError = judged !== undefined && judged.verdict in THRESHOLDS
  // On an error, point at the move that should have been played instead.
  const arrowMove = isError ? judged.before.best : null
  const points = turningPoints(assessment.moves.filter((item) => about === 'both' || item.side === about))
  const orientation = flipped ? 'black' : 'white'
  const top: Side = flipped ? 'white' : 'black'
  const bottom: Side = flipped ? 'black' : 'white'

  /** The latest clock reading for a side at the position shown. */
  const clockOf = (side: Side) => {
    const seconds = parsed.moves.slice(0, ply).findLast((item) => item.side === side)?.clock
    return seconds == null ? '' : clock(seconds)
  }
  const playerLine = (side: Side) => (
    <p className="board-player">
      <span className={`swatch ${side}`} aria-hidden="true" />
      <strong>{game[side]}</strong> <span className="muted">{side === 'white' ? game.whiteElo : game.blackElo}</span>
      <span className="clock">{clockOf(side)}</span>
    </p>
  )

  const details = [
    game.playedAt !== null &&
      new Date(game.playedAt).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }),
    game.timeClass !== 'unknown' && game.timeClass[0]!.toUpperCase() + game.timeClass.slice(1),
    game.opening,
  ].filter(Boolean)

  return (
    <article className="report">
      <header>
        <h1>{game.white} vs {game.black} <span className="result">{game.result.replaceAll('1/2', '½')}</span></h1>
        <p className="muted">
          {details.join(', ')}
          {game.url && <> <a href={game.url} target="_blank" rel="noreferrer">Original game</a></>}
        </p>
      </header>

      {errors[game.id] && <p className="notice error" role="alert">Analysis failed: {errors[game.id]}</p>}
      {!complete && !live && (
        <div className="notice call">
          {waiting.includes(game.id) ? (
            'This game is waiting to be analysed.'
          ) : (
            <>
              <span>
                {evals.length ? 'This analysis was stopped part-way.' : 'This game has not been analysed yet.'}{' '}
                It takes about {Math.ceil(((parsed.moves.length + 1 - evals.length) * moveTimeMs) / 1000)} seconds.
              </span>
              <button type="button" className="primary" onClick={() => queue.add([game.id], moveTimeMs)}>
                {evals.length ? 'Continue analysis' : 'Analyse this game'}
              </button>
            </>
          )}
        </div>
      )}

      <div className="report-grid">
        <section className="board-column" aria-label="Board">
          {playerLine(top)}
          <div className="board-row">
            <div
              className={`eval-bar ${flipped ? 'flipped' : ''}`}
              role="img"
              aria-label={chance === null ? 'Not evaluated' : `White's winning chance ${chance.toFixed(0)}%`}
            >
              <div style={{ height: `${chance ?? 50}%` }} />
            </div>
            <div className="board">
              <Chessboard
                options={{
                  id: 'report',
                  position: move?.fenAfter ?? parsed.startFen,
                  boardOrientation: orientation,
                  allowDragging: false,
                  allowDrawingArrows: false,
                  animationDurationInMs: 150,
                  lightSquareStyle: { backgroundColor: 'var(--square-light)' },
                  darkSquareStyle: { backgroundColor: 'var(--square-dark)' },
                  lightSquareNotationStyle: { color: 'var(--square-ink)' },
                  darkSquareNotationStyle: { color: 'var(--square-ink)' },
                  squareStyles: move
                    ? Object.fromEntries(
                        [move.uci.slice(0, 2), move.uci.slice(2, 4)].map((square) => [
                          square,
                          { boxShadow: 'inset 0 0 0 100px var(--last-move)' },
                        ]),
                      )
                    : {},
                  arrows: arrowMove
                    ? [{ startSquare: arrowMove.slice(0, 2), endSquare: arrowMove.slice(2, 4), color: '#1f6b52' }]
                    : [],
                }}
              />
            </div>
          </div>
          {playerLine(bottom)}
          <div className="controls">
            <button type="button" onClick={() => go(0)} disabled={ply === 0} aria-label="Start">⏮</button>
            <button type="button" onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Previous move">◀</button>
            <button type="button" onClick={() => go(ply + 1)} disabled={ply === last} aria-label="Next move">▶</button>
            <button type="button" onClick={() => go(last)} disabled={ply === last} aria-label="End">⏭</button>
            <button type="button" onClick={() => setFlipped(!flipped)}>Flip board</button>
          </div>
          <MoveDetail move={move} judged={judged} evaluated={position !== undefined} />
        </section>

        <div className="findings">
          {assessment.moves.length > 0 && (
            <>
              <section>
                <h2>White’s winning chance</h2>
                <EvalChart moves={assessment.moves} totalPlies={last} ply={ply} onSelect={go} />
              </section>
              <section>
                <h2>Summary {!complete && <span className="muted">so far</span>}</h2>
                <SummaryTable game={game} white={assessment.white} black={assessment.black} />
              </section>
              <section>
                <div className="heading-row">
                  <h2>Turning points</h2>
                  <label className="inline">
                    Show
                    <select value={about} onChange={(event) => setAbout(event.target.value as Side | 'both')}>
                      <option value="both">Both players</option>
                      <option value="white">{game.white}</option>
                      <option value="black">{game.black}</option>
                    </select>
                  </label>
                </div>
                {points.length === 0 ? (
                  <p className="muted">No inaccuracies, mistakes or blunders{complete ? '' : ' so far'}.</p>
                ) : (
                  <ol className="turning-points">
                    {points.map((point) => (
                      <li key={point.ply}>
                        <button type="button" onClick={() => go(point.ply)} aria-current={point.ply === ply}>
                          <span><Mark move={point} /> <strong>{moveLabel(point)}</strong></span>
                          <span>
                            {point.chanceBefore.toFixed(0)}% to {point.chanceAfter.toFixed(0)}% for {game[point.side]}.
                            Better was {lineToSan(point.fenBefore, point.before.pv, 1).replace(/^\d+\.+ /, '')}.
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
          <section>
            <h2>Moves</h2>
            <MoveList moves={parsed.moves} judged={assessment.moves} ply={ply} onSelect={go} />
          </section>
          {saved?.complete && !live && !waiting.includes(game.id) && (
            <p className="muted small">
              Analysed by {saved.engine} at {saved.moveTimeMs / 1000} s per position.{' '}
              {saved.moveTimeMs !== moveTimeMs && (
                <button type="button" className="link" onClick={() => queue.add([game.id], moveTimeMs, true)}>
                  Analyse again at {moveTimeMs / 1000} s
                </button>
              )}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

function Mark({ move }: { move: AssessedMove }) {
  const symbol = SYMBOL[move.verdict]
  return symbol ? <span className={`mark ${move.verdict}`} title={move.verdict}>{symbol}</span> : null
}

function MoveDetail({ move, judged, evaluated }: { move?: GameMove; judged?: AssessedMove; evaluated: boolean }) {
  if (!move) return <p className="move-detail muted">Step through the game with the arrow keys or the buttons above.</p>
  if (!judged || !evaluated) return <p className="move-detail"><strong>{moveLabel(move)}</strong></p>
  const best = lineToSan(judged.fenBefore, judged.before.pv)
  const reply = lineToSan(judged.fenAfter, judged.after.pv)
  if (judged.after.mate === 0) return <p className="move-detail"><strong>{moveLabel(move)}</strong> is checkmate.</p>
  const verdict = {
    best: 'is Stockfish’s first choice.',
    good: 'is a sound move.',
    inaccuracy: 'is an inaccuracy.',
    mistake: 'is a mistake.',
    blunder: 'is a blunder.',
  }[judged.verdict]
  return (
    <div className="move-detail" aria-live="polite">
      <p>
        <Mark move={judged} /> <strong>{moveLabel(move)}</strong> {verdict} Evaluation {formatEval(judged.before)} to{' '}
        {formatEval(judged.after)}
        {judged.loss >= 1 && `, costing ${judged.loss.toFixed(0)} points of winning chance`}.
      </p>
      {judged.verdict !== 'best' && best && <p><span className="muted">Best line:</span> {best}</p>}
      {reply && <p><span className="muted">Expected next:</span> {reply}</p>}
    </div>
  )
}

function SummaryTable({ game, white, black }: { game: GameRecord; white: SideSummary; black: SideSummary }) {
  return (
    <>
      <table className="summary">
        <thead>
          <tr><td /><th scope="col">{game.white}</th><th scope="col">{game.black}</th></tr>
        </thead>
        <tbody>
          <tr className="lead"><th scope="row">Accuracy</th><td>{percent(white.accuracy)}</td><td>{percent(black.accuracy)}</td></tr>
          {ERROR_VERDICTS.map((verdict) => (
            <tr key={verdict}>
              <th scope="row">
                <span className={`mark ${verdict}`}>{SYMBOL[verdict]}</span>{' '}
                {{ blunder: 'Blunders', mistake: 'Mistakes', inaccuracy: 'Inaccuracies' }[verdict]}
              </th>
              <td>{white.counts[verdict]}</td>
              <td>{black.counts[verdict]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="small">
        <summary>How moves are judged</summary>
        <p>
          Stockfish’s evaluation is turned into a winning chance from 0 to 100%. A move that gives away{' '}
          {THRESHOLDS.inaccuracy} points or more is an inaccuracy, {THRESHOLDS.mistake} a mistake and {THRESHOLDS.blunder} a
          blunder. Errors in games that are already decided therefore count for less. Accuracy averages every move, where
          100% means no winning chance was given away. The formulas are the ones Lichess publishes, but its game accuracy
          weighs moves differently, so expect different numbers from other sites.
        </p>
      </details>
    </>
  )
}

function MoveList({ moves, judged, ply, onSelect }: {
  moves: GameMove[]
  judged: AssessedMove[]
  ply: number
  onSelect: (ply: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Scroll only the list, never the page.
    const box = list.current
    const cell = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!box || !cell) return
    const [outer, inner] = [box.getBoundingClientRect(), cell.getBoundingClientRect()]
    if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top
    else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom
  }, [ply])

  const rows = new Map<number, Partial<Record<Side, GameMove>>>()
  for (const move of moves) rows.set(move.moveNumber, { ...rows.get(move.moveNumber), [move.side]: move })

  const cell = (move: GameMove | undefined) => {
    if (!move) return <span />
    const verdict = judged[move.ply - 1]
    return (
      <button type="button" aria-current={move.ply === ply} onClick={() => onSelect(move.ply)}>
        <span>{move.san} {verdict && <Mark move={verdict} />}</span>
        {verdict && <span className="muted">{formatEval(verdict.after)}</span>}
      </button>
    )
  }
  return (
    <div className="move-list" ref={list}>
      {[...rows].map(([number, { white, black }]) => (
        <div key={number} className="move-row">
          <span className="muted">{number}</span>
          {cell(white)}
          {cell(black)}
        </div>
      ))}
    </div>
  )
}
