import type { Connect } from 'vite'

export function createWeddingDemo(options?: { directory?: string, now?: () => number }): {
  middleware: Connect.NextHandleFunction
  close: () => void
}
