import { describe, expect, it, vi } from 'vitest'
import {
  DeepSeekAccountService,
  fetchDeepSeekAccount,
  type DeepSeekAccountResult,
} from '../src/deepseek-account.ts'

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const validBody = {
  is_available: true,
  balance_infos: [
    { currency: 'CNY', total_balance: '42.18', granted_balance: '12.18', topped_up_balance: '30.00' },
    { currency: 'USD', total_balance: '3.00', granted_balance: '1.00', topped_up_balance: '2.00' },
  ],
}

describe('fetchDeepSeekAccount', () => {
  it('normalizes the official balance response and sends the API key as Bearer auth', async () => {
    let request: { input: RequestInfo | URL; init?: RequestInit } | undefined
    const result = await fetchDeepSeekAccount({
      apiKey: '  ds-secret  ',
      fetchImpl: async (input, init) => {
        request = { input, init }
        return response(validBody)
      },
      now: () => 1234,
    })

    expect(result).toEqual<DeepSeekAccountResult>({
      status: 'ok',
      isAvailable: true,
      balances: [
        { currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' },
        { currency: 'USD', totalBalance: '3.00', grantedBalance: '1.00', toppedUpBalance: '2.00' },
      ],
      fetchedAt: 1234,
    })
    expect(request?.input).toBe('https://api.deepseek.com/user/balance')
    expect(request?.init?.headers).toEqual({
      accept: 'application/json',
      authorization: 'Bearer ds-secret',
    })
  })

  it.each([
    ['missing API key', '', response(validBody)],
    ['HTTP error', 'secret', response({ error: 'nope' }, 401)],
    ['malformed JSON shape', 'secret', response({ is_available: true, balance_infos: [] })],
    ['invalid amount', 'secret', response({
      is_available: true,
      balance_infos: [{ currency: 'CNY', total_balance: 'not-a-number', granted_balance: '0', topped_up_balance: '0' }],
    })],
  ])('returns a gentle unavailable result for %s', async (_name, apiKey, fetchResponse) => {
    let calls = 0
    const result = await fetchDeepSeekAccount({
      apiKey,
      fetchImpl: async () => { calls++; return fetchResponse },
    })

    expect(result).toEqual({ status: 'unavailable', message: '账户信息暂不可用' })
    if (apiKey === '') expect(calls).toBe(0)
  })

  it('converts a timed-out request into unavailable without leaking the error', async () => {
    const result = await fetchDeepSeekAccount({
      apiKey: 'secret',
      timeoutMs: 5,
      fetchImpl: (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    })

    expect(result).toEqual({ status: 'unavailable', message: '账户信息暂不可用' })
  })
})

describe('DeepSeekAccountService', () => {
  it('deduplicates concurrent requests and serves a successful result from its short cache', async () => {
    let calls = 0
    let now = 1000
    const service = new DeepSeekAccountService({
      apiKey: 'secret',
      cacheTtlMs: 100,
      now: () => now,
      fetchImpl: async () => {
        calls++
        return response(validBody)
      },
    })

    const [first, second] = await Promise.all([service.getSnapshot(), service.getSnapshot()])
    expect(first).toEqual(second)
    expect(calls).toBe(1)

    now = 1050
    await service.getSnapshot()
    expect(calls).toBe(1)

    now = 1200
    await service.getSnapshot()
    expect(calls).toBe(2)
  })

  it('prefers signed-in official DSH account wallets without calling the API-key endpoint', async () => {
    const metadata = { version: '0.3.0-rc.5', locale: 'zh-CN', timezoneOffsetSeconds: 28800 }
    const officialBalance = vi.fn(async () => ({
      status: 'ready' as const,
      value: [{ currency: 'CNY' as const, balance: '30.00' }],
      bonusWallets: [{ currency: 'CNY' as const, balance: '12.18' }],
    }))
    let fetchCalls = 0
    const service = new DeepSeekAccountService({
      apiKey: 'secret',
      officialBalance,
      now: () => 1234,
      fetchImpl: async () => { fetchCalls++; return response(validBody) },
    })
    await expect(service.getSnapshot(metadata)).resolves.toEqual({
      status: 'ok',
      isAvailable: true,
      balances: [{ currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' }],
      fetchedAt: 1234,
    })
    expect(officialBalance).toHaveBeenCalledWith(metadata)
    expect(fetchCalls).toBe(0)
  })

  it('falls back to the API-key balance when the official account is signed out or unavailable', async () => {
    for (const officialBalance of [
      vi.fn(async () => null),
      vi.fn(async () => ({ status: 'failed' as const })),
      vi.fn(async () => { throw new Error('account unavailable') }),
    ]) {
      const service = new DeepSeekAccountService({
        apiKey: 'secret',
        officialBalance,
        fetchImpl: async () => response(validBody),
        now: () => 1234,
      })
      await expect(service.getSnapshot()).resolves.toMatchObject({ status: 'ok', isAvailable: true })
      expect(officialBalance).toHaveBeenCalledTimes(1)
    }
  })
})
