import { fetchWithRetry } from './fetchWithRetry'

export type Role = 'guest' | 'admin'

export class PortalError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function weddingRequest(action: string, body?: FormData | { role: Role; password?: string }) {
  const request = body instanceof FormData ? { body } : {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), body instanceof FormData ? 90_000 : 15_000)
  try {
    const response = await fetchWithRetry('/api/wedding?action=' + action, {
      method: body ? 'POST' : 'GET',
      ...request,
      cache: 'no-store',
      signal: controller.signal,
    })
    const data = response.status === 204 ? {} : await response.json()
    if (!response.ok) throw new PortalError(response.status, data.error || 'Please try again.')
    return data
  } catch (error) {
    if (error instanceof PortalError) throw error
    throw new PortalError(0, 'Couldn’t reach the local demo. Check the connection and try again.')
  } finally {
    window.clearTimeout(timer)
  }
}
