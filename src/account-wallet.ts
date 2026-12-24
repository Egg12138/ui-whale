/**
 * Pure DeepSeek wallet shapes shared by the Host legacy route and the browser
 * account rail. No DOM, transport, or credential code belongs here.
 */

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

/** Client metadata sent with DSH's official account calls. */
export interface OfficialAccountClientMetadata {
  version: string
  locale: string
  timezoneOffsetSeconds: number
}

/** One wallet returned by the official DSH account service. */
export interface OfficialAccountWallet {
  currency: AccountCurrency
  balance: string
}

/** The official account service's normalized Platform-wallet result. */
export type OfficialAccountBalance = {
  status: 'ready'
  value: readonly OfficialAccountWallet[]
  bonusWallets: readonly OfficialAccountWallet[]
} | { status: 'failed' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCurrency(value: unknown): value is AccountCurrency {
  return value === 'CNY' || value === 'USD'
}

const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/

interface ParsedDecimal {
  /** Signed integer coefficient aligned to `scale` decimal places. */
  units: bigint
  scale: number
}

function parseDecimal(value: string): ParsedDecimal | undefined {
  const match = DECIMAL_PATTERN.exec(value)
  if (match === null) return undefined
  const integer = match[2] ?? ''
  const fraction = match[3] ?? match[4] ?? ''
  const exponent = Number(match[5] ?? '0')
  // Bound server-controlled allocations while covering every realistic currency amount.
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) return undefined
  let digits = integer + fraction
  let scale = fraction.length - exponent
  if (scale < 0) {
    digits += '0'.repeat(-scale)
    scale = 0
  }
  return { units: BigInt(digits || '0') * (match[1] === '-' ? -1n : 1n), scale }
}

/** Exact decimal addition for wallet display; avoids floating-point rounding. */
export function addDecimalStrings(left: string, right: string): string | undefined {
  const a = parseDecimal(left)
  const b = parseDecimal(right)
  if (a === undefined || b === undefined) return undefined
  const scale = Math.max(a.scale, b.scale)
  const units = a.units * 10n ** BigInt(scale - a.scale) + b.units * 10n ** BigInt(scale - b.scale)
  const negative = units < 0n
  const digits = (negative ? -units : units).toString().padStart(scale + 1, '0')
  const integer = scale === 0 ? digits : digits.slice(0, -scale)
  let fraction = scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '')
  if (fraction.length < 2) fraction = fraction.padEnd(2, '0')
  return `${negative ? '-' : ''}${integer}.${fraction}`
}

/** Sum one wallet list by currency, preserving insertion order. */
function walletTotals(wallets: readonly OfficialAccountWallet[]): Map<AccountCurrency, string> | undefined {
  const totals = new Map<AccountCurrency, string>()
  for (const wallet of wallets) {
    if (!isRecord(wallet) || !isCurrency(wallet.currency) || typeof wallet.balance !== 'string' || parseDecimal(wallet.balance) === undefined) {
      return undefined
    }
    const total = addDecimalStrings(totals.get(wallet.currency) ?? '0.00', wallet.balance)
    if (total === undefined) return undefined
    totals.set(wallet.currency, total)
  }
  return totals
}

/**
 * Normalize the official signed-in account service's recharge/bonus wallets
 * into the same snapshot shape as the API-key `/user/balance` response.
 * @param details - ready Platform-wallet result from `getBalance`.
 * @param fetchedAt - local observation time.
 * @returns normalized account snapshot, or undefined for malformed/empty wallet data.
 */
export function normalizeOfficialAccountBalance(
  details: OfficialAccountBalance,
  fetchedAt: number,
): DeepSeekAccountAvailable | undefined {
  if (details.status !== 'ready' || !Array.isArray(details.value) || !Array.isArray(details.bonusWallets)) return undefined
  const toppedUp = walletTotals(details.value)
  const granted = walletTotals(details.bonusWallets)
  if (toppedUp === undefined || granted === undefined) return undefined
  const currencies = new Set<AccountCurrency>([...toppedUp.keys(), ...granted.keys()])
  if (currencies.size === 0) return undefined
  const balances: AccountBalance[] = []
  let isAvailable = false
  for (const currency of currencies) {
    const toppedUpBalance = toppedUp.get(currency) ?? '0.00'
    const grantedBalance = granted.get(currency) ?? '0.00'
    const totalBalance = addDecimalStrings(toppedUpBalance, grantedBalance)
    const toppedUpValue = parseDecimal(toppedUpBalance)
    const grantedValue = parseDecimal(grantedBalance)
    if (totalBalance === undefined || toppedUpValue === undefined || grantedValue === undefined) return undefined
    if (toppedUpValue.units > 0n || grantedValue.units > 0n) isAvailable = true
    balances.push({ currency, totalBalance, grantedBalance, toppedUpBalance })
  }
  return { status: 'ok', isAvailable, balances, fetchedAt }
}
