/** Browser-side account snapshot store; the API key never enters this module. */

export const ACCOUNT_ROUTE = '/whale/api/account'
export const ACCOUNT_UNAVAILABLE_MESSAGE = '账户信息暂不可用'

export type AccountCurrency = 'CNY' | 'USD'

export interface AccountBalance {
  currency: AccountCurrency
  totalBalance: string
  grantedBalance: string
  toppedUpBalance: string
}

export interface DeepSeekAccountAvailable {
  status: 'ok'
  isAvailable: boolean
  balances: readonly AccountBalance[]
  fetchedAt: number
}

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
        const response = await fetchImpl(ACCOUNT_ROUTE, {
          method: 'GET',
          headers: { accept: 'application/json' },
          cache: 'no-store',
          signal: controller?.signal,
        })
        if (!response.ok) throw new Error(`account route returned ${response.status}`)
        const parsed = parseSnapshot(await response.json())
        snapshot = parsed?.status === 'ok' || parsed?.status === 'unavailable'
          ? parsed
          : { status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE }
      } catch {
        snapshot = { status: 'unavailable', message: ACCOUNT_UNAVAILABLE_MESSAGE }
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
