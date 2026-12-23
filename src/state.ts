import { useCallback, useState, useSyncExternalStore } from 'react'
import type { EnginePort } from './lib/engine'
import { AnalysisQueue } from './lib/queue'

export const queue = new AnalysisQueue(
  () => new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`) as unknown as EnginePort,
)

export const useQueue = () => useSyncExternalStore(queue.subscribe, queue.getState)

/** State that survives a reload. Falls back to memory when storage is blocked. */
export function useSaved<T extends string | number>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved === null ? initial : ((typeof initial === 'number' ? Number(saved) || initial : saved) as T)
    } catch {
      return initial
    }
  })
  const save = useCallback(
    (next: T) => {
      setValue(next)
      try {
        localStorage.setItem(key, String(next))
      } catch {
        // Private windows can refuse storage. The choice still applies for now.
      }
    },
    [key],
  )
  return [value, save]
}

const subscribeToHash = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

/** The game being viewed, from an address such as "#/game/…", or null. */
export function useOpenGameId(): string | null {
  const hash = useSyncExternalStore(subscribeToHash, () => location.hash)
  const encoded = /^#\/game\/(.+)$/.exec(hash)?.[1]
  if (!encoded) return null
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

export const gameHref = (id: string) => `#/game/${encodeURIComponent(id)}`
