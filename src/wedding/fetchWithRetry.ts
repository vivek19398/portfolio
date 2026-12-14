// Reuse the original form (including requestId) so retrying an upload is safe.
// Never retry HTTP responses such as bad passwords or validation failures.
export async function fetchWithRetry(url: string, options: RequestInit, onRetry?: () => void) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(url, options)
    } catch (error) {
      if (!(error instanceof TypeError) || options.signal?.aborted || attempt >= 2) throw error
      onRetry?.()
      const delay = (200 + Math.random() * 600) * 2 ** attempt
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
}
