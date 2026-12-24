/** Browser-side account snapshot store; the API key never enters this module. */

import {
  addDecimalStrings,
  normalizeOfficialAccountBalance,
  type AccountBalance,
  type AccountCurrency,
  type DeepSeekAccountAvailable,
  type OfficialAccountBalance,
  type OfficialAccountClientMetadata,
} from '../account-wallet.ts'

export {
  addDecimalStrings,
  normalizeOfficialAccountBalance,
  type AccountBalance,
  type AccountCurrency,
  type DeepSeekAccountAvailable,
  type OfficialAccountBalance,
  type OfficialAccountClientMetadata,
  type OfficialAccountWallet,
} from '../account-wallet.ts'

export const ACCOUNT_ROUTE = '/whale/api/account'
export const ACCOUNT_UNAVAILABLE_MESSAGE = '账户信息暂不可用'
/** Official DeepSeek Platform usage page; historical aggregates are not exposed as an account API. */
export const OFFICIAL_USAGE_URL = 'https://platform.deepseek.com/usage'

export interface DeepSeekAccountUnavailable {
  status: 'unavailable'
  message: typeof ACCOUNT_UNAVAILABLE_MESSAGE
}

export interface DeepSeekAccountLoading {
  status: 'loading'
}

export type DeepSeekAccountSnapshot =
  | DeepSeekAccountLoading
  | DeepSeekAccountAvailable
  | DeepSeekAccountUnavailable

export interface DeepSeekAccountVisibility {
  readonly visibilityState: 'visible' | 'hidden'
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

export interface DeepSeekAccountStore {
  getSnapshot(): DeepSeekAccountSnapshot
  subscribe(listener: () => void): () => void
  refresh(): Promise<void>
  dispose(): void
}

export interface DeepSeekAccountStoreOptions {
  fetchImpl?: typeof fetch
  visibility?: DeepSeekAccountVisibility
  intervalMs?: number
  /** Authoritative snapshot source. When absent the store polls the legacy Host route. */
  load?: () => Promise<DeepSeekAccountSnapshot>
}

/** Structural face of the generated `remote.account` namespace. */
export interface OfficialAccountRemote {
  getBalance(client: OfficialAccountClientMetadata): Promise<
    | { ok: true; value: OfficialAccountBalance | null }
    | { ok: false; error?: unknown }
  >
}

export interface DshAccountLoaderOptions {
  getAccountRemote: () => OfficialAccountRemote | undefined
  metadata: () => OfficialAccountClientMetadata
  fetchImpl?: typeof fetch
  now?: () => number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCurrency(value: unknown): value is AccountCurrency {
  return value === 'CNY' || value === 'USD'
}

function isBalance(value: unknown): value is AccountBalance {
  return isRecord(value)
    && isCurrency(value.currency)
    && typeof value.totalBalance === 'string'
    && typeof value.grantedBalance === 'string'
    && typeof value.toppedUpBalance === 'string'
}

function parseSnapshot(value: unknown): DeepSeekAccountSnapshot | undefined {
  if (!isRecord(value) || typeof value.status !== 'string') return undefined
  if (value.status === 'unavailable') {
    return { status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE }
  }
  if (value.status !== 'ok'
    || typeof value.isAvailable !== 'boolean'
    || !Array.isArray(value.balances)
    || value.balances.length === 0
    || !value.balances.every(isBalance)
    || typeof value.fetchedAt !== 'number'
    || !Number.isFinite(value.fetchedAt)) {
    return undefined
  }
  return {
    status: 'ok',
    isAvailable: value.isAvailable,
    balances: value.balances,
    fetchedAt: value.fetchedAt,
  }
}

function unavailableSnapshot(): DeepSeekAccountUnavailable {
  return { status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE }
}

/** Read and validate the Host account route; its query carries non-secret UI metadata only. */
async function fetchLegacyAccount(
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
  metadata?: OfficialAccountClientMetadata,
): Promise<DeepSeekAccountSnapshot> {
  try {
    const query = metadata === undefined
      ? ''
      : `?${new URLSearchParams({
          version: metadata.version,
          locale: metadata.locale,
          tz: String(metadata.timezoneOffsetSeconds),
        }).toString()}`
    const response = await fetchImpl(`${ACCOUNT_ROUTE}${query}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
    if (!response.ok) return unavailableSnapshot()
    const parsed = parseSnapshot(await response.json())
    return parsed?.status === 'ok' || parsed?.status === 'unavailable' ? parsed : unavailableSnapshot()
  } catch {
    return unavailableSnapshot()
  }
}

/**
 * Prefer the official DSH signed-in account wallets; fall back to the Host's
 * legacy API-key route when no account is signed in or the account Remote is
 * unavailable. No credential ever enters this module.
 */
export function createDshAccountLoader(options: DshAccountLoaderOptions): () => Promise<DeepSeekAccountSnapshot> {
  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  return async () => {
    let client: OfficialAccountClientMetadata | undefined
    try {
      client = options.metadata()
      const remote = options.getAccountRemote()
      if (remote !== undefined) {
        const result = await remote.getBalance(client)
        if (result.ok && result.value !== null && result.value.status === 'ready') {
          const normalized = normalizeOfficialAccountBalance(result.value, now())
          if (normalized !== undefined) return normalized
        }
      }
    } catch {
      // The Host route below remains a graceful fallback.
    }
    return await fetchLegacyAccount(fetchImpl, undefined, client)
  }
}

function defaultVisibility(): DeepSeekAccountVisibility {
  return {
    get visibilityState(): 'visible' | 'hidden' {
      return document.visibilityState === 'hidden' ? 'hidden' : 'visible'
    },
    addEventListener: (_type, listener) => { document.addEventListener('visibilitychange', listener) },
    removeEventListener: (_type, listener) => { document.removeEventListener('visibilitychange', listener) },
  }
}

/**
 * Create the account snapshot store. It starts one request immediately and
 * polls only while the browser document is visible.
 */
export function createDeepSeekAccountStore(options: DeepSeekAccountStoreOptions = {}): DeepSeekAccountStore {
  const fetchImpl = options.fetchImpl ?? fetch
  const load = options.load
  const visibility = options.visibility ?? defaultVisibility()
  const intervalMs = options.intervalMs ?? 60_000
  const listeners = new Set<() => void>()
  let snapshot: DeepSeekAccountSnapshot = { status: 'loading' }
  let timer: ReturnType<typeof setInterval> | undefined
  let pending: Promise<void> | undefined
  let controller: AbortController | undefined
  let disposed = false

  function notify(): void {
    for (const listener of listeners) listener()
  }

  function stopTimer(): void {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }

  function startTimer(): void {
    if (disposed || visibility.visibilityState === 'hidden' || timer !== undefined) return
    timer = setInterval(() => { void refresh() }, intervalMs)
  }

  async function refresh(): Promise<void> {
    if (disposed) return
    if (pending !== undefined) return pending
    controller = new AbortController()
    pending = (async () => {
      try {
        if (load !== undefined) {
          const loaded = await load()
          snapshot = loaded.status === 'ok' || loaded.status === 'unavailable' ? loaded : unavailableSnapshot()
        } else {
          snapshot = await fetchLegacyAccount(fetchImpl, controller?.signal)
        }
      } catch {
        snapshot = unavailableSnapshot()
      } finally {
        controller = undefined
        notify()
      }
    })().finally(() => { pending = undefined })
    return pending
  }

  function onVisibilityChange(): void {
    if (visibility.visibilityState === 'hidden') {
      stopTimer()
      return
    }
    void refresh()
    startTimer()
  }

  visibility.addEventListener('visibilitychange', onVisibilityChange)
  void refresh()
  startTimer()

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    refresh,
    dispose() {
      if (disposed) return
      disposed = true
      stopTimer()
      visibility.removeEventListener('visibilitychange', onVisibilityChange)
      controller?.abort()
      listeners.clear()
    },
  }
}
