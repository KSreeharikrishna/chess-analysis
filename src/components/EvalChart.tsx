import { useEffect, useRef, useState } from 'react'
import { ERROR_VERDICTS, SYMBOL, formatEval, type AssessedMove } from '../lib/assess'

interface Props {
  moves: AssessedMove[]
  totalPlies: number
  ply: number
  onSelect: (ply: number) => void
}

const label = (move: AssessedMove) => `${move.moveNumber}${move.side === 'white' ? '.' : '...'} ${move.san}`

/** White's winning chance after every move, with errors marked on the line. */
export function EvalChart({ moves, totalPlies, ply, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const select = useRef(onSelect)
  select.current = onSelect
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setDark(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const element = box.current
    if (!element) return
    let cancelled = false
    void import('plotly.js-basic-dist-min')
      .then(({ default: Plotly }) => {
        if (cancelled) return
        const style = getComputedStyle(element)
        const color = (name: string) => style.getPropertyValue(name).trim()
        const hover = (list: AssessedMove[]) =>
          list.map((move) => [move.whiteChance.toFixed(0), label(move), formatEval(move.after)])
        const template = '<b>White %{customdata[0]}%</b><br>%{customdata[1]}  (%{customdata[2]})<extra></extra>'
        const line = {
          type: 'scatter',
          mode: 'lines',
          x: moves.map((move) => move.ply),
          y: moves.map((move) => move.whiteChance),
          customdata: hover(moves),
          hovertemplate: template,
          line: { color: color('--series'), width: 2 },
          showlegend: false,
        }
        const markers = ERROR_VERDICTS.map((verdict) => {
          const list = moves.filter((move) => move.verdict === verdict)
          return {
            type: 'scatter',
            mode: verdict === 'inaccuracy' ? 'markers' : 'markers+text',
            name: verdict[0]!.toUpperCase() + verdict.slice(1),
            x: list.map((move) => move.ply),
            y: list.map((move) => move.whiteChance),
            text: list.map((move) => SYMBOL[move.verdict]),
            textposition: list.map((move) => (move.whiteChance > 85 ? 'bottom center' : 'top center')),
            textfont: { color: color('--ink') },
            cliponaxis: false,
            hoverinfo: 'skip',
            marker: {
              size: 10,
              color: color(`--${verdict}`),
              symbol: { blunder: 'circle', mistake: 'diamond', inaccuracy: 'square' }[verdict],
              line: { color: color('--surface'), width: 2 },
            },
          }
        })
        const muted = color('--muted')
        const every = Math.max(5, Math.ceil(totalPlies / 2 / 8 / 5) * 5)
        const ticks = Array.from({ length: Math.floor(totalPlies / 2 / every) }, (_, index) => (index + 1) * every)
        return Plotly.react(
          element,
          [line, ...markers],
          {
            height: 220,
            margin: { l: 44, r: 12, t: 8, b: 56 },
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            font: { family: style.fontFamily, size: 12, color: muted },
            hovermode: 'x',
            hoverdistance: -1,
            hoverlabel: { bgcolor: color('--surface'), bordercolor: color('--line'), font: { color: color('--ink') } },
            dragmode: false,
            legend: { orientation: 'h', y: -0.22, x: 0, itemclick: false, itemdoubleclick: false },
            xaxis: {
              range: [0.5, totalPlies + 0.5],
              tickvals: ticks.map((number) => number * 2 - 1),
              ticktext: ticks.map(String),
              showgrid: false,
              zeroline: false,
              fixedrange: true,
              showspikes: true,
              spikemode: 'across',
              spikethickness: 1,
              spikedash: 'solid',
              spikecolor: muted,
            },
            yaxis: {
              range: [0, 100],
              tickvals: [0, 50, 100],
              ticksuffix: '%',
              gridcolor: color('--line'),
              zeroline: false,
              fixedrange: true,
            },
            shapes: ply
              ? [{ type: 'line', x0: ply, x1: ply, y0: 0, y1: 1, yref: 'paper', line: { color: color('--ink'), width: 1 } }]
              : [],
          },
          { displayModeBar: false, responsive: true },
        ).then(() => {
          const chart = element as HTMLDivElement & {
            on: (name: string, listener: (event: { points: { x: number }[] }) => void) => void
            removeAllListeners: (name: string) => void
          }
          chart.removeAllListeners('plotly_click')
          chart.on('plotly_click', ({ points }) => points[0] && select.current(points[0].x))
        })
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [moves, totalPlies, ply, dark])

  useEffect(() => {
    const element = box.current
    return () => {
      if (element) void import('plotly.js-basic-dist-min').then(({ default: Plotly }) => Plotly.purge(element)).catch(() => {})
    }
  }, [])

  if (failed) return <p className="muted">The chart could not be loaded. The move list has the same numbers.</p>
  return <div ref={box} className="chart" role="img" aria-label="White's winning chance after each move. The move list has the same data." />
}
