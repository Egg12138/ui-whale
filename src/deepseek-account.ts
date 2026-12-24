/** Host-side DeepSeek account balance query and short-lived cache. */

import {
  normalizeOfficialAccountBalance,
  type OfficialAccountBalance,
  type OfficialAccountClientMetadata,
} from './account-wallet.ts'

export const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'
export const DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE = '账户信息暂不可用'

export type DeepSeekCurrency = 'CNY' | 'USD'

export interface DeepSeekBalanceInfo {
  currency: DeepSeekCurrency
  totalBalance: string
  grantedBalance: string
  toppedUpBalance: string
}

export interface DeepSeekAccountAvailable {
  status: 'ok'
  isAvailable: boolean
  balances: readonly DeepSeekBalanceInfo[]
  fetchedAt: number
}

export interface DeepSeekAccountUnavailable {
  status: 'unavailable'
  message: typeof DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE
}

export type DeepSeekAccountResult = DeepSeekAccountAvailable | DeepSeekAccountUnavailable

export interface FetchDeepSeekAccountOptions {
  /** Explicit key is useful for tests; production defaults to the environment. */
  apiKey?: string
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

export interface DeepSeekAccountServiceOptions extends FetchDeepSeekAccountOptions {
  cacheTtlMs?: number
  /** Signed-in DSH account wallet provider; preferred when it returns balances. */
  officialBalance?: (client: OfficialAccountClientMetadata) => Promise<OfficialAccountBalance | null>
}

const DEFAULT_TIMEOUT_MS = 8_000
const DEFAULT_CACHE_TTL_MS = 30_000
const DECIMAL_PATTERN = /^-?\d+(?:\.\d+)?$/
const DEFAULT_ACCOUNT_CLIENT: OfficialAccountClientMetadata = {
  version: '0.3.0-rc.5',
  locale: 'zh-CN',
  timezoneOffsetSeconds: 0,
}

function unavailable(): DeepSeekAccountUnavailable {
  return { status: 'unavailable', message: DEEPSEEK_ACCOUNT_UNAVAILABLE_MESSAGE }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCurrency(value: unknown): value is DeepSeekCurrency {
  return value === 'CNY' || value === 'USD'
}

function isDecimalString(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL_PATTERN.test(value)
}

function normalize(body: unknown, fetchedAt: number): DeepSeekAccountAvailable | undefined {
  if (!isRecord(body) || typeof body.is_available !== 'boolean' || !Array.isArray(body.balance_infos)) {
    return undefined
  }
  const balances: DeepSeekBalanceInfo[] = []
  for (const item of body.balance_infos) {
    if (!isRecord(item)
      || !isCurrency(item.currency)
      || !isDecimalString(item.total_balance)
      || !isDecimalString(item.granted_balance)
      || !isDecimalString(item.topped_up_balance)) {
      return undefined
    }
    balances.push({
      currency: item.currency,
      totalBalance: item.total_balance,
      grantedBalance: item.granted_balance,
      toppedUpBalance: item.topped_up_balance,
    })
  }
  if (balances.length === 0) return undefined
  return { status: 'ok', isAvailable: body.is_available, balances, fetchedAt }
}

/**
 * Fetch and validate the official balance response. All expected failures are
 * intentionally collapsed into one user-safe result.
 */
export async function fetchDeepSeekAccount(options: FetchDeepSeekAccountOptions = {}): Promise<DeepSeekAccountResult> {
  const apiKey = (options.apiKey ?? process.env.DEEPSEEK_API_KEY)?.trim()
  if (apiKey === undefined || apiKey === '') return unavailable()

  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('DeepSeek balance request timed out'))
      }, timeoutMs)
    })
    const response = await Promise.race([
      fetchImpl(DEEPSEEK_BALANCE_URL, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
      }),
      timeout,
    ])
    if (!response.ok) return unavailable()
    let body: unknown
    try {
      body = await response.json()
    } catch {
      return unavailable()
    }
    return normalize(body, now()) ?? unavailable()
  } catch {
    return unavailable()
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Short-lived successful-result cache with in-flight request coalescing. */
export class DeepSeekAccountService {
  private readonly options: DeepSeekAccountServiceOptions
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private cached: { value: DeepSeekAccountAvailable; expiresAt: number } | undefined
  private pending: Promise<DeepSeekAccountResult> | undefined

  constructor(options: DeepSeekAccountServiceOptions = {}) {
    this.options = options
    this.now = options.now ?? Date.now
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
  }

  getSnapshot(client: OfficialAccountClientMetadata = DEFAULT_ACCOUNT_CLIENT): Promise<DeepSeekAccountResult> {
    const now = this.now()
    if (this.cached !== undefined && this.cached.expiresAt > now) {
      return Promise.resolve(this.cached.value)
    }
    if (this.pending !== undefined) return this.pending

    const request = (async (): Promise<DeepSeekAccountResult> => {
      if (this.options.officialBalance !== undefined) {
        try {
          const details = await this.options.officialBalance(client)
          if (details !== null) {
            const normalized = normalizeOfficialAccountBalance(details, this.now())
            if (normalized !== undefined) return normalized
          }
        } catch {
          // Fall back to the API-key balance path below.
        }
      }
      const { officialBalance: _officialBalance, ...fetchOptions } = this.options
      return await fetchDeepSeekAccount({ ...fetchOptions, now: this.now })
    })()

    this.pending = request
      .then((result) => {
        if (result.status === 'ok') {
          this.cached = { value: result, expiresAt: this.now() + this.cacheTtlMs }
        }
        return result
      })
      .finally(() => { this.pending = undefined })
    return this.pending
  }
}
