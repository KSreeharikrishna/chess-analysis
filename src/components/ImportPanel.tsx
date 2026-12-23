import { useEffect, useRef, useState, type FormEvent } from 'react'
import { cleanUsername, listMonths } from '../lib/chesscom'
import { saveGames } from '../lib/db'
import { importMonths, importPgn } from '../lib/import'
import { SAMPLE_PGN } from '../lib/sample'

interface Props {
  onImported: (player: string | null) => Promise<void>
}

interface Status {
  text: string
  kind: 'info' | 'error'
  details?: string[]
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`
const monthName = (month: string) =>
  new Date(`${month.replace('/', '-')}-01T00:00:00Z`).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function ImportPanel({ onImported }: Props) {
  return (
    <section className="import" aria-label="Add games">
      <h1>Find out where your games turn</h1>
      <p className="lede">Add your games, let Stockfish check every move, and see which ones cost you the most.</p>
      <div className="import-grid">
        <ChessComForm onImported={onImported} />
        <PgnForm onImported={onImported} />
      </div>
    </section>
  )
}

function StatusLine({ status }: { status: Status | null }) {
  return (
    <div aria-live="polite">
      {status && (
        <div className={`notice ${status.kind}`}>
          {status.text}
          {status.details && status.details.length > 0 && (
            <details>
              <summary>See why</summary>
              <ul>{status.details.map((line) => <li key={line}>{line}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

function ChessComForm({ onImported }: Props) {
  const [username, setUsername] = useState('')
  const [found, setFound] = useState<{ username: string; months: string[] } | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const run = async (task: (signal: AbortSignal) => Promise<void>) => {
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    try {
      await task(controller.signal)
    } catch (error) {
      setStatus(controller.signal.aborted ? { kind: 'info', text: 'Stopped.' } : { kind: 'error', text: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  const find = (event: FormEvent) => {
    event.preventDefault()
    void run(async (signal) => {
      const name = cleanUsername(username)
      setFound(null)
      setStatus({ kind: 'info', text: 'Looking up the player…' })
      const months = await listMonths(name, { signal })
      if (months.length === 0) {
        setStatus({ kind: 'info', text: `${name} has no finished games on Chess.com yet.` })
        return
      }
      setFound({ username: name, months })
      setFrom(months.at(-2) ?? months.at(-1)!)
      setTo(months.at(-1)!)
      setStatus(null)
    })
  }

  const download = () =>
    run(async (signal) => {
      const { username: name, months } = found!
      const chosen = months.filter((month) => month >= from && month <= to)
      try {
        const result = await importMonths(name, chosen, {
          signal,
          onProgress: (month, index) =>
            setStatus({ kind: 'info', text: `Downloading ${monthName(month)} (${index + 1} of ${chosen.length})…` }),
        })
        const notes = [`Added ${plural(result.added, 'new game')}.`]
        if (result.unchangedMonths) notes.push(`${plural(result.unchangedMonths, 'month')} already downloaded.`)
        if (result.skippedGames) notes.push(`Skipped ${plural(result.skippedGames, 'variant game')}.`)
        setStatus({ kind: 'info', text: notes.join(' ') })
      } finally {
        await onImported(name) // Months saved before a failure still count.
      }
    })

  return (
    <div className="card">
      <h2>From Chess.com</h2>
      <form onSubmit={find}>
        <label htmlFor="username">Chess.com username</label>
        <div className="row">
          <input
            id="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <button type="submit" className={found ? '' : 'primary'} disabled={busy}>Find games</button>
        </div>
      </form>
      {found && (
        <div className="months">
          <div className="row">
            <label>
              From
              <select value={from} disabled={busy} onChange={(event) => {
                setFrom(event.target.value)
                if (event.target.value > to) setTo(event.target.value)
              }}>
                {[...found.months].reverse().map((month) => <option key={month} value={month}>{monthName(month)}</option>)}
              </select>
            </label>
            <label>
              To
              <select value={to} disabled={busy} onChange={(event) => {
                setTo(event.target.value)
                if (event.target.value < from) setFrom(event.target.value)
              }}>
                {[...found.months].reverse().map((month) => <option key={month} value={month}>{monthName(month)}</option>)}
              </select>
            </label>
            <button type="button" className="primary" disabled={busy} onClick={() => void download()}>Download games</button>
          </div>
        </div>
      )}
      {busy && <button type="button" onClick={() => abort.current?.abort()}>Stop</button>}
      <StatusLine status={status} />
      <p className="muted small">Uses public games only. New games can take up to a day to appear.</p>
    </div>
  )
}

function PgnForm({ onImported }: Props) {
  const [name, setName] = useState('')
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)

  const load = async (read: () => Promise<string>, playerName = name) => {
    setBusy(true)
    setStatus({ kind: 'info', text: 'Reading games…' })
    try {
      const result = await importPgn(await read(), playerName, (done, total) =>
        setStatus({ kind: 'info', text: `Checked ${done} of ${total} games…` }),
      )
      if (result.games.length === 0) {
        setStatus({ kind: 'error', text: 'No playable games found in that PGN.', details: result.problems })
        return
      }
      const added = await saveGames(result.games)
      const known = result.games.length - added
      const notes = [`Added ${plural(added, 'new game')}.`]
      if (known) notes.push(`${plural(known, 'game')} already in your library.`)
      if (result.problems.length) notes.push(`${plural(result.problems.length, 'game')} could not be read.`)
      setStatus({ kind: 'info', text: notes.join(' '), details: result.problems })
      setPasted('')
      await onImported(result.games.some((game) => game.players.length) ? result.player : '')
    } catch (error) {
      setStatus({ kind: 'error', text: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h2>From a PGN file</h2>
      <label htmlFor="pgn-name">Your name in these games <span className="muted">(optional)</span></label>
      <input id="pgn-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" spellCheck={false} />
      <label htmlFor="pgn-file">PGN files from Lichess, Chess.com or your own records</label>
      <input
        id="pgn-file"
        type="file"
        accept=".pgn,.txt,application/x-chess-pgn,text/plain"
        multiple
        disabled={busy}
        onChange={(event) => {
          const input = event.target
          const files = [...(input.files ?? [])]
          if (files.length === 0) return
          void load(async () => (await Promise.all(files.map((file) => file.text()))).join('\n\n')).then(() => {
            input.value = '' // Lets the same file be chosen again.
          })
        }}
      />
      <details>
        <summary>Paste PGN text instead</summary>
        <label htmlFor="pgn-text">PGN text</label>
        <textarea id="pgn-text" rows={6} value={pasted} onChange={(event) => setPasted(event.target.value)} spellCheck={false} />
        <button type="button" disabled={busy || !pasted.trim()} onClick={() => void load(async () => pasted)}>Add pasted games</button>
      </details>
      <StatusLine status={status} />
      <p className="muted small">
        No games to hand?{' '}
        <button type="button" className="link" disabled={busy} onClick={() => void load(async () => SAMPLE_PGN, 'Paul Morphy')}>
          Add a famous sample game
        </button>
      </p>
    </div>
  )
}
