import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_UNAVAILABLE_MESSAGE,
  addDecimalStrings,
  createDshAccountLoader,
  createDeepSeekAccountStore,
  normalizeOfficialAccountBalance,
  type OfficialAccountBalance,
  type OfficialAccountRemote,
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

  it('can consume an injected authoritative loader instead of polling the legacy route', async () => {
    const visibility = new Visibility()
    const fetchImpl = vi.fn()
    const load = vi.fn(async () => okBody as never)
    const store = createDeepSeekAccountStore({ load, fetchImpl, visibility })
    await store.refresh()
    expect(load).toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(store.getSnapshot()).toEqual(okBody)
    store.dispose()
  })
})

describe('official DeepSeek account balance adapter', () => {
  it('adds decimal wallet amounts exactly without floating-point rounding', () => {
    expect(addDecimalStrings('30.00', '12.18')).toBe('42.18')
    expect(addDecimalStrings('0.1', '0.2')).toBe('0.30')
    expect(addDecimalStrings('1e2', '.5')).toBe('100.50')
    expect(addDecimalStrings('0E-16', '5.0000000000000000')).toBe('5.00')
    expect(addDecimalStrings('bad', '1')).toBeUndefined()
  })

  it('maps official recharge and bonus wallets to total, topped-up, and granted balances', () => {
    const details: OfficialAccountBalance = {
      status: 'ready',
      value: [
        { currency: 'CNY', balance: '30.00' },
        { currency: 'USD', balance: '2.50' },
      ],
      bonusWallets: [
        { currency: 'CNY', balance: '12.18' },
      ],
    }
    expect(normalizeOfficialAccountBalance(details, 1234)).toEqual({
      status: 'ok',
      isAvailable: true,
      balances: [
        { currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' },
        { currency: 'USD', totalBalance: '2.50', grantedBalance: '0.00', toppedUpBalance: '2.50' },
      ],
      fetchedAt: 1234,
    })
  })

  it('marks a zero-wallet account as depleted and rejects malformed or empty responses', () => {
    expect(normalizeOfficialAccountBalance({
      status: 'ready',
      value: [{ currency: 'CNY', balance: '0E-16' }],
      bonusWallets: [],
    }, 5)).toMatchObject({ status: 'ok', isAvailable: false, fetchedAt: 5 })
    expect(normalizeOfficialAccountBalance({ status: 'ready', value: [], bonusWallets: [] }, 5)).toBeUndefined()
    expect(normalizeOfficialAccountBalance({
      status: 'ready',
      value: [{ currency: 'CNY', balance: 'NaN' }],
      bonusWallets: [],
    }, 5)).toBeUndefined()
    expect(normalizeOfficialAccountBalance({ status: 'failed' }, 5)).toBeUndefined()
  })

  it('prefers the signed-in DSH account Remote over the legacy Host route', async () => {
    const metadata = { version: '0.3.0-rc.5', locale: 'zh-CN', timezoneOffsetSeconds: 28800 }
    const getBalance = vi.fn(async () => ({
      ok: true as const,
      value: {
        status: 'ready' as const,
        value: [{ currency: 'CNY' as const, balance: '30.00' }],
        bonusWallets: [{ currency: 'CNY' as const, balance: '12.18' }],
      },
    }))
    const fetchImpl = vi.fn()
    const load = createDshAccountLoader({
      getAccountRemote: () => ({ getBalance } as OfficialAccountRemote),
      metadata: () => metadata,
      fetchImpl,
      now: () => 1234,
    })
    await expect(load()).resolves.toMatchObject({
      status: 'ok', isAvailable: true, fetchedAt: 1234,
      balances: [{ currency: 'CNY', totalBalance: '42.18', toppedUpBalance: '30.00', grantedBalance: '12.18' }],
    })
    expect(getBalance).toHaveBeenCalledWith(metadata)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('falls back to the legacy API-key route when signed out or the Remote fails', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(okBody))
    for (const getBalance of [
      vi.fn(async () => ({ ok: true as const, value: null })),
      vi.fn(async () => ({ ok: true as const, value: { status: 'failed' as const } })),
      vi.fn(async () => { throw new Error('remote unavailable') }),
    ]) {
      const load = createDshAccountLoader({
        getAccountRemote: () => ({ getBalance } as OfficialAccountRemote),
        metadata: () => ({ version: '0.3.0-rc.5', locale: 'en', timezoneOffsetSeconds: 0 }),
        fetchImpl,
      })
      await expect(load()).resolves.toEqual(okBody)
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/whale/api/account?version=0.3.0-rc.5&locale=en&tz=0')
  })
})
