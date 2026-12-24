import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import {
  Config,
  DEEPSEEK_ACCOUNT_ROUTE,
  WhaleSettingsSchema,
  inject,
  registerDeepSeekAccountRoute,
} from '../src/index.ts'
import type { DeepSeekAccountResult } from '../src/deepseek-account.ts'

interface CapturedResponse {
  statusCode?: number
  headers: Record<string, string>
  body?: string
}

function response(): CapturedResponse & ServerResponse {
  const captured = {
    statusCode: undefined,
    headers: {} as Record<string, string>,
    body: undefined as string | undefined,
  } as CapturedResponse & Partial<ServerResponse>
  captured.setHeader = (name: string, value: string) => { captured.headers[name] = value }
  captured.end = (body?: string) => { captured.body = body }
  return captured as CapturedResponse & ServerResponse
}

describe('DeepSeek account route', () => {
  it('registers a cache-free GET route that returns only the normalized snapshot', async () => {
    const routes: Array<{
      kind: 'exact' | 'prefix'
      path: string
      handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
      auth?: 'required'
    }> = []
    const snapshot: DeepSeekAccountResult = {
      status: 'ok',
      isAvailable: true,
      balances: [{ currency: 'CNY', totalBalance: '42.18', grantedBalance: '12.18', toppedUpBalance: '30.00' }],
      fetchedAt: 1234,
    }
    registerDeepSeekAccountRoute({
      register(route) { routes.push(route); return () => {} },
    }, { getSnapshot: async () => snapshot })

    expect(inject).toContain('webServer')
    expect(Config).toBe(WhaleSettingsSchema)
    expect(routes).toHaveLength(1)
    expect(routes[0]?.kind).toBe('exact')
    expect(routes[0]?.path).toBe(DEEPSEEK_ACCOUNT_ROUTE)
    expect(routes[0]?.auth).toBe('required')

    const res = response()
    await routes[0]?.handler({ method: 'GET' } as IncomingMessage, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(res.body ?? '')).toEqual(snapshot)
    expect(res.body).not.toContain('Bearer')
  })

  it('rejects methods other than GET without contacting the account service', async () => {
    let calls = 0
    const routes: Array<{ handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void> }> = []
    registerDeepSeekAccountRoute({
      register(route) { routes.push(route); return () => {} },
    }, { getSnapshot: async () => { calls++; return { status: 'unavailable', message: '账户信息暂不可用' } } })

    const res = response()
    await routes[0]?.handler({ method: 'POST' } as IncomingMessage, res)
    expect(res.statusCode).toBe(405)
    expect(calls).toBe(0)
    expect(JSON.parse(res.body ?? '')).toEqual({ status: 'unavailable', message: '账户信息暂不可用' })
  })
})
