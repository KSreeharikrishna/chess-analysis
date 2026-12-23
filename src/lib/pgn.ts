import { Chess } from 'chess.js'
import type { GameMove, GameRecord, ParsedGame, Result, TimeClass } from './types'

const TAG_LINE = /^\s*\[\s*[A-Za-z0-9_]+\s+"/

/** Splits a PGN file into single games, ignoring tag-like text inside comments. */
export function splitPgn(text: string): string[] {
  const games: string[] = []
  let lines: string[] = []
  let seenMoves = false
  let inComment = false

  const flush = () => {
    const game = lines.join('\n').trim()
    if (game) games.push(game)
    lines = []
    seenMoves = false
    inComment = false
  }

  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const isTag = TAG_LINE.test(line)
    // An unclosed comment must not swallow the rest of the file.
    if (seenMoves && ((isTag && !inComment) || /^\[Event\s+"/.test(line))) flush()
    lines.push(line)
    if (isTag && !inComment && !seenMoves) continue
    if (line.trim()) seenMoves = true
    for (const char of line) {
      if (inComment) inComment = char !== '}'
      else if (char === '{') inComment = true
      else if (char === ';') break
    }
  }
  flush()
  return games
}

export function readTags(pgn: string): Record<string, string> {
  const tags: Record<string, string> = {}
  for (const line of pgn.split('\n')) {
    const match = /^\s*\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(line)
    if (match) tags[match[1]!] = match[2]!.replace(/\\(.)/g, '$1')
    else if (line.trim()) break
  }
  return tags
}

/** Groups a PGN TimeControl the way Chess.com does: base time plus 40 increments. */
export function timeClassOf(timeControl: string | undefined): TimeClass {
  if (!timeControl) return 'unknown'
  if (/^\d+\/\d{5,}$/.test(timeControl)) return 'daily'
  const match = /^(?:\d+\/)?(\d+)(?:\+(\d+(?:\.\d+)?))?/.exec(timeControl)
  if (!match) return 'unknown'
  const seconds = Number(match[1]) + 40 * Number(match[2] ?? 0)
  if (seconds < 180) return 'bullet'
  if (seconds < 600) return 'blitz'
  return 'rapid'
}

function playedAt(tags: Record<string, string>): number | null {
  const date = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(tags.UTCDate ?? tags.Date ?? '')
  if (!date) return null
  const time = /^(\d{2}):(\d{2}):(\d{2})/.exec(tags.UTCTime ?? '')
  const value = Date.UTC(
    Number(date[1]),
    Number(date[2]) - 1,
    Number(date[3]),
    ...((time ? [Number(time[1]), Number(time[2]), Number(time[3])] : [0]) as [number]),
  )
  return Number.isNaN(value) ? null : value
}

function openingOf(tags: Record<string, string>): string | null {
  if (tags.Opening && tags.Opening !== '?') return tags.Opening
  const slug = /\/openings\/([^/?#]+)/.exec(tags.ECOUrl ?? '')?.[1]
  if (slug) {
    // "Sicilian-Defense-Open-2...d6-3.d4" becomes "Sicilian Defense Open".
    const name = slug.replace(/-?\d+\..*$/, '').replace(/-/g, ' ').trim()
    if (name) return name
  }
  return tags.ECO && tags.ECO !== '?' ? tags.ECO : null
}

function rating(value: string | undefined): number | null {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/** Stable 53-bit text hash (cyrb53). Only used to recognise repeated uploads. */
function hash(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export class UnsupportedGameError extends Error {}

/** Reads a game's details from its tags without replaying the moves. */
export function toGameRecord(pgn: string, source: GameRecord['source'], players: string[]): GameRecord {
  const tags = readTags(pgn)
  const variant = tags.Variant?.toLowerCase()
  if (variant && !['standard', 'chess', 'from position'].includes(variant)) {
    throw new UnsupportedGameError(`${tags.Variant} games are not supported`)
  }
  const url = [tags.Link, tags.Site].find((value) => /^https?:\/\//.test(value ?? '')) ?? null
  const results: Result[] = ['1-0', '0-1', '1/2-1/2']
  // A link to one game on Chess.com or Lichess identifies it better than its text.
  const gameLink = url && /^https?:\/\/(www\.)?(chess\.com\/.*\d{5,}|lichess\.org\/\w{8,})/.test(url)
  return {
    id: gameLink ? url.replace(/^https?:\/\/(www\.)?/, '') : `pgn-${hash(pgn.replace(/\s+/g, ' '))}`,
    source,
    pgn,
    white: tags.White || 'White',
    black: tags.Black || 'Black',
    whiteElo: rating(tags.WhiteElo),
    blackElo: rating(tags.BlackElo),
    result: results.find((value) => value === tags.Result) ?? '*',
    playedAt: playedAt(tags),
    timeControl: tags.TimeControl && !['?', '-'].includes(tags.TimeControl) ? tags.TimeControl : null,
    timeClass: timeClassOf(tags.TimeControl),
    opening: openingOf(tags),
    url,
    players: players.map((name) => name.toLowerCase()),
  }
}

function clockSeconds(comment: string | undefined): number | null {
  const match = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment ?? '')
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null
}

/** Replays a game and returns every position. Throws when a move is not legal. */
export function parseGame(pgn: string): ParsedGame {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const comments = new Map(chess.getComments().map(({ fen, comment }) => [fen, comment]))
  const history = chess.history({ verbose: true })
  if (history.length === 0) throw new Error('The game has no moves')

  const moves = history.map((move, index): GameMove => ({
    ply: index + 1,
    moveNumber: Number(move.before.split(' ')[5]),
    side: move.color === 'w' ? 'white' : 'black',
    san: move.san,
    uci: move.lan,
    fenBefore: move.before,
    fenAfter: move.after,
    clock: clockSeconds(comments.get(move.after)),
  }))
  return {
    startFen: history[0]!.before,
    moves,
    terminal: chess.isCheckmate() ? 'checkmate' : chess.isDraw() ? 'draw' : null,
  }
}

/** Turns an engine line such as ["e2e4", "e7e5"] into readable moves. */
export function lineToSan(fen: string, line: string[], limit = 8): string {
  const chess = new Chess(fen)
  const parts: string[] = []
  for (const uci of line.slice(0, limit)) {
    const number = chess.moveNumber()
    const white = chess.turn() === 'w'
    try {
      const { san } = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      parts.push(white ? `${number}. ${san}` : parts.length ? san : `${number}... ${san}`)
    } catch {
      break
    }
  }
  return parts.join(' ')
}

/** The name that appears in every game, if exactly one does. */
export function commonPlayer(games: { white: string; black: string }[]): string | null {
  if (games.length < 2) return null
  const inAll = (name: string) =>
    games.every((game) => [game.white, game.black].some((other) => other.toLowerCase() === name.toLowerCase()))
  const shared = [games[0]!.white, games[0]!.black].filter(inAll)
  return shared.length === 1 ? shared[0]! : null
}
