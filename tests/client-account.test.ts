import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_UNAVAILABLE_MESSAGE,
  createDeepSeekAccountStore,
  type DeepSeekAccountVisibility,
} from '../src/client/account.ts'

function response(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 503, json: async () => body } as Response
}

class Visibility implements DeepSeekAccountVisibility {
  visibilityState: 'visible' | 'hidden' = 'visible'
  private listeners = new Set<() => void>()
  addEventListener(_type: 'visibilitychange', listener: () => void): void { this.listeners.add(listener) }
  removeEventListener(_type: 'visibilitychange', listener: () => void): void { this.listeners.delete(listener) }
  set(state: 'visible' | 'hidden'): void {
    this.visibilityState = state
    for (const listener of this.listeners) listener()
  }
}

const okBody = {
  status: 'ok',
  isAvailable: true,
  balances: [{ currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' }],
  fetchedAt: 1234,
}

describe('createDeepSeekAccountStore', () => {
  afterEach(() => { vi.useRealTimers() })

  it('loads immediately, exposes the successful snapshot, and clears stale data after failure', async () => {
    const visibility = new Visibility()
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(okBody))
      .mockResolvedValueOnce(response({ status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE }))
    const store = createDeepSeekAccountStore({ fetchImpl, visibility, intervalMs: 60_000 })

    expect(store.getSnapshot()).toEqual({ status: 'loading' })
    await store.refresh()
    expect(store.getSnapshot()).toEqual(okBody)

    await store.refresh()
    expect(store.getSnapshot()).toEqual({ status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    store.dispose()
  })

  it('pauses polling while hidden and refreshes when visible again', async () => {
    vi.useFakeTimers()
    const visibility = new Visibility()
    const fetchImpl = vi.fn().mockResolvedValue(response(okBody))
    const store = createDeepSeekAccountStore({ fetchImpl, visibility, intervalMs: 100 })
    await store.refresh()
    const initialCalls = fetchImpl.mock.calls.length

    visibility.set('hidden')
    await vi.advanceTimersByTimeAsync(500)
    expect(fetchImpl).toHaveBeenCalledTimes(initialCalls)

    visibility.set('visible')
    await vi.waitFor(() => expect(fetchImpl.mock.calls.length).toBeGreaterThan(initialCalls))
    store.dispose()
  })
})
