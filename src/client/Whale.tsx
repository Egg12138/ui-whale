/**
 * The floating whale surface: a draggable, pose-aware overlay entry. Purely
 * presentational — session facts arrive through the framework `useSessions`
 * hook, the New Session action and the live Host-backed Config form through
 * the registrant inject face, and hover hide delay through a component-local
 * timeout. The dragged anchor and the context-severity curve parameters are
 * the only persisted state, both read/written through `configForms`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the `useSessions` global standard hook merge.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: pulls the `shell.overlay` SlotMap merge.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionStatsProjection } from '@deepseek-ai/dsh-session-stats/client'
import type { ContextPressureProjection, TokenUsageProjection } from '@deepseek-ai/dsh-token-meter/client'
import {
  ACCOUNT_UNAVAILABLE_MESSAGE,
  OFFICIAL_USAGE_URL,
  createDeepSeekAccountStore,
  type DeepSeekAccountSnapshot,
} from './account.ts'
import css from './Whale.module.css'
import {
  DEFAULT_CONTEXT_ALERT_THRESHOLD, DEFAULT_SEVERITY_HALF_LIFE, DEFAULT_THRESHOLD_SEVERITY,
  type WhaleSettings,
} from '../whale-settings.ts'

/** The slice of one Session's projections the whale renders. */
export interface WhaleProjectionValues {
  readonly sessionStats?: SessionStatsProjection
  readonly tokenUsage?: TokenUsageProjection
  readonly contextPressure?: ContextPressureProjection
}

/** Registrant inject face: navigation/write callbacks plus the live Config form observable. */
export interface WhaleInjected {
  newSession: () => void
  /** Prefer the official DSH account wallets, falling back to the Host API-key route. */
  loadAccount: () => Promise<DeepSeekAccountSnapshot>
  savePosition: (left: number, top: number) => void
  resetPosition: () => void
  hooks: {
    settings: Pick<ConfigForm<WhaleSettings>, 'getSnapshot' | 'subscribe'>
  }
}

/** Composed component props: the shell.overlay runtime share plus the injected face (`useSettings`). */
export type WhaleProps = PropsRuntime<'shell.overlay'> & InjectFace<WhaleInjected>

/** One transient bubble particle spawned when a drag releases. */
interface Bubble {
  id: number
  x: number
  y: number
  size: number
  drift: number
  delay: number
}

/** Pointer-drag bookkeeping: grab offset within the sprite plus the gesture origin. */
interface DragState {
  grabX: number
  grabY: number
  startX: number
  startY: number
}

/** Sprite bounding size in px (the container is square). */
const SPRITE_SIZE = 64

/** One stat chip rendered in a side column. */
interface StatChip {
  /** Stable render key and displayed label. */
  label: string
  /** Pre-formatted display value. */
  value: string
  /** Hover-only tier: hidden until the whale is hovered. */
  secondary: boolean
}

/** Both side-rail chip columns (primary tier plus hover-only extras). */
interface WhaleStats {
  left: StatChip[]
  /** Context-occupancy bar (always visible; 0% until pressure and capacity are both known). */
  context: { percent: number }
}

export type AccountStatState = 'available' | 'depleted' | 'unavailable' | 'loading'

export interface AccountStatChip {
  label: string
  value: string
  state: AccountStatState
}

/** Compact token count: 517 / 12.2K / 1.2M (one decimal under three digits). */
function formatTokens(n: number): string {
  const scaled = (v: number): string => v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10)
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${scaled(n / 1000)}K`
  return `${scaled(n / 1_000_000)}M`
}

/** Compact duration: 45.2s under a minute, 2m42s from there on. */
function formatDuration(ms: number): string {
  const s = ms / 1000
  if (s < 60) return `${Math.round(s * 10) / 10}s`
  const whole = Math.round(s)
  return `${Math.floor(whole / 60)}m${whole % 60}s`
}

/** Cache-hit share of the three disjoint prompt-side billing buckets; 0 while unbilled. */
function cacheHitPercent(usage: TokenUsageProjection | undefined): number {
  if (usage === undefined) return 0
  const denominator = usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  return denominator === 0
    ? 0
    : Math.round(usage.cacheReadTokens / denominator * 100)
}

/** Approximate context occupancy percent; null until pressure and capacity are both known. */
function contextOccupancy(pressure: ContextPressureProjection | undefined): number | null {
  const used = pressure?.projectedTokens ?? pressure?.pressureTokens
  if (used === undefined || pressure?.contextWindow === undefined) return null
  return Math.min(100, Math.round(used / pressure.contextWindow * 100))
}

/**
 * Non-linear context severity: linear (mild) at or below the alert threshold,
 * then an exponential approach to critical above it. The two terms meet at the
 * threshold, so the curve is continuous; each `halfLife` of extra occupancy
 * halves the headroom to critical.
 * @param u - context occupancy as a fraction (0..1).
 * @param threshold - the alert threshold as a fraction (0..1).
 * @param thresholdSeverity - severity reached exactly at the threshold.
 * @param halfLife - occupancy fraction past the threshold that halves the headroom.
 * @returns severity in 0..1.
 */
function contextSeverity(u: number, threshold: number, thresholdSeverity: number, halfLife: number): number {
  const clamped = Math.min(1, Math.max(0, u))
  if (threshold <= 0) return clamped > 0 ? 1 : 0
  if (clamped <= threshold) {
    return (clamped / threshold) * thresholdSeverity
  }
  const overshoot = clamped - threshold
  return 1 - (1 - thresholdSeverity) * 2 ** (-overshoot / halfLife)
}

/** Severity tint: azure (0 severity, matching the whale blue) → red (1 severity), at reduced opacity. */
function severityColor(severity: number): string {
  const hue = Math.round(210 * (1 - severity))
  return `hsla(${hue} 85% 55% / 0.3)`
}

/**
 * Build the left session stat column from the current session's projection
 * baseline. The four collapsed tier chips — steps, context, cache-hit rate and
 * output tokens — are always rendered, falling back to 0 while their
 * projection is still unset. Secondary chips are the hover-only extras.
 * Returns null while the session has no projection baseline.
 * @param p - the current session's projection values (absent when no session).
 */
export function deriveSessionStats(p: WhaleProjectionValues | undefined): WhaleStats | null {
  if (p === undefined) return null
  const stats = p.sessionStats
  const usage = p.tokenUsage
  const occupancy = contextOccupancy(p.contextPressure) ?? 0
  const hit = cacheHitPercent(usage)

  const left: StatChip[] = [
    { label: '步骤', value: String(stats?.steps ?? 0), secondary: false },
    { label: '缓存命中率', value: `${hit}%`, secondary: false },
    { label: '输出', value: formatTokens(usage?.outputTokens ?? 0), secondary: false },
  ]
  if (stats !== undefined) {
    left.push({ label: '轮次', value: String(stats.turns), secondary: true })
    left.push({ label: '模型', value: formatDuration(stats.llmMs), secondary: true })
    left.push({ label: '工具', value: formatDuration(stats.toolMs), secondary: true })
    if (stats.ttftSteps > 0) {
      left.push({ label: '首字', value: formatDuration(stats.ttftMs / stats.ttftSteps), secondary: true })
    }
  }

  return { left, context: { percent: occupancy } }
}

function currencyPrefix(currency: 'CNY' | 'USD'): string {
  return currency === 'CNY' ? '¥' : '$'
}

function accountState(isAvailable: boolean): AccountStatState {
  return isAvailable ? 'available' : 'depleted'
}

/** Build the always-visible account rail from the browser snapshot. */
export function deriveAccountStats(snapshot: DeepSeekAccountSnapshot): AccountStatChip[] {
  if (snapshot.status === 'loading') {
    return [{ label: '账户', value: '账户信息加载中…', state: 'loading' }]
  }
  if (snapshot.status === 'unavailable') {
    return [{ label: '账户', value: ACCOUNT_UNAVAILABLE_MESSAGE, state: 'unavailable' }]
  }
  const state = accountState(snapshot.isAvailable)
  const multiCurrency = snapshot.balances.length > 1
  const rows: AccountStatChip[] = [
    { label: '状态', value: snapshot.isAvailable ? '可用' : '余额不足', state },
  ]
  for (const balance of snapshot.balances) {
    const prefix = multiCurrency ? `${balance.currency} ` : ''
    const symbol = currencyPrefix(balance.currency)
    rows.push({ label: `${prefix}总余额`, value: `${symbol}${balance.totalBalance}`, state })
    rows.push({ label: `${prefix}充值余额`, value: `${symbol}${balance.toppedUpBalance}`, state })
    rows.push({ label: `${prefix}赠金余额`, value: `${symbol}${balance.grantedBalance}`, state })
  }
  return rows
}

/** Render one text chip (label + value). */
function StatChipView({ chip }: { chip: StatChip }) {
  return (
    <span className={clsx(css.chip, chip.secondary && css.chipSecondary)}>
      <span className={css.chipLabel}>{chip.label}</span>
      <span className={css.chipValue}>{chip.value}</span>
    </span>
  )
}

function AccountStatChipView({ chip }: { chip: AccountStatChip }) {
  return (
    <span className={clsx(
      css.chip,
      css.accountChip,
      chip.state === 'available' && css.accountAvailable,
      chip.state === 'depleted' && css.accountDepleted,
      chip.state === 'unavailable' && css.accountUnavailable,
      chip.state === 'loading' && css.accountLoading,
    )}>
      <span className={css.chipLabel}>{chip.label}</span>
      <span className={css.chipValue}>{chip.value}</span>
    </span>
  )
}

/** Render the context pill, colored by non-linear severity (content-sized, no fixed track). */
function ContextPill({ percent, threshold, thresholdSeverity, halfLife }: {
  percent: number
  threshold: number
  thresholdSeverity: number
  halfLife: number
}) {
  const background = severityColor(contextSeverity(percent / 100, threshold, thresholdSeverity, halfLife))
  return (
    <span className={css.ctx} style={{ background }} title={`上下文占用 ${percent}%`}>
      <span className={css.chipLabel}>上下文</span>
      <span className={css.chipValue}>{percent}%</span>
    </span>
  )
}

/**
 * Hover-only entry to the official Platform usage page. The account API does
 * not expose account-wide historical token totals or spend, so this is a
 * navigation entry rather than derived or estimated figures.
 */
export function UsageEntry() {
  return (
    <a
      className={css.usageLink}
      href={OFFICIAL_USAGE_URL}
      target="_blank"
      rel="noopener noreferrer"
      onPointerDown={(e) => { e.stopPropagation() }}
      onDoubleClick={(e) => { e.stopPropagation() }}
    >
      <span>累计用量 / 累计花费</span>
      <span className={css.usageArrow} aria-hidden="true">↗</span>
    </a>
  )
}

/**
 * Render the draggable whale. Position is persisted through the Host-backed
 * Config form (falling back to the anchored corner on first load); `running`
 * drives the active/idle pose.
 * @param props - runtime share (`useSessions`) plus the injected `newSession`
 * action, position writers, and `useSettings` hook.
 * @returns the overlay element, or the reveal pill while hidden.
 */
export function Whale({ useSessions, newSession, loadAccount, savePosition, resetPosition, useSettings }: WhaleProps) {
  // The main Conversation's Session is the catalog row retained by `mainView`.
  // A root-scoped overlay reads the catalog through `useSessions`; its full
  // (including summary-excluded) projection values live in `projectionsBySession`.
  const session = useSessions(s => Object.values(s.byId).find(row => (row.retainedBy.mainView ?? 0) > 0))
  const sessionTitle = session?.displayTitle
  const running = session?.running ?? false
  const sessionId = session?.id
  const projections = useSessions(s => sessionId === undefined ? undefined : s.projectionsBySession[sessionId]?.values)
  const cwd = useSessions(s => sessionId === undefined ? undefined : selectSessionDirectory(s, sessionId))

  const settingsSnapshot = useSettings(snapshot => snapshot)
  const prefs = settingsSnapshot.value
  const alertThreshold = prefs?.contextAlertThreshold ?? DEFAULT_CONTEXT_ALERT_THRESHOLD
  const thresholdSeverity = prefs?.thresholdSeverity ?? DEFAULT_THRESHOLD_SEVERITY
  const severityHalfLife = prefs?.severityHalfLife ?? DEFAULT_SEVERITY_HALF_LIFE
  const accountStore = useMemo(() => createDeepSeekAccountStore({ load: loadAccount }), [loadAccount])
  const accountSnapshot = useSyncExternalStore(
    accountStore.subscribe,
    accountStore.getSnapshot,
    accountStore.getSnapshot,
  )
  useEffect(() => () => { accountStore.dispose() }, [accountStore])

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [hidden, setHidden] = useState(false)
  const [moved, setMoved] = useState(false)
  const [hover, setHover] = useState(false)
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bubbleSeq = useRef(0)
  const restored = useRef(false)

  // Apply the persisted anchor once, when the Config form first resolves.
  const positionLeft = prefs?.positionLeft
  const positionTop = prefs?.positionTop
  useEffect(() => {
    if (restored.current) return
    if (settingsSnapshot.status === 'loading') return
    restored.current = true
    if (positionLeft !== undefined && positionTop !== undefined) setPos({ x: positionLeft, y: positionTop })
    // Otherwise the form resolved with no persisted anchor: stay at the default corner.
  }, [positionLeft, positionTop, settingsSnapshot.status])

  function clearHide() {
    if (hideTimer.current !== null) {
      clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }
  function onEnter() {
    clearHide()
    setHover(true)
  }
  function onLeave() {
    clearHide()
    hideTimer.current = setTimeout(() => { setHover(false) }, 250)
  }

  function spawnBubbles() {
    const next: Bubble[] = []
    for (let i = 0; i < 10; i++) {
      next.push({
        id: bubbleSeq.current++,
        x: Math.round(Math.random() * 40 - 20),
        y: Math.round(Math.random() * -8),
        size: Math.round(4 + Math.random() * 7),
        drift: Math.round(Math.random() * 60 - 30),
        delay: Math.round(Math.random() * 250),
      })
    }
    setBubbles(b => [...b, ...next])
  }

  useEffect(() => {
    if (!running || hidden) return
    spawnBubbles()
    const timer = setInterval(spawnBubbles, 3000)
    return () => clearInterval(timer)
  }, [running, hidden])

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture(e.pointerId)
    setMoved(false)
    setDrag({ grabX: e.clientX - rect.left, grabY: e.clientY - rect.top, startX: e.clientX, startY: e.clientY })
    setPos({ x: rect.left, y: rect.top })
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag === null) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!moved && dx * dx + dy * dy > 25) setMoved(true)
    const doc = e.currentTarget.ownerDocument
    const maxX = doc.documentElement.clientWidth - SPRITE_SIZE
    const maxY = doc.documentElement.clientHeight - SPRITE_SIZE
    const x = Math.max(0, Math.min(e.clientX - drag.grabX, maxX))
    const y = Math.max(0, Math.min(e.clientY - drag.grabY, maxY))
    setPos({ x, y })
  }
  function onPointerUp() {
    if (moved && pos !== null) {
      spawnBubbles()
      savePosition(Math.round(pos.x), Math.round(pos.y))
    }
    setDrag(null)
    setMoved(false)
  }
  function onDoubleClick() {
    setPos(null)
    resetPosition()
  }

  if (hidden) {
    return createPortal(
      <button
        type="button"
        data-window-drag-exclude=""
        className={css.reveal}
        aria-label="Show whale"
        title="Show whale"
        onClick={() => { setHidden(false) }}
      >
        🐳
      </button>,
      document.body,
    )
  }

  const className = clsx(
    css.whale,
    pos === null && css.anchored,
    drag !== null && css.dragging,
    hover && css.hover,
    !running && css.idle,
  )
  const style: CSSProperties | undefined = pos === null
    ? undefined
    : { left: `${pos.x}px`, top: `${pos.y}px` }
  const stats = deriveSessionStats(projections)
  const accountStats = deriveAccountStats(accountSnapshot)

  return createPortal(
    <div
      data-window-drag-exclude=""
      className={className}
      style={style}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      {sessionTitle !== undefined && (
        <div className={css.caption}>
          <div className={css.bubble}>{sessionTitle}</div>
          {cwd !== undefined && <div className={css.cwd} title={cwd}>{cwd}</div>}
        </div>
      )}
      <div className={css.statsRail}>
        <div className={css.statsLeft}>
          {stats !== null && stats.left.filter(chip => !chip.secondary).slice(0, 1).map(chip => (
            <StatChipView key={chip.label} chip={chip} />
          ))}
          {stats !== null && (
            <ContextPill
              percent={stats.context.percent}
              threshold={alertThreshold}
              thresholdSeverity={thresholdSeverity}
              halfLife={severityHalfLife}
            />
          )}
          {stats !== null && stats.left.filter(chip => !chip.secondary).slice(1).map(chip => (
            <StatChipView key={chip.label} chip={chip} />
          ))}
          {stats !== null && stats.left.filter(chip => chip.secondary).map(chip => (
            <StatChipView key={chip.label} chip={chip} />
          ))}
        </div>
        <div className={css.statsRight} aria-live="polite">
          {accountStats.map((chip, index) => (
            <AccountStatChipView key={`${chip.label}-${index}`} chip={chip} />
          ))}
          <UsageEntry />
        </div>
      </div>
      <div className={css.controls} data-window-drag-exclude="" onPointerDown={(e) => { e.stopPropagation() }}>
        <button type="button" className={css.btn} aria-label="New session" title="New session" onClick={newSession}>
          ➕
        </button>
        <button
          type="button"
          className={css.btn}
          aria-label="Hide whale"
          title="Hide whale"
          onClick={() => { setBubbles([]); setHidden(true) }}
        >
          ✕
        </button>
      </div>
      {bubbles.length > 0 && (
        <div className={css.particles}>
          {bubbles.map(b => (
            <span
              key={b.id}
              className={css.particle}
              style={{
                left: `${b.x}px`,
                top: `${b.y}px`,
                width: `${b.size}px`,
                height: `${b.size}px`,
                '--bx': `${b.drift}px`,
                animationDelay: `${b.delay}ms`,
              } as CSSProperties}
              onAnimationEnd={() => { setBubbles(list => list.filter(x => x.id !== b.id)) }}
            />
          ))}
        </div>
      )}
      {!running && <span className={css.zzz} aria-hidden>💤</span>}
      <div className={css.sprite} aria-hidden>{running ? '🐳' : '🐋'}</div>
    </div>,
    document.body,
  )
}
